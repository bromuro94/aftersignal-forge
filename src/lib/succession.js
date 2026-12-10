// AfterSignal core succession logic — pure, dependency-free, fully unit-tested.
// A "policy" binds an owner to a successor for a scope of work (Jira issues
// and/or Confluence pages). If the owner shows no proof-of-life (heartbeat)
// for `inactivityDays`, an escalation ladder runs and finally ownership is
// transferred automatically. Any heartbeat or guardian veto resets the clock.

export const DAY_MS = 24 * 60 * 60 * 1000;

export const STAGES = ['active', 'reminded', 'warned', 'grace', 'executed', 'vetoed'];

export function validatePolicyInput(input) {
  const errors = [];
  if (!input || typeof input !== 'object') return ['policy must be an object'];
  if (!input.ownerAccountId) errors.push('ownerAccountId is required');
  if (!input.successorAccountId) errors.push('successorAccountId is required');
  if (input.ownerAccountId && input.ownerAccountId === input.successorAccountId) {
    errors.push('successor must differ from owner');
  }
  const days = Number(input.inactivityDays);
  if (!Number.isFinite(days) || days < 1 || days > 365) {
    errors.push('inactivityDays must be between 1 and 365');
  }
  const grace = Number(input.graceDays ?? 2);
  if (!Number.isFinite(grace) || grace < 0 || grace > 30) {
    errors.push('graceDays must be between 0 and 30');
  }
  if (input.scope && !['jira', 'confluence', 'both'].includes(input.scope)) {
    errors.push("scope must be 'jira', 'confluence' or 'both'");
  }
  if (input.guardianAccountIds && !Array.isArray(input.guardianAccountIds)) {
    errors.push('guardianAccountIds must be an array');
  }
  return errors;
}

export function createPolicy(input, now = Date.now()) {
  const errors = validatePolicyInput(input);
  if (errors.length) throw new Error(errors.join('; '));
  return {
    id: input.id || `pol-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    ownerAccountId: input.ownerAccountId,
    ownerName: input.ownerName || input.ownerAccountId,
    successorAccountId: input.successorAccountId,
    successorName: input.successorName || input.successorAccountId,
    guardianAccountIds: input.guardianAccountIds || [],
    inactivityDays: Number(input.inactivityDays),
    graceDays: Number(input.graceDays ?? 2),
    scope: input.scope || 'both',
    projectKeys: input.projectKeys || [], // empty = all projects the app can see
    spaceKeys: input.spaceKeys || [],
    // Demo/judge mode: pretend time passes faster. 1 = real time.
    // A policy with demoClockOffsetDays lets judges watch a 14-day ladder in
    // minutes without waiting; production policies keep it at 0.
    demoClockOffsetDays: Number(input.demoClockOffsetDays || 0),
    stage: 'active',
    lastHeartbeatAt: now,
    lastStageAt: now,
    createdAt: now,
    executedAt: null,
    transfers: [],
  };
}

// Effective "now" for a policy, including the demo clock offset.
export function effectiveNow(policy, now = Date.now()) {
  return now + (policy.demoClockOffsetDays || 0) * DAY_MS;
}

export function silentDays(policy, now = Date.now()) {
  return Math.max(0, (effectiveNow(policy, now) - policy.lastHeartbeatAt) / DAY_MS);
}

// Escalation ladder thresholds, as fractions of the inactivity window.
// 50% -> remind owner, 75% -> warn successor+guardians,
// 100% -> grace period (final veto window), 100%+grace -> execute transfer.
export function stageFor(policy, now = Date.now()) {
  if (policy.stage === 'executed') return 'executed';
  const silent = silentDays(policy, now);
  const limit = policy.inactivityDays;
  if (silent >= limit + policy.graceDays) return 'executed';
  if (silent >= limit) return 'grace';
  if (silent >= limit * 0.75) return 'warned';
  if (silent >= limit * 0.5) return 'reminded';
  return 'active';
}

const STAGE_ORDER = { active: 0, reminded: 1, warned: 2, grace: 3, executed: 4, vetoed: 0 };

// Decide what a sweep should do for one policy. Returns a list of actions:
// {type:'remind'|'warn'|'grace-notice'|'transfer', policyId, ...}
// Idempotent: only fires when the stage actually advances.
export function evaluatePolicy(policy, now = Date.now()) {
  const target = stageFor(policy, now);
  const current = policy.stage === 'vetoed' ? 'active' : policy.stage;
  if (STAGE_ORDER[target] <= STAGE_ORDER[current]) {
    return { policy, actions: [], stageChanged: false };
  }
  const actions = [];
  const silent = Math.floor(silentDays(policy, now));
  if (STAGE_ORDER[target] >= 1 && STAGE_ORDER[current] < 1) {
    actions.push({ type: 'remind', policyId: policy.id, silentDays: silent });
  }
  if (STAGE_ORDER[target] >= 2 && STAGE_ORDER[current] < 2) {
    actions.push({ type: 'warn', policyId: policy.id, silentDays: silent });
  }
  if (STAGE_ORDER[target] >= 3 && STAGE_ORDER[current] < 3) {
    actions.push({ type: 'grace-notice', policyId: policy.id, silentDays: silent, graceDays: policy.graceDays });
  }
  if (target === 'executed') {
    actions.push({ type: 'transfer', policyId: policy.id, silentDays: silent });
  }
  const updated = { ...policy, stage: target, lastStageAt: now };
  if (target === 'executed') updated.executedAt = now;
  return { policy: updated, actions, stageChanged: true };
}

// Proof-of-life: owner check-in (button, issue activity, page edit).
export function heartbeat(policy, now = Date.now(), source = 'check-in') {
  if (policy.stage === 'executed') return { policy, reset: false };
  const wasEscalated = policy.stage !== 'active';
  return {
    policy: { ...policy, stage: 'active', lastHeartbeatAt: effectiveNow(policy, now), lastStageAt: now },
    reset: wasEscalated,
    source,
  };
}

// Guardian veto during grace (or any escalation): "I spoke to them, they're
// fine." Resets the clock and records who vetoed. Only guardians/successor.
export function veto(policy, actorAccountId, now = Date.now()) {
  const allowed = [policy.successorAccountId, ...(policy.guardianAccountIds || [])];
  if (!allowed.includes(actorAccountId)) {
    throw new Error('only the successor or a guardian can veto');
  }
  if (policy.stage === 'executed') throw new Error('already executed');
  return {
    ...policy,
    stage: 'active',
    lastHeartbeatAt: effectiveNow(policy, now),
    lastStageAt: now,
  };
}

// Tamper-evident audit chain: each entry hashes the previous entry's hash.
export function hashString(str) {
  // FNV-1a 64-bit-ish (two 32-bit lanes) — deterministic, dependency-free.
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().filter((k) => value[k] !== undefined)
      .map((k) => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function appendAudit(chain, entry, now = Date.now()) {
  const prevHash = chain.length ? chain[chain.length - 1].hash : 'genesis';
  const record = { ...entry, at: now, prevHash };
  record.hash = hashString(prevHash + canonical({ ...record, hash: undefined }));
  return [...chain, record];
}

export function verifyAuditChain(chain) {
  let prevHash = 'genesis';
  for (const record of chain) {
    if (record.prevHash !== prevHash) return false;
    const expected = hashString(prevHash + canonical({ ...record, hash: undefined }));
    const legacy = hashString(prevHash + JSON.stringify({ ...record, hash: undefined }));
    if (expected !== record.hash && legacy !== record.hash) return false;
    prevHash = record.hash;
  }
  return true;
}
