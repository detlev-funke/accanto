// Nearby radio: encrypted connections to devices that recognise each other as contacts. Knows nothing of Bluetooth or messages.
//
// All that is in the air is a random ID that changes about every 15 minutes. Who is behind it only becomes clear in the encrypted connection:
// both send the same number of tags, one per contact made from the shared secret and this connection, the rest is random. Only someone with the same
// secret recognises theirs. Strangers and blocked people learn nothing, not even that they were not recognised.
//
// radio: { start(id), rotate(id), stop(), connect(id) → link, send(link, bytes), close(link), onevent }
//   Events: { t: 'seen', id } | { t: 'link', link, id, out } | { t: 'data', link, data } | { t: 'closed', link, silent } – silent: only I know about it, on the other side the connection still counts
import { log, who } from './trace.js';
import { chacha20poly1305 } from '../../vendor/noble/ciphers/chacha.js';
import { schnorr } from '../../vendor/noble/curves/secp256k1.js';
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { hmac } from '../../vendor/noble/hashes/hmac.js';
import { bytesToHex, bytesToUtf8, concatBytes, hexToBytes, randomBytes, utf8ToBytes } from './bytes.js';
import { deriveKey, generateKey, getPublicKey, isPoint, sharedSecret } from './nostr.js';

const ROTATE = 15 * 60_000, HANDSHAKE = 15_000, ESCALATE = 8000, STRANGER = 2000, OFFER = 8000, SLOTS = 128, TAG = 16;
const MAX_DIALS = 2, ALL_DIALS = 4, SILENT = 3000, DIALS_PER_MINUTE = 20, CALLS_PER_MINUTE = 60, MAX_IDS = 300, EXTRA = 3000, STEADY = 60_000, MAX_REVEALS = 20;
const QUICK = 1000, FAREWELL = 200, SOON = 20_000; // after a goodbye and by the fire the other side steps in sooner
const NAPPING = 3000, RECENT = 60_000, AROUND = 30_000; // If the other side is asleep, it does not dial: do not wait too long for it; how long a connection counts as used after the last exchange; how long someone is still there after the last signal
const RHYTHM = 30_000, HELD = 25_000, DU = 2500, TWINS = 3000, VERDICT = 2500;
/** Pause before the nth new attempt: twice quickly, then longer and longer. With no pause at all, Bluetooth is still busy disconnecting. */
const pauseBefore = (n, slow = 500) => n <= 1 ? 250 : n === 2 ? 750 : slow * 2 ** (n - 1);
const label = utf8ToBytes('accanto/funk1');
const digest = (...parts) => sha256(concatBytes(label, ...parts));

