// Store im Arbeitsspeicher; klont wie IndexedDB, damit Tests echtes Speichern prüfen.
import { TABLES } from '../src/platform/store.js';
export class MemoryStore {
  tables = Object.fromEntries(Object.keys(TABLES).map(t => [t, new Map()]));
  async get(t, k) { return structuredClone(this.tables[t].get(k)); }
  async getAll(t) { return [...this.tables[t].values()].map(v => structuredClone(v)); }
  async put(t, v) { this.tables[t].set(v[TABLES[t]], structuredClone(v)); }
  async delete(t, k) { this.tables[t].delete(k); }
  async clear() { for (const t of Object.values(this.tables)) t.clear(); }
}
