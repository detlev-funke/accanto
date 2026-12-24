// Lokaler Speicher (IndexedDB). Gleiche Schnittstelle wie MemoryStore, damit native Apps ihn austauschen können.
export const TABLES = { kv: 'k', messages: 'id', ops: 'id', convs: 'id', contacts: 'pubkey', profiles: 'pubkey', outbox: 'id', seen: 'id' };

const result = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

export class IdbStore {
  static async open(name = 'accanto') {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => { for (const [table, keyPath] of Object.entries(TABLES)) req.result.createObjectStore(table, { keyPath }); };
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
  async clear() { for (const table of Object.keys(TABLES)) await result(this.#table(table, 'readwrite').clear()); }
}
