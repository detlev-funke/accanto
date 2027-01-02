// The secret key back with the help of friends. It is split with Shamir’s method (shamir.js); each friend keeps one share in their contact row, and any k of them give the key back.
// Three parts: the person whose key it is and the friends, both in Rescue, speak over their chat’s channel (kind 1055); the new device, which has no key yet, is a Seeker.
// The new device shows a code: a throwaway key and a secret, built like an invite. A friend answers it with a throwaway key of their own, and both get a channel like any other pair.
// Before a share goes out, both screens show the same word. It depends on random numbers from both sides, and the friend commits to theirs first, so nobody in between can search for a matching word.
import { bytesToHex, concatBytes, hexToBytes, isHex64, randomBytes } from './bytes.js';
import { address, decodeInvite, encodeInvite, joinKey, newSecret, open, openHello, seal, sealHello, WRAP } from './channel.js';
import { deriveKey, generateKey, getPublicKey, hasValidId, signEvent } from './nostr.js';
import { newMix, pointAt, recover } from './shamir.js';
import { printable } from './text.js';
import { sha256 } from '../../vendor/noble/hashes/sha2.js';

const DAY = 86400;
export const RESCUE = 1055, LEAST = 3, MOST = 7;
export const WAIT = DAY; // over the phone a share only goes out after this: time for the real person to stop it
const BEAT = 30 * DAY, SILENT = 75 * DAY, AGAIN = 30 * DAY, CALM = 7 * DAY, SHOWN = 3 * DAY; // BEAT: how often a friend’s app says that the share is still there; CALM: after a stop, only face to face for this long
const KEPT = 30, SETS = 3, LINES = 20, HELPS = 10, LISTEN = 2500; // KEPT: days for envelopes to the new device; SETS: shares of earlier choices a friend keeps until the new one works; LISTEN: ms
/** How many should be enough: more than half, and never everyone, so that one may always be missing */
export const suggest = n => Math.floor(n / 2) + 1;

const SET = /^[0-9a-f]{16}$/, OVER = ['given', 'stopped', 'done'];
const int = (x, from, to) => Number.isInteger(x) && x >= from && x <= to, uniq = list => [...new Set(list)], time = x => Number.isSafeInteger(x) && x >= 0 && x < 1e11;
const parse = text => { try { const x = JSON.parse(text); return x && typeof x === 'object' ? x : {}; } catch { return {}; } };
export const cleanShare = x => x && SET.test(x.set) && int(x.k, 2, MOST - 1) && int(x.i, 1, MOST) && isHex64(x.y) ? { set: x.set, k: x.k, i: x.i, y: x.y } : null;
export const cleanShares = list => Array.isArray(list) ? list.slice(0, SETS).map(cleanShare).filter(Boolean) : [];
/** What I have chosen: { set: which choice, k, people: their place is the number of their share, mix: the coefficients, at, ok: enough friends have confirmed, earlier shares are no longer needed } */
export const cleanPlan = x => x && SET.test(x.set) && Array.isArray(x.people) && int(x.people.length, LEAST, MOST) && x.people.every(isHex64) && uniq(x.people).length === x.people.length && int(x.k, 2, x.people.length - 1)
  && typeof x.mix === 'string' && x.mix.length === 64 * (x.k - 1) && /^[0-9a-f]+$/.test(x.mix) && time(x.at) ? { set: x.set, k: x.k, people: [...x.people], mix: x.mix, at: x.at, ok: x.ok === true } : null;
/** Shows that a friend still has the share, without naming it */
const proof = ({ set, y }) => bytesToHex(deriveKey(hexToBytes(y), `accanto/teil:${set}`)).slice(0, 16);

