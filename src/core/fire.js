// Lagerfeuer: Wer in der Nähe auch am Feuer sitzt, erscheint als Funke. Läuft über die verschlüsselten Verbindungen von near.js.
//
// Begegnung: Beide zeigen den Wegwerfschlüssel ihres Feuers und vergleichen geheim ihre Sprachen und groben Bereiche wie Musik oder Sport (psi.js).
// Einzelne Kategorien kommen hier gar nicht vor: Auch eine veränderte App kann sie nicht erraten. Sie reisen erst nach beidseitigem Winken mit dem Namen (karte).
// Wer möchte (openTopics), zeigt seine genauen Kategorien schon vorher allen am Feuer. Es reisen nur ihre ids: Freier Text von Fremden erscheint nirgends.
// Aus beiden Wegwerfschlüsseln entsteht ein Geheimnis, an dem sich die Geräte auch nach dem Wechsel der Funkkennung wiedererkennen, solange beide Feuer brennen.
// Danach vergleichen sie alle zwei Sekunden geheim, ob beide gewunken haben. Der Takt ist immer derselbe, sonst verriete er, wer gerade
// auf „Zuwinken“ getippt hat. Erst wenn beide winken, nennen sie ihre Namen und können sich über Funk schreiben, weiter unter den Wegwerfschlüsseln. Konten tauschen sie erst aus, wenn beide es wollen (messenger.js). Sitzen viele am Feuer, bleiben nur einige Verbindungen offen; die anderen
// treffen sich alle halbe Minute kurz, und sofort, wenn sich jemand einen Funken ansieht.
import { bytesToHex, randomBytes } from './bytes.js';
import { CATALOG } from './interests.js';
import { deriveKey, generateKey, getPublicKey, isPoint, sharedSecret } from './nostr.js';
import { Compare, Secretly } from './psi.js';

const TICK = 3000, FRESH = 75_000, FORGET = 30 * 60_000, STUCK = 30_000, START = 10_000, SETTLE = 1500, MINUTE = 60_000, COMPARES = 3, ALL_COMPARES = 40, SLOWLY = 1500, TRIES = 3, BEAT = 2000, CALM_BEAT = 4000, STALL = 15_000, HOLD = 3, LINGER = 10_000, MAX_SPARKS = 40, SHOWN = 12, FOUND = 15_000;
const LIKE = 'mag:', TALK = 'spricht:', OPEN = 40;
const catalog = new Map(CATALOG.map(({ id, text }) => [id, { id, text }]));
const topicIds = list => Array.isArray(list) ? [...new Set(list.slice(0, OPEN).filter(x => typeof x === 'string' && x.length <= 60))] : [];

/** Signal → 0 fern … 1 ganz nah, null unbekannt */
export const warmth = x => x?.rssi === undefined ? null : Math.round(Math.min(1, Math.max(0, (x.rssi + 95) / 50)) * 20) / 20;

