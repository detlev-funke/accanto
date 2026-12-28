// Lokaler Speicher (IndexedDB). Gleiche Schnittstelle wie MemoryStore, damit native Apps ihn austauschen können.
import { marksOf, wayOf } from '../core/rows.js';

export const TABLES = { kv: 'k', messages: 'id', ops: 'id', contacts: 'id', groups: 'id', invites: 'id', self: 'id', favorites: 'id', likes: 'id', todos: 'id', diary: 'id', health: 'id', pics: 'id', outbox: 'id', held: 'id', seen: 'id', near: 'id', blobs: 'id', planned: 'id' };

const result = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

export class IdbStore {
  static async open(name = 'accanto') {
    const req = indexedDB.open(name, 9);
    // Fassung 1 war der Probebetrieb mit öffentlichem Konto; ihre Daten passen nicht mehr.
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
  #table(table, mode) { return this.db.transaction(table, mode).objectStore(table); }
  get(table, key) { return result(this.#table(table, 'readonly').get(key)); }
  getAll(table) { return result(this.#table(table, 'readonly').getAll()); }
  put(table, value) { return result(this.#table(table, 'readwrite').put(value)); }
  delete(table, key) { return result(this.#table(table, 'readwrite').delete(key)); }
  /** Die nächsten Zeilen nach dieser Kennung, höchstens n */
  part(table, after, n) { return result(this.#table(table, 'readonly').getAll(after === undefined ? undefined : IDBKeyRange.lowerBound(after, true), n)); }
  /** Viele Zeilen auf einmal */
  fill(table, rows) { return new Promise((resolve, reject) => { const tx = this.db.transaction(table, 'readwrite'), t = tx.objectStore(table); tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error); for (const row of rows) t.put(row); }); }
  /** Alles bisher Geschriebene liegt sicher auf der Platte. */
  settled() { return new Promise((resolve, reject) => { const tx = this.db.transaction(Object.keys(TABLES), 'readwrite'); tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error); }); }
  // --- Nur Nachrichten: Jede Zeile nennt ihren Weg (way: Gespräch und Geheimnisse) und trägt vielleicht Marken (marks) ---
  /** Alle vorkommenden Wege */
  ways() {
    return new Promise((resolve, reject) => {
      const found = [], req = this.#table('messages', 'readonly').index('way').openKeyCursor();
      req.onerror = () => reject(req.error);
      req.onsuccess = () => { const c = req.result; if (!c) return resolve(found); found.push(c.key[0]); c.continue([c.key[0], []]); };
    });
  }
  /** Kennungen auf diesem Weg, älteste zuerst */
  ids(way) { return result(this.#table('messages', 'readonly').index('way').getAllKeys(IDBKeyRange.bound([way], [way, []]))); }
  /** Nachrichten auf diesem Weg, ab der mit der Kennung first */
  async along(way, first) {
    const from = first && await this.get('messages', first);
    return result(this.#table('messages', 'readonly').index('way').getAll(IDBKeyRange.bound(from ? [way, from.ts] : [way], [way, []])));
  }
  marked(mark) { return result(this.#table('messages', 'readonly').index('marks').getAll(mark)); }
  /** Alles auf einmal: Geht die App dabei aus, ist entweder noch alles da oder nichts mehr. */
  clear() { return new Promise((resolve, reject) => { const tx = this.db.transaction(Object.keys(TABLES), 'readwrite'); tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error); for (const table of Object.keys(TABLES)) tx.objectStore(table).clear(); }); }
}
