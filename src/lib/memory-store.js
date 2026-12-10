// In-memory store with the same interface — used by unit tests.
export function memoryStore(seedPolicies = [], seedAudit = []) {
  const policies = new Map(seedPolicies.map((p) => [p.id, structuredClone(p)]));
  let audit = structuredClone(seedAudit);
  return {
    async listPolicies() { return [...policies.values()].map((p) => structuredClone(p)); },
    async getPolicy(id) { const p = policies.get(id); return p ? structuredClone(p) : null; },
    async savePolicy(p) { policies.set(p.id, structuredClone(p)); return p; },
    async deletePolicy(id) { policies.delete(id); },
    async getAudit() { return structuredClone(audit); },
    async saveAudit(chain) { audit = structuredClone(chain); },
  };
}
