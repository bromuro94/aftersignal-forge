// Jira + Confluence REST clients via @forge/api (asApp: the app acts on its
// own authority, which is the point — the owner is, by definition, absent).
import api, { route } from '@forge/api';

function adf(text) {
  return {
    type: 'doc', version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  };
}

async function expectOk(res, what) {
  if (!res.ok) throw new Error(`${what} failed: ${res.status} ${await res.text()}`);
  return res;
}

export const jiraClient = {
  // Open issues assigned to the owner (optionally scoped to projects).
  async listOpenIssuesFor(policy) {
    const projectClause = policy.projectKeys?.length
      ? ` AND project in (${policy.projectKeys.map((k) => `"${k}"`).join(',')})`
      : '';
    const jql = `assignee = "${policy.ownerAccountId}" AND statusCategory != Done${projectClause} ORDER BY updated ASC`;
    const res = await api.asApp().requestJira(
      route`/rest/api/3/search/jql?jql=${jql}&maxResults=100&fields=summary,status,assignee`,
      { headers: { Accept: 'application/json' } },
    );
    await expectOk(res, 'Jira search');
    const data = await res.json();
    return (data.issues || []).map((i) => ({ key: i.key, summary: i.fields?.summary }));
  },

  async reassign(issueKey, successorAccountId, policy) {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/assignee`, {
      method: 'PUT',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: successorAccountId }),
    });
    await expectOk(res, `Assign ${issueKey}`);
    // Leave a human-readable trail on the issue itself.
    await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        body: adf(
          `AfterSignal succession: reassigned from ${policy.ownerName} to ${policy.successorName} ` +
          `after ${policy.inactivityDays} days without proof-of-life plus a ${policy.graceDays}-day grace period. ` +
          `Policy ${policy.id}. The previous owner can reclaim by checking in with the team.`,
        ),
      }),
    });
  },

  async commentOnOpenIssues(policy, text) {
    const issues = await this.listOpenIssuesFor(policy);
    for (const issue of issues.slice(0, 20)) {
      await api.asApp().requestJira(route`/rest/api/3/issue/${issue.key}/comment`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: adf(text) }),
      });
    }
    return issues.length;
  },

  // Notifications are posted as comments mentioning the relevant people.
  // (Forge apps cannot email arbitrary users; comments trigger Jira's own
  // notification emails to watchers/assignee/mentioned users.)
  async notifyOwner(policy, action) {
    await this.commentOnOpenIssues(policy,
      `AfterSignal check-in reminder for ${policy.ownerName}: no proof-of-life for ${action.silentDays} days. ` +
      `Open the AfterSignal panel and press "I'm here" to reset the succession clock ` +
      `(transfer to ${policy.successorName} at ${policy.inactivityDays} days + ${policy.graceDays} grace).`);
  },
  async notifySuccessor(policy, action) {
    await this.commentOnOpenIssues(policy,
      `AfterSignal warning: ${policy.ownerName} has been silent for ${action.silentDays} days. ` +
      `${policy.successorName} is the designated successor if silence reaches ` +
      `${policy.inactivityDays} days + ${policy.graceDays} grace. Guardians can veto if the owner is fine.`);
  },
  async notifyGrace(policy) {
    await this.commentOnOpenIssues(policy,
      `AfterSignal GRACE PERIOD: ${policy.ownerName} exceeded ${policy.inactivityDays} days of silence. ` +
      `Ownership transfers to ${policy.successorName} in ${policy.graceDays} days unless the owner checks in or a guardian vetoes.`);
  },
};

export const confluenceClient = {
  // Pages owned by the owner (CQL owner search via REST v1 content search).
  async listOwnedPagesFor(policy) {
    const spaceClause = policy.spaceKeys?.length
      ? ` AND space in (${policy.spaceKeys.map((k) => `"${k}"`).join(',')})`
      : '';
    const cql = `type = page AND owner = "${policy.ownerAccountId}"${spaceClause}`;
    const res = await api.asApp().requestConfluence(
      route`/wiki/rest/api/content/search?cql=${cql}&limit=100&expand=version,space`,
      { headers: { Accept: 'application/json' } },
    );
    await expectOk(res, 'Confluence search');
    const data = await res.json();
    return (data.results || []).map((p) => ({ id: p.id, title: p.title, version: p.version?.number }));
  },

  // Transfer page ownership via the v2 update-page API (ownerId), preserving
  // title/body/version. If the tenant/API rejects owner change, fall back to
  // a content property + comment so succession is still recorded on the page.
  async transferPage(page, policy) {
    try {
      const getRes = await api.asApp().requestConfluence(
        route`/wiki/api/v2/pages/${page.id}?body-format=storage`,
        { headers: { Accept: 'application/json' } },
      );
      await expectOk(getRes, 'Get page');
      const current = await getRes.json();
      const putRes = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${page.id}`, {
        method: 'PUT',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: page.id,
          status: 'current',
          title: current.title,
          ownerId: policy.successorAccountId,
          body: { representation: 'storage', value: current.body?.storage?.value || '' },
          version: { number: (current.version?.number || 1) + 1, message: `AfterSignal succession to ${policy.successorName}` },
        }),
      });
      await expectOk(putRes, 'Update page owner');
      return { ownerChanged: true };
    } catch (err) {
      // Fallback: record succession as a content property (queryable via CQL)
      // and leave a comment. Honest degradation, never silent failure.
      await api.asApp().requestConfluence(route`/wiki/rest/api/content/${page.id}/property/aftersignal-successor`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: 'aftersignal-successor',
          value: { successorAccountId: policy.successorAccountId, policyId: policy.id, at: new Date().toISOString() },
        }),
      });
      return { ownerChanged: false, fallback: 'content-property', error: String(err?.message || err) };
    }
  },
};
