import ResolverModule from '@forge/resolver';
const Resolver = ResolverModule.default || ResolverModule;
import { kvsStore } from '../lib/store.js';
import { jiraClient, confluenceClient } from '../lib/clients.js';
import { runSweep } from '../lib/engine.js';
import {
  createPolicy, heartbeat, veto, appendAudit, verifyAuditChain, silentDays, stageFor,
} from '../lib/succession.js';

const resolver = new Resolver();

function publicPolicy(p, now = Date.now()) {
  return { ...p, silentDays: Math.floor(silentDays(p, now)), computedStage: stageFor(p, now) };
}

resolver.define('getState', async () => {
  const [policies, audit] = await Promise.all([kvsStore.listPolicies(), kvsStore.getAudit()]);
  return {
    policies: policies.map((p) => publicPolicy(p)),
    audit: audit.slice(-50).reverse(),
    auditValid: verifyAuditChain(audit),
  };
});

resolver.define('savePolicy', async ({ payload, context }) => {
  const policy = createPolicy({
    ...payload,
    ownerAccountId: payload.ownerAccountId || context.accountId,
    ownerName: payload.ownerName || 'Ivan Ghisleni (owner)',
  });
  await kvsStore.savePolicy(policy);
  const audit = appendAudit(await kvsStore.getAudit(), {
    type: 'policy-created', policyId: policy.id,
    owner: policy.ownerAccountId, successor: policy.successorAccountId,
    inactivityDays: policy.inactivityDays, graceDays: policy.graceDays, scope: policy.scope,
  });
  await kvsStore.saveAudit(audit);
  return publicPolicy(policy);
});

resolver.define('deletePolicy', async ({ payload }) => {
  await kvsStore.deletePolicy(payload.policyId);
  const audit = appendAudit(await kvsStore.getAudit(), { type: 'policy-deleted', policyId: payload.policyId });
  await kvsStore.saveAudit(audit);
  return { ok: true };
});

// Proof-of-life button. Only the owner can check in for themselves.
resolver.define('checkIn', async ({ payload, context }) => {
  const policy = await kvsStore.getPolicy(payload.policyId);
  if (!policy) throw new Error('policy not found');
  if (policy.ownerAccountId !== context.accountId) {
    throw new Error('only the owner can check in for this policy');
  }
  const { policy: updated, reset } = heartbeat(policy, Date.now(), 'check-in-button');
  await kvsStore.savePolicy(updated);
  const audit = appendAudit(await kvsStore.getAudit(), {
    type: 'heartbeat', policyId: policy.id, source: 'check-in-button', resetEscalation: reset,
  });
  await kvsStore.saveAudit(audit);
  return publicPolicy(updated);
});

resolver.define('veto', async ({ payload, context }) => {
  const policy = await kvsStore.getPolicy(payload.policyId);
  if (!policy) throw new Error('policy not found');
  const updated = veto(policy, context.accountId);
  await kvsStore.savePolicy(updated);
  const audit = appendAudit(await kvsStore.getAudit(), {
    type: 'veto', policyId: policy.id, actor: context.accountId,
  });
  await kvsStore.saveAudit(audit);
  return publicPolicy(updated);
});

// Judge/demo mode: advance a policy's demo clock so a multi-week ladder can
// be watched in minutes, then sweep immediately. Clearly labelled in audit.
resolver.define('demoAdvance', async ({ payload }) => {
  const policy = await kvsStore.getPolicy(payload.policyId);
  if (!policy) throw new Error('policy not found');
  policy.demoClockOffsetDays = (policy.demoClockOffsetDays || 0) + Number(payload.days || 1);
  await kvsStore.savePolicy(policy);
  const audit = appendAudit(await kvsStore.getAudit(), {
    type: 'demo-clock-advanced', policyId: policy.id, offsetDays: policy.demoClockOffsetDays,
  });
  await kvsStore.saveAudit(audit);
  const summary = await runSweep({ store: kvsStore, jira: jiraClient, confluence: confluenceClient });
  return { policy: publicPolicy(await kvsStore.getPolicy(policy.id)), summary };
});

resolver.define('resetDemoData', async () => {
  const policies = await kvsStore.listPolicies();
  for (const p of policies) await kvsStore.deletePolicy(p.id);
  await kvsStore.saveAudit([]);
  return { ok: true, cleared: policies.length };
});

resolver.define('runSweepNow', async () => {
  return runSweep({ store: kvsStore, jira: jiraClient, confluence: confluenceClient });
});

export const handler = resolver.getDefinitions();
