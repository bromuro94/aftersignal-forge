// Persistence over Forge KVS (@forge/kvs, scope storage:app).
// Keys: policy:<id>, audit:chain (capped), index:policies
import { kvs, WhereConditions } from '@forge/kvs';

const AUDIT_CAP = 500;

export const kvsStore = {
  async listPolicies() {
    const { results } = await kvs.query()
      .where('key', WhereConditions.beginsWith('policy:'))
      .limit(100)
      .getMany();
    return results.map((r) => r.value);
  },
  async getPolicy(id) {
    return (await kvs.get(`policy:${id}`)) || null;
  },
  async savePolicy(policy) {
    await kvs.set(`policy:${policy.id}`, policy);
    return policy;
  },
  async deletePolicy(id) {
    await kvs.delete(`policy:${id}`);
  },
  async getAudit() {
    return (await kvs.get('audit:chain')) || [];
  },
  async saveAudit(chain) {
    await kvs.set('audit:chain', chain.slice(-AUDIT_CAP));
  },
};

