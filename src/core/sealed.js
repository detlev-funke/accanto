// Sealed keys on the phone: the secret account key is only stored wrapped in the database, and only the device's keychain can open it (safe, see platform/native.js).
// The keys that contacts and groups carry are sealed with a key derived from the account key: whoever enters that by hand has everything back.
// From outside this is an ordinary store; messenger.js and backup.js notice nothing. Messages stay in plain text, see docs/ARCHITEKTUR.md.
import { bytesToHex, concatBytes, fromBase64, hexToBytes, isHex64, randomBytes, toBase64, utf8ToBytes } from './bytes.js';
import { deriveKey, getPublicKey } from './nostr.js';
import { xchacha20poly1305 } from '../../vendor/noble/ciphers/chacha.js';

const ACCOUNT = 'account', NONCE = 24, PATIENCE = 6000;
const SECRET = { contacts: ['keys', 'parts', '_funk', '_once'], groups: ['key', '_steps', '_past'], outbox: ['own'], self: ['turn', 'rescue'] };
const toJson = (_, x) => x instanceof Uint8Array ? { $bytes: bytesToHex(x) } : x, fromJson = (_, x) => typeof x?.$bytes === 'string' ? hexToBytes(x.$bytes) : x;
const timed = (promise, ms) => { let timer; return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error('silent')), ms); })]).finally(() => clearTimeout(timer)); };

/** The account is there but cannot be opened right now (gone: probably for good). Then nobody may create a new one or delete anything. */
export class Locked extends Error { constructor(cause) { super('verschlossen', { cause }); this.gone = cause?.code === 'gone'; } }

export class SealedStore {
  #key = null; #account = null;
  /** safe: { seal(text), open(sealed), forget() }; open throws with code “gone” if the key no longer exists */
  constructor(inner, safe, { pauses = [300, 1200], patience = PATIENCE } = {}) { Object.assign(this, { inner, safe, pauses, patience }); }

  /** Before anything else: opens the account or throws Locked. Changes nothing, except that a plain-text key gets sealed. */
  async unlock() {
    const v = (await this.inner.get('kv', ACCOUNT))?.v;
    if (!v) return;
    if (v.sk) { this.use(v); return this.#lock(v, true); } // from an older version, or the app went off in the middle of the move
    const sk = await this.#open(v);
    this.use({ sk, since: v.since });
  }
  async #open({ sealed, pub }) {
    for (const pause of [...this.pauses, null]) {
      try {
        const text = await timed(this.safe.open(sealed), this.patience);
        if (!isHex64(text) || getPublicKey(hexToBytes(text)) !== pub) throw Object.assign(new Error('swapped'), { code: 'gone' });
        return hexToBytes(text);
      } catch (e) {
        if (pause === null || e.code === 'gone') throw new Locked(e);
        await new Promise(r => setTimeout(r, pause));
      }
    }
  }
  /** The key, entered by hand or from a backup: contacts and history are still there and remain valid. */
  async rescue(sk) {
    const v = (await this.inner.get('kv', ACCOUNT)).v;
    if (getPublicKey(sk) !== v.pub) throw new Error('This is a different key from the one used here before.');
    await timed(this.safe.forget(), this.patience).catch(() => {}); // the old one is no good any more
    this.use({ sk, since: v.since });
    await this.#lock(this.#account, false);
  }
  /** From now on all rows belong to this account. */
  use({ sk, since }) { this.#account = { sk, since }; this.#key = deriveKey(sk, 'accanto/geraet'); }

  /** First write it wrapped, read it back and open it, then remove the plain text. If the device cannot do that, it stays plain text: better that than no account. */
  async #lock({ sk, since }, plain) {
    const text = bytesToHex(sk), write = async v => { await this.inner.put('kv', { k: ACCOUNT, v }); await this.settled(); };
    try {
      const done = { since, pub: getPublicKey(sk), sealed: await timed(this.safe.seal(text), this.patience) };
      await write(plain ? { ...done, sk } : done);
      if (await timed(this.safe.open((await this.inner.get('kv', ACCOUNT)).v.sealed), this.patience) !== text) throw new Error('swapped');
      if (plain) await write(done);
      this.safe.failed = false;
    } catch (e) {
      console.warn('Keychain', e.message);
      this.safe.failed = true;
      await write({ sk, since });
    }
  }

  #hide(table, row) {
    const fields = this.#key && SECRET[table]?.filter(f => row[f] !== undefined);
    if (!fields?.length) return row;
    const out = { ...row }, secret = {}, nonce = randomBytes(NONCE);
    for (const f of fields) { secret[f] = row[f]; delete out[f]; }
    out._zu = toBase64(concatBytes(nonce, xchacha20poly1305(this.#key, nonce, utf8ToBytes(`${table}:${row.id}`)).encrypt(utf8ToBytes(JSON.stringify(secret, toJson)))));
    return out;
  }
  #show(table, row) {
    if (!row?._zu) return row;
    const { _zu, ...rest } = row, bytes = fromBase64(_zu);
    if (!this.#key) return rest;
    try {
      const text = new TextDecoder().decode(xchacha20poly1305(this.#key, bytes.subarray(0, NONCE), utf8ToBytes(`${table}:${row.id}`)).decrypt(bytes.subarray(NONCE)));
      return { ...rest, ...JSON.parse(text, fromJson) };
    } catch { console.warn('Row without a key', table); return rest; } // does not belong to this account or is damaged, it will never be readable again
  }

  async get(table, key) {
    if (table === 'kv' && key === ACCOUNT) return this.#account ? { k: ACCOUNT, v: { ...this.#account } } : undefined;
    return this.#show(table, await this.inner.get(table, key));
  }
  async getAll(table) {
    const all = await this.inner.getAll(table);
    if (!SECRET[table]) return all;
    const open = all.filter(r => SECRET[table].some(f => r[f] !== undefined));
    if (this.#key && open.length) await this.inner.fill(table, open.map(r => this.#hide(table, r))); // still from an older version
    return all.map(r => this.#show(table, r));
  }
  async part(table, after, n) { return (await this.inner.part(table, after, n)).map(r => this.#show(table, r)); }
  async put(table, value) {
    if (table === 'kv' && value.k === ACCOUNT) { this.use(value.v); return this.#lock(value.v, false); }
    return this.inner.put(table, this.#hide(table, value));
  }
  fill(table, rows) { return this.inner.fill(table, rows.map(r => this.#hide(table, r))); }
  delete(table, key) { return this.inner.delete(table, key); }
  /** Along with the account goes its key in the keychain: remnants on the disk can then no longer be opened. */
  async clear() { await this.inner.clear(); this.#key = this.#account = null; await timed(this.safe.forget(), this.patience).catch(() => {}); }
  settled() { return this.inner.settled?.(); }
  ways() { return this.inner.ways(); }
  ids(way) { return this.inner.ids(way); }
  along(way, first) { return this.inner.along(way, first); }
  marked(mark) { return this.inner.marked(mark); }
  ends(way) { return this.inner.ends(way); }
  slice(way, range) { return this.inner.slice(way, range); }
  tally(way, times) { return this.inner.tally(way, times); }
  add(table, rows) { return this.inner.add(table, rows.map(r => this.#hide(table, r))); }
  drop(ways) { return this.inner.drop(ways); }
}
