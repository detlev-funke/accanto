// Lagerfeuer: Wer in der Nähe auch am Feuer sitzt, erscheint als Funke. Läuft über die verschlüsselten Verbindungen von near.js.
//
// Begegnung: Beide zeigen den Wegwerfschlüssel ihres Feuers und vergleichen geheim ihre Interessen (psi.js). Keiner erfährt Namen, Konto oder Liste.
// Aus beiden Wegwerfschlüsseln entsteht ein Geheimnis, an dem sich die Geräte auch nach dem Wechsel der Funkkennung wiedererkennen, solange beide Feuer brennen.
// Danach treffen sie sich alle halbe Minute kurz und vergleichen geheim, ob beide ein Herz gegeben haben. Der Takt ist immer derselbe,
// sonst verriete er, wer gerade auf das Herz getippt hat. Erst bei zwei Herzen tauschen sie ihre Konten aus.
import { bytesToHex, randomBytes } from './bytes.js';
import { deriveKey, generateKey, getPublicKey, isPoint, sharedSecret } from './nostr.js';
import { Compare, Secretly } from './psi.js';

const BURN = 2 * 3600, TICK = 3000, FRESH = 75_000, FORGET = 30 * 60_000, STUCK = 30_000, MAX_SPARKS = 40, SHOWN = 12;
const LIKE = 'mag:', TALK = 'spricht:';

