// Live location: whoever shares it is visible to the others in the conversation, for a limited time.
//
// Everyone announces ephemerally (stored nowhere) “I am sharing” or “I am watching”. They encrypt their place separately for each person who is currently sharing
// or watching too and has been visible to them for at least two seconds. So whoever has the map open shows themselves, and nobody grabs a place in passing.
// The entries carry no names. There are always equally many of equal length, the rest is random, and the beat is fixed: so neither the length
// nor the frequency reveals who is taking part and whether anyone is moving. Places are only held in memory and end with the app.
//
// Message: { on: 1 sharing | 2 watching | 0 done, s: random number of this participation, n: sequential, p: beat in seconds, to: [entry] }.
// Entry: { r: [s of the recipient], lat, lon, acc, age }.
// By r the recipient knows that the place is meant for their current participation and that no old message was replayed. Anyone taking part with two devices
// has two participations (runs). They are only gone once both have ended.
// The trail is built by the recipient from the places they received. It only applies to this participation and ends with it.
import { bytesToHex, randomBytes } from './bytes.js';
import { bearing, distance, isPlace } from './geo.js';

const TICK = 2500, EAGER = 20_000, WATCH = 20, PROVE = 2000, HERE = 90_000, FORGET = 10 * 60_000, LEFT = 60_000, MAX = 12 * 3600, LENGTH = 192, MOST = 32, RUNS = 4, STEP = 10, BLUR = 150, POINTS = 600;
/** How often my place goes out, in seconds */
export const PACES = [5, 15, 60, 300];
/** End of an invite; from: when it was written. 1 = expired */
export function cleanUntil(until, from, now = Date.now() / 1000) { return !Number.isFinite(until) || from > now + 600 ? 1 : Math.min(Math.max(until, from), Math.min(from, now) + MAX); }

/** Appends a place to the trail if it is far enough away: when standing still, positioning just jumps about. If the trail gets long, every second place of the old part stays. */
export function follow(trail, { lat, lon, acc }) {
  const last = trail.at(-1);
  if (acc > BLUR || (last && distance(last, { lat, lon }) < Math.max(STEP, acc))) return;
  trail.push({ lat, lon });
  if (trail.length > POINTS) trail.splice(0, POINTS / 2, ...trail.slice(0, POINTS / 2).filter((_, i) => i % 2 === 0));
}
/** How long someone counts as taking part after a message: longer with a slow beat */
const stay = r => Math.max(HERE, (r.pace ?? 0) * 3000), fresh = (r, now = Date.now()) => now - r.seen < stay(r);

