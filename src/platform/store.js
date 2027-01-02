// Local storage (IndexedDB). Same interface as MemoryStore, so that native apps can replace it.
import { marksOf, wayOf } from '../core/rows.js';

export const TABLES = { kv: 'k', messages: 'id', ops: 'id', contacts: 'id', groups: 'id', invites: 'id', self: 'id', favorites: 'id', likes: 'id', todos: 'id', diary: 'id', health: 'id', pics: 'id', outbox: 'id', held: 'id', seen: 'id', near: 'id', blobs: 'id', planned: 'id', carry: 'id' };

const result = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

export class IdbStore {
  static async open(name = 'accanto') {
    const req = indexedDB.open(name, 10);
    // Version 1 was the trial run with a public account; its data no longer fits.
    req.onupgradeneeded = ({ oldVersion }) => {
      const db = req.result;
      if (oldVersion < 2) for (const old of [...db.objectStoreNames]) db.deleteObjectStore(old);
      for (const [table, keyPath] of Object.entries(TABLES)) if (!db.objectStoreNames.contains(table)) db.createObjectStore(table, { keyPath });
      if (oldVersion < 5) {
        const messages = req.transaction.objectStore('messages');
        messages.createIndex('way', ['way', 'ts']); messages.createIndex('marks', 'marks', { multiEntry: true });
        messages.getAll().onsuccess = ({ target }) => { for (const m of target.result) messages.put({ ...m, way: wayOf(m), marks: marksOf(m, m.unread || !!m.game || !!m.until) }); };
      }
    };
    const store = new IdbStore();
    store.db = await result(req);
    store.db.onversionchange = () => store.db.close();
    return store;
  }
  close() { this.db.close(); }
  #table(table, mode) { return this.db.transaction(table, mode).objectStore(table); }
  get(table, key) { return result(this.#table(table, 'readonly').get(key)); }
  getAll(table) { return result(this.#table(table, 'readonly').getAll()); }
  put(table, value) { return result(this.#table(table, 'readwrite').put(value)); }
  delete(table, key) { return result(this.#table(table, 'readwrite').delete(key)); }
  /** The next rows after this ID, at most n */
  part(table, after, n) { return result(this.#table(table, 'readonly').getAll(after === undefined ? undefined : IDBKeyRange.lowerBound(after, true), n)); }
  /** Many rows at once */
  fill(table, rows) { return new Promise((resolve, reject) => { const tx = this.db.transaction(table, 'readwrite'), t = tx.objectStore(table); tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error); for (const row of rows) t.put(row); }); }
  /** Everything written so far is safely on disk. */
  settled() { return new Promise((resolve, reject) => { const tx = this.db.transaction(Object.keys(TABLES), 'readwrite'); tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error); }); }
  // --- Messages only: every row names its way (way: conversation and secrets) and may carry marks (marks) ---
  /** All ways that occur */
  ways() {
    return new Promise((resolve, reject) => {
      const found = [], req = this.#table('messages', 'readonly').index('way').openKeyCursor();
      req.onerror = () => reject(req.error);
      req.onsuccess = () => { const c = req.result; if (!c) return resolve(found); found.push(c.key[0]); c.continue([c.key[0], []]); };
    });
  }
  /** IDs on this way, oldest first */
  ids(way) { return result(this.#table('messages', 'readonly').index('way').getAllKeys(IDBKeyRange.bound([way], [way, []]))); }
  /** Messages on this way, starting with the one with the ID first */
  async along(way, first) {
    const from = first && await this.get('messages', first);
    return result(this.#table('messages', 'readonly').index('way').getAll(IDBKeyRange.bound(from ? [way, from.ts] : [way], [way, []])));
  }
  marked(mark) { return result(this.#table('messages', 'readonly').index('marks').getAll(mark)); }
  // For what was taken over from elsewhere (core/past.js), where nobody wants to read everything:
  /** How many, the first and the last */
  async ends(way) {
    const all = IDBKeyRange.bound([way], [way, []]), index = this.#table('messages', 'readonly').index('way'), one = dir => result(index.openCursor(all, dir)).then(c => c?.value ?? null);
    const [n, first, last] = await Promise.all([result(index.count(all)), one('next'), one('prev')]); return { n, first, last };
  }
  /** n messages after or before this time, always oldest first */
  slice(way, { after, before, n }) {
    const index = this.#table('messages', 'readonly').index('way');
    if (before === undefined) return result(index.getAll(IDBKeyRange.bound(after === undefined ? [way] : [way, after, []], [way, []]), n));
    return new Promise((resolve, reject) => {
      const found = [], req = index.openCursor(IDBKeyRange.bound([way], [way, before], false, true), 'prev');
      req.onerror = () => reject(req.error); req.onsuccess = () => { const c = req.result; if (!c || found.length >= n) return resolve(found.reverse()); found.push(c.value); c.continue(); };
    });
  }
  /** How many lie between each two of these times? */
  tally(way, times) { const index = this.#table('messages', 'readonly').index('way'); return Promise.all(times.slice(1).map((to, i) => result(index.count(IDBKeyRange.bound([way, times[i]], [way, to], false, true))))); }
  /** Only those not there yet. → how many that were */
  add(table, rows) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(table, 'readwrite'), t = tx.objectStore(table); let n = 0; tx.oncomplete = () => resolve(n); tx.onerror = tx.onabort = () => reject(tx.error);
      for (const row of rows) { const there = t.getKey(row[TABLES[table]]); there.onsuccess = () => { if (there.result === undefined) { t.put(row); n++; } }; }
    });
  }
  /** Everything on these ways */
  drop(ways) {
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('messages', 'readwrite'), t = tx.objectStore('messages'); tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error);
      for (const way of ways) t.index('way').getAllKeys(IDBKeyRange.bound([way], [way, []])).onsuccess = ({ target }) => { for (const id of target.result) t.delete(id); };
    });
  }
  /** Everything at once: if the app is closed meanwhile, either everything is still there or nothing is. */
  clear() { return new Promise((resolve, reject) => { const tx = this.db.transaction(Object.keys(TABLES), 'readwrite'); tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error); for (const table of Object.keys(TABLES)) tx.objectStore(table).clear(); }); }
}
