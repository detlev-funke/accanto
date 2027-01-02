// Carrying for others: without internet, sealed envelopes travel on with the phones that happen to be there, from A over B to C. Knows nothing of Bluetooth, contacts or what is inside.
//
// What travels is an ordinary envelope (channel.js), only under an address that changes every two days and differs per sender. Whoever carries it sees its size, when it expires and
// that it belongs with others of the same two days, but not for whom it is. So everyone asks for everything they do not have yet: asking only for one’s own would give it away.
import { hmac } from '../../vendor/noble/hashes/hmac.js';
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { bytesToHex, concatBytes, hexToBytes, isHex64, utf8ToBytes } from './bytes.js';
import { WRAP } from './channel.js';
import { deriveKey, verifyEvent } from './nostr.js';

const DAY = 86400, SKEW = 3 * 3600, PREFIX = 8, FRESH = 120, GATHER = 300, STUBS = 3000, TWICE = 2, LINE = 5;
export const SPAN = 2 * DAY; // how long an address is used; an envelope expires at the end of the following span
export const HOPS = 5, MAX_SIZE = 16_000, SHARE = 100, SHARE_BYTES = 400_000, TOTAL = 500, TOTAL_BYTES = 2_000_000; // kept per person and in all
export const INTAKE = 300, INTAKE_BYTES = 1_200_000, STRIKES = 10; // accepted from one person per day; after this many envelopes that are not what they claim to be, nothing more that day

const spanOf = now => Math.floor(now / SPAN), addresses = new Map();
/** Address for what from writes in the channel with the secret K during this span */
function address(K, from, span) {
  const id = `${bytesToHex(K)} ${from} ${span}`;
  if (!addresses.has(id)) addresses.set(id, bytesToHex(hmac(sha256, deriveKey(K, 'accanto/tragen'), utf8ToBytes(`${span}:${from}`))));
  return addresses.get(id);
}
/** { to, until } for something that sets off now */
export const label = (K, from, now) => ({ to: address(K, from, spanOf(now)), until: (spanOf(now) + 2) * SPAN });
/** Which spans still or already count, and the addresses in them. Clocks may differ by a few hours. */
export const spans = now => [...new Set([spanOf(now) - 1, spanOf(now), spanOf(now + SKEW)])];
export function listen(K, from, now) {
  if (addresses.size > 20_000) addresses.clear();
  return spans(now).map(span => address(K, from, span));
}

/** An envelope someone hands me: { to, until, size }, or null if it is not exactly what an envelope to be carried looks like. Does not check the signature yet. */
export function inspect(e, now) {
  if (!e || typeof e !== 'object' || e.kind !== WRAP || !isHex64(e.id) || !isHex64(e.pubkey) || typeof e.sig !== 'string' || !/^[0-9a-f]{128}$/.test(e.sig) || Object.keys(e).length !== 7
    || typeof e.content !== 'string' || e.content.length > MAX_SIZE || !/^[A-Za-z0-9+/]+={0,2}$/.test(e.content) || !Number.isSafeInteger(e.created_at) || e.created_at < 0 || e.created_at > now + SKEW) return null;
  const [p, end, ...more] = Array.isArray(e.tags) ? e.tags : [], until = Number(end?.[1]), size = JSON.stringify(e).length;
  if (more.length || p?.length !== 2 || p[0] !== 'p' || !isHex64(p[1]) || end?.length !== 2 || end[0] !== 'expiration' || !/^\d{1,12}$/.test(end[1]) || until % SPAN || until <= now || until > now + SKEW + 2 * SPAN || size > MAX_SIZE) return null;
  return { to: p[1], until, size };
}

const key = id => id.slice(0, PREFIX * 2), pack = ids => concatBytes(...ids.map(id => hexToBytes(key(id))));
const unpack = body => [...new Set(Array.from({ length: Math.min(TOTAL + SHARE, Math.floor(body.length / PREFIX)) }, (_, i) => bytesToHex(body.subarray(i * PREFIX, (i + 1) * PREFIX))))];

