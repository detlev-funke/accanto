// Calls: ring, answer, connect, hang up. No DOM and no Nostr: connections, clock and sending come from outside (see Phone).
//
// The invite is a message in the conversation, its id is the call ID. Everything else is ephemeral: { c: call, s: my session, t: intended session, n: counter, y: kind, … }.
// A session is one device taking part, a random number. Each pair of sessions has one connection (Link); whoever has the smaller number makes the offer.
// The caller takes a number from f up, whoever answers takes one below: the offer then comes right along with answering, and one answer is enough.
//
// Where something comes from has been checked by the code calling this: sender (signature), conversation and recipient are bound into the signature. What counts here is call, session, role, round and counter.
// The encryption fingerprint is in the description (desc) and must never change within a session. A relay can neither read nor replace it.
//
// Ephemeral messages get lost. So each side repeats its state until the other confirms it or the connection is up. Duplicates do no harm.
//
// In a group everyone connects to everyone, five at most. Whoever is in tells everyone every few seconds (in); that is also how the rest of the group knows a call is running (rooms).
// Everything else goes to exactly one person and is encrypted for them, see messenger.js. In each pair the smaller session makes the offer, no matter who was there first.
import { Meter } from './meter.js';
import { bytesToHex, randomBytes } from './bytes.js';
import { cut, log } from './trace.js';

/** An invite rings for this many seconds. */
export const RING = 45;
const PATIENCE = 4, GATHER = 350, LATE = 120, REPEAT = [900, 1200, 1800, 2500, 3500], CONNECT = 25_000, SHAKY = 1500, MEND = 6000, LOST = 30_000, LINGER = 300, MOST = 60_000, MANY = 60;
/** Groups: at most this many in a call; beat of the messages, and how long someone still counts without one; calls started this close together become one */
export const CROWD = 5;
const BEATS = [900, 1600, 2500], BEAT = 5000, GONE = 13_000, AGAIN = 17_000, SETTLE = 10_000, TWINS = 15;
/** My picture to one person when I have this many: bits per second, lines of the shorter side, frames per second. With just one, the browser decides. */
const SHARE = [[], [900_000, 480, 30], [500_000, 360, 24], [350_000, 270, 20]];
/** The same for a shared screen: text has to stay readable, motion matters less. Here with just one person too. */
const SCREEN = [[2_500_000, 1440, 15], [1_500_000, 1080, 12], [1_000_000, 1080, 10], [800_000, 900, 8]];
/** What people can choose for their own picture. Lines of the shorter side, 0: up to the browser, 2160: as much as the camera has; squeeze: how hard it is compressed, '': up to the browser */
export const LINES = [0, 360, 480, 720, 1080, 2160], SQUEEZE = { '': 0, high: .45, medium: 1, low: 2 };
const usual = lines => 1_800_000 * (lines / 720) ** 1.65;
/** Limits for my picture to one person: { bits, rate } (undefined: none) and scale. With several people, the choice can only make it smaller, not larger. Above 720 lines browsers would by themselves send too little for it, hence a limit of its own. */
export function limits(others, { lines = 0, squeeze = '', screen = false } = {}, { width = 0, height = 0 } = {}) {
  if (screen) { const [bits, top, rate] = SCREEN[Math.min(others, SCREEN.length) - 1], own = Math.min(width, height); return { bits, rate, scale: own > top ? own / top : 1 }; }
  const [most, top, rate] = SHARE[Math.min(others, SHARE.length) - 1] ?? [], own = Math.min(width, height), want = Math.min(lines || Infinity, top ?? Infinity), shown = Math.min(own || 720, want);
  return { bits: SQUEEZE[squeeze] ? Math.round(Math.min(usual(shown), most ?? Infinity) * SQUEEZE[squeeze]) : most ?? (lines > 720 ? Math.round(usual(shown)) : undefined), rate, scale: own > want ? own / want : 1 };
}
/** What can be on its way in a connection, in the order of its transceivers; the last one is only added when needed */
const PARTS = ['audio', 'video', 'screen'];
const HEX = /^[0-9a-f]{16}$/;
const session = first => { const x = bytesToHex(randomBytes(8)); return first ? `f${x.slice(1)}` : x[0] === 'f' ? `0${x.slice(1)}` : x; };
/** Address of a STUN or TURN server, even if typed without a prefix; null if it is not one */
export function iceUrl(text, kind) {
  const [, scheme, host, port, query] = String(text ?? '').trim().toLowerCase().match(/^(?:(stuns?|turns?):(?:\/\/)?)?((?:[a-z0-9-]+\.)*[a-z0-9-]+|\[[0-9a-f:]+\])(:\d{1,5})?(\?transport=(?:udp|tcp))?$/) ?? [];
  if (!host || host.length > 200 || (scheme && !scheme.startsWith(kind)) || (query && kind === 'stun') || Number(port?.slice(1)) > 65535) return null;
  return `${scheme ?? kind}:${host}${port ?? ''}${query ?? ''}`;
}
/** Fingerprints in a description, each once */
const prints = sdp => [...new Set([...sdp.matchAll(/^a=fingerprint:\s*(\S+ \S+)\s*$/gim)].map(m => m[1].toUpperCase()))].sort().join();
const isDesc = (d, type) => d?.type === type && typeof d.sdp === 'string' && d.sdp.length <= MOST && !!prints(d.sdp);
const isCand = c => typeof c?.candidate === 'string' && c.candidate.length < 600;
/** Whoever gives up first tells the other side why. */
const TORN = ['path', 'lost'], torn = why => TORN.includes(why) ? why : 'end';
const state = pc => pc.connectionState ?? { checking: 'connecting', completed: 'connected' }[pc.iceConnectionState] ?? pc.iceConnectionState;

