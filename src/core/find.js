// Freunde finden: Wer mitmacht, sieht die anderen, die mitmachen, für eine begrenzte Zeit.
//
// Jeder meldet flüchtig (nirgends gespeichert) „ich bin dabei“. Seinen Ort verschlüsselt er einzeln für jeden, der sich selbst gerade gemeldet hat.
// Wer nur zuschaut, bekommt also nichts, auch nicht in einer Gruppe. Orte liegen nur im Arbeitsspeicher und enden mit der App.
import { bearing, distance, isPlace } from './geo.js';

const TICK = 2500, EAGER = 60_000, STILL = 20_000, MOVING = 5000, HERE = 90_000, FORGET = 10 * 60_000, MOVED = 6, MAX = 12 * 3600;
export const cleanUntil = (until, from) => Number.isFinite(until) ? Math.min(Math.max(until, from), from + MAX) : from;

export class Finder {
  #rooms = new Map(); #fix = null; #timer = null;
  /** seal/open(pubkey, text): nur für diese Person; send(conv, objekt); allowed(conv) → [pubkey]; heat(pubkey) → 0…1 oder null; onchange(conv) */
  constructor(ways) { Object.assign(this, ways); }
  #now() { return Date.now(); }
  active() { return [...this.#rooms.keys()]; }
  has(conv) { return this.#rooms.has(conv); }

  start(conv, until) {
    const room = this.#rooms.get(conv);
    if (room) room.until = until; else this.#rooms.set(conv, { until, began: this.#now(), people: new Map(), sent: 0, sentFix: null });
    if (!this.#timer) { this.#timer = setInterval(() => this.#tick(), TICK); this.#timer.unref?.(); }
    this.#say(conv); this.onchange(conv);
  }
  stop(conv) {
    if (!this.#rooms.delete(conv)) return;
    if (!this.#rooms.size) { clearInterval(this.#timer); this.#timer = null; this.#fix = null; }
    this.send(conv, { on: 0 }); this.onchange(conv);
  }
  close() { for (const conv of this.active()) this.stop(conv); }

  /** Mein neuer Ort; null, wenn es gerade keinen gibt. */
  place(fix) {
    if (!this.#rooms.size) return;
    this.#fix = isPlace(fix) ? { lat: fix.lat, lon: fix.lon, acc: Math.round(Math.max(1, fix.acc ?? 50)), at: this.#now() } : null;
    for (const conv of this.active()) { this.#due(conv); this.onchange(conv); }
  }
  /** Von jemandem, der in diesem Gespräch sprechen darf. sent: wann er es abgeschickt hat (Sekunden seiner Uhr) */
  receive(conv, from, msg, sent) {
    const room = this.#rooms.get(conv);
    if (!room || !this.allowed(conv).includes(from)) return;
    const old = room.people.get(from);
    if (old && sent < old.sent) return; // überholt
    if (msg.on !== 1) { if (old) { room.people.set(from, { sent, gone: true }); this.onchange(conv); } return; }
    const now = this.#now(), fresh = !old || old.gone || now - old.seen > HERE, p = { sent, seen: now, fix: old?.fix ?? null };
    const sealed = msg.to?.[this.me];
    if (typeof sealed === 'string') try {
      const x = JSON.parse(this.open(from, sealed));
      p.fix = isPlace(x) ? { lat: x.lat, lon: x.lon, acc: Math.min(Math.max(Number(x.acc) || 50, 1), 100_000), at: now - Math.min(Math.max(Number(x.age) || 0, 0), 3600) * 1000 } : null;
    } catch { /* für mich nicht lesbar: alter Ort bleibt */ }
    room.people.set(from, p);
    if (fresh) this.#say(conv); // Wer neu dabei ist, soll nicht warten
    this.onchange(conv);
  }

  view(conv) {
    const room = this.#rooms.get(conv);
    if (!room) return { on: false, until: 0, me: null, people: [] };
    const allowed = this.allowed(conv), me = this.#fix;
    const people = [...room.people].filter(([id, p]) => !p.gone && allowed.includes(id)).map(([id, { seen, fix }]) => ({
      id, here: this.#now() - seen < HERE, lat: fix?.lat ?? null, lon: fix?.lon ?? null, acc: fix?.acc ?? null, at: fix ? Math.floor(fix.at / 1000) : null,
      distance: me && fix ? distance(me, fix) : null, bearing: me && fix ? bearing(me, fix) : null, heat: this.heat(id),
    }));
    return { on: true, until: room.until, me: me && { ...me }, people };
  }

  #due(conv) {
    const room = this.#rooms.get(conv), now = this.#now(), fix = this.#fix, first = fix && !room.sentFix;
    const moved = fix && room.sentFix && distance(fix, room.sentFix) > Math.max(MOVED, fix.acc / 3);
    // Am Anfang öfter melden: Vielleicht ist die Verbindung der anderen noch nicht bereit.
    const pause = first ? 0 : Math.min(moved ? MOVING : STILL, now - room.began < EAGER ? TICK - 500 : STILL);
    if (now - room.sent >= pause) this.#say(conv);
  }
  #say(conv) {
    const room = this.#rooms.get(conv), now = this.#now(), fix = this.#fix, allowed = this.allowed(conv);
    if (!room) return;
    room.sent = now; room.sentFix = fix;
    const text = JSON.stringify(fix ? { lat: Math.round(fix.lat * 1e6) / 1e6, lon: Math.round(fix.lon * 1e6) / 1e6, acc: fix.acc, age: Math.round((now - fix.at) / 1000) } : {});
    const to = Object.fromEntries([...room.people].filter(([id, p]) => !p.gone && now - p.seen < HERE && allowed.includes(id)).map(([id]) => [id, this.seal(id, text)]));
    this.send(conv, { on: 1, to });
  }
  #tick() {
    const now = this.#now();
    for (const [conv, room] of this.#rooms) {
      if (now / 1000 >= room.until || !this.allowed(conv).length) { this.stop(conv); continue; }
      for (const [id, p] of room.people) if (!p.gone && now - p.seen > FORGET) room.people.delete(id);
      this.#due(conv); this.onchange(conv);
    }
  }
}
