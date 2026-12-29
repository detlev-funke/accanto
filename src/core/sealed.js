// Verschlossene Schlüssel auf dem Handy: Der geheime Kontoschlüssel liegt nur umhüllt in der Datenbank, öffnen kann ihn allein der Schlüsselbund des Geräts (safe, siehe platform/native.js).
// Was Kontakte und Gruppen an Schlüsseln tragen, ist mit einem Schlüssel verschlossen, der aus dem Kontoschlüssel folgt: Wer ihn von Hand eingibt, hat damit alles wieder.
// Nach außen ist das ein gewöhnlicher Store; messenger.js und backup.js merken davon nichts. Nachrichten bleiben im Klartext, siehe docs/ARCHITEKTUR.md.
import { bytesToHex, concatBytes, fromBase64, hexToBytes, isHex64, randomBytes, toBase64, utf8ToBytes } from './bytes.js';
import { deriveKey, getPublicKey } from './nostr.js';
import { xchacha20poly1305 } from '../../vendor/noble/ciphers/chacha.js';

const ACCOUNT = 'account', NONCE = 24, PATIENCE = 6000;
const SECRET = { contacts: ['keys', '_funk', '_once'], groups: ['key'], self: ['turn'] };
const toJson = (_, x) => x instanceof Uint8Array ? { $bytes: bytesToHex(x) } : x, fromJson = (_, x) => typeof x?.$bytes === 'string' ? hexToBytes(x.$bytes) : x;
const timed = (promise, ms) => { let timer; return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error('stumm')), ms); })]).finally(() => clearTimeout(timer)); };

/** Das Konto ist da, aber gerade (gone: vermutlich für immer) nicht zu öffnen. Dann darf niemand ein neues anlegen oder etwas löschen. */
export class Locked extends Error { constructor(cause) { super('verschlossen', { cause }); this.gone = cause?.code === 'gone'; } }

export class SealedStore {
  #key = null; #account = null;
  /** safe: { seal(text), open(sealed), forget() }; open wirft mit code „gone“, wenn es den Schlüssel nicht mehr gibt */
  constructor(inner, safe, { pauses = [300, 1200], patience = PATIENCE } = {}) { Object.assign(this, { inner, safe, pauses, patience }); }

  /** Vor allem anderen: öffnet das Konto oder wirft Locked. Ändert nichts, außer dass ein Schlüssel im Klartext verschlossen wird. */
  async unlock() {
    const v = (await this.inner.get('kv', ACCOUNT))?.v;
    if (!v) return;
    if (v.sk) { this.use(v); return this.#lock(v, true); } // aus einer älteren Fassung, oder die App ging mitten im Umzug aus
    const sk = await this.#open(v);
    this.use({ sk, since: v.since });
  }
  async #open({ sealed, pub }) {
    for (const pause of [...this.pauses, null]) {
      try {
        const text = await timed(this.safe.open(sealed), this.patience);
        if (!isHex64(text) || getPublicKey(hexToBytes(text)) !== pub) throw Object.assign(new Error('vertauscht'), { code: 'gone' });
        return hexToBytes(text);
      } catch (e) {
        if (pause === null || e.code === 'gone') throw new Locked(e);
        await new Promise(r => setTimeout(r, pause));
      }
    }
  }
  /** Der Schlüssel, von Hand eingegeben oder aus einer Sicherung: Kontakte und Verlauf sind noch da und gelten weiter. */
  async rescue(sk) {
    const v = (await this.inner.get('kv', ACCOUNT)).v;
    if (getPublicKey(sk) !== v.pub) throw new Error('This is a different key from the one used here before.');
    await timed(this.safe.forget(), this.patience).catch(() => {}); // der alte taugt nicht mehr
    this.use({ sk, since: v.since });
    await this.#lock(this.#account, false);
  }
  /** Ab jetzt gehören alle Zeilen zu diesem Konto. */
  use({ sk, since }) { this.#account = { sk, since }; this.#key = deriveKey(sk, 'accanto/geraet'); }

  /** Erst umhüllt schreiben, zurücklesen und öffnen, dann den Klartext weg. Kann das Gerät das nicht, bleibt es beim Klartext: lieber so als ohne Konto. */
  async #lock({ sk, since }, plain) {
    const text = bytesToHex(sk), write = async v => { await this.inner.put('kv', { k: ACCOUNT, v }); await this.settled(); };
    try {
      const done = { since, pub: getPublicKey(sk), sealed: await timed(this.safe.seal(text), this.patience) };
      await write(plain ? { ...done, sk } : done);
      if (await timed(this.safe.open((await this.inner.get('kv', ACCOUNT)).v.sealed), this.patience) !== text) throw new Error('vertauscht');
      if (plain) await write(done);
      this.safe.failed = false;
    } catch (e) {
      console.warn('Schlüsselbund', e.message);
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
    } catch { console.warn('Zeile ohne Schlüssel', table); return rest; } // gehört nicht zu diesem Konto oder ist beschädigt, das wird nie mehr lesbar
  }

  async get(table, key) {
    if (table === 'kv' && key === ACCOUNT) return this.#account ? { k: ACCOUNT, v: { ...this.#account } } : undefined;
    return this.#show(table, await this.inner.get(table, key));
  }
  async getAll(table) {
    const all = await this.inner.getAll(table);
    if (!SECRET[table]) return all;
    const open = all.filter(r => SECRET[table].some(f => r[f] !== undefined));
    if (this.#key && open.length) await this.inner.fill(table, open.map(r => this.#hide(table, r))); // noch von einer älteren Fassung
    return all.map(r => this.#show(table, r));
  }
  async part(table, after, n) { return (await this.inner.part(table, after, n)).map(r => this.#show(table, r)); }
  async put(table, value) {
    if (table === 'kv' && value.k === ACCOUNT) { this.use(value.v); return this.#lock(value.v, false); }
    return this.inner.put(table, this.#hide(table, value));
  }
  fill(table, rows) { return this.inner.fill(table, rows.map(r => this.#hide(table, r))); }
  delete(table, key) { return this.inner.delete(table, key); }
  /** Mit dem Konto geht auch sein Schlüssel im Schlüsselbund: Reste auf der Platte sind dann nicht mehr zu öffnen. */
  async clear() { await this.inner.clear(); this.#key = this.#account = null; await timed(this.safe.forget(), this.patience).catch(() => {}); }
  settled() { return this.inner.settled?.(); }
  ways() { return this.inner.ways(); }
  ids(way) { return this.inner.ids(way); }
  along(way, first) { return this.inner.along(way, first); }
  marked(mark) { return this.inner.marked(mark); }
}
