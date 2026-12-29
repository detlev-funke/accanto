// Campfire: anyone nearby who is also sitting by the fire appears as a spark. Runs over the encrypted connections of near.js.
//
// Encounter: both show the throwaway key of their fire and secretly compare their languages and broad areas such as music or sport (psi.js).
// Individual categories do not appear here at all: even a modified app cannot guess them. They only travel after both have waved, along with the name (karte).
// Anyone who wants to (openTopics) shows their exact categories to everyone by the fire beforehand. Only their ids travel: free text from strangers appears nowhere.
// The two throwaway keys yield a secret by which the devices recognise each other even after the radio ID changes, as long as both fires are burning.
// After that they secretly compare every two seconds whether both have waved. The beat is always the same, otherwise it would reveal who has just
// tapped “Wave”. Only when both wave do they give their names and can write to each other over Bluetooth, still under the throwaway keys. They only exchange accounts once both want to (messenger.js). If many are sitting by the fire, only some connections stay open; the others
// meet briefly every half minute, and immediately when someone looks at a spark.
import { bytesToHex, randomBytes } from './bytes.js';
import { CATALOG } from './interests.js';
import { deriveKey, generateKey, getPublicKey, isPoint, sharedSecret } from './nostr.js';
import { Compare, Secretly } from './psi.js';

const TICK = 3000, FRESH = 75_000, FORGET = 30 * 60_000, STUCK = 30_000, START = 10_000, SETTLE = 1500, MINUTE = 60_000, COMPARES = 3, ALL_COMPARES = 40, SLOWLY = 1500, TRIES = 3, BEAT = 2000, CALM_BEAT = 4000, STALL = 15_000, HOLD = 3, LINGER = 10_000, MAX_SPARKS = 40, SHOWN = 12, FOUND = 15_000;
const LIKE = 'mag:', TALK = 'spricht:', OPEN = 40;
const catalog = new Map(CATALOG.map(({ id, text }) => [id, { id, text }]));
const topicIds = list => Array.isArray(list) ? [...new Set(list.slice(0, OPEN).filter(x => typeof x === 'string' && x.length <= 60))] : [];

/** Signal → 0 far … 1 very close, null unknown */
export const warmth = x => x?.rssi === undefined ? null : Math.round(Math.min(1, Math.max(0, (x.rssi + 95) / 50)) * 20) / 20;