export class Finder {
  #rooms = new Map(); #fix = null; #timer = null; #ended = new Set();
  /** seal/open(pubkey, text): only for this person; noise(text): looks exactly the same, nobody can read it; send(conv, object); allowed(conv) → [pubkey]; slots(conv): this many entries; heat(pubkey) → 0…1 or null; onchange(conv) */
  constructor(ways) { Object.assign(this, ways); }
  /** Conversations I am sharing in */
  active() { return [...this.#rooms].filter(([, r]) => r.share).map(([conv]) => conv); }

  start(conv, until, pace = 15) { this.#enter(conv, { until, pace, share: true }); }
  /** Just watch. Anyone already sharing keeps sharing. */
  watch(conv, until) { if (!this.#rooms.get(conv)?.share) this.#enter(conv, { until, pace: WATCH, share: false }); }
  unwatch(conv) { if (this.#rooms.get(conv)?.share === false) this.stop(conv); }
  pace(conv, pace) { const room = this.#rooms.get(conv); if (room?.share && room.pace !== pace) { room.pace = pace; this.#soon(conv); this.onchange(conv); } }
  #enter(conv, now) {
    const room = this.#rooms.get(conv);
    if (room) Object.assign(room, now, room.share === now.share ? {} : { began: Date.now(), trail: [] }); else this.#rooms.set(conv, { ...now, began: Date.now(), trail: [], s: bytesToHex(randomBytes(8)), n: 0, people: new Map(), sent: 0 });
    if (!this.#timer) { this.#timer = setInterval(() => this.#tick(), TICK); this.#timer.unref?.(); }
    this.#say(conv); this.onchange(conv);
  }
  stop(conv) {
    const room = this.#rooms.get(conv);
    if (!room) return;
    this.#rooms.delete(conv); clearTimeout(room.timer);
    if (!this.active().length) this.#fix = null;
    if (!this.#rooms.size) { clearInterval(this.#timer); this.#timer = null; }
    this.send(conv, { on: 0, s: room.s, n: ++room.n, p: room.pace, to: this.#entries(conv, []) }); this.onchange(conv);
  }
  close() { for (const conv of [...this.#rooms.keys()]) this.stop(conv); }
  /** Timers sometimes stand still in the background, so the clock counts and not the beat. */
  #room(conv) {
    const room = this.#rooms.get(conv);
    if (room && Date.now() / 1000 >= room.until) { this.stop(conv); return null; }
    return room;
  }

  /** My new place; null if there is none right now. */
  place(fix) {
    const first = !this.#fix;
    for (const conv of this.active()) this.#room(conv);
    if (!this.active().length) return;
    this.#fix = isPlace(fix) ? { lat: fix.lat, lon: fix.lon, acc: Math.round(Math.min(Math.max(1, fix.acc ?? 50), 100_000)), at: Date.now() } : null;
    for (const conv of this.active()) { if (this.#fix) follow(this.#rooms.get(conv).trail, this.#fix); if (first && this.#fix) this.#soon(conv); else this.#beat(conv); this.onchange(conv); } // in the background the place arrives more reliably than the timer
  }
  /** From someone who may speak in this conversation. */
  receive(conv, from, msg) {
    const room = this.#room(conv), { s, n } = msg, now = Date.now();
    if (!room || !this.allowed(conv).includes(from) || !/^[0-9a-f]{16}$/.test(s) || !Number.isSafeInteger(n)) return;
    const key = `${from} ${s}`, runs = room.people.get(from) ?? new Map(), old = runs.get(s);
    if (this.#ended.has(key) || (old && n <= old.n)) return; // outdated or replayed
    if (msg.on !== 1 && msg.on !== 2) { this.#end(key); if (old) { Object.assign(old, { gone: now, fix: null, trail: [] }); this.onchange(conv); } return; }
    const still = old && fresh(old, now), run = still ? old : { since: now, fix: null, trail: old?.gone ? [] : old?.trail ?? [] };
    Object.assign(run, { n, seen: now, shares: msg.on === 1, pace: PACES.includes(msg.p) ? msg.p : 15 }); if (!run.shares) Object.assign(run, { fix: null, trail: [] }); runs.set(s, run); room.people.set(from, runs);
    for (const [k, r] of runs) if (r.gone && k !== s) runs.delete(k); // the new one counts
    while (runs.size > RUNS) { const [k] = runs.keys(); runs.delete(k); this.#end(`${from} ${k}`); }
    if (run.shares) for (const entry of Array.isArray(msg.to) ? msg.to.slice(0, MOST) : []) try {
      const x = JSON.parse(this.open(from, entry));
      if (x.r?.includes(room.s) && isPlace(x)) { run.fix = { lat: x.lat, lon: x.lon, acc: Math.min(Math.max(Number(x.acc) || 50, 1), 100_000), at: now - Math.min(Math.max(Number(x.age) || 0, 0), 3600) * 1000 }; follow(run.trail, run.fix); }
      break;
    } catch { /* not for me */ }
    if (!still) this.#soon(conv); // Newcomers should not have to wait
    this.onchange(conv);
  }
  #end(key) { this.#ended.add(key); if (this.#ended.size > 500) this.#ended.delete(this.#ended.values().next().value); }
  /** What can be seen of someone: the latest from all their participations */
  #sum(runs) {
    const known = [...runs.values()], shares = known.filter(r => r.shares), all = shares.length ? shares : known, live = all.filter(r => !r.gone && fresh(r)), open = all.filter(r => !r.gone);
    const best = (live.length ? live : open).filter(r => r.fix).sort((a, b) => b.fix.at - a.fix.at)[0];
    return { here: !!live.length, left: !open.length, shares: !!shares.length, pace: Math.max(...all.map(r => r.pace ?? 0)), seen: Math.max(...all.map(r => r.gone ?? r.seen)), fix: best?.fix ?? null, trail: best?.trail ?? [] };
  }

  view(conv) {
    const room = this.#room(conv), now = Date.now();
    if (!room) return { on: false, watching: false, until: 0, pace: 0, me: null, people: [], watchers: [] };
    const allowed = this.allowed(conv), me = this.#fix;
    const all = [...room.people].map(([id, runs]) => [id, this.#sum(runs)]).filter(([id]) => allowed.includes(id));
    const people = all.filter(([, p]) => p.shares && now - p.seen < (p.left ? LEFT : Math.max(FORGET, stay(p)))).map(([id, { here, left, pace, fix, trail }]) => ({
      id, here, left, pace, lat: fix?.lat ?? null, lon: fix?.lon ?? null, acc: fix?.acc ?? null, at: fix ? Math.floor(fix.at / 1000) : null, trail,
      distance: room.share && me && fix ? distance(me, fix) : null, bearing: room.share && me && fix ? bearing(me, fix) : null, heat: left ? null : this.heat(id),
    }));
    return { on: room.share, watching: !room.share, until: room.until, pace: room.pace, me: room.share && me ? { ...me, trail: room.trail } : null, people, watchers: all.filter(([, p]) => !p.shares && p.here).map(([id]) => id) };
  }

  /** Announce right away, but at most every two seconds: otherwise someone could keep me sending constantly by switching on and off. */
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
    const room = this.#room(conv), now = Date.now(), fix = room?.share ? this.#fix : null;
    if (!room) return;
    const allowed = this.allowed(conv), there = [...room.people].filter(([id]) => allowed.includes(id)).map(([id, runs]) => [id, [...runs].filter(([, r]) => !r.gone && fresh(r, now))]);
    const place = fix && { lat: Math.round(fix.lat * 1e6) / 1e6, lon: Math.round(fix.lon * 1e6) / 1e6, acc: fix.acc, age: Math.round((now - fix.at) / 1000) };
    const to = !room.share ? [] : there.map(([id, runs]) => [id, runs.filter(([, r]) => now - r.since >= PROVE).map(([s]) => s)]).filter(([, r]) => r.length).map(([id, r]) => this.seal(id, JSON.stringify({ r, ...place }).padEnd(LENGTH)));
    room.sent = now;
    this.send(conv, { on: room.share ? 1 : 2, s: room.s, n: ++room.n, p: room.pace, to: this.#entries(conv, to) });
    if (there.some(([, runs]) => runs.some(([, r]) => now - r.since < PROVE))) this.#soon(conv);
  }
  /** Announce more often at the start: the others' connection may not be ready yet. */
  #beat(conv) { const room = this.#rooms.get(conv), now = Date.now(); if (room && now - room.sent >= (now - room.began < EAGER ? TICK : room.pace * 1000) - 500) this.#say(conv); }
  #tick() {
    const now = Date.now();
    for (const conv of [...this.#rooms.keys()]) {
      const room = this.#room(conv);
      if (!room) continue;
      if (!this.allowed(conv).length) { this.stop(conv); continue; }
      for (const runs of room.people.values()) for (const r of runs.values()) if (now - r.seen > Math.max(FORGET, stay(r))) Object.assign(r, { fix: null, trail: [] });
      this.#beat(conv);
      this.onchange(conv);
    }
  }
}