/** An encrypted connection. out: I dialled. */
class Session {
  #sk = generateKey(); #codeKey; #seal; #unseal; #sent = 0; #got = 0; #commit = null;
  constructor(out) { this.out = out; this.pub = hexToBytes(getPublicKey(this.#sk)); }
  /** The dialling side commits first. */
  hello() { return this.out ? digest(this.pub) : null; }
  /** Returns what to send next; after that ready is set. */
  shake(data) {
    if (data.length !== 32) throw new Error('handshake');
    if (!this.out && !this.#commit) { this.#commit = data; return this.pub; }
    if (!this.out && bytesToHex(digest(data)) !== bytesToHex(this.#commit)) throw new Error('handshake');
    const peer = bytesToHex(data);
    if (!isPoint(peer)) throw new Error('handshake');
    this.id = digest(...(this.out ? [this.pub, data] : [data, this.pub]));
    const root = hmac(sha256, this.id, sharedSecret(this.#sk, peer)), keys = [deriveKey(root, 'hin'), deriveKey(root, 'zurück')];
    [this.#seal, this.#unseal] = this.out ? keys : keys.reverse();
    this.#codeKey = deriveKey(root, 'code');
    this.#sk = null; this.ready = true;
    return this.out ? this.pub : null;
  }
  #nonce(n) { const nonce = new Uint8Array(12); new DataView(nonce.buffer).setBigUint64(4, BigInt(n)); return nonce; }
  seal(head, body = new Uint8Array()) {
    const text = utf8ToBytes(JSON.stringify(head)), size = new Uint8Array(4);
    new DataView(size.buffer).setUint32(0, text.length);
    return chacha20poly1305(this.#seal, this.#nonce(this.#sent++)).encrypt(concatBytes(size, text, body));
  }
  open(data) {
    const plain = chacha20poly1305(this.#unseal, this.#nonce(this.#got++)).decrypt(data), size = new DataView(plain.buffer, plain.byteOffset).getUint32(0);
    const head = JSON.parse(bytesToUtf8(plain.subarray(4, 4 + size)));
    if (!head || typeof head !== 'object') throw new Error('frame');
    return { head, body: plain.subarray(4 + size) };
  }
  /** Tag for a secret, as the account from sends it when dialling (out) or being dialled. Without from, two devices of the same account would take each other for the shared contact. */
  tag(K, out, from) { return hmac(sha256, deriveKey(K, 'accanto/funk'), concatBytes(this.id, Uint8Array.of(out ? 1 : 0), utf8ToBytes(from))).subarray(0, TAG); }
  /** What a side signs to be the same one in the nearby search as in another connection. */
  proof(out) { return digest(this.id, Uint8Array.of(out ? 1 : 0)); }
  code(mine, theirs) { return String(new DataView(hmac(sha256, this.#codeKey, concatBytes(...(this.out ? [mine, theirs] : [theirs, mine]))).buffer).getUint32(0) % 1_000_000).padStart(6, '0'); }
}

export class Near {
  #links = new Map(); #ids = new Map(); #timers = new Set(); #flaps = new Map(); #known = ''; #dials = 0; #left = 0; #dialed = []; #called = []; #pairing = null;
  /**
   * Rows from contacts() may also have: me/them (instead of the accounts in the tags), send: false (only recognise, do not announce myself),
   * still (recognise, but treat like strangers and do not let near the fire), spark ('funke' by the campfire, 'kontakt' = already a contact, but the other side may not know yet: try again soon). fire: Fire or null.
   * calm(): nobody is looking. wants(conv): something is waiting for this contact, or without conv for anyone. onaround(conv): a sleeping contact is no longer nearby.
   * me: my account; contacts() → [{ conv: account, keys: [K] }]; onpeer(conv, there, link) per device of the contact; onmessage(conv | null, head, body, link); onpair() on changes in the nearby search; onagreed(link, card, out) once both have confirmed the code.
   */
  constructor({ radio, me, contacts, onpeer, onmessage, onpair, onagreed, onaround = () => {}, calm = () => false, wants = () => true }) { Object.assign(this, { radio, me, contacts, onpeer, onmessage, onpair, onagreed, onaround, calm, wants }); this.on = false; this.fire = null; this.dev = bytesToHex(randomBytes(8)); }

  #later(fn, ms) { const t = setTimeout(() => { this.#timers.delete(t); fn(); }, ms); this.#timers.add(t); t.unref?.(); return t; }
  async start() {
    if (this.on) return;
    this.on = true; this.id = bytesToHex(randomBytes(6)); this.#known = this.#fingerprint();
    this.radio.onevent = e => { try { this.#event(e); } catch (err) { console.error('Radio', err); } };
    this.turning = this.#later(() => this.#rotate(), ROTATE);
    try { await this.radio.start(this.id); } catch (e) { this.stop(); throw e; }
  }
  stop() {
    if (!this.on) return;
    this.on = false; this.#pairing = null;
    for (const t of this.#timers) clearTimeout(t);
    this.#timers.clear();
    for (const l of [...this.#links.values()]) this.#close(l);
    this.#ids.clear(); this.#flaps.clear(); this.#dials = 0;
    Promise.resolve(this.radio.stop()).catch(() => {});
  }
  #rotate() {
    if (!this.on) return;
    clearTimeout(this.turning);
    this.id = bytesToHex(randomBytes(6));
    this.#again(); // otherwise a sender with a fixed ID would notice who already knows it
    Promise.resolve(this.radio.rotate(this.id)).catch(e => console.warn('Radio', e.message));
    for (const l of this.#links.values()) if (l.conv || l.pair) this.#send(l, { t: 'hi', id: this.id, dev: l.conv && this.#devFor(l) }); // whoever knows me does not have to dial again
    this.turning = this.#later(() => this.#rotate(), ROTATE);
  }

  // --- Who is there? ---
  peers() { return [...this.#links.values()].filter(l => l.conv && !l.spark).map(({ link, conv, K, id }) => ({ link, conv, K, id })); }
  /** Something is still going on here. A connection nobody is sending anything over does not count: it alone should not keep the phone awake. */
  busy() { const now = Date.now(); return !!(this.#dials || this.#pairing || [...this.#links.values()].some(l => !l.conv || l.spark || now - Math.max(l.used ?? 0, l.since) < RECENT)); }
  /** Before the app goes to sleep: say so and hang up. The others then only dial again if they have something for me. */
  async farewell() {
    const mine = [...this.#links.values()].filter(l => l.conv && !l.spark);
    await Promise.race([Promise.all(mine.map(l => this.#send(l, { t: 'schlaf' }))), new Promise(r => this.#later(r, 1000))]);
    for (const l of mine) this.#close(l);
  }
  /** Connected, or asleep within radio range */
  around(conv) { const now = Date.now(); return this.has(conv) || [...this.#ids.values()].some(x => x.asleep && x.owner === conv && now - x.at < AROUND); }
  /** There is something for sleeping contacts: which(conv) says for which ones */
  rouse(which) { for (const [id, x] of [...this.#ids]) if (x.asleep && which(x.owner) && !this.has(x.owner)) { x.asleep = false; x.first = x.next = 0; if (Date.now() - x.at < AROUND) this.#dial(id, x); } }
  #slept(l) {
    const x = this.#ids.get(l.id), now = Date.now();
    if (!x) return;
    Object.assign(x, { asleep: true, owner: l.conv, first: now, next: 0, tries: 0 });
    const look = () => { if (!x.asleep || this.#ids.get(l.id) !== x) return; if (Date.now() - x.at < AROUND) this.#later(look, AROUND / 3); else this.onaround(x.owner); };
    this.#later(look, AROUND / 3);
  }
  has(conv) { return this.peers().some(l => l.conv === conv); }
  /** true once it has arrived on the other side. */
  async sendTo(link, head, body) { const l = this.#links.get(link); if (l) l.used = Date.now(); return !!l && this.#send(l, head, body); }
  // --- For the campfire ---
  /** Newly lit or gone out: anyone already written off as a stranger could now be somebody. */
  gather(fire) {
    this.fire = fire; this.radio.eager?.(!!fire);
    for (const l of [...this.#links.values()]) if (l.spark || (l.stranger && !l.pair)) this.#close(l);
    this.#rotate(); // the others may have written me off already too
  }
  prove(link, sk) { const l = this.#links.get(link); return l && bytesToHex(schnorr.sign(l.session.proof(l.out), sk)); }
  proven(link, p, s) { const l = this.#links.get(link); return !!l && typeof s === 'string' && /^[0-9a-f]{128}$/.test(s) && schnorr.verify(hexToBytes(s), l.session.proof(!l.out), hexToBytes(p)); }
  /** A stranger gives their radio ID so that I can match their signal. It only counts for that: they could also give someone else's. */
  called(link, id) { const l = this.#links.get(link); if (!l || !/^[0-9a-f]{12}$/.test(id)) return false; l.radio = id; return true; }
  idOf(link) { const l = this.#links.get(link); return l?.conv ? l.id : l?.radio ?? l?.id; }
  /** A stranger has become a spark, the connection stays. */
  adopt(link, conv, K) {
    const l = this.#links.get(link);
    if (!l || l.conv) return;
    const x = this.#ids.get(l.id); if (x) Object.assign(x, { stranger: false, torn: 0, tries: 0 }, l.dialed === l.id && { owner: conv });
    Object.assign(l, { conv, K, spark: 'funke', stranger: false, meeting: 0, since: Date.now() });
    this.#send(l, { t: 'hi', id: this.id, dev: this.#devFor(l) });
  }
  /** Dial immediately, without waiting for the beat */
  call(id) { const x = this.#ids.get(id); if (x) { x.first = x.next = 0; this.#dial(id, x); } }
  signal(id) { return this.#ids.get(id); }
  /** Closes all connections to this contact or spark. */
  part(conv) { for (const l of [...this.#links.values()]) if (l.conv === conv) this.#close(l); }
  /** The same person under a new name: the acquaintance over Bluetooth has become a contact with an account. The connection stays. */
  rename(from, to) { for (const l of this.#links.values()) if (l.conv === from) l.conv = to; for (const x of this.#ids.values()) if (x.owner === from) x.owner = to; }
  /** Like rest, but says so: otherwise the other side would take it for a drop and dial again right away. */
  pause(link) { const l = this.#links.get(link); if (l && !l.pair) this.#send(l, { t: 'ruhe' }).then(() => this.rest(link, true)); }
  /** The meeting is over, the next one comes at the fixed beat. */
  rest(link, close) { const l = this.#links.get(link); if (!l) return; if (l.pair) return; l.rested = true; if (close) this.#close(l); }
  /** Next meeting after ms already instead of at the fixed beat */
  soon(link, ms) { const l = this.#links.get(link); if (l) l.soon = ms; }
  /** For tests: beat and ID change immediately */
  hurry() { for (const x of this.#ids.values()) x.first = x.next = 0; this.#dialed.length = 0; }
  turn() { this.#rotate(); }
  #devFor(l) { return l.spark ? 'funke' : this.dev; }

  #fingerprint() { return this.contacts().filter(c => !c.spark).map(c => [c.conv, c.still, ...c.keys.map(bytesToHex)].join()).sort().join(' '); }
  /** After every change to the contacts: whoever is no longer one is thrown out; strangers could now be one. */
  refresh() {
    if (!this.on) return;
    const now = this.#fingerprint();
    if (now === this.#known) return;
    this.#known = now;
    const valid = new Set(this.contacts().filter(c => !c.still).flatMap(c => c.keys.map(K => c.conv + bytesToHex(K))));
    for (const l of [...this.#links.values()]) if (l.conv && !valid.has(l.conv + bytesToHex(l.K))) this.#close(l);
    this.#again();
  }
  #again() { for (const [id, x] of this.#ids) if (x.stranger || x.resting) this.#ids.delete(id); }

  // --- Connecting ---
  #event(e) {
    if (!this.on) return;
    if (e.t === 'seen') return this.#seen(e.id, e.rssi);
    if (e.t === 'link') return this.#opened(e);
    const link = this.#links.get(e.link);
    if (!link) return;
    if (e.t === 'closed') return this.#gone(link, e.silent, e.bye);
    if (e.t === 'data') try { this.#data(link, e.data); } catch (err) { console.warn('Radio: connection discarded', err.message); this.#close(link); }
  }
  #seen(id, rssi) {
    if (id === this.id) return;
    if (!this.#ids.has(id)) log('Nearby', () => `new ID ${id.slice(0, 4)}, ${this.id < id ? 'I dial' : 'the other side dials'}`);
    const now = Date.now(), x = this.#ids.get(id) ?? { first: now, tries: 0, next: 0 };
    x.at = now;
    if (Number.isFinite(rssi)) x.rssi = x.rssi === undefined ? rssi : x.rssi * .7 + rssi * .3; // smoothed: radio signals fluctuate a lot
    this.#ids.delete(id); this.#ids.set(id, x); // most recently seen are at the end
    if (this.#ids.size > MAX_IDS) this.#ids.delete(this.#ids.keys().next().value);
    this.#dial(id, x);
  }
  #dial(id, x) {
    const now = Date.now();
    if (x.busy || x.stranger || x.next > now || this.#full(now) || x.at < x.quiet) return; // quiet: has signed off, only a new signal counts
    if (x.asleep ? !this.wants(x.owner) : this.calm() && !this.fire && !this.#pairing && !this.wants()) return; // do not wake anyone or spend power myself just to have a look
    // A spark can also give someone else's ID. I only believe them once I have reached them under it myself.
    if ([...this.#links.values()].some(l => l.id === id && (!l.spark || l.dialed === id || x.owner === l.conv))) return;
    // One side dials: the smaller ID. If that does not work, at some point the other does too.
    // If someone calls me without a pause, others cannot get through any more. Then I dial myself.
    const besieged = this.#called.length >= CALLS_PER_MINUTE && now - this.#called[0] <= 60_000;
    const patience = this.#patience(id, x), left = x.first + patience - now;
    if (this.id > id && !this.#pairing && !besieged && left > 0) {
      if (patience < ESCALATE && left <= patience && !x.due) { x.due = true; this.#later(() => { x.due = false; if (this.on && this.#ids.get(id) === x) this.#dial(id, x); }, left + 5); }
      return;
    }
    if (!this.#within(this.#dialed, DIALS_PER_MINUTE)) return; // a device with a constantly new ID should not cost battery
    x.busy = true; this.#dials++; log('Nearby', () => `dialling ${id.slice(0, 4)}${x.owner ? ` (${who(x.owner)})` : ''}, attempt ${x.tries + 1}`);
    const turn = this.id, done = (ok, unseen) => { this.#dials = Math.max(0, this.#dials - 1); x.busy = false; this.#later(() => this.#next(), 5); if (unseen) x.next = now + 1000; else if (!ok) { this.#retry(id, x, Math.min(pauseBefore(++x.tries, 3000), 60_000)); } };
    this.radio.connect(id).then(link => { if (this.on) { this.#opened({ link, id, out: true }); done(true); } else this.radio.close(link); }, e => { log('Nearby', `dialling ${id.slice(0, 4)} failed: ${e?.message}`); if (this.on && turn) done(false, e?.code === 'unseen'); });
  }
  /** Whoever has been silent for a while takes up no slot: after off and on the old ID is dead, and the new one should not wait for it. */
  #full(now) { return this.#dials >= ALL_DIALS || [...this.#ids.values()].filter(x => x.busy && now - x.at < SILENT).length >= MAX_DIALS; }
  /** How long I leave dialling to the smaller ID. Short if a contact has just left (off and on: new ID) or only a few are sitting by the fire. */
  #patience(id, x) {
    if ([...this.#links.values()].some(l => l.radio === id || l.id === id || !l.out && !l.id && !l.radio)) return ESCALATE; // probably up already, dialled from the other side
    const now = Date.now(), back = x.first >= this.#left && now - this.#left < SOON;
    return back || this.fire && [...this.#ids.values()].filter(i => now - i.at < 10_000).length <= 6 ? QUICK : this.calm() ? ESCALATE : NAPPING;
  }
  /** A slot is free: whoever was sending just now does not have to wait for their next signal. */
  #next() { const now = Date.now(); for (const [id, x] of [...this.#ids].reverse()) if (now - x.at < SILENT && !this.#full(now)) this.#dial(id, x); }
  /** Dial again as soon as the pause is over, without waiting for the next signal */
  #retry(id, x, ms) {
    x.next = Date.now() + ms;
    this.#later(() => { if (this.on && this.#ids.get(id) === x && x.at && Date.now() - x.at < 15_000) this.#dial(id, x); }, ms + 5);
  }
  #within(times, limit) {
    const now = Date.now();
    while (times.length && now - times[0] > 60_000) times.shift();
    if (times.length < limit) return !!times.push(now);
    // Used up: now and then anyway, otherwise a troublemaker could lock the contacts out completely
    if (now - (times.extra ?? 0) < EXTRA || Math.random() > .3) return false;
    times.extra = now;
    return true;
  }
  #opened({ link, id, out }) {
    if (this.#links.has(link)) return;
    if (!out && !this.#within(this.#called, CALLS_PER_MINUTE)) return void Promise.resolve(this.radio.close(link)).catch(() => {});
    const l = { link, at: Date.now(), id: id ?? null, dialed: out ? id : null, out, session: new Session(out) };
    this.#links.set(link, l); log('Nearby', () => `connection ${link} ${out ? `to ${id.slice(0, 4)}` : 'accepted'}`);
    l.timer = this.#later(() => { if (!l.known) this.#close(l); }, HANDSHAKE);
    if (out) this.#raw(l, l.session.hello());
  }
  #raw(l, bytes) { return Promise.resolve(this.radio.send(l.link, bytes)).then(() => true, () => { this.#close(l); return false; }); }
  #send(l, head, body) { return this.#raw(l, l.session.seal(head, body)); }
  #close(l) { if (!this.#links.has(l.link)) return; Promise.resolve(this.radio.close(l.link)).catch(() => {}); this.#gone(l); }
  /** bye: the other side hung up, rather than it dropping */
  #gone(l, silent, bye) {
    this.#links.delete(l.link); clearTimeout(l.timer);
    log('Nearby', () => `connection ${l.link} gone: ${l.conv ? who(l.conv) : 'stranger'}${l.spark ? ', spark' : ''}, ${l.double ? 'duplicate' : silent ? 'gone silent' : bye ? 'other side hung up' : 'closed or dropped'}${l.conv && this.has(l.conv) ? ', another is still up' : ''}`);
    if (bye && l.conv && !l.spark && !l.double && !this.has(l.conv)) { this.#left = Date.now(); const x = this.#ids.get(l.id); if (x) x.quiet = this.#left + FAREWELL; }
    else if (bye && !l.known && this.#ids.has(l.id)) this.#ids.get(l.id).quiet = Date.now() + FAREWELL; // left in the middle of the greeting: then too only a new signal counts
    if (silent && this.#ids.has(l.id)) this.#ids.get(l.id).first = 0; // nobody notices on the other side, so I dial, no matter who has the smaller ID
    const now = Date.now(), flaps = l.conv && !l.spark && !l.double ? now - l.since > STEADY ? 0 : (this.#flaps.get(l.conv) ?? 0) + 1 : 0; // if it keeps dropping, the pauses get longer
    if (l.conv && !l.spark && !l.double) this.#flaps.set(l.conv, flaps);
    if (l.asleep) this.#slept(l);
    else if (l.id && l.meeting && !l.rested && !l.double) { // Strangers by the fire: if that was a drop, try again right away. Anyone without a fire only hangs up after two seconds.
      const x = this.#ids.get(l.id), torn = l.fire || now - l.meeting < STRANGER - 300;
      if (x) { x.torn = (x.torn ?? 0) + 1; if (torn) this.#retry(l.id, x, Math.min(pauseBefore(x.torn), RHYTHM)); else x.stranger = true; }
    } else if (l.id && l.spark && !l.rested && !l.double && l.soon === undefined && l.spark !== 'kontakt') { const x = this.#ids.get(l.id); if (x) this.#retry(l.id, x, Math.min(pauseBefore(++x.tries), RHYTHM)); }
    else if (l.id && (l.rested || l.spark) && !l.double && l.spark !== 'kontakt') { const x = this.#ids.get(l.id), next = now + (l.soon ?? RHYTHM * Math.max(1, (this.fire?.size ?? 0) / 10)); if (x) Object.assign(x, { stranger: false, resting: true, tries: 0, first: next, next }); }
    else if (l.id && !l.stranger && !l.double) { const x = this.#ids.get(l.id); if (x) { if (!l.conv || l.spark) x.tries++; if (l.conv && !silent) x.first = now; this.#retry(l.id, x, silent && flaps < 3 ? 50 : Math.min(pauseBefore(l.conv && !l.spark ? flaps : x.tries, l.conv && !l.spark ? 500 : 750), 60_000)); } }
    if (l.conv && !l.spark) this.onpeer(l.conv, false, l.link);
    this.fire?.lost(l.link);
    if (l.pair) { this.#ids.delete(l.id); this.onpair(); }
  }

  #data(l, data) {
    const s = l.session;
    if (!s.ready) {
      const answer = s.shake(data);
      if (answer) this.#raw(l, answer);
      if (s.ready) this.#probe(l);
      return;
    }
    const { head, body } = s.open(data);
    if (!l.known) { if (head.t !== 'probe') throw new Error('order'); return this.#recognize(l, body); }
    if (head.t === 'hi' && l.conv) { if (/^[0-9a-f]{12}$/.test(head.id)) l.id = head.id; l.dev = String(head.dev).slice(0, 16); return this.#single(l, x => x.conv === l.conv && (l.spark ? x.spark : x.dev === l.dev)); }
    if (head.t === 'du') return l.conv && !l.spark ? undefined : this.#du(l, head);
    if (l.spark && head.t === 'ruhe') { l.rested = true; return; }
    if (l.conv && !l.spark && head.t === 'schlaf') { l.asleep = true; return; }
    if (l.spark) return this.#atFire(l, head, body);
    if (l.conv) { l.used = Date.now(); return this.onmessage(l.conv, head, body, l.link); }
    return this.#stranger(l, head, body);
  }
  #probe(l) {
    const tags = this.contacts().filter(c => c.send !== false).flatMap(c => c.keys.map(K => l.session.tag(K, l.out, c.me ?? this.me)));
    let slots = SLOTS;
    while (slots < tags.length) slots *= 2;
    while (tags.length < slots) tags.push(randomBytes(TAG));
    // the order would otherwise reveal how many are real
    for (let i = tags.length - 1; i > 0; i--) { const j = new DataView(randomBytes(4).buffer).getUint32(0) % (i + 1); [tags[i], tags[j]] = [tags[j], tags[i]]; }
    this.#send(l, { t: 'probe' }, concatBytes(...tags));
  }
  #recognize(l, body) {
    if (!body.length || body.length % TAG || body.length > TAG * SLOTS * 64) throw new Error('tags');
    const theirs = new Set(Array.from({ length: body.length / TAG }, (_, i) => bytesToHex(body.subarray(i * TAG, (i + 1) * TAG))));
    l.known = true; clearTimeout(l.timer);
    for (const { conv, keys, them, spark, still } of this.contacts()) for (const K of spark && this.#pairing ? [] : keys) if (theirs.has(bytesToHex(l.session.tag(K, !l.out, them ?? conv)))) {
      if (!l.conv && !l.still) Object.assign(l, still ? { still } : { conv, K, spark });
      else if (spark && l.conv && !l.spark) this.fire?.done(conv, l.conv); // the spark is someone I know by now
    }
    log('Nearby', () => `connection ${l.link} is ${l.conv ? who(l.conv) : 'stranger'}${l.spark ? ', spark' : ''}, after ${Date.now() - l.at} ms`);
    if (l.conv) {
      l.since = Date.now(); if (l.out || !l.spark) (l.out ? this.#dialed : this.#called).pop(); // Contacts do not count towards the limit
      const x = this.#ids.get(l.dialed); if (x) { x.owner = l.conv; x.torn = 0; x.asleep = false; }
      if (l.spark) { this.#single(l, x => x.conv === l.conv && x.spark); if (!this.#links.has(l.link)) return; } // one spark, one slot
      this.#send(l, { t: 'hi', id: this.id, dev: this.#devFor(l) });
      return l.spark ? this.fire?.meet({ link: l.link, out: l.out, conv: l.conv }) : this.onpeer(l.conv, true, l.link);
    }
    l.stranger = true;
    const fire = !l.still && !this.#pairing && this.fire; // the fire rests during the search for contacts
    if (!fire && l.id && this.#ids.has(l.id)) this.#ids.get(l.id).stranger = true;
    if (this.#pairing) this.#offer(l);
    if (fire) l.meeting = Date.now();
    if (fire) fire.meet({ link: l.link, out: l.out });
    // Whoever is not sitting by the fire hangs up by themselves after two seconds
    this.#later(() => { if (!l.conv && !l.pair?.code && !l.fire) this.#close(l); }, this.#pairing || fire ? OFFER : STRANGER);
    if (fire) this.#later(() => { if (!l.pair?.code && !l.conv) this.#close(l); }, HELD);
  }
  /** If both dialled each other at the same time, the same connection stays on both sides. If a second one comes later, the first is already dead on the other side: then the new one counts. */
  #single(l, same) {
    const agreed = x => x.pair?.mine || x.pair?.theirs ? 0 : 1, twins = [...this.#links.values()].filter(x => x.known && same(x)), last = Math.max(...twins.map(x => x.at)), old = x => last - x.at > TWINS ? 1 : 0;
    const all = twins.sort((a, b) => agreed(a) - agreed(b) || old(a) - old(b) || (bytesToHex(a.session.id) < bytesToHex(b.session.id) ? -1 : 1));
    if (all.length < 2) return;
    for (const x of all.slice(1)) { x.double = true; this.#close(x); }
    if (l.conv && !l.spark) this.onpeer(l.conv, true, all[0].link); // sync again whatever was stuck in the other one
  }

  // --- New contacts nearby: both have the search open and compare the code on both screens ---
  // A random number from each side goes into the code, and they commit to it beforehand. Every reveal counts: anyone in the middle has only a few attempts per search.
  pair(card) {
    this.#pairing = card && { ...card, sk: generateKey(), reveals: 0 }; this.crowded = false;
    for (const l of [...this.#links.values()]) if (l.stranger || l.spark) this.#close(l);
    this.#again();
    this.onpair();
  }
  #offer(l) {
    const { sk, name } = this.#pairing;
    l.nonce = randomBytes(16);
    this.#send(l, { t: 'pair', id: this.id, name, p: getPublicKey(sk), s: bytesToHex(schnorr.sign(l.session.proof(l.out), sk)), c: bytesToHex(digest(l.nonce)) });
  }
  /** [{ link, name, code, mine: I have confirmed, theirs: the other side }] */
  found() { return [...this.#links.values()].filter(l => l.pair?.shown).map(l => ({ link: l.link, name: l.pair.name, code: l.pair.code, mine: !!l.pair.mine, theirs: !!l.pair.theirs })); }
  async confirm(link, card) { const l = this.#links.get(link); if (!l?.pair?.shown || l.pair.mine) return; l.pair.mine = true; this.onpair(); const sent = this.#send(l, { t: 'ok', ...card }); this.#agreed(l); await sent; }
  #atFire(l, head, body) {
    if (!this.fire || l.still) return;
    if (!this.#pairing) l.fire = true;
    this.fire.message(l.link, head, body).then(mine => { if (!mine && l.spark) return this.onmessage(null, head, body, l.link); })
      .catch(e => { console.warn('Fire: connection discarded', e.message); this.#close(l); });
  }
  #stranger(l, head, body) {
    if (['feuer', 'offen', 'antwort', 'glut'].includes(head.t)) return this.#atFire(l, head, body);
    if (!this.#pairing || !l.nonce) return;
    const hex = (v, n) => typeof v === 'string' && v.length === n && /^[0-9a-f]+$/.test(v);
    if (head.t === 'pair' && !l.pair) {
      if (typeof head.name !== 'string' || !hex(head.id, 12) || !hex(head.p, 64) || !hex(head.s, 128) || !hex(head.c, 64)) throw new Error('introduction');
      if (head.p === getPublicKey(this.#pairing.sk) || !schnorr.verify(hexToBytes(head.s), l.session.proof(!l.out), hexToBytes(head.p))) throw new Error('introduction');
      if (this.#pairing.reveals >= MAX_REVEALS) { this.crowded = true; this.#close(l); return this.onpair(); }
      this.#pairing.reveals++;
      l.pair = { name: head.name.slice(0, 60), p: head.p, c: head.c }; l.id = head.id;
      return void this.#send(l, { t: 'code', n: bytesToHex(l.nonce) });
    }
    if (!l.pair) return;
    if (head.t === 'hi' && hex(head.id, 12)) { l.id = head.id; return; }
    if (head.t === 'code' && !l.pair.code) {
      if (!hex(head.n, 32) || bytesToHex(digest(hexToBytes(head.n))) !== l.pair.c) throw new Error('code');
      l.pair.code = l.session.code(l.nonce, hexToBytes(head.n));
      return this.#settle(l);
    }
    if (!l.pair.code) return;
    if (head.t === 'gilt') return l.pair.shown ? undefined : this.#show(l);
    if (head.t === 'ok' && !l.pair.theirs) { if (!l.pair.shown) this.#show(l); l.pair.theirs = head; this.onpair(); return this.#agreed(l); }
    if (l.pair.mine && l.pair.theirs) this.onmessage(null, head, body, l.link);
  }
  /**
   * If both dialled each other at the same time, there would be two codes, and each side might see a different one first. So only one decides, the one with the smaller key,
   * and says so with “gilt”. Until then the other shows nothing. If no word comes, for example from an older version, it shows its code anyway.
   */
  #settle(l) {
    const held = () => [...this.#links.values()].find(x => x !== l && x.pair?.shown && x.pair.p === l.pair.p);
    if (getPublicKey(this.#pairing.sk) > l.pair.p) return void this.#later(() => { if (this.#links.get(l.link) === l && l.pair && !l.pair.shown && !held()) this.#show(l); }, VERDICT);
    const old = held();
    if (old && (old.pair.mine || old.pair.theirs || l.at - old.at <= TWINS)) { l.double = true; return this.#close(l); } // much later means: the first is already dead on the other side
    this.#send(l, { t: 'gilt' }); this.#show(l);
  }
  #show(l) {
    for (const x of [...this.#links.values()]) if (x !== l && x.pair?.p === l.pair.p) { x.double = true; this.#close(x); }
    l.pair.shown = true; this.onpair();
  }
  #agreed(l) { if (l.pair?.mine && l.pair.theirs && !l.pair.done && this.#links.has(l.link)) { l.pair.done = true; this.onagreed(l.link, l.pair.theirs, l.out); } }
  /** Strangers have become contacts: both show on the same connection that they have the new shared key. If nobody answers, reconnect. */
  renew(link, conv) {
    const l = this.#links.get(link), c = l && this.#friend(conv);
    if (!c || (l.conv && !l.spark)) return;
    l.asked = true; this.#sayDu(l, c);
    this.#later(() => {
      if (this.#links.get(link) !== l || (l.conv && !l.spark)) return;
      const { id } = l, x = this.#ids.get(id);
      this.#close(l);
      if (x) { Object.assign(x, { stranger: false, resting: false, tries: 0, first: 0 }); this.#ids.set(id, x); this.#retry(id, x, 250); }
    }, DU);
  }
  #friend(conv) { return this.contacts().find(c => c.conv === conv && !c.spark && !c.still); }
  #sayDu(l, c) { return this.#send(l, { t: 'du', id: this.id, dev: this.dev, m: c.keys.map(K => bytesToHex(l.session.tag(K, l.out, c.me ?? this.me))) }); }
  #du(l, head) {
    const theirs = new Set(Array.isArray(head.m) ? head.m.slice(0, 16) : []);
    for (const c of this.contacts()) if (!c.spark && !c.still) for (const K of c.keys) if (theirs.has(bytesToHex(l.session.tag(K, !l.out, c.them ?? c.conv)))) {
      if (!l.asked) this.#sayDu(l, c);
      const paired = !!l.pair, now = Date.now();
      this.fire?.lost(l.link);
      if (/^[0-9a-f]{12}$/.test(head.id)) l.id = head.id;
      Object.assign(l, { conv: c.conv, K, dev: String(head.dev).slice(0, 16), spark: undefined, pair: null, fire: false, stranger: false, rested: false, soon: undefined, meeting: 0, since: now });
      const x = this.#ids.get(l.id); if (x) Object.assign(x, { stranger: false, resting: false, torn: 0, tries: 0, first: now }, l.dialed === l.id && { owner: c.conv });
      this.#single(l, o => o.conv === l.conv && !o.spark && o.dev === l.dev);
      if (paired) this.onpair();
      if (this.#links.has(l.link)) this.onpeer(l.conv, true, l.link);
      return;
    }
  }
}