export class Fire {
  #sk; #compared = new Map(); #opened = []; #queue = new Set(); #updates = []; #sparks = new Map(); #talks = new Map(); #timer; #last = ''; #version = 1; #looked = null;
  /** near: Near; minutes() → how long it burns; profile() → { areas: [id], languages: [id], topics: [{id, text}], open: do I show topics to everyone? }; people() → contacts nearby; name(contact); onchange(); onmatch(spark, link, out); onrefused(); onend() */
  constructor({ near, minutes = () => 120, profile, people, name, onchange, onmatch, onrefused, onend, calm = () => false }) {
    Object.assign(this, { near, minutes, profile, people, name, onchange, onmatch, onrefused, onend, calm });
    this.#renew(); this.until = 0; this.feed();
    this.#timer = setInterval(() => this.#tick(), TICK); this.#timer.unref?.();
  }
  /** The chosen duration starts again from now. */
  feed() { this.burn = Math.min(480, Math.max(1, Number(this.minutes()) || 120)) * 60; this.until = Math.floor(Date.now() / 1000) + this.burn; this.onchange(); }
  /** Keep burning under a new key. Known sparks keep the one they know me by. */
  #renew() { this.#sk = generateKey(); this.me = getPublicKey(this.#sk); }
  get size() { return this.#sparks.size; }
  stop() { clearInterval(this.#timer); clearTimeout(this.changing); clearTimeout(this.serving); this.#queue.clear(); for (const t of this.#talks.values()) { clearTimeout(t.timer); clearTimeout(t.beat); } this.#talks.clear(); this.#sparks.clear(); this.stopped = true; }
  /** Areas, languages or openly shown categories changed: wait briefly in case more follows, then meet again and compare anew. After that at most once a minute, see #allowed. */
  update() {
    const themen = this.#open(); // what is shown openly needs no comparison: say it right away, even if it is to be hidden again
    for (const [link, t] of this.#talks) if ((t.greeted || t.begun) && t.told !== themen.join()) { t.told = themen.join(); this.near.sendTo(link, { t: 'themen', themen }); }
    clearTimeout(this.changing);
    this.changing = setTimeout(() => { this.#updates = [Date.now()]; this.#version++; for (const t of this.#talks.values()) if (t.held) this.#anew(t); }, Math.max(SETTLE, this.#updates.length ? this.#updates[0] + MINUTE - Date.now() : 0));
    this.changing.unref?.();
  }
  /** Every comparison costs computing time. Without a limit, a modified app could keep the device busy all the time. */
  #recent(p) { const list = (this.#compared.get(p) ?? []).filter(x => Date.now() - x < MINUTE); if (list.length) this.#compared.set(p, list); else this.#compared.delete(p); return list; }
  /** Only counts once I have answered. A Bluetooth drop before that costs nothing. */
  #count(p) { for (const k of [...this.#compared.keys()]) this.#recent(k); this.#compared.set(p, [...this.#recent(p), Date.now()]); }
  /** When it gets crowded, things go on more slowly, and who is next is drawn by lot. Otherwise a troublemaker with ever new keys would lock everyone else out. */
  #serve(t) {
    const now = Date.now();
    this.#opened = this.#opened.filter(x => now - x < MINUTE);
    if (t.spark || this.#opened.length < ALL_COMPARES) { this.#greet(t); t.opened = this.#compare(t); return; }
    this.#queue.add(t);
    this.serving ??= setTimeout(() => {
      this.serving = null;
      const waiting = [...this.#queue].filter(x => !x.gone), next = waiting[Math.floor(Math.random() * waiting.length)];
      this.#queue = new Set(waiting.filter(x => x !== next));
      if (next) { this.#greet(next); next.opened = this.#compare(next); }
      const [rest] = this.#queue; if (rest) this.#serve(rest);
    }, SLOWLY);
    this.serving.unref?.();
  }
  #anew({ l: { link } }) { this.near.soon(link, 500); this.near.sendTo(link, { t: 'gleich' }).then(() => this.near.rest(link, true)); }

  // --- For near.js ---
  /** How the sparks recognise each other. Hidden ones too: they should not notice anything. */
  rows() { return [...this.#sparks.values()].map(s => ({ conv: s.id, keys: [s.K], me: s.me, them: s.p, spark: s.done ? 'kontakt' : 'funke' })); }
  /** A stranger is connected (l: { link, out }) or a spark is back (conv as well). */
  meet(l) {
    const t = { l, spark: l.conv && this.#sparks.get(l.conv) };
    t.sk = t.spark?.sk ?? this.#sk; t.me = t.spark?.me ?? this.me;
    this.#talks.set(l.link, t);
    t.timer = setTimeout(() => this.near.rest(l.link, true), t.spark ? START : STUCK); t.timer.unref?.(); // whoever just stays silent makes room
    if (t.spark && (t.spark.version === this.#version || Date.now() < (t.spark.later ?? 0))) this.#ready(t); else this.#greet(t);
  }
  lost(link) { const t = this.#talks.get(link); if (t) { clearTimeout(t.timer); clearTimeout(t.beat); t.gone = true; this.#talks.delete(link); } }
  /** Returns false if the message does not belong to the fire. */
  async message(link, head, body) {
    const t = this.#talks.get(link);
    if (!t) return true;
    if (head.t === 'feuer') {
      if (t.theirs) throw new Error('duplicate');
      if (typeof head.p !== 'string' || !/^[0-9a-f]{64}$/.test(head.p) || !isPoint(head.p) || head.p === t.me || !this.near.proven(link, head.p, head.s) || (t.spark && t.spark.p !== head.p)) throw new Error('fire');
      t.open = topicIds(head.themen); if (t.spark) t.spark.open = t.open;
      if (this.#recent(head.p).length >= COMPARES) {
        if (!t.spark) { this.near.rest(link, true); return true; }
        t.theirs = head.p; t.later = true; this.near.sendTo(link, { t: 'spaeter' }); if (!t.ready) this.#ready(t); // carry on with the old state: this must not affect the waving
        return true;
      }
      t.theirs = head.p; if (this.near.called(link, head.id)) t.radio = head.id; // if the other side hangs up right away, I still know whose signal this is
      this.#serve(t); // only now: the computation is only worth it if a fire is really burning on the other side
      return true;
    }
    if (head.t === 'themen') { t.open = topicIds(head.themen); if (t.spark) { t.spark.open = t.open; this.onchange(); } return true; }
    if (head.t === 'spaeter') { if (t.spark && !t.later && !t.lit) { t.later = true; t.spark.later = Date.now() + MINUTE; if (!t.ready) this.#ready(t); } return true; }
    if (t.later && (head.t === 'offen' || head.t === 'antwort')) return true;
    if (head.t === 'offen') {
      if (!t.compare || t.asked) throw new Error('order');
      t.asked = true;
      const answer = await t.compare.answer(body);
      await t.opened; // my opening must arrive before my answer
      if (t.gone) return true;
      this.#count(t.theirs); t.answered = this.near.sendTo(link, { t: 'antwort' }, answer);
      return true;
    }
    if (head.t === 'antwort') {
      if (!t.compare || t.compared) throw new Error('order');
      t.compared = true;
      const hits = await t.compare.result(body);
      if (!await t.answered || this.stopped) return true;
      this.#light(t, hits);
      return true;
    }
    if (head.t === 'glut') { if (!t.theirReady) { t.theirReady = true; this.#begin(t); } return true; }
    if (!t.spark) return head.t === 'herz' || head.t === 'herz2' || head.t === 'herz3' ? true : false;
    const { spark, l } = t;
    if (head.t === 'gleich') { this.near.soon(link, 500); return true; }
    if (['herz', 'herz2', 'herz3'].includes(head.t) && (t.matched || !t.begun)) return true;
    if (head.t === 'herz' && !l.out && (!t.vow || t.vowed)) {
      if (Date.now() - (t.last ?? 0) < 300) return true; // only someone out to cause trouble asks this quickly
      t.last = Date.now(); t.vowed = false; t.vow = this.#vow(spark); this.near.sendTo(link, { t: 'herz2' }, t.vow.second(body)); return true;
    }
    if (head.t === 'herz2' && l.out && t.vow && !t.vowed) {
      t.vowed = true;
      const { bytes, both } = t.vow.third(body), sent = this.near.sendTo(link, { t: 'herz3' }, bytes);
      if (both) this.#match(t, true); else { await sent; this.#finish(t); }
      return true;
    }
    if (head.t === 'herz3' && !l.out && t.vow && !t.vowed) { t.vowed = true; if (t.vow.done(body)) this.#match(t, false); else this.#finish(t); return true; }
    return false;
  }
  /** Reconnect right afterwards, then as contacts. If it keeps dropping, the pauses get longer. */
  #match(t, out) {
    const { spark, l: { link } } = t;
    t.matched = true; clearTimeout(t.beat); clearTimeout(t.timer);
    // They always say yes but never become a contact: then they do not get my card again, and I am told.
    if (!spark.done && (spark.shown = (spark.shown ?? 0) + 1) > TRIES) return this.#refuse(spark, link);
    t.timer = setTimeout(() => this.near.rest(link, true), STUCK); t.timer.unref?.();
    this.near.soon(link, Math.min(1000 * 2 ** (spark.matches = (spark.matches ?? -1) + 1), 30_000)); this.onmatch(spark, link, out);
  }
  #refuse(spark, link) { Object.assign(spark, { heart: false, shown: 0 }); this.near.rest(link, true); this.onrefused(); this.onchange(); }
  #vow(spark) { return new Secretly(spark.heart && !spark.hidden, `herz:${bytesToHex(spark.K)}`); }

  // --- Encounter ---
  #ready(t) { t.ready = true; this.near.sendTo(t.l.link, { t: 'glut' }); this.#begin(t); }
  /** Both know the other's spark: from now on the beat is running. */
  #begin(t) {
    if (!t.ready || !t.theirReady || t.begun || t.gone) return;
    t.begun = true; this.near.adopt(t.l.link, t.spark.id, t.spark.K);
    if (t.l.out) this.#beat(t);
  }
  #beat(t) {
    if (t.gone || t.matched) return;
    if (!t.vow || t.vowed) { t.vowed = false; t.vow = this.#vow(t.spark); this.near.sendTo(t.l.link, { t: 'herz' }, t.vow.first()); }
    t.beat = setTimeout(() => this.#beat(t), this.calm() ? CALM_BEAT : BEAT); t.beat.unref?.();
  }
  /** ids of the categories I show to everyone */
  #open() { const { topics, open } = this.profile(); return open ? topics.slice(0, OPEN).map(x => x.id) : []; }
  #greet(t) { if (t.greeted) return; t.greeted = true; const themen = this.#open(); t.told = themen.join(); this.near.sendTo(t.l.link, { t: 'feuer', id: this.near.id, p: t.me, s: this.near.prove(t.l.link, t.sk), ...themen.length && { themen } }); }
  async #compare(t) {
    const { areas, languages } = this.profile(), mine = [...areas.map(x => LIKE + x), ...languages.map(x => TALK + x)];
    t.compare = new Compare(t.me, t.theirs, mine, mine); t.version = this.#version; t.profile = { areas, languages };
    const opening = await t.compare.open(() => t.gone);
    if (!t.gone && !t.spark) this.#opened.push(Date.now()); // whoever hangs up again right away does not count
    if (!t.gone) this.near.sendTo(t.l.link, { t: 'offen' }, opening);
  }
  #light(t, hits) {
    const got = new Set(hits), { areas, languages } = t.profile;
    let spark = t.spark ?? [...this.#sparks.values()].find(s => s.p === t.theirs), old = null;
    if (spark && spark.me !== t.me) { old = spark; spark = null; this.#sparks.delete(old.id); } // knows me under a new key by now
    if (!spark) {
      if (this.#sparks.size >= MAX_SPARKS) this.#sparks.delete([...this.#sparks.values()].filter(s => !s.heart).sort((a, b) => a.seen - b.seen)[0]?.id);
      if (this.#sparks.size >= MAX_SPARKS) return this.near.rest(t.l.link, true);
      const id = bytesToHex(randomBytes(8));
      spark = { id, p: t.theirs, sk: t.sk, me: t.me, K: deriveKey(sharedSecret(t.sk, t.theirs), 'accanto/feuer'), heart: !!old?.heart, hidden: !!old?.hidden };
      this.#sparks.set(id, spark);
    }
    Object.assign(spark, { version: t.version, open: t.open, later: 0, seen: Date.now(), radio: this.near.idOf(t.l.link) ?? t.radio ?? spark.radio, areas: areas.filter(x => got.has(LIKE + x)), languages: languages.filter(x => got.has(TALK + x)) });
    t.lit = true; t.spark = spark;
    this.onchange();
    if (!t.ready && !t.gone) this.#ready(t);
  }
  /** A round is over: keep the connection or make room? Waving does not count here, that would be visible from outside. */
  #finish(t) {
    t.spark.seen = t.round = Date.now(); t.spark.radio = this.near.idOf(t.l.link) ?? t.radio ?? t.spark.radio;
    if (t.greeted && !t.lit && !t.later) return;
    if (t.spark.version !== this.#version && Date.now() >= (t.spark.later ?? 0)) return this.#anew(t); // something changed in the meantime
    if (!t.held && this.#held().length < this.#room()) t.held = true;
    if (t.held || t.spark.id === this.#looked) clearTimeout(t.timer); else this.near.pause(t.l.link);
  }
  #held() { return [...this.#talks].filter(([, t]) => t.held); }
  #room() { return Math.max(0, Math.min(HOLD, 5 - this.near.peers().length)); } // there must be room left for contacts and short meetings
  /** I am looking at this spark right now: connect immediately and stay connected. null: no longer. */
  look(id) {
    clearTimeout(this.lingering);
    if (id) { this.#looked = id; this.#reach(); } else { this.lingering = setTimeout(() => { this.#looked = null; }, LINGER); this.lingering.unref?.(); }
  }
  #reach() {
    const s = this.#sparks.get(this.#looked);
    if (s && !s.done && Date.now() - (this.near.signal(s.radio)?.at ?? 0) < STALL && ![...this.#talks.values()].some(t => t.spark === s)) this.near.call(s.radio);
  }

  // --- For the UI ---
  heart(id, on) { const s = this.#sparks.get(id); if (s && !s.hidden && !s.done) { s.heart = !!on; this.onchange(); } }
  hide(id) { const s = this.#sparks.get(id); if (s) { s.hidden = true; s.heart = false; this.onchange(); } }
  /** The spark has become a contact. It stays remembered in case the other side does not know yet because of a drop. true the first time. */
  done(id, account) { const s = this.#sparks.get(id), first = !!s && !s.done; if (s) { s.done = true; if (first) s.doneAt = Date.now(); s.account = account; this.onchange(); } return first; }
  rename(from, to) { for (const s of this.#sparks.values()) if (s.account === from) s.account = to; }
  /** Contact removed or blocked: the old wave no longer counts, and I am not recognised again at this fire. */
  forget(account) {
    for (const [id, s] of this.#sparks) if (s.account === account) { this.near.part(id); this.#sparks.delete(id); }
    this.#renew();
  }
  #alive(s) { return !s.hidden && !s.done && Date.now() - Math.max(s.seen, this.near.signal(s.radio)?.at ?? 0) < FRESH; }
  /** What a spark shows openly, things in common first. Self-written ones only if I have them too: otherwise strangers could write anything they like on my screen this way. */
  #topics(s, mine) { return (s.open ?? []).map(id => ({ ...mine.get(id) ?? catalog.get(id), both: mine.has(id) })).filter(x => x.id).sort((a, b) => b.both - a.both); }
  view() {
    const mine = new Map(this.profile().topics.map(({ id, text }) => [id, { id, text }]));
    const heat = radio => warmth(this.near.signal(radio));
    const people = this.people();
    // Just found, but the connection as a contact is not up yet: do not let them vanish briefly
    for (const s of this.#sparks.values()) if (s.done && Date.now() - s.doneAt < FOUND && !people.some(p => p.id === s.account)) people.push({ id: s.account, name: this.name(s.account), radio: s.radio });
    const known = people.map(p => ({ id: p.id, contact: true, name: p.name, heat: heat(p.radio), areas: [], languages: [], topics: [], heart: false }));
    const strangers = [...this.#sparks.values()].filter(s => this.#alive(s)).map(s => ({ id: s.id, contact: false, name: null, heat: heat(s.radio), areas: s.areas, languages: s.languages, topics: this.#topics(s, mine), heart: s.heart }))
      .sort((a, b) => b.heart - a.heart || b.topics.filter(x => x.both).length - a.topics.filter(x => x.both).length || b.areas.length - a.areas.length || (b.heat ?? 0) - (a.heat ?? 0));
    return { on: true, until: this.until, burn: this.burn, people: [...known, ...strangers].slice(0, SHOWN) };
  }
  #tick() {
    if (Date.now() / 1000 >= this.until) return this.onend();
    for (const [id, s] of this.#sparks) if (Date.now() - Math.max(s.seen, this.near.signal(s.radio)?.at ?? 0) > FORGET) this.#sparks.delete(id);
    for (const [link, t] of this.#talks) if (t.round && !t.matched && Date.now() - t.round > STALL) this.near.rest(link, true);
    for (const [link, t] of this.#held().slice(this.#room())) { t.held = false; if (t.spark.id !== this.#looked) this.near.rest(link, true); }
    this.#reach();
    if (this.calm()) return;
    const now = JSON.stringify(this.view().people);
    if (now !== this.#last) { this.#last = now; this.onchange(); }
  }
}
