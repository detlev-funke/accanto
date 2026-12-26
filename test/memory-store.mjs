// Store im Arbeitsspeicher; klont wie IndexedDB, damit Tests echtes Speichern prüfen.
import { TABLES } from '../src/platform/store.js';
export class MemoryStore {
  tables = Object.fromEntries(Object.keys(TABLES).map(t => [t, new Map()]));
  async get(t, k) { return structuredClone(this.tables[t].get(k)); }
  async getAll(t) { return [...this.tables[t].values()].map(v => structuredClone(v)); }
  async put(t, v) { this.tables[t].set(v[TABLES[t]], structuredClone(v)); }
  async part(t, after, n) { return [...this.tables[t].values()].sort((a, b) => a.id < b.id ? -1 : 1).filter(x => after === undefined || x.id > after).slice(0, n).map(v => structuredClone(v)); }
  async fill(t, rows) { for (const r of rows) await this.put(t, r); }
  async delete(t, k) { this.tables[t].delete(k); }
  #along(way) { return [...this.tables.messages.values()].filter(m => m.way === way).sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1)); }
  async ways() { return [...new Set([...this.tables.messages.values()].map(m => m.way))]; }
  async ids(way) { return this.#along(way).map(m => m.id); }
  async along(way, first) { const from = first ? this.tables.messages.get(first).ts : -Infinity; return this.#along(way).filter(m => m.ts >= from).map(m => structuredClone(m)); }
  async marked(mark) { return [...this.tables.messages.values()].filter(m => m.marks.includes(mark)).map(m => structuredClone(m)); }
  async clear() { for (const t of Object.values(this.tables)) t.clear(); }
}