// Fields in the contact row, shared with my other devices. aid: what I am for them, mate: what they are for me ('asked', 'yes', 'no', ''). parts: shares of their key. beat: when I last confirmed that I have it.
// has: { set, at } what they last confirmed. gave: when I last sent them their share. halt: when they stopped an attempt.
const FIELDS = ['aid', 'parts', 'beat', 'halt', 'mate', 'has', 'gave'];
export const NOTHING = { aid: '', parts: [], beat: 0, halt: 0, mate: '', has: null, gave: 0 }; // when the contact goes
/** Time for the next change. Every message carries it, and the other side counts on from there: then the order is right even if their clocks are not. */
const next = (row, now) => Math.max(now, 1 + Math.max(0, ...FIELDS.map(f => row?.at?.[f] ?? 0)));

// --- The word: three syllables that can be read out in any language ---
const SYLLABLES = [...'bdklmnrst'].flatMap(c => [...'aeiou'].map(v => c + v)), RUDE = /bite|kona|kulo|lulu|mera|mona|nalo|nutt|siki|teta|titi/;
export function wordOf(r, q, seeker, friend) {
  for (let n = 0; ; n++) {
    const bytes = deriveKey(concatBytes(r, q), `accanto/wort:${seeker}:${friend}:${n}`), word = [0, 2, 4].map(i => SYLLABLES[(bytes[i] << 8 | bytes[i + 1]) % SYLLABLES.length]);
    if (new Set(word).size === 3 && !RUDE.test(word.join(''))) return word.join('').replace(/^./, c => c.toUpperCase());
  }
}

/** Reads the link or code of a new device */
export function readCode(text) {
  const code = text.match(/(?:rescue\/|^\s*)([\w-]{66,1000})(?=\s|$)/)?.[1]; let found = null;
  try { found = decodeInvite(code); } catch { /* below */ }
  if (!found) throw new Error('That isn’t a code from a new device.');
  return found;
}

const letter = (x, sk, to) => signEvent({ kind: RESCUE, tags: [['p', to]], content: JSON.stringify(x) }, sk);
const read = (event, from, to) => event.kind === RESCUE && event.pubkey === from && event.tags.some(t => t[0] === 'p' && t[1] === to) ? parse(event.content) : {};

