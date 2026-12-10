import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createPolicy, evaluatePolicy, heartbeat, veto, stageFor,
  appendAudit, verifyAuditChain, validatePolicyInput, DAY_MS,
} from '../src/lib/succession.js';
import { runSweep } from '../src/lib/engine.js';
import { memoryStore } from '../src/lib/memory-store.js';

const T0 = Date.UTC(2026, 11, 10);
const base = () => createPolicy({
  ownerAccountId: 'owner-1', ownerName: 'Ada',
  successorAccountId: 'succ-1', successorName: 'Ben',
  guardianAccountIds: ['guard-1'],
  inactivityDays: 14, graceDays: 2, scope: 'both',
}, T0);

test('validation rejects self-succession and bad windows', () => {
  assert.ok(validatePolicyInput({ ownerAccountId: 'a', successorAccountId: 'a', inactivityDays: 14 }).length);
  assert.ok(validatePolicyInput({ ownerAccountId: 'a', successorAccountId: 'b', inactivityDays: 0 }).length);
  assert.equal(validatePolicyInput({ ownerAccountId: 'a', successorAccountId: 'b', inactivityDays: 14 }).length, 0);
});

test('escalation ladder stages at 50/75/100% + grace', () => {
  const p = base();
  assert.equal(stageFor(p, T0 + 6 * DAY_MS), 'active');
  assert.equal(stageFor(p, T0 + 7 * DAY_MS), 'reminded');
  assert.equal(stageFor(p, T0 + 11 * DAY_MS), 'warned');
  assert.equal(stageFor(p, T0 + 14 * DAY_MS), 'grace');
  assert.equal(stageFor(p, T0 + 16 * DAY_MS), 'executed');
});

test('evaluate fires each action once, idempotent on re-sweep', () => {
  let p = base();
  let r = evaluatePolicy(p, T0 + 8 * DAY_MS);
  assert.deepEqual(r.actions.map((a) => a.type), ['remind']);
  p = r.policy;
  r = evaluatePolicy(p, T0 + 8 * DAY_MS);
  assert.equal(r.actions.length, 0);
  r = evaluatePolicy(p, T0 + 20 * DAY_MS);
  assert.deepEqual(r.actions.map((a) => a.type), ['warn', 'grace-notice', 'transfer']);
});

test('heartbeat resets escalation; executed is final', () => {
  let p = evaluatePolicy(base(), T0 + 12 * DAY_MS).policy;
  assert.equal(p.stage, 'warned');
  const { policy, reset } = heartbeat(p, T0 + 12 * DAY_MS);
  assert.equal(reset, true);
  assert.equal(policy.stage, 'active');
  assert.equal(stageFor(policy, T0 + 20 * DAY_MS), 'reminded'); // clock restarted
  const done = { ...base(), stage: 'executed' };
  assert.equal(heartbeat(done, T0).reset, false);
});

test('veto only by successor/guardian, resets clock', () => {
  const p = evaluatePolicy(base(), T0 + 15 * DAY_MS).policy;
  assert.equal(p.stage, 'grace');
  assert.throws(() => veto(p, 'random-user', T0 + 15 * DAY_MS));
  const v = veto(p, 'guard-1', T0 + 15 * DAY_MS);
  assert.equal(v.stage, 'active');
});

test('demo clock offset accelerates the ladder', () => {
  const p = { ...base(), demoClockOffsetDays: 16 };
  assert.equal(stageFor(p, T0), 'executed');
});

test('audit hash chain verifies and detects tampering', () => {
  let chain = [];
  chain = appendAudit(chain, { type: 'policy-created', policyId: 'x' }, T0);
  chain = appendAudit(chain, { type: 'transfer', policyId: 'x', count: 3 }, T0 + 1);
  assert.equal(verifyAuditChain(chain), true);
  const tampered = structuredClone(chain);
  tampered[0].type = 'forged';
  assert.equal(verifyAuditChain(tampered), false);
});

test('full sweep transfers Jira issues + Confluence pages, audits everything', async () => {
  const store = memoryStore([base()]);
  const calls = { reassigned: [], pages: [], notified: [] };
  const jira = {
    async listOpenIssuesFor() { return [{ key: 'ENG-1' }, { key: 'ENG-2' }]; },
    async reassign(key, to) { calls.reassigned.push([key, to]); },
    async notifyOwner() { calls.notified.push('remind'); },
    async notifySuccessor() { calls.notified.push('warn'); },
    async notifyGrace() { calls.notified.push('grace'); },
  };
  const confluence = {
    async listOwnedPagesFor() { return [{ id: '123', title: 'Runbook' }]; },
    async transferPage(page) { calls.pages.push(page.id); return { ownerChanged: true }; },
  };
  // Jump straight past grace: all ladder actions + transfer in one sweep.
  const summary = await runSweep({ store, jira, confluence, now: T0 + 20 * DAY_MS });
  assert.deepEqual(calls.reassigned, [['ENG-1', 'succ-1'], ['ENG-2', 'succ-1']]);
  assert.deepEqual(calls.pages, ['123']);
  assert.equal(summary.transfers.length, 3);
  const [policy] = await store.listPolicies();
  assert.equal(policy.stage, 'executed');
  assert.equal(policy.transfers.length, 3);
  const audit = await store.getAudit();
  assert.equal(verifyAuditChain(audit), true);
  assert.ok(audit.some((a) => a.type === 'transfer' && a.count === 3));
  // Second sweep: nothing left to do.
  const again = await runSweep({ store, jira, confluence, now: T0 + 21 * DAY_MS });
  assert.equal(again.actions.length, 0);
});

test('sweep survives client errors and records them in audit', async () => {
  const store = memoryStore([base()]);
  const jira = {
    async listOpenIssuesFor() { throw new Error('Jira 500'); },
    async notifyOwner() {}, async notifySuccessor() {}, async notifyGrace() {},
  };
  const summary = await runSweep({ store, jira, confluence: null, now: T0 + 20 * DAY_MS });
  assert.equal(summary.errors.length, 1);
  const audit = await store.getAudit();
  assert.ok(audit.some((a) => a.type === 'error'));
});