export class Carry {
  // Rows: { id, until, at } a note that it is dealt with; with e also { e, size, hops: how often it may still be passed on, from: who gave it to me }, with own instead of from: { own: id of my event, conv }; posted: is on a server
  #rows = new Map(); #keys = new Map(); #links = new Map(); #told = new Map(); #tally = { day: 0, by: {} }; #timer = false;
  /**
   * host: { store, now(), later(fn, ms), on(): do I carry for others, links(): [{ link, peer }], trusts(peer), send(link, head, body) → did it arrive, mine(address): 'pair' | 'group' | undefined, take(envelope): it is for me,
   * leaving(own): before one of mine goes out for the first time, given(own, peer), news(): something new to pass on }
   */
  constructor(host) { this.host = host; }
  async load() {
    for (const row of await this.host.store.getAll('carry')) this.#set(row);
    this.#tally = (await this.host.store.get('kv', 'carried'))?.v ?? this.#tally;
    await this.tidy();
  }
  #set(row) { this.#rows.set(row.id, row); this.#keys.set(key(row.id), row.id); }
  async #put(row) { this.#set(row); await this.host.store.put('carry', row); }
  async #delete(id) { this.#rows.delete(id); this.#keys.delete(key(id)); await this.host.store.delete('carry', id); }
  /** Keep only a note that this one is dealt with, so that nobody sends it again. */
  #settle(id, until) { return this.#put({ id, until, at: this.host.now() }); }
  async tidy() {
    const now = this.host.now(), notes = [];
    for (const row of [...this.#rows.values()]) if (row.until <= now) await this.#delete(row.id); else if (!row.e) notes.push(row);
    for (const row of notes.sort((a, b) => a.at - b.at).slice(0, Math.max(0, notes.length - STUBS))) await this.#delete(row.id);
  }
  /** What lies here for others: { n, bytes } */
  get weight() { const all = this.#foreign(); return { n: all.length, bytes: all.reduce((n, r) => n + r.size, 0) }; }
  #foreign(from) { return [...this.#rows.values()].filter(r => r.e && !r.own && (!from || r.from === from)); }

  // --- My own ---
  has(own) { return [...this.#rows.values()].some(r => r.own === own); }
  async add(own, conv, e, hops = HOPS - 1) {
    const x = inspect(e, this.host.now()); if (!x || [...this.#rows.values()].filter(r => r.own).length >= SHARE) return false;
    await this.#put({ id: e.id, until: x.until, at: this.host.now(), size: x.size, e, own, conv, hops }); this.#news(); return true;
  }
  /** No longer needed: it is on a server, arrived with everyone, or was taken back */
  async drop(own) { for (const r of [...this.#rows.values()]) if (r.own === own) await this.#settle(r.id, r.until); }
  /** Arrived some other way: nobody needs to bring it any more */
  async known(e) { const x = inspect(e, this.host.now()), row = this.#rows.get(e.id); if (x && !row?.e) await this.#settle(e.id, x.until); }
  /** Throw away what came from people I no longer trust, and mine that no longer waits; all: everything carried for others */
  async prune(waits, all) { for (const r of [...this.#rows.values()]) if (r.e && (r.own ? !waits(r.own) : all || !this.host.trusts(r.from))) await (r.own ? this.#settle(r.id, r.until) : this.#delete(r.id)); }

  // --- To the servers ---
  waiting() { const now = this.host.now(); return this.#foreign().filter(r => !r.posted && r.until > now); }
  async posted(id) { const r = this.#rows.get(id); if (r?.e) await this.#put({ ...r, posted: true }); }

  // --- Passing on ---
  #for(peer) { const now = this.host.now(); return this.host.on() && this.host.trusts(peer) ? [...this.#rows.values()].filter(r => r.e && r.until > now && r.hops > 0 && (r.own ? r.conv !== peer : r.from !== peer)) : []; }
  #link(link) { if (!this.#links.has(link)) this.#links.set(link, { offered: new Set(), asked: new Set(), sent: new Map(), lines: {} }); return this.#links.get(link); }
  closed(link) { this.#links.delete(link); }
  /** Is there something this contact has not been offered yet, mine or just in? Without peer: has something just come in that is worth looking around for? */
  wants(peer) {
    if (!this.host.on()) return false;
    const just = r => r.own ? !!peer : this.host.now() - r.at < FRESH, list = peer ? this.#for(peer) : this.#foreign().filter(r => r.hops > 0);
    return list.some(r => just(r) && !this.#told.get(peer)?.has(r.id));
  }
  #news() { if (this.#timer) return; this.#timer = true; this.host.later(() => { this.#timer = false; for (const l of this.host.links()) this.offer(l.link, l.peer); this.host.news(); }, GATHER); }
  /** Name what I have for passing on, each one only once per connection. */
  offer(link, peer) {
    const l = this.#link(link), list = this.#for(peer).filter(r => !l.offered.has(r.id)); if (!list.length) return;
    const told = this.#told.get(peer) ?? new Set(); this.#told.set(peer, told);
    for (const r of list) { l.offered.add(r.id); told.add(r.id); }
    if (told.size > STUBS) for (const id of told) if (!this.#rows.has(id)) told.delete(id);
    return this.host.send(link, { t: 'post' }, pack(list.map(r => r.id)));
  }
  /** One after the other per connection and kind, so that handing out never holds up what comes in */
  heard(link, peer, head, body) {
    if (!this.host.trusts(peer)) return;
    const l = this.#link(link), job = { post: () => this.#ask(link, l, peer, unpack(body)), her: () => this.#serve(link, l, peer, new Set(unpack(body))), trag: () => this.#take(l, peer, head) }[head.t];
    if (!job) return;
    const line = l.lines[head.t] ??= { busy: Promise.resolve(), n: 0 };
    if (line.n >= (head.t === 'trag' ? INTAKE : LINE)) return;
    line.n++; line.busy = line.busy.then(() => this.#links.get(link) === l ? job() : undefined).catch(e => console.warn('Carry', e.message)).finally(() => { line.n--; });
    return line.busy;
  }
  #count(peer) { const day = Math.floor(this.host.now() / DAY); if (this.#tally.day !== day) this.#tally = { day, by: {} }; return this.#tally.by[peer] ??= { n: 0, bytes: 0, bad: 0 }; }
  async #ask(link, l, peer, keys) {
    const c = this.#count(peer), want = keys.filter(k => !this.#keys.has(k) && !l.asked.has(k)).slice(0, Math.max(0, INTAKE - c.n));
    if (!want.length || c.bytes >= INTAKE_BYTES || c.bad >= STRIKES) return;
    for (const k of want) l.asked.add(k);
    await this.host.send(link, { t: 'her' }, pack(want));
  }
  async #serve(link, l, peer, want) {
    for (const r of this.#for(peer)) {
      const times = l.sent.get(r.id) ?? 0; if (!want.has(key(r.id)) || !l.offered.has(r.id) || times >= TWICE) continue;
      l.sent.set(r.id, times + 1);
      if (r.own) await this.host.leaving(r.own);
      if (!this.#rows.get(r.id)?.e) continue; // taken back in the meantime
      if (!await this.host.send(link, { t: 'trag', h: r.own ? r.hops : r.hops - 1, e: r.e })) return;
      if (r.own) await this.host.given(r.own, peer);
    }
  }
  async #take(l, peer, { h, e }) {
    const now = this.host.now(), c = this.#count(peer), x = inspect(e, now), asked = x && l.asked.delete(key(e.id));
    if (c.bad >= STRIKES) return;
    c.n++; c.bytes += x?.size ?? MAX_SIZE;
    const sound = asked && c.bytes <= INTAKE_BYTES + MAX_SIZE && verifyEvent(e); if (!sound) c.bad++;
    await this.host.store.put('kv', { k: 'carried', v: this.#tally });
    if (!sound || this.#rows.has(e.id)) return;
    const mine = this.host.mine(x.to), hops = Number.isInteger(h) ? Math.min(Math.max(h, 0), HOPS - 1) : 0;
    if (mine) await this.host.take(e);
    if (mine === 'pair' || !this.host.on() || !await this.#room(peer, x.size)) return this.#settle(e.id, x.until);
    await this.#put({ id: e.id, until: x.until, at: now, size: x.size, e, from: peer, hops }); this.#news();
  }
  /** Everyone has their share. If all of it together gets too much, the one with the most here gives way. */
  async #room(peer, size) {
    const sum = list => list.reduce((n, r) => n + r.size, 0), share = this.#foreign(peer);
    if (share.length >= SHARE || sum(share) + size > SHARE_BYTES) return false;
    for (let all; all = this.#foreign(), all.length >= TOTAL || sum(all) + size > TOTAL_BYTES;) {
      const lists = [...new Set(all.map(r => r.from))].map(p => this.#foreign(p)), list = lists.reduce((a, b) => sum(b) > sum(a) ? b : a);
      if (list[0].from === peer) return false;
      const old = list.reduce((a, b) => b.until < a.until || (b.until === a.until && b.at < a.at) ? b : a); await this.#settle(old.id, old.until);
    }
    return true;
  }
}
