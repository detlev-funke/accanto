// Freunde finden: Wer mitmacht, sieht die anderen, die mitmachen, für eine begrenzte Zeit.
//
// Jeder meldet flüchtig (nirgends gespeichert) „ich bin dabei“. Seinen Ort verschlüsselt er einzeln für jeden, der selbst gerade mitmacht und seit
// mindestens zwei Sekunden bei ihm zu sehen ist. Wer nur zuschaut, bekommt nichts, und niemand holt sich im Vorbeihuschen einen Ort.
// Die Einträge tragen keine Namen. Es sind immer gleich viele und gleich lange, der Rest ist Zufall, und der Takt ist fest: So verrät weder die Länge
// noch die Häufigkeit, wer mitmacht und ob sich jemand bewegt. Orte liegen nur im Arbeitsspeicher und enden mit der App.
//
// Meldung: { on: 1 | 0, s: Zufallszahl dieser Teilnahme, n: fortlaufend, to: [Eintrag] }. Eintrag: { r: s des Empfängers, lat, lon, acc, age }.
// An r erkennt der Empfänger, dass der Ort seiner jetzigen Teilnahme gilt und keine alte Meldung noch einmal eingespielt wurde.
import { bytesToHex, randomBytes } from './bytes.js';
import { bearing, distance, isPlace } from './geo.js';

const TICK = 2500, EAGER = 20_000, PACE = 7500, PROVE = 2000, HERE = 90_000, FORGET = 10 * 60_000, LEFT = 60_000, MAX = 12 * 3600, LENGTH = 160, MOST = 32;
/** Ende einer Einladung; from: wann sie geschrieben wurde. 1 = abgelaufen */
export function cleanUntil(until, from, now = Date.now() / 1000) { return !Number.isFinite(until) || from > now + 600 ? 1 : Math.min(Math.max(until, from), Math.min(from, now) + MAX); }