/** Connections of their own for one request: the new device has no account yet, and the friend’s servers may be others. */
class Wire {
  #offs = new Set(); #heard = new Set(); #sending = new Set(); #closed = false;
  constructor(urls, relay) { this.relays = urls.map(relay); for (const r of this.relays) r.connect().catch(() => {}); }
  listen(to, take) {
    const ask = r => {
      if (this.#closed) return;
      const off = r.subscribe({ kinds: [WRAP], '#p': [to] }, {
        onevent: e => {
          if (this.#closed || e?.kind !== WRAP || this.#heard.has(e.id) || this.#heard.size > 1000 || !hasValidId(e) || !e.tags.some(t => t[0] === 'p' && t[1] === to)) return;
          this.#heard.add(e.id); try { take(e); } catch { /* garbage or forged */ }
        },
        onclosed: () => { this.#offs.delete(off); setTimeout(ask, 5000, r).unref?.(); },
      });
      this.#offs.add(off);
    };
    this.relays.forEach(ask);
  }
  /** As soon as one server has it */
  async send(wrap) {
    const all = this.relays.map(r => r.publish(wrap).then(x => { if (!x.ok) throw new Error(x.reason); })), rest = Promise.allSettled(all); this.#sending.add(rest); rest.then(() => this.#sending.delete(rest));
    try { await Promise.any(all); } catch { throw new Error('Couldn’t reach any server just now. Try again in a moment.'); }
  }
  async close() { if (this.#closed) return; this.#closed = true; await Promise.all(this.#sending); this.#offs.forEach(off => off()); this.relays.forEach(r => r.close()); }
}

const WAITING = 'hilfe'; // kv: shares promised over the phone that have not gone out yet
export class Rescue {
  #helps = new Map(); #timer = null; #closed = false;
  wait = WAIT; listen = LISTEN; dice = Math.random; // fixed in tests
  /**
   * host: { sk(), name(), since(): logged in here since, now(), later(fn, ms), alone(): only this device, contacts(): rows of everyone who could help, contact(id): row or undefined, plan(), setPlan(x),
   * mark(id, fields, ts): shared fields of a contact → row, keep(id, fields): only on this device, send(id, x), invite(id): code only for this person, relay(url), relays(): the usual ones, get(k), set(k, v), emit(what, detail) }
   */
  constructor(host) { this.host = host; }
  #mark(id, fields, ts = next(this.host.contact(id), this.host.now())) { return this.host.mark(id, fields, ts); }
  #send(id, x) { return this.host.send(id, { ...x, n: next(this.host.contact(id), this.host.now()) }); }

  // --- My key: choosing friends, giving out shares ---
  get plan() { return cleanPlan(this.host.plan()); }
  #stateOf(id, { set }) {
    const c = this.host.contact(id), now = this.host.now(); if (!c) return 'gone';
    if (c.mate !== 'yes') return c.mate === 'no' ? 'no' : 'asked';
    return c.has?.set === set ? now - c.has.at > SILENT ? 'quiet' : 'has' : now - (c.gave || now) > SILENT ? 'quiet' : 'yes';
  }
  /** null or { k, all, people: [{ id, state }], have: how many have confirmed their share, ready, missing: someone is no longer there }. state: asked, yes, has, no, quiet: not heard from in a long time */
  state() {
    const { plan } = this; if (!plan) return null;
    const people = plan.people.map(id => ({ id, state: this.#stateOf(id, plan) })), have = people.filter(p => p.state === 'has').length;
    return { k: plan.k, all: plan.people.length, people: people.filter(p => p.state !== 'gone'), have, ready: have >= plan.k, missing: people.some(p => ['no', 'quiet', 'gone'].includes(p.state)) };
  }
  /** Everyone who could be asked */
  candidates() { return this.host.contacts().map(c => c.id); }
  /** people: account keys, k: how many of them are enough. Who was chosen before and is no longer loses their share; whoever has agreed before is not asked again. */
  async choose(people, k) {
    const { plan } = this, ids = uniq(people), able = this.candidates();
    if (!int(ids.length, LEAST, MOST) || !ids.every(id => able.includes(id)) || !int(k, 2, ids.length - 1)) throw new Error('choice');
    if (plan && plan.k === k && plan.people.length === ids.length && ids.every(id => plan.people.includes(id))) return;
    await this.#renew(ids, k, false);
    for (const id of plan?.people ?? []) if (!ids.includes(id) && this.host.contact(id)) await this.#leave(id);
  }
  /** Another polynomial: shares from before do not fit the new ones. atOnce: friends drop the earlier ones right away instead of when enough of the new ones have arrived */
  async #renew(people, k, atOnce) {
    await this.host.setPlan({ set: bytesToHex(randomBytes(8)), k, people, mix: bytesToHex(newMix(32, k)), at: this.host.now(), ok: atOnce });
    for (const id of people) { const c = this.host.contact(id); if (c?.mate === 'yes') await this.#give(id); else if (c && !(atOnce && c.mate)) { await this.#mark(id, { mate: 'asked', has: null }); await this.#send(id, { t: 'ask' }); } }
  }
  async #leave(id) { await this.#mark(id, { mate: '', has: null, gave: 0 }); await this.#send(id, { t: 'drop' }); }
  async #give(id) {
    const { plan } = this, i = (plan?.people.indexOf(id) ?? -1) + 1; if (!i) return;
    await this.#mark(id, { gave: this.host.now() });
    await this.#send(id, { t: 'part', set: plan.set, k: plan.k, i, y: bytesToHex(pointAt(this.host.sk(), hexToBytes(plan.mix), i)), ...(plan.ok && { only: true }) });
  }
  /** No more: every friend’s app deletes its share. */
  async end() { const { plan } = this; await this.host.setPlan(null); for (const id of plan?.people ?? []) if (this.host.contact(id)) await this.#leave(id); }
  /** A contact is about to be removed or blocked */
  async without(id) {
    const { plan } = this, rest = plan?.people.filter(p => p !== id && this.host.contact(p) && this.host.contact(p).mate !== 'no') ?? [];
    if (plan?.people.includes(id) && rest.length >= LEAST) await this.#renew(rest, Math.min(plan.k, rest.length - 1), false);
    if (this.host.contact(id)?.mate) await this.#leave(id); // as far as it still gets through
    await this.#halt(id);
  }

  // --- Someone asks for my key ---
  /** What friends have reported and I have not answered yet: [{ id: friend, at, due, given }] */
  tries() { return this.host.contacts().filter(c => c._try && !c._try.seen && c._try.at > this.host.now() - SHOWN).map(({ id, _try: x }) => ({ id, at: x.at, due: x.due ?? 0, given: !!x.given })); }
  /** That was me */
  async itsMe() { for (const { id } of this.tries()) await this.host.keep(id, { _try: { ...this.host.contact(id)._try, seen: true } }); }
  /** That was not me: nobody passes anything on any more, and what has already gone out becomes worthless as long as it is not enough. → { given: friends whose share is out, enough: it was too many } */
  async stop() {
    const { plan } = this, given = this.host.contacts().filter(c => c._try?.given && c._try.at > this.host.now() - SHOWN).map(c => c.id);
    for (const c of this.host.contacts()) if (c.mate === 'yes') { await this.#send(c.id, { t: 'stop' }); if (c._try) await this.host.keep(c.id, { _try: undefined }); }
    if (plan) await this.#renew(plan.people, plan.k, true);
    return { given, enough: !!plan && given.length >= plan.k };
  }

  // --- A friend’s key: agreeing, keeping the share, helping ---
  /** yes: gladly. no: rather not, or no longer */
  async answer(id, yes) {
    if (!yes) await this.#halt(id);
    await this.#mark(id, yes ? { aid: 'yes' } : { aid: 'no', parts: [] }); await this.#send(id, { t: yes ? 'yes' : 'no' });
  }
  /** Asked and not answered yet? */
  asked(id) { return this.host.contact(id)?.aid === 'asked'; }
  keeps(id) { const c = this.host.contact(id); return c?.aid === 'yes' && !!c.parts?.length; }
  /** Everyone whose key I can help with */
  owners() { return this.host.contacts().filter(c => this.keeps(c.id)).map(c => c.id); }
  async #have(id, share) { await this.#mark(id, { beat: this.host.now() }); await this.#send(id, { t: 'have', set: share.set, h: proof(share) }); }
  /** They have stopped an attempt lately: then only face to face */
  halted(id) { return (this.host.contact(id)?.halt ?? 0) > this.host.now() - CALM; }

  /** id says they have a new device, code is what it shows → help, see helping() */
  async help(id, code) {
    if (!this.keeps(id)) throw new Error('share');
    const invite = readCode(code), guest = generateKey(), r = randomBytes(32), h = { id: bytesToHex(randomBytes(8)), for: id, at: this.host.now(), state: 'calling', word: '', due: 0, invite, guest, r };
    if (this.#helps.size >= HELPS) for (const [old, x] of this.#helps) if (x.state !== 'waits') { await this.cancel(old); break; }
    if (this.#helps.size >= HELPS) throw new Error('many');
    this.#helps.set(h.id, h); this.#open(h); await this.#send(id, { t: 'try', id: h.id, at: h.at }); // first of all, the person hears about it
    try { await h.wire.send(sealHello(letter({ t: 'hello', c: bytesToHex(sha256(r)) }, guest, invite.pubkey), guest, invite, KEPT)); } catch (e) { await this.cancel(h.id); throw e; }
    return h.id;
  }
  /** { id, for, state: calling, ready, sending, waits, given, stopped, done; word, due } or undefined */
  helping(hid) { const h = this.#helps.get(hid); return h && { id: h.id, for: h.for, state: h.state, word: h.word, due: h.due }; }
  /** Promised over the phone and not gone out yet */
  promised(id) { const h = [...this.#helps.values()].find(h => h.for === id && h.state === 'waits'); return h && this.helping(h.id); }
  #open(h) {
    h.K = joinKey(h.guest, h.invite); h.wire = new Wire(h.invite.relays.length ? h.invite.relays : this.host.relays(), this.host.relay);
    h.wire.listen(address(h.K), wrap => h.guest && this.#heard(h, read(open(wrap, h.K), h.invite.pubkey, getPublicKey(h.guest))));
  }
  #answer(h, x) { return h.wire.send(seal(letter(x, h.guest, h.invite.pubkey), h.K, KEPT)); }
  #heard(h, x) {
    if (x.t === 'done') return this.#finish(h, 'done'); // they have their key
    if (x.t !== 'nonce' || h.word || !isHex64(x.q) || !h.r) return;
    h.word = wordOf(h.r, hexToBytes(x.q), h.invite.pubkey, getPublicKey(h.guest)); h.state = 'ready';
    this.#answer(h, { t: 'open', r: bytesToHex(h.r) }).catch(e => console.warn('Help', e.message)); this.host.emit('help', { id: h.id });
  }
  /** I have spoken to them, and the word is the same. together: face to face, then the share goes out at once; otherwise after a day, unless they stop it */
  async give(hid, together) {
    const h = this.#helps.get(hid); if (h?.state !== 'ready' || (!together && this.halted(h.for))) throw new Error('state');
    if (together) return this.#release(h);
    h.due = this.host.now() + this.wait; h.state = 'waits'; await this.#save();
    await this.#send(h.for, { t: 'try', id: h.id, at: h.at, due: h.due }); this.#clock(); this.host.emit('help', { id: h.id });
    await this.#answer(h, { t: 'soon', due: h.due, name: this.host.name() }).catch(e => console.warn('Help', e.message)); // the new device only shows it
    const { wire } = h; h.wire = null; await wire?.close();
  }
  async #release(h) {
    const parts = cleanShares(this.host.contact(h.for)?.parts), before = h.state; if (!parts.length) return this.#finish(h, 'stopped');
    h.state = 'sending';
    // The invite reconnects us if the new device gets nothing but the key. Only that key can use it.
    try { await this.#answer(h, { t: 'part', pub: h.for, name: this.host.name(), code: await this.host.invite(h.for), parts }); } catch (e) { if (h.state === 'sending') h.state = before; throw e; }
    await this.#send(h.for, { t: 'try', id: h.id, at: h.at, given: true }); await this.#finish(h, 'given');
  }
  async #finish(h, state) {
    if (OVER.includes(h.state)) return;
    h.state = state; h.guest = h.r = null; const { wire } = h; h.wire = null; wire?.close().catch(() => {}); await this.#save(); this.host.emit('help', { id: h.id });
  }
  /** Takes back what has not gone out yet, and tells the new device. */
  async #drop(h) { if (OVER.includes(h.state)) return; if (!h.wire) this.#open(h); this.#answer(h, { t: 'stop' }).catch(() => {}); await this.#finish(h, 'stopped'); }
  async cancel(hid) { const h = this.#helps.get(hid); if (h && h.state !== 'sending') { await this.#drop(h); this.#helps.delete(hid); } }
  async #halt(id) { for (const h of this.#helps.values()) if (h.for === id) await this.#drop(h); }
  #promises() { return [...this.#helps.values()].filter(h => h.state === 'waits'); }
  #save() { return this.host.set(WAITING, this.#promises().map(h => ({ id: h.id, for: h.for, at: h.at, due: h.due, word: h.word, guest: bytesToHex(h.guest), code: encodeInvite(h.invite) }))); }
  #clock() {
    clearTimeout(this.#timer); const next = Math.min(...this.#promises().map(h => h.due)); if (!Number.isFinite(next) || this.#closed) return;
    this.#timer = this.host.later(() => this.#due().catch(e => console.warn('Help', e.message)), Math.min(Math.max(next - this.host.now(), 0), 3600) * 1000 + 50);
  }
  async #due() {
    for (const h of this.#promises()) if (h.due <= this.host.now()) {
      this.#open(h); await new Promise(ok => this.host.later(ok, this.listen)); // perhaps they have their key by now, or a stop is just coming in
      if (this.#closed) return;
      if (h.state === 'waits') try { await this.#release(h); } catch (e) { console.warn('Help', e.message); h.wire?.close(); h.wire = null; h.due = this.host.now() + 300; }
    }
    this.#clock();
  }
  /** Minutes until the next promised share, so that the phone wakes up for it */
  minutes() { return Math.max(1, Math.ceil((Math.min(...this.#promises().map(h => h.due)) - this.host.now()) / 60)); }
  get busy() { return [...this.#helps.values()].some(h => h.state === 'sending' || (h.state === 'waits' && h.wire)); }

  // --- Both sides: what comes through the chat’s channel ---
  async mail({ content, created_at }, id, mine) {
    const x = parse(content), { host } = this, now = host.now(), row = host.contact(id);
    if (!row || !this.candidates().includes(id)) return;
    if (mine) { if (x.t === 'stop' && row._try && row._try.at <= created_at) await host.keep(id, { _try: undefined }); return; } // another device of mine has answered
    const ts = time(x.n) && x.n <= now + DAY ? x.n : Math.min(created_at, now), later = f => ts > (row.at[f] ?? 0);
    switch (x.t) {
      case 'ask':
        if (row.aid === 'yes') return this.#send(id, { t: 'yes' }); // also if they start over on a new device that knows nothing of the times here
        if (!later('aid')) return;
        await this.#mark(id, { aid: 'asked' }, ts); if (row.aid !== 'asked') host.emit('ask', { conv: id }); return;
      case 'part': {
        const share = cleanShare(x); if (!share || row.aid !== 'yes' || !later('aid') || !later('parts')) return;
        await this.#mark(id, { parts: [share, ...(x.only === true ? [] : cleanShares(row.parts).filter(p => p.set !== share.set))].slice(0, SETS) }, ts);
        return this.#have(id, share);
      }
      case 'keep': if (later('parts') && row.parts?.some(p => p.set === x.set)) await this.#mark(id, { parts: row.parts.filter(p => p.set === x.set) }, ts); return;
      case 'drop': if (later('aid')) { await this.#mark(id, { aid: '', parts: [] }, ts); await this.#halt(id); } return;
      case 'stop': if (later('halt') && created_at > now - CALM) { await this.#mark(id, { halt: now }, ts); await this.#halt(id); } return;
      case 'yes': if (later('mate') && row.mate !== 'yes' && this.plan?.people.includes(id)) { await this.#mark(id, { mate: 'yes' }, ts); this.#giveSoon(id); } return;
      case 'no': if (later('mate') && row.mate) await this.#mark(id, { mate: 'no', has: null }, ts); return;
      case 'have': if (later('has') && row.mate === 'yes') await this.#confirmed(id, x, ts); return;
      case 'try': {
        if (row.mate !== 'yes' || !SET.test(x.id) || !time(x.at) || x.at < now - SHOWN || created_at < host.since()) return; // older than my login here: that was how I got in
        const old = row._try?.id === x.id ? row._try : null; if (!old && row._try?.at > x.at) return;
        await host.keep(id, { _try: { ...old, id: x.id, at: Math.min(x.at, now), ...(time(x.due) && { due: x.due }), ...(x.given === true && { given: true }) } });
        host.emit('try', { conv: id, isNew: !old });
      }
    }
  }
  /** With several devices of mine, one of them is enough. */
  #giveSoon(id) {
    const go = () => { const { mate, at } = this.host.contact(id) ?? {}; if (mate === 'yes' && !((at.gave ?? 0) > at.mate)) this.#give(id).catch(e => console.warn('Share', e.message)); };
    if (this.host.alone()) go(); else this.host.later(go, this.dice() * 2000);
  }
  async #confirmed(id, { set, h }, ts) {
    const { plan } = this, i = (plan?.people.indexOf(id) ?? -1) + 1, row = this.host.contact(id); if (!i) return;
    if (set !== plan.set || h !== proof({ set, y: bytesToHex(pointAt(this.host.sk(), hexToBytes(plan.mix), i)) })) { if (this.host.now() - (row.gave ?? 0) > DAY) await this.#give(id); return; } // an earlier one or a damaged one
    await this.#mark(id, { has: { set, at: this.host.now() } }, ts); const only = p => this.#send(p, { t: 'keep', set });
    if (plan.ok) { if (row.has?.set !== set) await only(id); return; }
    if (this.state().have < plan.k) return;
    await this.host.setPlan({ ...plan, ok: true });
    for (const p of plan.people) if (this.host.contact(p)?.mate === 'yes') await only(p);
  }

  // --- Now and then ---
  async load() {
    this.#closed = false;
    for (const x of (await this.host.get(WAITING)) ?? []) try { this.#helps.set(x.id, { ...x, state: 'waits', invite: decodeInvite(x.code), guest: hexToBytes(x.guest) }); } catch { /* damaged */ }
    const beat = () => { this.tend().catch(e => console.warn('Shares', e.message)); this.host.later(beat, 6 * 3600_000); };
    this.#clock(); this.host.later(beat, 6000); return this; // my other devices may have done it, so wait for the servers
  }
  /** As a friend, say once a month that the share is still there. For my own key, hand out again what never arrived. */
  async tend() {
    const now = this.host.now(), { plan } = this;
    for (const c of this.host.contacts()) {
      if (c.aid !== 'yes' && c.parts?.length) await this.#mark(c.id, { parts: [] }); // arrived on one device of mine while I was saying no on another
      if (this.keeps(c.id) && now - (c.beat ?? 0) > BEAT) await this.#have(c.id, c.parts[0]);
      if (plan?.people.includes(c.id) && c.mate === 'yes' && c.has?.set !== plan.set && now - (c.gave ?? 0) > AGAIN) await this.#give(c.id);
    }
  }
  close() { this.#closed = true; clearTimeout(this.#timer); for (const h of this.#helps.values()) h.wire?.close(); this.#helps.clear(); }
}

/** A new device looking for its key. Only its throwaway key is stored, until someone logs in here; everything else comes from the servers again. */
export class Seeker {
  #sk = null; #secret = ''; #wire = null; #friends = new Map(); #found = null; #odd = false;
  /** host: { get(), set(x), relays, usual: are those the ones everyone starts with?, relay(url), changed() } */
  constructor(host) { this.host = host; }
  async open() {
    const old = await this.host.get(), fine = isHex64(old?.sk) && /^[0-9a-f]{32}$/.test(old?.secret);
    this.#sk = fine ? hexToBytes(old.sk) : generateKey(); this.#secret = fine ? old.secret : newSecret();
    if (!fine) await this.host.set({ sk: bytesToHex(this.#sk), secret: this.#secret });
    this.pub = getPublicKey(this.#sk); this.#wire = new Wire(this.host.relays, this.host.relay); this.#wire.listen(address(hexToBytes(this.#secret)), wrap => this.#hello(wrap));
    return this;
  }
  get code() { return encodeInvite({ pubkey: this.pub, secret: this.#secret, relays: this.host.usual ? [] : this.host.relays }); }
  #hello(wrap) {
    if (this.#friends.has(wrap.pubkey) || this.#friends.size >= LINES) return;
    const { K, event } = openHello(wrap, this.#sk, this.#secret), x = read(event, wrap.pubkey, this.pub); if (x.t !== 'hello' || !isHex64(x.c)) return;
    const q = deriveKey(this.#sk, `accanto/wort:${wrap.pubkey}:${x.c}`), f = { guest: wrap.pubkey, K, c: x.c, q, word: '', name: '', due: 0, state: 'here', parts: [] }; // q: the same again after a restart
    this.#friends.set(f.guest, f); this.#wire.listen(address(K), w => this.#heard(f, read(open(w, K), f.guest, this.pub))); this.#say(f, { t: 'nonce', q: bytesToHex(q) });
  }
  #say(f, x) { this.#wire.send(seal(letter(x, this.#sk, f.guest), f.K, KEPT)).catch(e => console.warn('Recovery', e.message)); }
  #heard(f, x) {
    const name = typeof x.name === 'string' ? printable(x.name).trim().slice(0, 60) : '';
    if (x.t === 'open' && !f.word && isHex64(x.r) && bytesToHex(sha256(hexToBytes(x.r))) === f.c) f.word = wordOf(hexToBytes(x.r), f.q, this.pub, f.guest);
    else if (x.t === 'soon' && time(x.due) && f.state === 'here') Object.assign(f, { state: 'soon', due: x.due, name });
    else if (x.t === 'stop' && f.state !== 'given') f.state = 'stopped';
    else if (x.t === 'part' && isHex64(x.pub) && f.state !== 'given') Object.assign(f, { state: 'given', pub: x.pub, name, code: typeof x.code === 'string' ? x.code.slice(0, 1400) : '', parts: cleanShares(x.parts) });
    else return;
    this.#try(); this.host.changed();
  }
  /** Shares belong together if they are for the same key and from the same choice. Whoever has not shown a word does not count. */
  #groups() {
    const all = new Map();
    for (const f of this.#friends.values()) if (f.word) for (const p of f.parts) { const at = `${f.pub} ${p.set} ${p.k}`; if (!all.has(at)) all.set(at, { pub: f.pub, k: p.k, shares: [] }); all.get(at).shares.push({ x: p.i, y: hexToBytes(p.y) }); }
    return [...all.values()].map(g => ({ ...g, n: new Set(g.shares.map(s => s.x)).size })).sort((a, b) => b.n / b.k - a.n / a.k);
  }
  #try() {
    if (this.#found) return; this.#odd = false;
    for (const { pub, k, n, shares } of this.#groups()) if (n >= k) {
      const hit = recover(shares, k, sk => { try { return getPublicKey(sk) === pub; } catch { return false; } });
      if (hit) { this.#found = { sk: hit.secret, pub }; this.#odd = false; return; }
      this.#odd = true;
    }
  }
  /** { code, people: [{ word, name, state: 'here' | 'soon' | 'given' | 'stopped', due }], n, k: 0 until the first share is there, found, odd: there are enough, but one does not fit } */
  view() {
    const [best] = this.#groups();
    return { code: this.code, people: [...this.#friends.values()].filter(f => f.word).map(({ word, name, state, due }) => ({ word, name, state, due })), n: best?.n ?? 0, k: best?.k ?? 0, found: !!this.#found, odd: this.#odd };
  }
  /** { sk, pub, friends: [{ name, code: invite to them }] } or null */
  get found() { const x = this.#found; return x && { ...x, friends: [...this.#friends.values()].filter(f => f.pub === x.pub && f.state === 'given').map(({ name, code }) => ({ name, code })) }; }
  /** The key is here, or someone started afresh: whoever still wanted to send something need not any more. */
  async end() {
    for (const f of this.#friends.values()) if (f.state !== 'given') this.#say(f, { t: 'done' });
    await this.host.set(undefined); this.close();
  }
  close() { this.#wire?.close(); this.#sk?.fill(0); this.#found?.sk.fill(0); this.#sk = this.#found = null; }
}
