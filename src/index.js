// Forge function entry points: resolver, hourly sweep, product-event heartbeats.
import { kvsStore } from './lib/store.js';
import { jiraClient, confluenceClient } from './lib/clients.js';
import { runSweep } from './lib/engine.js';
import { heartbeat, appendAudit } from './lib/succession.js';

export { handler } from './resolvers/index.js';

// scheduledTrigger (hourly): the dead man's switch itself. No human, no
// external cron — Forge invokes this on Atlassian's cloud.
export async function sweep() {
  const summary = await runSweep({ store: kvsStore, jira: jiraClient, confluence: confluenceClient });
  console.log('AfterSignal sweep', JSON.stringify(summary));
  return summary;
}

// Product events = passive proof-of-life. If the owner updates/assigns/
// comments on an issue or edits a page, their clock resets automatically.
// Self-generated events (our own reassignments/comments) are ignored.
export async function onProductEvent(event) {
  if (event?.selfGenerated) return { skipped: 'self-generated' };
  const actorId =
    event?.atlassianId ||
    event?.user?.accountId ||
    event?.associatedUsers?.users?.[0]?.accountId ||
    null;
  if (!actorId) return { skipped: 'no-actor' };

  const policies = await kvsStore.listPolicies();
  let reset = 0;
  for (const policy of policies) {
    if (policy.ownerAccountId !== actorId || policy.stage === 'executed') continue;
    const { policy: updated, reset: wasEscalated } = heartbeat(policy, Date.now(), event.eventType || 'product-event');
    await kvsStore.savePolicy(updated);
    if (wasEscalated) {
      reset++;
      const audit = appendAudit(await kvsStore.getAudit(), {
        type: 'heartbeat', policyId: policy.id, source: event.eventType, resetEscalation: true,
      });
      await kvsStore.saveAudit(audit);
    }
  }
  return { actorId, policiesTouched: policies.filter((p) => p.ownerAccountId === actorId).length, escalationsReset: reset };
}