export class Finder {
  #rooms = new Map(); #fix = null; #timer = null;
  /** seal/open(pubkey, text): nur für diese Person; noise(text): sieht genauso aus, niemand kann es lesen; send(conv, objekt); allowed(conv) → [pubkey]; slots(conv): so viele Einträge; heat(pubkey) → 0…1 oder null; onchange(conv) */
  constructor(ways) { Object.assign(this, ways); }
  active() { return [...this.#rooms.keys()]; }

  start(conv, until) {
    const room = this.#rooms.get(conv);
    if (room) room.until = until; else this.#rooms.set(conv, { until, began: Date.now(), s: bytesToHex(randomBytes(8)), n: 0, people: new Map(), sent: 0 });
    if (!this.#timer) { this.#timer = setInterval(() => this.#tick(), TICK); this.#timer.unref?.(); }
    this.#say(conv); this.onchange(conv);
  }
  stop(conv) {
    const room = this.#rooms.get(conv);
    if (!room) return;
    this.#rooms.delete(conv); clearTimeout(room.timer);
    if (!this.#rooms.size) { clearInterval(this.#timer); this.#timer = null; this.#fix = null; }
    this.send(conv, { on: 0, s: room.s, n: ++room.n, to: this.#entries(conv, []) }); this.onchange(conv);
  }
  close() { for (const conv of this.active()) this.stop(conv); }
  /** Zeitgeber stehen im Hintergrund manchmal still, deshalb zählt die Uhr und nicht der Takt. */
  #room(conv) {
    const room = this.#rooms.get(conv);
    if (room && Date.now() / 1000 >= room.until) { this.stop(conv); return null; }
    return room;
  }

  /** Mein neuer Ort; null, wenn es gerade keinen gibt. */
  place(fix) {
    const first = !this.#fix;
    for (const conv of this.active()) this.#room(conv);
    if (!this.#rooms.size) return;
    this.#fix = isPlace(fix) ? { lat: fix.lat, lon: fix.lon, acc: Math.round(Math.min(Math.max(1, fix.acc ?? 50), 100_000)), at: Date.now() } : null;
    for (const conv of this.active()) { if (first && this.#fix) this.#soon(conv); this.onchange(conv); }
  }
  /** Von jemandem, der in diesem Gespräch sprechen darf. sent: wann er es abgeschickt hat (Sekunden seiner Uhr) */
  receive(conv, from, msg, sent) {
    const room = this.#room(conv), { s, n } = msg, now = Date.now();
    if (!room || !this.allowed(conv).includes(from) || !/^[0-9a-f]{16}$/.test(s) || !Number.isSafeInteger(n)) return;
    const old = room.people.get(from), same = old?.s === s;
    if (old && (same ? old.gone || n <= old.n : sent < old.sent || old.past.includes(s))) return; // überholt oder noch einmal eingespielt
    if (msg.on !== 1) { if (same) { Object.assign(old, { gone: now, fix: null }); this.onchange(conv); } return; }
    const still = same && now - old.seen < HERE, p = still ? old : { past: old ? [...old.past, ...(same ? [] : [old.s])].slice(-50) : [], since: now, fix: null };
    Object.assign(p, { s, n, sent, seen: now });
    for (const entry of Array.isArray(msg.to) ? msg.to.slice(0, MOST) : []) try {
      const x = JSON.parse(this.open(from, entry));
      if (x.r === room.s && isPlace(x)) p.fix = { lat: x.lat, lon: x.lon, acc: Math.min(Math.max(Number(x.acc) || 50, 1), 100_000), at: now - Math.min(Math.max(Number(x.age) || 0, 0), 3600) * 1000 };
      break;
    } catch { /* nicht für mich */ }
    room.people.set(from, p);
    if (!still) this.#soon(conv); // Wer neu dabei ist, soll nicht warten
    this.onchange(conv);
  }

  view(conv) {
    const room = this.#room(conv), now = Date.now();
    if (!room) return { on: false, until: 0, me: null, people: [] };
    const allowed = this.allowed(conv), me = this.#fix;
    const people = [...room.people].filter(([id, p]) => allowed.includes(id) && now - (p.gone ?? p.seen) < (p.gone ? LEFT : FORGET)).map(([id, { seen, fix, gone }]) => ({
      id, here: !gone && now - seen < HERE, left: !!gone, lat: fix?.lat ?? null, lon: fix?.lon ?? null, acc: fix?.acc ?? null, at: fix ? Math.floor(fix.at / 1000) : null,
      distance: me && fix ? distance(me, fix) : null, bearing: me && fix ? bearing(me, fix) : null, heat: gone ? null : this.heat(id),
    }));
    return { on: true, until: room.until, me: me && { ...me }, people };
  }

  /** Gleich melden, aber höchstens alle zwei Sekunden: Sonst ließe mich jemand mit ständigem An und Aus dauernd senden. */
  #soon(conv) {
    const room = this.#rooms.get(conv);
    if (Date.now() - room.sent >= PROVE) return this.#say(conv);
    room.timer ??= setTimeout(() => { room.timer = null; if (this.#rooms.get(conv) === room) this.#say(conv); }, PROVE + 50);
    room.timer.unref?.();
  }
  #entries(conv, list) {
    const all = [...list];
    while (all.length < this.slots(conv)) all.push(this.noise(' '.repeat(LENGTH)));
    return all.map(x => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  }
  #say(conv) {
    const room = this.#room(conv), now = Date.now(), fix = this.#fix;
    if (!room) return;
    const allowed = this.allowed(conv), there = [...room.people].filter(([id, p]) => !p.gone && now - p.seen < HERE && allowed.includes(id));
    const place = fix && { lat: Math.round(fix.lat * 1e6) / 1e6, lon: Math.round(fix.lon * 1e6) / 1e6, acc: fix.acc, age: Math.round((now - fix.at) / 1000) };
    const to = there.filter(([, p]) => now - p.since >= PROVE).map(([id, p]) => this.seal(id, JSON.stringify({ r: p.s, ...place }).padEnd(LENGTH)));
    room.sent = now;
    this.send(conv, { on: 1, s: room.s, n: ++room.n, to: this.#entries(conv, to) });
    if (there.some(([, p]) => now - p.since < PROVE)) this.#soon(conv);
  }
  #tick() {
    const now = Date.now();
    for (const conv of this.active()) {
      const room = this.#room(conv);
      if (!room) continue;
      if (!this.allowed(conv).length) { this.stop(conv); continue; }
      for (const [, p] of room.people) if (now - p.seen > FORGET) p.fix = null; // der Rest bleibt gemerkt, damit sich nichts Altes neu einspielen lässt
      // Am Anfang öfter melden: Vielleicht ist die Verbindung der anderen noch nicht bereit.
      if (now - room.sent >= (now - room.began < EAGER ? TICK : PACE) - 500) this.#say(conv);
      this.onchange(conv);
    }
  }
}