/** Connection to a session. first: I make the offers and renew. g counts the rounds, each is an offer with an answer. */
class Link {
  g = 0; up = false; was = false; closed = false; failed = false; told = false; two = false; tracks = {}; their = { a: true, v: false, scr: false };
  #pc; #line; #senders = {}; #print = ''; #work = Promise.resolve(); #cands = []; #early = []; #taken = new Set(); #answered = false; #ready = false; #wire = false; #heard = 0; #sent = false; #turn = 0; #stop = new Map(); #mended = 0;
  constructor(phone, call, id, s, first) {
    Object.assign(this, { phone, call, id, s, first });
    const pc = this.#pc = phone.io.rtc({ iceServers: phone.io.servers(), bundlePolicy: 'max-bundle' });
    this.#line = pc.createDataChannel('anruf', { negotiated: true, id: 0 });
    this.#line.onopen = () => this.tell();
    this.#line.onmessage = ({ data }) => { let x; try { x = JSON.parse(data); } catch { return; } this.#hello(x ?? {}); };
    pc.onicecandidate = ({ candidate }) => { if (candidate?.candidate) { this.#cands.push(candidate.toJSON?.() ?? candidate); if (this.#sent) this.#in('cand', LATE, () => this.#sayCands()); } };
    pc.ontrack = ({ track, transceiver }) => { this.tracks = { ...this.tracks, [PARTS[pc.getTransceivers().indexOf(transceiver)] ?? track.kind]: track }; phone.changed(); };
    pc.onconnectionstatechange = pc.oniceconnectionstatechange = () => this.#moved();
    if (first) for (const kind of ['audio', 'video']) this.#senders[kind] = pc.addTransceiver(call.media[kind] ?? kind, { direction: 'sendrecv' }).sender;
    this.#in('connect', CONNECT, () => { if (!this.was) { this.failed = true; phone.unreachable(this); this.mend(); } }); // in a group it carries on
    if (first) this.#do(() => this.#offer()); else { this.#say('here'); this.#again(); }
  }
  get pc() { return this.#pc; }
  #say(y, x = {}) { if (!(this.#wire && this.#send({ y, ...x }))) this.phone.say(this.call, y, { to: this.id, t: this.s, ...x }); }
  /** At most one timer runs per name. */
  #in(name, ms, fn) { this.#stop.get(name)?.(); this.#stop.set(name, this.phone.io.later(() => { this.#stop.delete(name); if (!this.closed) fn(); }, ms)); }
  #off(...names) { for (const n of names) { this.#stop.get(n)?.(); this.#stop.delete(n); } }
  #do(fn) { return this.#work = this.#work.then(() => this.closed || fn()).catch(e => log('Call', () => `${cut(this.call.id)} ${this.s.slice(0, 4)}: ${e.message}`)); }

  // --- Round: offer, answer, late candidates ---
  /** wire: straight over the existing connection instead of through relays */
  #round(g, wire = false) { this.g = g; this.#wire = wire; this.#cands = []; this.#taken.clear(); this.#answered = this.#ready = this.#sent = false; this.#heard = 0; this.#turn = 0; this.#early = this.#early.filter(x => x.g >= g); }
  async #offer(restart = false, wire = false) {
    this.#round(this.g + 1, wire);
    await this.#pc.setLocalDescription(await this.#pc.createOffer({ iceRestart: restart }));
    await this.#gather(); this.#sayDesc(); this.#again();
  }
  /** Gather briefly: whatever is there by now travels along. */
  #gather() {
    const pc = this.#pc;
    if (pc.iceGatheringState === 'complete') return;
    return new Promise(ok => { const stop = this.phone.io.later(ok, GATHER); pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') { stop(); ok(); } }; });
  }
  #sayDesc() {
    const d = this.#pc.localDescription;
    if (this.closed || !d) return;
    this.#sent = true;
    this.#say('desc', { g: this.g, d: { type: d.type, sdp: d.sdp }, k: this.#cands.slice(-MANY), ...this.phone.shows() });
  }
  #sayCands() { this.#say('cand', { g: this.g, k: this.#cands.slice(-MANY) }); }
  /** Repeat until nothing is outstanding. */
  #again() { this.#in('again', REPEAT[Math.min(this.#turn++, REPEAT.length - 1)], () => { if (this.#repeat()) this.#again(); }); }
  #repeat() {
    if (this.up) return false;
    if (!this.#sent) { if (!this.first) this.#say('here'); return true; } // no offer heard yet, or still gathering
    if (!this.#answered) this.#sayDesc(); else if (this.#heard < this.#cands.length) this.#sayCands();
    return true;
  }
  async #add(cands) {
    for (const c of (Array.isArray(cands) ? cands : []).slice(0, MANY).filter(isCand)) {
      if (this.#taken.has(c.candidate)) continue;
      this.#taken.add(c.candidate);
      await this.#pc.addIceCandidate({ candidate: c.candidate, sdpMid: c.sdpMid ?? null, sdpMLineIndex: c.sdpMLineIndex ?? null }).catch(() => {}); // from an old round
    }
  }
  #known(sdp) { const p = prints(sdp); if (this.#print && this.#print !== p) return false; this.#print = p; return true; }

  hear(y, x, wire = false) {
    if (y === 'desc' || y === 'here') this.shows(x, true);
    if (y === 'desc') return this.#do(() => this.#onDesc(x, wire));
    if (y === 'cand') return this.#do(async () => {
      if (x.g !== this.g || !this.#ready) return void (Number.isInteger(x.g) && x.g >= this.g && x.g <= this.g + 1 && this.#early.length < 20 && this.#early.push(x)); // was faster than the description
      await this.#add(x.k); this.#say('ack', { g: x.g, k: this.#taken.size });
    });
    if (y === 'ack' && x.g === this.g) { this.#answered = this.#answered || !this.first; this.#heard = Math.max(this.#heard, Number(x.k) || 0); }
    if (y === 'again' && this.first && x.g === this.g) this.mend();
  }
  async #onDesc({ g, d, k }, wire) {
    const pc = this.#pc;
    if (this.first) {
      if (g !== this.g || !isDesc(d, 'answer')) return;
      if (!this.#ready) {
        if (!this.#known(d.sdp)) return;
        await pc.setRemoteDescription({ type: d.type, sdp: d.sdp }); this.#ready = this.#answered = true;
      }
    } else {
      if (!Number.isInteger(g) || g < this.g || g > this.g + 1000 || !isDesc(d, 'offer')) return;
      if (g === this.g) return this.#sayDesc(); // my answer got lost
      if (!this.#known(d.sdp)) return;
      this.#round(g, wire);
      await pc.setRemoteDescription({ type: d.type, sdp: d.sdp }); this.#ready = true;
      pc.getTransceivers().slice(0, PARTS.length).forEach((t, i) => { t.direction = 'sendrecv'; this.#senders[PARTS[i]] = t.sender; });
      await this.#fill();
      await pc.setLocalDescription(await pc.createAnswer());
    }
    await this.#add(k);
    for (const x of this.#early.filter(x => x.g === g)) await this.#add(x.k);
    if (wire) this.phone.refit();
    if (this.first) return this.#say('ack', { g, k: this.#taken.size });
    if (!this.#sent) { await this.#gather(); this.#sayDesc(); this.#again(); }
  }

  // --- Is it up? ---
  #moved() {
    if (this.closed) return;
    const now = state(this.#pc);
    if (now === 'connected') {
      if (this.up) return;
      this.up = this.was = true; this.failed = false; this.#off('again', 'mend', 'lost', 'connect'); this.phone.linked(this);
    } else if (now === 'failed' || (now === 'disconnected' && this.was)) {
      if (this.up) { this.up = false; this.#in('lost', LOST, () => { this.failed = true; this.phone.lost(this); }); this.phone.changed(); }
      this.#in('mend', now === 'failed' ? 0 : SHAKY, () => this.mend());
    }
  }
  /** Look for new paths without calling again. Only the offering side can do it; the other side asks for it. */
  mend() {
    if (this.closed) return;
    const at = this.phone.io.now();
    if (at - this.#mended >= MEND / 2) { this.#mended = at; if (this.first) this.#do(() => this.#offer(true)); else this.#say('again', { g: this.g }); }
    if (!this.up) this.#in('mend', this.failed ? 3 * MEND : MEND, () => this.mend());
  }

  // --- Sound and picture ---
  /** a: microphone on, v: a picture is on, scr: it is their screen, cam: and the camera is on as well. late: through a relay, so possibly older than what came directly */
  shows({ a, v, scr, cam }, late = false) { if (late && this.told && this.up) return; scr = v === true && scr === true; if (scr) v = cam === true; if (typeof a !== 'boolean' || typeof v !== 'boolean' || (a === this.their.a && v === this.their.v && scr === this.their.scr)) return; this.their = { a, v, scr }; this.phone.changed(); }
  tell(x = { ...this.phone.shows(), two: true }) { this.#send(x); }
  #send(x) { if (this.#line.readyState !== 'open') return false; try { this.#line.send(JSON.stringify(x)); return true; } catch { return false; } } // just closed
  /** Something arrived over the connection itself. */
  #hello(x) {
    if (x.bye) return this.phone.left(this);
    if (x.y === 'wide') return this.#widen(true);
    if (typeof x.y === 'string') return this.hear(x.y, x, true);
    const fresh = !this.told; this.told = true; this.two = x.two === true; this.shows(x);
    if (fresh) this.use();
  }
  /** Older versions know only one picture; for them the screen takes the place of the camera. */
  get #single() { return this.told && !this.two; }
  /** Puts the current tracks on their way. */
  async #fill() {
    const { audio, video, screen } = this.call.media, want = { audio, video: this.#single && screen || video, screen };
    for (const [part, sender] of Object.entries(this.#senders)) if (sender.track !== (want[part] ?? null)) await sender.replaceTrack(want[part] ?? null);
  }
  use() { this.#widen(); return this.#do(() => this.#fill()); }
  /** The second picture is only negotiated once someone shares their screen. Only the offering side can do it, the other side asks for it. */
  #widen(asked = false) {
    if (this.closed || !this.two || this.#senders.screen || !(asked || this.call.media.screen)) return;
    if (!this.first) return void this.#send({ y: 'wide' });
    this.#do(() => { if (this.#senders.screen) return; this.#senders.screen = this.#pc.addTransceiver(this.call.media.screen ?? 'video', { direction: 'sendrecv' }).sender; return this.#offer(false, true); });
  }
  /** The more people are watching, the smaller my picture goes to each: others = number of connections; wish: see limits */
  fit(others, wish) {
    const screen = !!this.call.media.screen, swap = screen && this.#single;
    return this.#do(async () => {
      await this.#limit('video', screen && !swap ? others + 1 : others, swap ? { screen } : wish); // next to the screen, the camera gets less
      await this.#limit('screen', others, { screen: true });
    });
  }
  async #limit(part, others, wish) {
    const sender = this.#senders[part], now = sender?.getParameters?.();
    if (!now?.encodings?.length) return; // not negotiated yet, once more after connecting
    const { bits, rate, scale } = limits(others, wish, sender.track?.getSettings?.()), [e] = now.encodings;
    if (e.maxBitrate === bits && e.maxFramerate === rate && (e.scaleResolutionDownBy ?? 1) === scale) return;
    for (const [k, v] of [['maxBitrate', bits], ['maxFramerate', rate]]) if (v) e[k] = v; else delete e[k];
    e.scaleResolutionDownBy = scale; await sender.setParameters(now);
  }
  /** Volume at which the person is coming through right now, 0…1 */
  level() { const r = this.#pc.getReceivers?.().find(x => x.track?.kind === 'audio'); return r?.getSynchronizationSources?.()[0]?.audioLevel ?? 0; }
  close() {
    if (this.closed) return;
    this.tell({ bye: true }); this.closed = true; this.up = false; this.tracks = {};
    this.#off(...this.#stop.keys());
    this.phone.io.later(() => this.#pc.close(), LINGER); // the goodbye should still get out
  }
}

const clock = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return () => clearTimeout(t); };
/**
 * One device, at most one call. state: ring (ringing here) | call (ringing on the other side) | link (answered) | on (connected) | over (ended, why says the reason).
 * why: end | no | busy | none (no answer) | missed | other (another device) | path (no path) | lost | full | error
 * io: rtc(config) → RTCPeerConnection, servers() → iceServers, many(conv) → group?, send(conv, who, text) ephemeral, who = conv means to everyone; invite(conv, x) → call ID, note(ID, x) permanent,
 * data(ID, { up, down }) bytes, change(), room(ID) someone joined or left there, later(fn, ms) → cancel(), now()
 */
export class Phone {
  /** Running group calls, including ones I am not in: ID → { conv, people: person → { s, n, j, at }, ended, elapsed } */
  rooms = new Map();
  call = null; #known = new Map(); #past = new Map(); #sweep = null;
  constructor(io) { this.io = { later: clock, now: Date.now, change() {}, data() {}, room() {}, many: () => false, elsewhere: () => false, wish: () => ({}), ...io }; }
  changed() { this.io.change(); }
  /** Is something running or ringing here? */
  get busy() { return !!this.call && this.call.state !== 'over'; }
  #mine(call) { return this.call === call && call.state !== 'over'; }
  #open(x) { return this.call = { id: null, state: 'call', why: '', there: false, since: 0, media: {}, links: new Map(), heard: new Map(), gone: new Set(), rivals: [], n: 0, stop: new Set(), ...x }; }
  #after(call, ms, fn) { call.stop.add(this.io.later(() => { if (this.#mine(call)) fn(); }, ms)); }
  #note(id, x) { Promise.resolve(this.io.note(id, x)).catch(e => log('Call', () => `${cut(id)}: ${e.message}`)); }
  #met(x) { this.#known.set(x.id, x); if (this.#known.size > 200) this.#known.delete(this.#known.keys().next().value); }
  shows() { const { audio, video, screen } = this.call?.media ?? {}; return { a: !!audio?.enabled, v: !!video?.enabled || !!screen, ...(screen && { scr: true, cam: !!video?.enabled }) }; }
  say(call, y, { to = call.conv, ...x } = {}) { if (call.id) this.io.send(call.conv, to, { c: call.id, s: call.s, n: ++call.n, y, ...x }); }

  // --- Calling and being called ---
  /** media: { audio, video } tracks from microphone and camera; from now on they belong to the call and are stopped with it. */
  async start(conv, media, video = !!media.video) {
    if (this.busy || this.io.elsewhere()) throw new Error('You’re already on a call.');
    const call = this.#open({ conv, media, video, group: this.io.many(conv), out: true, s: session(true), j: this.io.now() });
    this.changed();
    try { call.id = await this.io.invite(conv, { video, s: call.s }); } catch (e) { this.#over(call, 'error', { quiet: true }); throw e; }
    this.#met({ id: call.id, conv, ts: this.io.now() / 1000 });
    if (!this.#mine(call)) { this.say(call, 'bye', { why: 'end' }); return this.#note(call.id, { s: 'end', secs: 0 }); } // already hung up again
    this.#after(call, (RING + PATIENCE) * 1000, () => { if (call.state === 'call') this.#over(call, 'none'); });
    if (call.group) { this.#beat(call); for (const id of this.rooms.keys()) this.#merge(id); } else for (const x of call.rivals.splice(0)) this.#rival(call, x);
    this.changed();
  }
  /** An invite from someone who may call me: { id, conv, from, ts, video, s } */
  invited(x) {
    const age = this.io.now() / 1000 - x.ts, c = this.call, group = this.io.many(x.conv);
    if (this.#known.has(x.id)) return;
    this.#met(x);
    if (Math.abs(age) > RING || !HEX.test(x.s)) return;
    if (!this.busy && this.io.elsewhere()) { if (!group) this.#refuse(x); return; } // on the phone in another profile
    if (this.busy && group) { // Anyone already on a call sees in the history that something is going on there
      if (c.conv !== x.conv) return;
      if (c.state !== 'ring') return this.#merge(x.id);
      if (x.id > c.id) return;
      this.#over(c, 'missed', { quiet: true });
    } else if (this.busy) {
      if (c.conv === x.conv && c.state === 'call') return c.id ? this.#rival(c, x) : void c.rivals.push(x);
      // Whoever calls again is done with the previous call, even if the hang-up never arrived.
      if (c.conv !== x.conv || [...c.links.values()].some(l => l.up)) return this.#refuse(x);
      this.#over(c, c.state === 'ring' ? 'missed' : 'lost', { quiet: true });
    }
    const call = this.#open({ id: x.id, conv: x.conv, from: x.from, host: x.s, video: x.video, group, state: 'ring', out: false, s: session() });
    // Kept by nobody, and whoever is calling may just be renewing the subscriptions: so a few times
    for (const ms of [0, 1000, 3000, 8000]) { const tell = () => { if (call.state === 'ring') this.say(call, 'ring', { to: x.from, t: x.s }); }; if (ms) this.#after(call, ms, tell); else tell(); }
    this.#after(call, Math.max(1, (RING - Math.max(0, age)) * 1000), () => { if (call.state === 'ring') this.#over(call, 'missed', { quiet: true }); });
    this.changed();
  }
  #refuse(x) { this.#note(x.id, { s: 'busy' }); this.io.send(x.conv, x.from, { c: x.id, s: session(), t: x.s, n: 1, y: 'bye', why: 'busy' }); }
  /** Both call at the same time: the call with the smaller ID counts, the other merges into it. Both sides decide the same way. */
  #rival(call, x) {
    if (x.id > call.id) return;
    this.#note(call.id, { s: 'same' }); this.#note(x.id, { s: 'on' });
    Object.assign(call, { id: x.id, state: 'link', n: 0 }); this.#met(x);
    this.#meet(call, x.from, x.s); this.changed();
  }
  accept(media) {
    const call = this.call;
    if (call?.state !== 'ring') return false;
    if (call.group) { if (this.#full(call.id)) { this.#over(call, 'full', { quiet: true }); return false; } Object.assign(call, { media }); this.#enter(call); return true; }
    Object.assign(call, { media, state: 'link' });
    this.#note(call.id, { s: 'on' }); this.#meet(call, call.from, call.host); this.changed();
    return true;
  }
  /** Hang up, decline, cancel or leave, as the case may be. */
  hangup() {
    const call = this.call;
    if (!this.busy) return;
    this.#over(call, call.state === 'ring' ? 'no' : 'end');
  }
  /** The last call has been read. */
  clear() { if (!this.busy && this.call) { this.call = null; this.changed(); } }

  // --- Groups ---
  /** Join a running group call */
  join(id, conv, media, video = !!media.video) {
    if (this.busy || this.io.elsewhere()) throw new Error('You’re already on a call.');
    if (this.#full(id)) throw new Error('The call is full.');
    this.#past.delete(id);
    this.#enter(this.#open({ id, conv, media, video, group: true, out: false, s: session() }));
  }
  /** Who is in the call, without me: [person]; empty if it is not running */
  inside(id) { return [...this.rooms.get(id)?.people.keys() ?? []]; }
  /** ID of the running call in this conversation */
  running(conv) { return [...this.rooms].filter(([, r]) => r.conv === conv && r.people.size).map(([id]) => id).sort()[0] ?? null; }
  #full(id) { return this.inside(id).length >= CROWD; }
  #enter(call) {
    const room = this.rooms.get(call.id);
    // Order of joining, readable the same way for everyone: after those already there, even if the clock is wrong
    Object.assign(call, { state: 'link', began: 0, came: this.io.now(), j: Math.max(this.io.now(), ...[...room?.people.values() ?? []].map(p => p.j + 1)) });
    this.#note(call.id, { s: 'on' }); this.#beat(call);
    for (const [id, p] of room?.people ?? []) this.#peer(call, id, p);
    this.#after(call, SETTLE, () => { if (!call.links.size && !call.since) this.#over(call, 'end'); }); // nobody was there any more
    this.changed();
  }
  /** “I am in”, to everyone, for as long as I am */
  #beat(call) {
    let i = 0, stop = () => {};
    const { s } = call, say = () => this.say(call, 'in', { j: call.j, e: call.since ? Math.round((this.io.now() - call.since) / 1000) : 0, ...this.shows() });
    const go = () => { say(); this.#reap(call); if (this.#mine(call) && call.s === s) stop = this.io.later(go, BEATS[i++] ?? BEAT); };
    call.beat?.(); call.beat = () => stop(); call.stop.add(call.beat); go();
  }
  /** Whoever can neither be reached nor sends anything is gone. */
  #reap(call) {
    const people = this.rooms.get(call.id)?.people;
    const lost = [...call.links.values()].filter(l => !l.up && this.io.now() - Math.max(l.met, people?.get(l.id)?.at ?? 0) > GONE);
    if (!call.since || lost.length < call.links.size || !lost.length) { for (const l of lost) this.#drop(l); return; }
    // All at once: then it is probably my own network that is gone. The others have given up on me, so carry on with a new session as soon as someone can be heard.
    for (const l of lost) this.#part(l);
    this.#renew(call); this.#beat(call); this.#after(call, AGAIN, () => { if (!call.links.size) this.#over(call, 'lost'); }); this.changed();
  }
  #renew(call) { Object.assign(call, { state: 'link', s: session(), n: 0, heard: new Map(), gone: new Set(), j: this.io.now(), came: this.io.now() }); }
  /** Someone is there. The latest session counts for each person: another device, or the same one after a crash. */
  #peer(call, from, { s, j }) {
    const old = call.links.get(from);
    if (old?.s === s) { old.j = j; return old; }
    if (call.gone.has(from + s) || (old && (old.j ?? 0) > j)) return null;
    if (old) { call.gone.add(from + old.s); this.#part(old); }
    const others = [...call.links.values()], before = l => (l.j ?? 0) - j || (l.s < s ? -1 : 1);
    // Full: whoever came later leaves. If two came at once, both sides go by the same order, and whoever is one too many notices it themselves (#crowded).
    if (Number.isNaN(j)) { if (others.length >= CROWD - 1) return null; j = this.io.now(); } // Only their own message says when they joined
    if (others.length >= CROWD - 1 && (others.length >= CROWD || others.every(l => before(l) < 0 || this.io.now() - l.met > SETTLE))) { call.gone.add(from + s); this.say(call, 'bye', { to: from, t: s, why: 'full' }); return null; }
    if (call.state === 'call') call.state = 'link';
    const link = this.#meet(call, from, s); link.j = j;
    this.#fit(call); this.changed();
    return link;
  }
  #crowded(call) {
    const people = [...this.rooms.get(call.id)?.people.values() ?? []];
    return this.io.now() - call.came < SETTLE && people.filter(p => p.j < call.j || (p.j === call.j && p.s < call.s)).length >= CROWD;
  }
  /** Closes a connection and still counts what went over it. */
  #part(link) { const { call } = link; call.meter?.read(link).then(() => { if (call.state === 'over') this.#bill(call); }); link.close(); call.links.delete(link.id); }
  /** Someone has left. Alone, the call ends, unless I have only just started it and it is still ringing. */
  #drop(link) {
    const { call } = link;
    call.gone.add(link.id + link.s); this.#part(link);
    if (!call.links.size && call.state !== 'call') { if (call.since || !call.out) return this.#over(call, 'end'); if (this.io.now() - call.j > (RING + PATIENCE) * 1000) return this.#over(call, 'none'); call.state = 'call'; }
    this.#fit(call); this.changed();
  }
  #fit(call) { for (const l of call.links.values()) if (l.was) l.fit(call.links.size, this.io.wish()); }
  /** What I chose for my picture has changed. */
  refit() { if (this.busy) this.#fit(this.call); }
  /** Two calls in the same group, started almost at the same time: everyone moves to the one with the smaller ID. */
  #merge(id) {
    const call = this.call, a = this.#known.get(call?.id), b = this.#known.get(id), room = this.rooms.get(id);
    if (!this.busy || !call.group || call.state === 'ring' || !a || !b || b.conv !== call.conv || id >= call.id || Math.abs(a.ts - b.ts) > TWINS || !room?.people.size) return;
    this.say(call, 'bye', { why: 'end' }); this.#note(call.id, { s: 'same' });
    for (const l of [...call.links.values()]) this.#part(l);
    this.#renew(call); Object.assign(call, { id, out: false });
    this.#enter(call);
  }
  /** Messages from group calls, even if I am not in them. → was that new? */
  #roomed(conv, from, { c, s, n, y, j, e, t }) {
    let room = this.rooms.get(c);
    if (y === 'bye' && t === undefined) {
      if (!room) return;
      room.ended.add(from + s);
      if (room.people.get(from)?.s === s) { room.people.delete(from); this.#emptied(c, room); }
      return;
    }
    if (y !== 'in' || !Number.isSafeInteger(j)) return;
    if (!room) { if (this.rooms.size >= 50) return; this.rooms.set(c, room = { conv, people: new Map(), ended: new Set(), began: 0 }); }
    const old = room.people.get(from);
    if (room.conv !== conv || room.ended.has(from + s) || (old && (old.s === s ? n <= old.n : j < old.j)) || (!old && room.people.size >= 20)) return;
    room.people.set(from, { s, n, j, at: this.io.now() });
    if (e > 0 && e < 86_400) { const began = this.io.now() - e * 1000; room.began = room.began ? Math.min(room.began, began) : began; }
    if (!old) this.io.room(c);
    this.#sweep ??= this.io.later(() => this.#swept(), BEAT);
  }
  #emptied(id, room) {
    const { call } = this;
    if (!room.people.size && this.busy && call.id === id && call.state === 'ring') this.#over(call, 'missed', { quiet: true });
    this.io.room(id);
  }
  /** Clears out whoever no longer sends anything; the room itself stays for a while so that latecomers do not reopen it. */
  #swept() {
    this.#sweep = null; const now = this.io.now();
    for (const [id, room] of this.rooms) {
      const before = room.people.size;
      for (const [who, p] of room.people) if (now - p.at > GONE) room.people.delete(who);
      if (room.people.size) room.empty = 0; else if (!(room.empty ||= now) || now - room.empty > 600_000) this.rooms.delete(id);
      if (room.people.size !== before) this.#emptied(id, room);
    }
    if (this.rooms.size) this.#sweep = this.io.later(() => this.#swept(), BEAT);
  }
  /** Blocked, removed from the group or left by myself: ok(person) says who is still allowed. */
  recheck(conv, ok) {
    const { call } = this;
    for (const [id, r] of this.rooms) if (r.conv === conv) { let n = 0; for (const [who, p] of r.people) if (!ok(who)) { r.people.delete(who); r.ended.add(who + p.s); n++; } if (n) this.#emptied(id, r); }
    if (!this.busy || call.conv !== conv) return;
    if (!ok(null)) return this.hangup();
    for (const l of [...call.links.values()]) if (!ok(l.id)) this.#drop(l);
  }

  // --- Measuring ---
  /** Measure once per second, from the first connection on: only then is the data total complete later. */
  #measure(call) {
    if (call.meter) return;
    call.meter = new Meter(this.io);
    let stop; const go = () => { call.meter.take([...call.links.values()]); stop = this.io.later(go, 1000); };
    stop = this.io.later(go, 0); call.stop.add(() => stop());
  }
  /** Records the data that has been added since last time. */
  #bill(call) {
    const { up, down } = call.meter.total, { up: u, down: d } = call.billed ?? { up: 0, down: 0 };
    if (up + down > u + d) { call.billed = { up, down }; this.io.data(call.id, { up: up - u, down: down - d }); }
  }
  #meet(call, from, s) {
    const link = new Link(this, call, from, s, call.s < s);
    link.met = this.io.now(); call.links.set(from, link); this.#measure(call);
    return link;
  }
  /** quiet: the others already know. */
  #over(call, why, { quiet = false } = {}) {
    if (call.state === 'over') return;
    const secs = call.since ? Math.round((this.io.now() - call.since) / 1000) : 0, inside = call.state !== 'ring', met = call.state === 'link' || call.state === 'on', grund = why === 'no' || TORN.includes(why) ? why : 'end';
    for (const stop of call.stop) stop();
    call.stop.clear();
    if (!quiet && call.id) {
      const bye = () => this.say(call, 'bye', { why: grund, ...(call.from && !call.group && { to: call.from }) });
      if (inside || !call.group) { bye(); for (const ms of [700, 2500]) this.io.later(bye, ms); }
      this.#note(call.id, why === 'no' ? { s: 'no' } : { s: 'end', secs, ...((call.group ? call.since : met) && { on: true }), ...(TORN.includes(grund) && { why: grund }) });
    }
    Object.assign(call, { state: 'over', why, secs });
    // First record what has been measured (the page may be closing right now), then the rest since the last measurement
    if (call.meter) { this.#bill(call); Promise.all([...call.links.values()].map(l => call.meter.read(l))).then(() => this.#bill(call)); }
    for (const link of call.links.values()) link.close();
    this.#release(call.media); call.media = {};
    if (call.id) { this.#past.delete(call.id); this.#past.set(call.id, { call, at: 0 }); if (this.#past.size > 20) this.#past.delete(this.#past.keys().next().value); }
    log('Call', () => `${cut(call.id)} ended: ${why}, ${secs} s`);
    this.changed();
  }
  /** Microphone and camera go off here, however the call ends. */
  #release(media) { for (const t of Object.values(media)) t?.stop(); }
  /** App is closing. */
  close() { if (this.busy) this.#over(this.call, 'end'); this.#sweep?.(); this.#sweep = null; this.rooms.clear(); }

  // --- Ephemeral messages from the other side; from has been checked. mine: from another of my devices, only in groups ---
  heard(conv, from, x, mine = false) {
    const { c, s, t, n, y } = x ?? {}, call = this.call, group = this.io.many(conv);
    if (typeof c !== 'string' || c.length > 100 || !HEX.test(s) || !Number.isSafeInteger(n)) return;
    if (group && mine) { if (y === 'in' && this.busy && call.id === c && call.state !== 'ring' && Number.isSafeInteger(x.j) && x.j > call.j) this.#over(call, 'other', { quiet: true }); return; }
    if (group) { this.#roomed(conv, from, x); if (y === 'in') this.#merge(c); }
    if (this.#past.has(c) && !(this.busy && this.call.id === c)) { // My hang-up got lost
      const p = this.#past.get(c), now = this.io.now();
      if (y !== 'bye' && y !== 'ring' && p.call.conv === conv && (!group || t === p.call.s) && now - p.at > 1000) { p.at = now; this.say(p.call, 'bye', { to: from, t: s, why: 'end' }); }
      return;
    }
    if (!this.busy || call.id !== c || call.conv !== conv || (t !== undefined && t !== call.s) || s === call.s) return;
    if (!this.#new(call, from, s, n)) return;
    const link = call.links.get(from);
    if (group) return this.#crew(call, from, x, link);
    if (y === 'bye') return this.#bye(call, from, x, link);
    if (call.state === 'ring') return;
    if (y === 'ring') { if (call.state === 'call' && !call.there) { call.there = true; this.changed(); } return; }
    if (link?.s === s) return link.hear(y, x);
    if (y !== 'here' && y !== 'desc') return;
    if (link) return this.say(call, 'bye', { to: from, t: s, why: 'other' }); // a second device was a moment later
    if (call.state !== 'call') return;
    call.state = 'link';
    this.#meet(call, from, s).hear(y, x); this.changed();
  }
  /** Each counter is valid once; anything far back is never valid again. Sessions count per person, so nobody uses up someone else's. */
  #new(call, from, s, n) {
    const id = from + s, old = call.heard.get(id) ?? { top: 0, seen: new Set() };
    if (old.seen.has(n) || n <= old.top - 500 || (!call.heard.has(id) && [...call.heard.keys()].filter(k => k.startsWith(from)).length > 30)) return false;
    old.seen.add(n); old.top = Math.max(old.top, n); call.heard.set(id, old);
    if (old.seen.size > 1000) for (const k of old.seen) if (k <= old.top - 500) old.seen.delete(k);
    return true;
  }
  /** In a group call: in and bye are for everyone, the rest only for me. */
  #crew(call, from, x, link) {
    const { s, t, y, why } = x, room = this.rooms.get(call.id);
    if (call.state === 'ring') return;
    if (y === 'ring') { if (call.state === 'call' && !call.there) { call.there = true; this.changed(); } return; }
    if (y === 'bye') {
      if (why === 'full' && t) { if (call.state === 'link' && !call.since) this.#over(call, 'full'); return; }
      if (link?.s === s) this.#drop(link); else call.gone.add(from + s);
      return;
    }
    if (room?.began && (!call.since || room.began < call.since)) { call.began = room.began; if (call.since) call.since = room.began; }
    if (this.#crowded(call)) return this.#over(call, 'full');
    if (y === 'in') { const now = this.#peer(call, from, x); now?.shows(x, true); return; }
    // Connection data can overtake the first message
    const own = link?.s === s ? link : ['here', 'desc'].includes(y) ? this.#peer(call, from, { s, j: room?.people.get(from)?.s === s ? room.people.get(from).j : link ? 0 : NaN }) : null;
    own?.hear(y, x);
  }
  #bye(call, from, { s, why }, link) {
    if (link ? link.s !== s : call.state === 'ring' && s !== call.host) return;
    if (why === 'other') { if (call.state === 'link') this.#over(call, 'other', { quiet: true }); return; }
    if (call.state === 'call' && !['no', 'busy'].includes(why)) return;
    this.#over(call, call.state === 'ring' ? 'missed' : call.state === 'call' ? why : torn(why), { quiet: true });
  }
  /** Permanent notes on a call, including from my other devices. */
  noted(id, from, mine, { s, why, on } = {}) {
    const call = this.call;
    if (!this.busy || call.id !== id) return;
    if (mine) { if (call.state === 'ring') this.#over(call, 'other', { quiet: true }); return; }
    if (call.group) { if (call.state === 'ring' && s === 'end' && !on && from === call.from) this.#over(call, 'missed', { quiet: true }); return; }
    if (s === 'end') return this.#over(call, call.state === 'ring' ? 'missed' : torn(why), { quiet: true });
    if (call.state === 'call' && (s === 'no' || s === 'busy')) this.#over(call, s, { quiet: true });
  }

  // --- From the connections ---
  linked(link) {
    const { call } = link;
    if (!this.#mine(call)) return;
    call.state = 'on'; call.since ||= call.began || this.io.now();
    log('Call', () => `${cut(call.id)} connected`);
    link.tell(); link.fit(call.links.size, this.io.wish()); this.changed();
  }
  left(link) { if (!this.#mine(link.call) || link.call.links.get(link.id) !== link) return; if (link.call.group) this.#drop(link); else this.#over(link.call, 'end', { quiet: true }); }
  /** In a group the call stays as long as I am connected to anyone; a single connection keeps trying. */
  #stuck({ call }, why) { if (!this.#mine(call)) return; if (!call.group || [...call.links.values()].every(l => l.failed && !l.up)) this.#over(call, why); else this.changed(); }
  unreachable(link) { this.#stuck(link, 'path'); }
  lost(link) { this.#stuck(link, 'lost'); }

  // --- During the call ---
  mute(on) { const { audio } = this.call?.media ?? {}; if (audio) { audio.enabled = !on; this.#tell(); } }
  /** The system has taken away the camera, microphone or screen. */
  ended(track) { const { media } = this.call ?? {}; if (this.busy && track) for (const k of PARTS) if (media[k] === track) { if (k === 'audio') this.changed(); else this.use(k, null); } }
  /** New track for one of the PARTS, null turns the camera or the shared screen off entirely. The old one is stopped. */
  use(kind, track) {
    const call = this.call;
    if (!this.busy || call.state === 'ring') return track?.stop();
    const old = call.media[kind];
    if (kind === 'audio' && old && track) track.enabled = old.enabled;
    call.media = { ...call.media, [kind]: track }; if (old !== track) old?.stop();
    for (const l of call.links.values()) l.use();
    if (kind === 'screen' || track) this.#fit(call);
    this.#tell();
  }
  #tell() { for (const l of this.call.links.values()) l.tell(); this.changed(); }
  /** The network has changed. */
  refresh() { if (this.busy) for (const l of this.call.links.values()) if (l.was) l.mend(); }

  view() {
    const c = this.call;
    return c && { id: c.id, conv: c.conv, group: !!c.group, from: c.from, state: c.state, why: c.why, out: c.out, video: c.video, there: c.there, since: c.since, secs: c.secs ?? 0, media: c.media, meter: c.meter, a: !!c.media.audio?.enabled, v: !!c.media.video?.enabled, scr: !!c.media.screen,
      people: [...c.links.values()].map(l => ({ id: l.id, up: l.up, was: l.was, failed: l.failed, tracks: l.tracks, ...l.their })) };
  }
  /** Person → volume 0…1 */
  levels() { return new Map(this.busy ? [...this.call.links.values()].filter(l => l.up).map(l => [l.id, l.level()]) : []); }
}