export class Fire {
  #sk; #compared = new Map(); #opened = []; #queue = new Set(); #updates = []; #sparks = new Map(); #talks = new Map(); #timer; #last = ''; #version = 1; #looked = null;
  /** near: Near; minutes() → wie lange es brennt; profile() → { areas: [id], languages: [id], topics: [{id, text}], open: zeige ich topics allen? }; people() → Kontakte in der Nähe; name(Kontakt); onchange(); onmatch(spark, link, out); onrefused(); onend() */
  constructor({ near, minutes = () => 120, profile, people, name, onchange, onmatch, onrefused, onend, calm = () => false }) {
    Object.assign(this, { near, minutes, profile, people, name, onchange, onmatch, onrefused, onend, calm });
    this.#renew(); this.until = 0; this.feed();
    this.#timer = setInterval(() => this.#tick(), TICK); this.#timer.unref?.();
  }
  /** Die gewählte Dauer läuft ab jetzt neu. */
  feed() { this.burn = Math.min(480, Math.max(1, Number(this.minutes()) || 120)) * 60; this.until = Math.floor(Date.now() / 1000) + this.burn; this.onchange(); }
  /** Unter neuem Schlüssel weiterbrennen. Bekannte Funken behalten den, unter dem sie mich kennen. */
  #renew() { this.#sk = generateKey(); this.me = getPublicKey(this.#sk); }
  get size() { return this.#sparks.size; }
  stop() { clearInterval(this.#timer); clearTimeout(this.changing); clearTimeout(this.serving); this.#queue.clear(); for (const t of this.#talks.values()) { clearTimeout(t.timer); clearTimeout(t.beat); } this.#talks.clear(); this.#sparks.clear(); this.stopped = true; }
  /** Bereiche, Sprachen oder offen gezeigte Kategorien geändert: kurz warten, ob noch etwas dazukommt, dann noch einmal treffen und neu vergleichen. Danach höchstens einmal in der Minute, siehe #allowed. */
  update() {
    const themen = this.#open(); // offen Gezeigtes braucht keinen Vergleich: gleich sagen, auch wenn es wieder verborgen sein soll
    for (const [link, t] of this.#talks) if ((t.greeted || t.begun) && t.told !== themen.join()) { t.told = themen.join(); this.near.sendTo(link, { t: 'themen', themen }); }
    clearTimeout(this.changing);
    this.changing = setTimeout(() => { this.#updates = [Date.now()]; this.#version++; for (const t of this.#talks.values()) if (t.held) this.#anew(t); }, Math.max(SETTLE, this.#updates.length ? this.#updates[0] + MINUTE - Date.now() : 0));
    this.changing.unref?.();
  }
  /** Jeder Vergleich kostet Rechenzeit. Ohne Grenze hielte eine veränderte App das Gerät dauernd beschäftigt. */
  #recent(p) { const list = (this.#compared.get(p) ?? []).filter(x => Date.now() - x < MINUTE); if (list.length) this.#compared.set(p, list); else this.#compared.delete(p); return list; }
  /** Zählt erst, wenn ich geantwortet habe. Ein Funkabriss davor kostet nichts. */
  #count(p) { for (const k of [...this.#compared.keys()]) this.#recent(k); this.#compared.set(p, [...this.#recent(p), Date.now()]); }
  /** Bei großem Andrang geht es langsamer weiter, und wer dran ist, entscheidet das Los. Sonst sperrte ein Störer mit immer neuen Schlüsseln alle anderen aus. */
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

  // --- Für near.js ---
  /** Woran sich die Funken wiedererkennen. Auch Ausgeblendete: Sie sollen nichts davon merken. */
  rows() { return [...this.#sparks.values()].map(s => ({ conv: s.id, keys: [s.K], me: s.me, them: s.p, spark: s.done ? 'kontakt' : 'funke' })); }
  /** Ein Fremder ist verbunden (l: { link, out }) oder ein Funke ist wieder da (dazu conv). */
  meet(l) {
    const t = { l, spark: l.conv && this.#sparks.get(l.conv) };
    t.sk = t.spark?.sk ?? this.#sk; t.me = t.spark?.me ?? this.me;
    this.#talks.set(l.link, t);
    t.timer = setTimeout(() => this.near.rest(l.link, true), t.spark ? START : STUCK); t.timer.unref?.(); // wer nur schweigt, macht Platz
    if (t.spark && (t.spark.version === this.#version || Date.now() < (t.spark.later ?? 0))) this.#ready(t); else this.#greet(t);
  }
  lost(link) { const t = this.#talks.get(link); if (t) { clearTimeout(t.timer); clearTimeout(t.beat); t.gone = true; this.#talks.delete(link); } }
  /** Liefert false, wenn die Nachricht nicht zum Feuer gehört. */
  async message(link, head, body) {
    const t = this.#talks.get(link);
    if (!t) return true;
    if (head.t === 'feuer') {
      if (t.theirs) throw new Error('Doppelt');
      if (typeof head.p !== 'string' || !/^[0-9a-f]{64}$/.test(head.p) || !isPoint(head.p) || head.p === t.me || !this.near.proven(link, head.p, head.s) || (t.spark && t.spark.p !== head.p)) throw new Error('Feuer');
      t.open = topicIds(head.themen); if (t.spark) t.spark.open = t.open;
      if (this.#recent(head.p).length >= COMPARES) {
        if (!t.spark) { this.near.rest(link, true); return true; }
        t.theirs = head.p; t.later = true; this.near.sendTo(link, { t: 'spaeter' }); if (!t.ready) this.#ready(t); // mit dem alten Stand weiter: Am Winken darf das nichts ändern
        return true;
      }
      t.theirs = head.p; if (this.near.called(link, head.id)) t.radio = head.id; // legt die andere Seite gleich auf, weiß ich trotzdem, wessen Signal das ist
      this.#serve(t); // erst jetzt: Die Rechnung lohnt nur, wenn drüben wirklich ein Feuer brennt
      return true;
    }
    if (head.t === 'themen') { t.open = topicIds(head.themen); if (t.spark) { t.spark.open = t.open; this.onchange(); } return true; }
    if (head.t === 'spaeter') { if (t.spark && !t.later && !t.lit) { t.later = true; t.spark.later = Date.now() + MINUTE; if (!t.ready) this.#ready(t); } return true; }
    if (t.later && (head.t === 'offen' || head.t === 'antwort')) return true;
    if (head.t === 'offen') {
      if (!t.compare || t.asked) throw new Error('Reihenfolge');
      t.asked = true;
      const answer = await t.compare.answer(body);
      await t.opened; // meine Eröffnung muss vor meiner Antwort ankommen
      if (t.gone) return true;
      this.#count(t.theirs); t.answered = this.near.sendTo(link, { t: 'antwort' }, answer);
      return true;
    }
    if (head.t === 'antwort') {
      if (!t.compare || t.compared) throw new Error('Reihenfolge');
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
      if (Date.now() - (t.last ?? 0) < 300) return true; // so schnell fragt nur, wer stören will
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
  /** Danach gleich wieder verbinden, dann als Kontakte. Reißt es immer wieder ab, werden die Pausen länger. */
  #match(t, out) {
    const { spark, l: { link } } = t;
    t.matched = true; clearTimeout(t.beat); clearTimeout(t.timer);
    // Sie sagt immer Ja, wird aber nie ein Kontakt: Dann bekommt sie meine Karte nicht noch einmal, und ich erfahre es.
    if (!spark.done && (spark.shown = (spark.shown ?? 0) + 1) > TRIES) return this.#refuse(spark, link);
    t.timer = setTimeout(() => this.near.rest(link, true), STUCK); t.timer.unref?.();
    this.near.soon(link, Math.min(1000 * 2 ** (spark.matches = (spark.matches ?? -1) + 1), 30_000)); this.onmatch(spark, link, out);
  }
  #refuse(spark, link) { Object.assign(spark, { heart: false, shown: 0 }); this.near.rest(link, true); this.onrefused(); this.onchange(); }
  #vow(spark) { return new Secretly(spark.heart && !spark.hidden, `herz:${bytesToHex(spark.K)}`); }

  // --- Begegnung ---
  #ready(t) { t.ready = true; this.near.sendTo(t.l.link, { t: 'glut' }); this.#begin(t); }
  /** Beide kennen den Funken des anderen: Ab jetzt schlägt der Takt. */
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
  /** ids der Kategorien, die ich allen zeige */
  #open() { const { topics, open } = this.profile(); return open ? topics.slice(0, OPEN).map(x => x.id) : []; }
  #greet(t) { if (t.greeted) return; t.greeted = true; const themen = this.#open(); t.told = themen.join(); this.near.sendTo(t.l.link, { t: 'feuer', id: this.near.id, p: t.me, s: this.near.prove(t.l.link, t.sk), ...themen.length && { themen } }); }
  async #compare(t) {
    const { areas, languages } = this.profile(), mine = [...areas.map(x => LIKE + x), ...languages.map(x => TALK + x)];
    t.compare = new Compare(t.me, t.theirs, mine, mine); t.version = this.#version; t.profile = { areas, languages };
    const opening = await t.compare.open(() => t.gone);
    if (!t.gone && !t.spark) this.#opened.push(Date.now()); // wer gleich wieder auflegt, zählt nicht
    if (!t.gone) this.near.sendTo(t.l.link, { t: 'offen' }, opening);
  }
  #light(t, hits) {
    const got = new Set(hits), { areas, languages } = t.profile;
    let spark = t.spark ?? [...this.#sparks.values()].find(s => s.p === t.theirs), old = null;
    if (spark && spark.me !== t.me) { old = spark; spark = null; this.#sparks.delete(old.id); } // kennt mich inzwischen unter neuem Schlüssel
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
  /** Eine Runde ist um: Verbindung halten oder Platz machen? Winken zählt dabei nicht, das wäre von außen zu sehen. */
  #finish(t) {
    t.spark.seen = t.round = Date.now(); t.spark.radio = this.near.idOf(t.l.link) ?? t.radio ?? t.spark.radio;
    if (t.greeted && !t.lit && !t.later) return;
    if (t.spark.version !== this.#version && Date.now() >= (t.spark.later ?? 0)) return this.#anew(t); // inzwischen etwas geändert
    if (!t.held && this.#held().length < this.#room()) t.held = true;
    if (t.held || t.spark.id === this.#looked) clearTimeout(t.timer); else this.near.pause(t.l.link);
  }
  #held() { return [...this.#talks].filter(([, t]) => t.held); }
  #room() { return Math.max(0, Math.min(HOLD, 5 - this.near.peers().length)); } // für Kontakte und kurze Treffen muss Platz bleiben
  /** Diesen Funken sehe ich mir gerade an: sofort verbinden und verbunden bleiben. null: nicht mehr. */
  look(id) {
    clearTimeout(this.lingering);
    if (id) { this.#looked = id; this.#reach(); } else { this.lingering = setTimeout(() => { this.#looked = null; }, LINGER); this.lingering.unref?.(); }
  }
  #reach() {
    const s = this.#sparks.get(this.#looked);
    if (s && !s.done && Date.now() - (this.near.signal(s.radio)?.at ?? 0) < STALL && ![...this.#talks.values()].some(t => t.spark === s)) this.near.call(s.radio);
  }

  // --- Für die Oberfläche ---
  heart(id, on) { const s = this.#sparks.get(id); if (s && !s.hidden && !s.done) { s.heart = !!on; this.onchange(); } }
  hide(id) { const s = this.#sparks.get(id); if (s) { s.hidden = true; s.heart = false; this.onchange(); } }
  /** Aus dem Funken ist ein Kontakt geworden. Er bleibt gemerkt, falls die andere Seite es wegen eines Abrisses noch nicht weiß. true beim ersten Mal. */
  done(id, account) { const s = this.#sparks.get(id), first = !!s && !s.done; if (s) { s.done = true; if (first) s.doneAt = Date.now(); s.account = account; this.onchange(); } return first; }
  rename(from, to) { for (const s of this.#sparks.values()) if (s.account === from) s.account = to; }
  /** Kontakt entfernt oder blockiert: Das alte Winken zählt nicht mehr, und an diesem Feuer erkennt man mich nicht wieder. */
  forget(account) {
    for (const [id, s] of this.#sparks) if (s.account === account) { this.near.part(id); this.#sparks.delete(id); }
    this.#renew();
  }
  #alive(s) { return !s.hidden && !s.done && Date.now() - Math.max(s.seen, this.near.signal(s.radio)?.at ?? 0) < FRESH; }
  /** Was ein Funke offen zeigt, Gemeinsames zuerst. Selbst Geschriebenes nur, wenn ich es auch habe: Sonst könnten Fremde mir so Beliebiges auf den Bildschirm schreiben. */
  #topics(s, mine) { return (s.open ?? []).map(id => ({ ...mine.get(id) ?? catalog.get(id), both: mine.has(id) })).filter(x => x.id).sort((a, b) => b.both - a.both); }
  view() {
    const mine = new Map(this.profile().topics.map(({ id, text }) => [id, { id, text }]));
    const heat = radio => warmth(this.near.signal(radio));
    const people = this.people();
    // Gerade gefunden, die Verbindung als Kontakt steht aber noch nicht: nicht kurz verschwinden lassen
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
