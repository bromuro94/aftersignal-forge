// Sweep engine: evaluates every policy, executes escalation actions through
// injected product clients, persists state + audit. Clients/store are
// injected so the whole engine is unit-testable without Atlassian.
import { evaluatePolicy, appendAudit } from './succession.js';

export async function runSweep({ store, jira, confluence, now = Date.now(), dryRun = false }) {
  const policies = await store.listPolicies();
  let audit = await store.getAudit();
  const summary = { checked: policies.length, actions: [], transfers: [], errors: [] };

  for (const original of policies) {
    if (original.stage === 'executed') continue;
    const { policy, actions, stageChanged } = evaluatePolicy(original, now);
    if (!stageChanged) continue;

    for (const action of actions) {
      try {
        if (action.type === 'remind') {
          if (!dryRun) await jira?.notifyOwner?.(policy, action);
          audit = appendAudit(audit, { type: 'remind', policyId: policy.id, silentDays: action.silentDays }, now);
        } else if (action.type === 'warn') {
          if (!dryRun) await jira?.notifySuccessor?.(policy, action);
          audit = appendAudit(audit, { type: 'warn', policyId: policy.id, silentDays: action.silentDays }, now);
        } else if (action.type === 'grace-notice') {
          if (!dryRun) await jira?.notifyGrace?.(policy, action);
          audit = appendAudit(audit, { type: 'grace-notice', policyId: policy.id, graceDays: action.graceDays }, now);
        } else if (action.type === 'transfer') {
          const transfers = [];
          if (policy.scope === 'jira' || policy.scope === 'both') {
            const issues = dryRun ? [] : await jira.listOpenIssuesFor(policy);
            for (const issue of issues) {
              await jira.reassign(issue.key, policy.successorAccountId, policy);
              transfers.push({ kind: 'jira', key: issue.key, from: policy.ownerAccountId, to: policy.successorAccountId });
            }
          }
          if (policy.scope === 'confluence' || policy.scope === 'both') {
            const pages = dryRun ? [] : await confluence.listOwnedPagesFor(policy);
            for (const page of pages) {
              const result = await confluence.transferPage(page, policy);
              transfers.push({ kind: 'confluence', key: page.id, title: page.title, from: policy.ownerAccountId, to: policy.successorAccountId, ...result });
            }
          }
          policy.transfers = [...(policy.transfers || []), ...transfers];
          summary.transfers.push(...transfers);
          audit = appendAudit(audit, {
            type: 'transfer', policyId: policy.id,
            from: policy.ownerAccountId, to: policy.successorAccountId,
            count: transfers.length, items: transfers.map((t) => `${t.kind}:${t.key}`),
          }, now);
        }
        summary.actions.push(action);
      } catch (err) {
        summary.errors.push({ policyId: policy.id, action: action.type, error: String(err?.message || err) });
        audit = appendAudit(audit, { type: 'error', policyId: policy.id, action: action.type, error: String(err?.message || err) }, now);
      }
    }
    if (!dryRun) await store.savePolicy(policy);
  }

  if (!dryRun) await store.saveAudit(audit);
  summary.auditLength = audit.length;
  return summary;
}
