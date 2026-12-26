// Lokaler Speicher (IndexedDB). Gleiche Schnittstelle wie MemoryStore, damit native Apps ihn austauschen können.
export const TABLES = { kv: 'k', messages: 'id', ops: 'id', contacts: 'id', groups: 'id', invites: 'id', self: 'id', favorites: 'id', likes: 'id', outbox: 'id', seen: 'id', near: 'id', blobs: 'id' };

const result = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

export class IdbStore {
  static async open(name = 'accanto') {
    const req = indexedDB.open(name, 4);
    // Fassung 1 war der Probebetrieb mit öffentlichem Konto; ihre Daten passen nicht mehr.
    req.onupgradeneeded = ({ oldVersion }) => {
      const db = req.result;
      if (oldVersion < 2) for (const old of [...db.objectStoreNames]) db.deleteObjectStore(old);
      for (const [table, keyPath] of Object.entries(TABLES)) if (!db.objectStoreNames.contains(table)) db.createObjectStore(table, { keyPath });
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
  /** Alles bisher Geschriebene liegt sicher auf der Platte. */
  settled() { return new Promise((resolve, reject) => { const tx = this.db.transaction(Object.keys(TABLES), 'readwrite'); tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error); }); }
  async clear() { for (const table of Object.keys(TABLES)) await result(this.#table(table, 'readwrite').clear()); }
}
