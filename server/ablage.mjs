// Store of the bridge: tables in memory, every change appended to one file, tidied up at the start. Only the bridge itself can read it. What people write is not kept: only tasks.
import { appendFile, chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { marksOf, wayOf } from '../src/core/rows.js';
import { TABLES } from '../src/platform/store.js';

// Keys are bytes, JSON knows none
const shut = (k, v) => v instanceof Uint8Array ? { $bytes: Buffer.from(v).toString('base64') } : v, open = (k, v) => typeof v?.$bytes === 'string' ? new Uint8Array(Buffer.from(v.$bytes, 'base64')) : v;
export class FileStore {
  static async open(file) {
    const store = new FileStore(); store.file = file; await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    for (const line of (await readFile(file, 'utf8').catch(e => { if (e.code === 'ENOENT') return ''; throw e; })).split('\n')) {
      if (!line) continue; let x; try { x = JSON.parse(line, open); } catch { continue; } // the power went out in the middle of a line
      const [table, key, value] = x; if (!TABLES[table]) continue;
      if (value === undefined) store.tables[table].delete(key); else store.tables[table].set(key, value);
    }
    const all = Object.entries(store.tables).flatMap(([t, rows]) => [...rows].map(([k, v]) => `${JSON.stringify([t, k, v], shut)}\n`));
    await writeFile(`${file}.new`, all.join(''), { mode: 0o600 }); await rename(`${file}.new`, file); await chmod(file, 0o600);
    return store;
  }
  tables = Object.fromEntries(Object.keys(TABLES).map(t => [t, new Map()])); #turn = Promise.resolve();
  #write(row) { const next = this.#turn.then(() => appendFile(this.file, `${JSON.stringify(row, shut)}\n`)); this.#turn = next.catch(() => {}); return next; }
  settled() { return this.#turn; }
  async get(t, k) { return structuredClone(this.tables[t].get(k)); }
  async getAll(t) { return [...this.tables[t].values()].map(v => structuredClone(v)); }
  async put(t, v) {
    const key = v[TABLES[t]], row = structuredClone(v); this.tables[t].set(key, row);
    if ((t === 'messages' || t === 'recent') && !v.task) return; // what is said in the chats never reaches the disk
    if (t === 'ops' && v.kind !== 1049) return;
    await this.#write([t, key, row]);
  }
  async fill(t, rows) { for (const r of rows) await this.put(t, r); }
  async delete(t, k) { if (this.tables[t].delete(k)) await this.#write([t, k]); }
  async part(t, after, n) { return [...this.tables[t].values()].sort((a, b) => a.id < b.id ? -1 : 1).filter(x => after === undefined || x.id > after).slice(0, n).map(v => structuredClone(v)); }
  #along(way) { return [...this.tables.messages.values()].filter(m => (m.way ?? wayOf(m)) === way).sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1)); }
  async ways() { return [...new Set([...this.tables.messages.values()].map(m => m.way ?? wayOf(m)))]; }
  async ids(way) { return this.#along(way).map(m => m.id); }
  async along(way, first) { const from = first ? this.tables.messages.get(first)?.ts ?? -Infinity : -Infinity; return this.#along(way).filter(m => m.ts >= from).map(m => structuredClone(m)); }
  async marked(mark) { return [...this.tables.messages.values()].filter(m => (m.marks ?? marksOf(m)).includes(mark)).map(m => structuredClone(m)); }
  async clear() { for (const t of Object.values(this.tables)) t.clear(); this.#turn = this.#turn.then(() => writeFile(this.file, '', { mode: 0o600 })); await this.#turn; }
}