export class Fire {
  #sk = generateKey(); #sparks = new Map(); #talks = new Map(); #timer; #last = ''; #version = 1;
  /** near: Near; profile() → { interests, doubts: [{id, text}], languages: [id] }; people() → Kontakte in der Nähe; onchange(); onmatch(spark, link, out); onend() */
  constructor({ near, profile, people, onchange, onmatch, onend }) {
    Object.assign(this, { near, profile, people, onchange, onmatch, onend });
    this.me = getPublicKey(this.#sk); this.until = 0; this.feed();
    this.#timer = setInterval(() => this.#tick(), TICK); this.#timer.unref?.();
  }
  feed() { this.until = Math.floor(Date.now() / 1000) + BURN; this.onchange(); }
  stop() { clearInterval(this.#timer); for (const t of this.#talks.values()) clearTimeout(t.timer); this.#talks.clear(); this.#sparks.clear(); this.stopped = true; }
  /** Interessen geändert: beim nächsten Treffen neu vergleichen */
  update() { this.#version++; }

  // --- Für near.js ---
  /** Woran sich die Funken wiedererkennen. Auch Ausgeblendete: Sie sollen nichts davon merken. */
  rows() { return [...this.#sparks.values()].map(s => ({ conv: s.id, keys: [s.K], me: this.me, them: s.p, spark: s.done ? 'kontakt' : 'funke' })); }
  /** Ein Fremder ist verbunden (l: { link, out }) oder ein Funke ist wieder da (dazu conv). */
  meet(l) {
    const t = { l, spark: l.conv && this.#sparks.get(l.conv) };
    this.#talks.set(l.link, t);
    t.timer = setTimeout(() => this.near.rest(l.link, true), STUCK); t.timer.unref?.();
    if (!t.spark || t.spark.version !== this.#version) this.#greet(t);
    if (t.spark && l.out) { t.vow = this.#vow(t.spark); this.near.sendTo(l.link, { t: 'herz' }, t.vow.first()); }
  }
  lost(link) { const t = this.#talks.get(link); if (t) { clearTimeout(t.timer); t.gone = true; this.#talks.delete(link); } }
  /** Liefert false, wenn die Nachricht nicht zum Feuer gehört. */
  async message(link, head, body) {
    const t = this.#talks.get(link);
    if (!t) return true;
    if (head.t === 'feuer') {
      if (t.theirs) throw new Error('Doppelt');
      if (typeof head.p !== 'string' || !/^[0-9a-f]{64}$/.test(head.p) || !isPoint(head.p) || head.p === this.me || !this.near.proven(link, head.p, head.s) || (t.spark && t.spark.p !== head.p)) throw new Error('Feuer');
      t.theirs = head.p; if (this.near.called(link, head.id)) t.radio = head.id; // legt die andere Seite gleich auf, weiß ich trotzdem, wessen Signal das ist
      this.#greet(t); t.opened = this.#compare(t); // erst jetzt: Die Rechnung lohnt nur, wenn drüben wirklich ein Feuer brennt
      return true;
    }
    if (head.t === 'offen') {
      if (!t.compare || t.asked) throw new Error('Reihenfolge');
      t.asked = true;
      const answer = await t.compare.answer(body);
      await t.opened; // meine Eröffnung muss vor meiner Antwort ankommen
      if (t.gone) return true;
      t.answered = this.near.sendTo(link, { t: 'antwort' }, answer);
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
    if (!t.spark) return head.t === 'herz' || head.t === 'herz2' || head.t === 'herz3' ? true : false;
    const { spark, l } = t;
    if (head.t === 'herz' && !l.out && !t.vow) { t.vow = this.#vow(spark); this.near.sendTo(link, { t: 'herz2', more: !!t.greeted && !t.lit }, t.vow.second(body)); return true; }
    if (head.t === 'herz2' && l.out && t.vow && !t.vowed) {
      t.vowed = true; t.more = head.more === true; // ihr neuer Vergleich ist noch unterwegs
      const { bytes, both } = t.vow.third(body), sent = this.near.sendTo(link, { t: 'herz3' }, bytes);
      if (both) this.#match(spark, link, true); else { await sent; this.#finish(t); }
      return true;
    }
    if (head.t === 'herz3' && !l.out && t.vow && !t.vowed) { t.vowed = true; if (t.vow.done(body)) this.#match(spark, link, false); else this.#finish(t); return true; }
    return false;
  }
  /** Danach gleich wieder verbinden, dann als Kontakte. Reißt es immer wieder ab, werden die Pausen länger. */
  #match(spark, link, out) { this.near.soon(link, Math.min(1000 * 2 ** (spark.matches = (spark.matches ?? -1) + 1), 30_000)); this.onmatch(spark, link, out); }
  #vow(spark) { return new Secretly(spark.heart && !spark.hidden, `herz:${bytesToHex(spark.K)}`); }

  // --- Begegnung ---
  #greet(t) { if (t.greeted) return; t.greeted = true; this.near.sendTo(t.l.link, { t: 'feuer', id: this.near.id, p: this.me, s: this.near.prove(t.l.link, this.#sk) }); }
  async #compare(t) {
    const { interests = [], doubts = [], languages = [] } = this.profile(), version = this.#version;
    const mine = [...interests.map(x => LIKE + x.id), ...languages.map(x => TALK + x)], ask = [...mine, ...doubts.map(x => LIKE + x.id)];
    t.compare = new Compare(this.me, t.theirs, mine, [...new Set(ask)]); t.version = version; t.profile = { interests, doubts, languages };
    const opening = await t.compare.open();
    if (!t.gone) this.near.sendTo(t.l.link, { t: 'offen' }, opening);
  }
  #light(t, hits) {
    const got = new Set(hits), { interests, doubts, languages } = t.profile;
    let spark = t.spark ?? [...this.#sparks.values()].find(s => s.p === t.theirs);
    if (!spark) {
      if (this.#sparks.size >= MAX_SPARKS) this.#sparks.delete([...this.#sparks.values()].filter(s => !s.heart).sort((a, b) => a.seen - b.seen)[0]?.id);
      if (this.#sparks.size >= MAX_SPARKS) return this.near.rest(t.l.link, true);
      const id = bytesToHex(randomBytes(8));
      spark = { id, p: t.theirs, K: deriveKey(sharedSecret(this.#sk, t.theirs), 'accanto/feuer'), heart: false };
      this.#sparks.set(id, spark);
    }
    const warm = interests.filter(x => got.has(LIKE + x.id));
    Object.assign(spark, { version: t.version, seen: Date.now(), radio: this.near.idOf(t.l.link) ?? t.radio ?? spark.radio, warm, cold: doubts.filter(x => got.has(LIKE + x.id) && !warm.some(w => w.id === x.id)), languages: languages.filter(x => got.has(TALK + x)) });
    t.lit = true;
    this.onchange();
    this.#finish(t);
  }
  /** Der Anwählende legt auf, wenn alles gesagt ist. */
  #finish(t) {
    if (t.spark) { t.spark.seen = Date.now(); t.spark.radio = this.near.idOf(t.l.link) ?? t.radio ?? t.spark.radio; }
    if (!((t.greeted || t.more) && !t.lit) && !(t.spark && !t.vowed)) this.near.rest(t.l.link, t.l.out);
  }

  // --- Für die Oberfläche ---
  heart(id, on) { const s = this.#sparks.get(id); if (s && !s.hidden && !s.done) { s.heart = !!on; this.onchange(); } }
  hide(id) { const s = this.#sparks.get(id); if (s) { s.hidden = true; s.heart = false; this.onchange(); } }
  /** Aus dem Funken ist ein Kontakt geworden. Er bleibt gemerkt, falls die andere Seite es wegen eines Abrisses noch nicht weiß. true beim ersten Mal. */
  done(id, account) { const s = this.#sparks.get(id), first = !!s && !s.done; if (s) { s.done = true; s.account = account; this.onchange(); } return first; }
  /** Zwei Herzen, Karte da, aber noch kein Kontakt */
  waiting(account) { return [...this.#sparks.values()].find(s => s.account === account && !s.done); }
  /** Kontakt entfernt oder blockiert: Das alte Herz zählt nicht mehr, und an diesem Funken erkennt man mich nicht wieder. */
  forget(account) { for (const [id, s] of this.#sparks) if (s.account === account) this.#sparks.delete(id); }
  #alive(s) { return !s.hidden && !s.done && Date.now() - Math.max(s.seen, this.near.signal(s.radio)?.at ?? 0) < FRESH; }
  view() {
    const heat = radio => { const x = this.near.signal(radio); return x?.rssi === undefined ? null : Math.round(Math.min(1, Math.max(0, (x.rssi + 95) / 50)) * 20) / 20; };
    const known = this.people().map(p => ({ id: p.id, contact: true, name: p.name, heat: heat(p.radio), warm: 0, cold: 0, languages: [], heart: false }));
    const strangers = [...this.#sparks.values()].filter(s => this.#alive(s)).map(s => ({ id: s.id, contact: false, name: null, heat: heat(s.radio), warm: s.warm.length, cold: s.cold.length, languages: s.languages, heart: s.heart }))
      .sort((a, b) => b.heart - a.heart || b.warm + b.cold - a.warm - a.cold || (b.heat ?? 0) - (a.heat ?? 0));
    return { on: true, until: this.until, people: [...known, ...strangers].slice(0, SHOWN) };
  }
  #tick() {
    if (Date.now() / 1000 >= this.until) return this.onend();
    for (const [id, s] of this.#sparks) if (Date.now() - Math.max(s.seen, this.near.signal(s.radio)?.at ?? 0) > FORGET) this.#sparks.delete(id);
    const now = JSON.stringify(this.view().people);
    if (now !== this.#last) { this.#last = now; this.onchange(); }
  }
}
