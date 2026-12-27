// Anrufe: klingeln, annehmen, verbinden, auflegen. Ohne DOM und ohne Nostr: Verbindungen, Uhr und Versand kommen von außen (siehe Phone).
//
// Die Einladung ist eine Nachricht im Gespräch, ihre id ist die Anrufkennung. Alles Weitere geht flüchtig: { c: Anruf, s: meine Sitzung, t: gemeinte Sitzung, n: Zähler, y: Art, … }.
// Eine Sitzung ist die Teilnahme eines Geräts, eine Zufallszahl. Je Paar von Sitzungen gibt es eine Verbindung (Link); wer die kleinere Zahl hat, bietet an.
// Wer anruft, nimmt eine Zahl ab f, wer annimmt, eine darunter: Dann kommt das Angebot sofort mit dem Annehmen, und eine Antwort genügt.
//
// Woher etwas kommt, hat der Aufrufer geprüft: Absender (Signatur), Gespräch und Empfänger sind in die Signatur eingebunden. Hier zählen Anruf, Sitzung, Rolle, Runde und Zähler.
// Der Fingerabdruck der Verschlüsselung steht in der Beschreibung (desc) und darf sich je Sitzung nie ändern. Ein Relay kann ihn weder lesen noch austauschen.
//
// Flüchtiges geht verloren. Deshalb wiederholt jede Seite ihren Stand, bis die andere ihn bestätigt oder die Verbindung steht. Doppeltes schadet nicht.
//
// In einer Gruppe verbindet sich jede Person mit jeder, höchstens fünf. Wer drin ist, sagt es allen alle paar Sekunden (in); daraus weiß auch die übrige Gruppe, dass ein Anruf läuft (rooms).
// Alles Übrige geht an genau eine Person und ist für sie verschlüsselt, siehe messenger.js. Je Paar bietet an, wer die kleinere Sitzung hat, egal wer zuerst da war.
import { Meter } from './meter.js';
import { bytesToHex, randomBytes } from './bytes.js';
import { cut, log } from './trace.js';

/** So viele Sekunden klingelt eine Einladung. */
export const RING = 45;
const PATIENCE = 4, GATHER = 350, LATE = 120, REPEAT = [900, 1200, 1800, 2500, 3500], CONNECT = 25_000, SHAKY = 1500, MEND = 6000, LOST = 30_000, LINGER = 300, MOST = 60_000, MANY = 60;
/** Gruppen: höchstens so viele im Anruf; Takt der Meldungen und wie lange jemand ohne Meldung noch zählt; so nah beieinander begonnene Anrufe werden einer */
export const CROWD = 5;
const BEATS = [900, 1600, 2500], BEAT = 5000, GONE = 13_000, AGAIN = 17_000, SETTLE = 10_000, TWINS = 15;
/** Mein Bild an eine Person, wenn ich so viele habe: Bit je Sekunde, Zeilen der kürzeren Seite, Bilder je Sekunde. Bei einer entscheidet der Browser. */
const SHARE = [[], [900_000, 480, 30], [500_000, 360, 24], [350_000, 270, 20]];
const HEX = /^[0-9a-f]{16}$/;
const session = first => { const x = bytesToHex(randomBytes(8)); return first ? `f${x.slice(1)}` : x[0] === 'f' ? `0${x.slice(1)}` : x; };
/** Adresse eines STUN- oder TURN-Servers, auch ohne Vorsatz eingetippt; null, wenn es keine ist */
export function iceUrl(text, kind) {
  const [, scheme, host, port, query] = String(text ?? '').trim().toLowerCase().match(/^(?:(stuns?|turns?):(?:\/\/)?)?((?:[a-z0-9-]+\.)*[a-z0-9-]+|\[[0-9a-f:]+\])(:\d{1,5})?(\?transport=(?:udp|tcp))?$/) ?? [];
  if (!host || host.length > 200 || (scheme && !scheme.startsWith(kind)) || (query && kind === 'stun') || Number(port?.slice(1)) > 65535) return null;
  return `${scheme ?? kind}:${host}${port ?? ''}${query ?? ''}`;
}
/** Fingerabdrücke einer Beschreibung, jeder einmal */
const prints = sdp => [...new Set([...sdp.matchAll(/^a=fingerprint:\s*(\S+ \S+)\s*$/gim)].map(m => m[1].toUpperCase()))].sort().join();
const isDesc = (d, type) => d?.type === type && typeof d.sdp === 'string' && d.sdp.length <= MOST && !!prints(d.sdp);
const isCand = c => typeof c?.candidate === 'string' && c.candidate.length < 600;
/** Wer zuerst aufgibt, sagt der anderen Seite, woran es lag. */
const TORN = ['path', 'lost'], torn = why => TORN.includes(why) ? why : 'end';
const state = pc => pc.connectionState ?? { checking: 'connecting', completed: 'connected' }[pc.iceConnectionState] ?? pc.iceConnectionState;

/** Verbindung zu einer Sitzung. first: Ich biete an und erneuere. g zählt die Runden, jede ist ein Angebot mit Antwort. */
class Link {
  g = 0; up = false; was = false; closed = false; failed = false; tracks = {}; their = { a: true, v: false };
  #pc; #line; #senders = {}; #print = ''; #work = Promise.resolve(); #cands = []; #early = []; #taken = new Set(); #answered = false; #ready = false; #heard = 0; #sent = false; #turn = 0; #stop = new Map(); #mended = 0;
  constructor(phone, call, id, s, first) {
    Object.assign(this, { phone, call, id, s, first });
    const pc = this.#pc = phone.io.rtc({ iceServers: phone.io.servers(), bundlePolicy: 'max-bundle' });
    this.#line = pc.createDataChannel('anruf', { negotiated: true, id: 0 });
    this.#line.onopen = () => this.tell();
    this.#line.onmessage = ({ data }) => { let x; try { x = JSON.parse(data); } catch { return; } if (x?.bye) phone.left(this); else this.shows(x); };
    pc.onicecandidate = ({ candidate }) => { if (candidate?.candidate) { this.#cands.push(candidate.toJSON?.() ?? candidate); if (this.#sent) this.#in('cand', LATE, () => this.#sayCands()); } };
    pc.ontrack = ({ track }) => { this.tracks = { ...this.tracks, [track.kind]: track }; phone.changed(); };
    pc.onconnectionstatechange = pc.oniceconnectionstatechange = () => this.#moved();
    if (first) for (const kind of ['audio', 'video']) this.#senders[kind] = pc.addTransceiver(call.media[kind] ?? kind, { direction: 'sendrecv' }).sender;
    this.#in('connect', CONNECT, () => { if (!this.was) { this.failed = true; phone.unreachable(this); this.mend(); } }); // in der Gruppe geht es weiter
    if (first) this.#do(() => this.#offer()); else { this.#say('here'); this.#again(); }
  }
  get pc() { return this.#pc; }
  #say(y, x = {}) { this.phone.say(this.call, y, { to: this.id, t: this.s, ...x }); }
  /** Je Name läuft höchstens eine Uhr. */
  #in(name, ms, fn) { this.#stop.get(name)?.(); this.#stop.set(name, this.phone.io.later(() => { this.#stop.delete(name); if (!this.closed) fn(); }, ms)); }
  #off(...names) { for (const n of names) { this.#stop.get(n)?.(); this.#stop.delete(n); } }
  #do(fn) { return this.#work = this.#work.then(() => this.closed || fn()).catch(e => log('Anruf', () => `${cut(this.call.id)} ${this.s.slice(0, 4)}: ${e.message}`)); }

  // --- Runde: Angebot, Antwort, nachgereichte Kandidaten ---
  #round(g) { this.g = g; this.#cands = []; this.#taken.clear(); this.#answered = this.#ready = this.#sent = false; this.#heard = 0; this.#turn = 0; this.#early = this.#early.filter(x => x.g >= g); }
  async #offer(restart = false) {
    this.#round(this.g + 1);
    await this.#pc.setLocalDescription(await this.#pc.createOffer({ iceRestart: restart }));
    await this.#gather(); this.#sayDesc(); this.#again();
  }
  /** Kurz sammeln: Was jetzt schon da ist, reist gleich mit. */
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
  /** Wiederholen, bis nichts mehr offen ist. */
  #again() { this.#in('again', REPEAT[Math.min(this.#turn++, REPEAT.length - 1)], () => { if (this.#repeat()) this.#again(); }); }
  #repeat() {
    if (this.up) return false;
    if (!this.#sent) { if (!this.first) this.#say('here'); return true; } // noch kein Angebot gehört oder noch am Sammeln
    if (!this.#answered) this.#sayDesc(); else if (this.#heard < this.#cands.length) this.#sayCands();
    return true;
  }
  async #add(cands) {
    for (const c of (Array.isArray(cands) ? cands : []).slice(0, MANY).filter(isCand)) {
      if (this.#taken.has(c.candidate)) continue;
      this.#taken.add(c.candidate);
      await this.#pc.addIceCandidate({ candidate: c.candidate, sdpMid: c.sdpMid ?? null, sdpMLineIndex: c.sdpMLineIndex ?? null }).catch(() => {}); // aus einer alten Runde
    }
  }
  #known(sdp) { const p = prints(sdp); if (this.#print && this.#print !== p) return false; this.#print = p; return true; }

  hear(y, x) {
    if (y === 'desc' || y === 'here') this.shows(x);
    if (y === 'desc') return this.#do(() => this.#onDesc(x));
    if (y === 'cand') return this.#do(async () => {
      if (x.g !== this.g || !this.#ready) return void (Number.isInteger(x.g) && x.g >= this.g && x.g <= this.g + 1 && this.#early.length < 20 && this.#early.push(x)); // war schneller als die Beschreibung
      await this.#add(x.k); this.#say('ack', { g: x.g, k: this.#taken.size });
    });
    if (y === 'ack' && x.g === this.g) { this.#answered = this.#answered || !this.first; this.#heard = Math.max(this.#heard, Number(x.k) || 0); }
    if (y === 'again' && this.first && x.g === this.g) this.mend();
  }
  async #onDesc({ g, d, k }) {
    const pc = this.#pc;
    if (this.first) {
      if (g !== this.g || !isDesc(d, 'answer')) return;
      if (!this.#ready) {
        if (!this.#known(d.sdp)) return;
        await pc.setRemoteDescription({ type: d.type, sdp: d.sdp }); this.#ready = this.#answered = true;
      }
    } else {
      if (!Number.isInteger(g) || g < this.g || g > this.g + 1000 || !isDesc(d, 'offer')) return;
      if (g === this.g) return this.#sayDesc(); // meine Antwort ging verloren
      if (!this.#known(d.sdp)) return;
      this.#round(g);
      await pc.setRemoteDescription({ type: d.type, sdp: d.sdp }); this.#ready = true;
      for (const t of pc.getTransceivers()) {
        const { kind } = t.receiver.track;
        t.direction = 'sendrecv'; this.#senders[kind] = t.sender; await t.sender.replaceTrack(this.call.media[kind] ?? null);
      }
      await pc.setLocalDescription(await pc.createAnswer());
    }
    await this.#add(k);
    for (const x of this.#early.filter(x => x.g === g)) await this.#add(x.k);
    if (this.first) return this.#say('ack', { g, k: this.#taken.size });
    if (!this.#sent) { await this.#gather(); this.#sayDesc(); this.#again(); }
  }

  // --- Steht sie? ---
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
  /** Neue Wege suchen, ohne neu anzurufen. Nur wer anbietet, kann es; die andere Seite bittet darum. */
  mend() {
    if (this.closed) return;
    const at = this.phone.io.now();
    if (at - this.#mended >= MEND / 2) { this.#mended = at; if (this.first) this.#do(() => this.#offer(true)); else this.#say('again', { g: this.g }); }
    if (!this.up) this.#in('mend', this.failed ? 3 * MEND : MEND, () => this.mend());
  }

  // --- Ton und Bild ---
  shows({ a, v }) { if (typeof a !== 'boolean' || typeof v !== 'boolean' || (a === this.their.a && v === this.their.v)) return; this.their = { a, v }; this.phone.changed(); }
  tell(x = this.phone.shows()) { if (this.#line.readyState === 'open') try { this.#line.send(JSON.stringify(x)); } catch { /* gerade geschlossen */ } }
  use(kind, track) { return this.#do(() => this.#senders[kind]?.replaceTrack(track)); }
  /** Je mehr zuschauen, desto kleiner geht mein Bild an jeden: others = Zahl der Verbindungen */
  fit(others) {
    return this.#do(async () => {
      const sender = this.#senders.video, now = sender?.getParameters?.();
      if (!now?.encodings?.length) return; // noch nicht ausgehandelt, nach dem Verbinden noch einmal
      const [bits, lines, rate] = SHARE[Math.min(others, SHARE.length) - 1] ?? [], { width = 0, height = 0 } = sender.track?.getSettings?.() ?? {}, [e] = now.encodings, scale = lines ? Math.max(1, Math.min(width, height) / lines) : 1;
      if (e.maxBitrate === bits && e.maxFramerate === rate && (e.scaleResolutionDownBy ?? 1) === scale) return;
      if (bits) Object.assign(e, { maxBitrate: bits, maxFramerate: rate }); else { delete e.maxBitrate; delete e.maxFramerate; }
      e.scaleResolutionDownBy = scale; await sender.setParameters(now);
    });
  }
  /** Lautstärke, mit der die Person gerade ankommt, 0…1 */
  level() { const r = this.#pc.getReceivers?.().find(x => x.track?.kind === 'audio'); return r?.getSynchronizationSources?.()[0]?.audioLevel ?? 0; }
  close() {
    if (this.closed) return;
    this.tell({ bye: true }); this.closed = true; this.up = false; this.tracks = {};
    this.#off(...this.#stop.keys());
    this.phone.io.later(() => this.#pc.close(), LINGER); // der Abschied soll noch hinaus
  }
}

const clock = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return () => clearTimeout(t); };
/**
 * Ein Gerät, höchstens ein Anruf. state: ring (es klingelt hier) | call (es klingelt drüben) | link (angenommen) | on (verbunden) | over (vorbei, why sagt warum).
 * why: end | no | busy | none (keine Antwort) | missed | other (anderes Gerät) | path (kein Weg) | lost | full | error
 * io: rtc(config) → RTCPeerConnection, servers() → iceServers, many(conv) → Gruppe?, send(conv, wer, text) flüchtig, wer = conv heißt an alle; invite(conv, x) → Anrufkennung, note(Kennung, x) bleibend,
 * data(Kennung, { up, down }) Byte, change(), room(Kennung) dort kam oder ging jemand, later(fn, ms) → abbrechen(), now()
 */
export class Phone {
  /** Laufende Gruppenanrufe, auch solche, in denen ich nicht bin: Kennung → { conv, people: Person → { s, n, j, at }, ended, elapsed } */
  rooms = new Map();
  call = null; #known = new Map(); #past = new Map(); #sweep = null;
  constructor(io) { this.io = { later: clock, now: Date.now, change() {}, data() {}, room() {}, many: () => false, ...io }; }
  changed() { this.io.change(); }
  /** Läuft oder klingelt hier etwas? */
  get busy() { return !!this.call && this.call.state !== 'over'; }
  #mine(call) { return this.call === call && call.state !== 'over'; }
  #open(x) { return this.call = { id: null, state: 'call', why: '', there: false, since: 0, media: {}, links: new Map(), heard: new Map(), gone: new Set(), rivals: [], n: 0, stop: new Set(), ...x }; }
  #after(call, ms, fn) { call.stop.add(this.io.later(() => { if (this.#mine(call)) fn(); }, ms)); }
  #note(id, x) { Promise.resolve(this.io.note(id, x)).catch(e => log('Anruf', () => `${cut(id)}: ${e.message}`)); }
  #met(x) { this.#known.set(x.id, x); if (this.#known.size > 200) this.#known.delete(this.#known.keys().next().value); }
  shows() { const { audio, video } = this.call?.media ?? {}; return { a: !!audio?.enabled, v: !!video?.enabled }; }
  say(call, y, { to = call.conv, ...x } = {}) { if (call.id) this.io.send(call.conv, to, { c: call.id, s: call.s, n: ++call.n, y, ...x }); }

  // --- Anrufen und angerufen werden ---
  /** media: { audio, video } Spuren von Mikrofon und Kamera; sie gehören ab jetzt dem Anruf und werden mit ihm beendet. */
  async start(conv, media, video = !!media.video) {
    if (this.busy) throw new Error('Du telefonierst gerade schon.');
    const call = this.#open({ conv, media, video, group: this.io.many(conv), out: true, s: session(true), j: this.io.now() });
    this.changed();
    try { call.id = await this.io.invite(conv, { video, s: call.s }); } catch (e) { this.#over(call, 'error', { quiet: true }); throw e; }
    this.#met({ id: call.id, conv, ts: this.io.now() / 1000 });
    if (!this.#mine(call)) { this.say(call, 'bye', { why: 'end' }); return this.#note(call.id, { s: 'end', secs: 0 }); } // schon wieder aufgelegt
    this.#after(call, (RING + PATIENCE) * 1000, () => { if (call.state === 'call') this.#over(call, 'none'); });
    if (call.group) { this.#beat(call); for (const id of this.rooms.keys()) this.#merge(id); } else for (const x of call.rivals.splice(0)) this.#rival(call, x);
    this.changed();
  }
  /** Eine Einladung von jemandem, der mich anrufen darf: { id, conv, from, ts, video, s } */
  invited(x) {
    const age = this.io.now() / 1000 - x.ts, c = this.call, group = this.io.many(x.conv);
    if (this.#known.has(x.id)) return;
    this.#met(x);
    if (Math.abs(age) > RING || !HEX.test(x.s)) return;
    if (this.busy && group) { // Wer gerade spricht, sieht im Verlauf, dass dort etwas läuft
      if (c.conv !== x.conv) return;
      if (c.state !== 'ring') return this.#merge(x.id);
      if (x.id > c.id) return;
      this.#over(c, 'missed', { quiet: true });
    } else if (this.busy) {
      if (c.conv === x.conv && c.state === 'call') return c.id ? this.#rival(c, x) : void c.rivals.push(x);
      // Wer noch einmal anruft, hat den vorigen Anruf hinter sich, auch wenn das Auflegen nie ankam.
      if (c.conv !== x.conv || [...c.links.values()].some(l => l.up)) { this.#note(x.id, { s: 'busy' }); return this.io.send(x.conv, x.from, { c: x.id, s: session(), t: x.s, n: 1, y: 'bye', why: 'busy' }); }
      this.#over(c, c.state === 'ring' ? 'missed' : 'lost', { quiet: true });
    }
    const call = this.#open({ id: x.id, conv: x.conv, from: x.from, host: x.s, video: x.video, group, state: 'ring', out: false, s: session() });
    this.say(call, 'ring', { to: x.from, t: x.s });
    this.#after(call, Math.max(1, (RING - Math.max(0, age)) * 1000), () => { if (call.state === 'ring') this.#over(call, 'missed', { quiet: true }); });
    this.changed();
  }
  /** Beide rufen gleichzeitig an: Der Anruf mit der kleineren Kennung gilt, der andere geht darin auf. Beide Seiten entscheiden gleich. */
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
  /** Auflegen, ablehnen, abbrechen oder gehen, je nachdem. */
  hangup() {
    const call = this.call;
    if (!this.busy) return;
    this.#over(call, call.state === 'ring' ? 'no' : 'end');
  }
  /** Der letzte Anruf ist gelesen. */
  clear() { if (!this.busy && this.call) { this.call = null; this.changed(); } }

  // --- Gruppen ---
  /** Zu einem laufenden Gruppenanruf dazukommen */
  join(id, conv, media, video = !!media.video) {
    if (this.busy) throw new Error('Du telefonierst gerade schon.');
    if (this.#full(id)) throw new Error('Der Anruf ist voll.');
    this.#past.delete(id);
    this.#enter(this.#open({ id, conv, media, video, group: true, out: false, s: session() }));
  }
  /** Wer im Anruf ist, ohne mich: [Person]; leer, wenn er nicht läuft */
  inside(id) { return [...this.rooms.get(id)?.people.keys() ?? []]; }
  /** Kennung des laufenden Anrufs in diesem Gespräch */
  running(conv) { return [...this.rooms].filter(([, r]) => r.conv === conv && r.people.size).map(([id]) => id).sort()[0] ?? null; }
  #full(id) { return this.inside(id).length >= CROWD; }
  #enter(call) {
    const room = this.rooms.get(call.id);
    // Reihenfolge des Beitritts, für alle gleich lesbar: auch bei falsch gehender Uhr nach denen, die schon da sind
    Object.assign(call, { state: 'link', began: 0, came: this.io.now(), j: Math.max(this.io.now(), ...[...room?.people.values() ?? []].map(p => p.j + 1)) });
    this.#note(call.id, { s: 'on' }); this.#beat(call);
    for (const [id, p] of room?.people ?? []) this.#peer(call, id, p);
    this.#after(call, SETTLE, () => { if (!call.links.size && !call.since) this.#over(call, 'end'); }); // da war niemand mehr
    this.changed();
  }
  /** „Ich bin dabei“, an alle, solange ich es bin */
  #beat(call) {
    let i = 0, stop = () => {};
    const { s } = call, say = () => this.say(call, 'in', { j: call.j, e: call.since ? Math.round((this.io.now() - call.since) / 1000) : 0, ...this.shows() });
    const go = () => { say(); this.#reap(call); if (this.#mine(call) && call.s === s) stop = this.io.later(go, BEATS[i++] ?? BEAT); };
    call.beat?.(); call.beat = () => stop(); call.stop.add(call.beat); go();
  }
  /** Wer weder zu erreichen ist noch sich meldet, ist weg. */
  #reap(call) {
    const people = this.rooms.get(call.id)?.people;
    const lost = [...call.links.values()].filter(l => !l.up && this.io.now() - Math.max(l.met, people?.get(l.id)?.at ?? 0) > GONE);
    if (!call.since || lost.length < call.links.size || !lost.length) { for (const l of lost) this.#drop(l); return; }
    // Alle auf einmal: Dann ist wohl mein eigenes Netz weg. Die anderen haben mich aufgegeben, also mit neuer Sitzung weiter, sobald jemand zu hören ist.
    for (const l of lost) this.#part(l);
    this.#renew(call); this.#beat(call); this.#after(call, AGAIN, () => { if (!call.links.size) this.#over(call, 'lost'); }); this.changed();
  }
  #renew(call) { Object.assign(call, { state: 'link', s: session(), n: 0, heard: new Map(), gone: new Set(), j: this.io.now(), came: this.io.now() }); }
  /** Jemand ist da. Je Person zählt die jüngste Sitzung: ein anderes Gerät, oder dasselbe nach einem Absturz. */
  #peer(call, from, { s, j }) {
    const old = call.links.get(from);
    if (old?.s === s) { old.j = j; return old; }
    if (call.gone.has(from + s) || (old && (old.j ?? 0) > j)) return null;
    if (old) { call.gone.add(from + old.s); this.#part(old); }
    const others = [...call.links.values()], before = l => (l.j ?? 0) - j || (l.s < s ? -1 : 1);
    // Voll: Wer später kam, geht. Kamen zwei zugleich, gehen beide Seiten nach derselben Reihenfolge vor, und wer zu viel ist, merkt es selbst (#crowded).
    if (Number.isNaN(j)) { if (others.length >= CROWD - 1) return null; j = this.io.now(); } // Wann sie kam, sagt erst ihre Meldung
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
  /** Schließt eine Verbindung und zählt noch mit, was darüber lief. */
  #part(link) { const { call } = link; call.meter?.read(link).then(() => { if (call.state === 'over') this.#bill(call); }); link.close(); call.links.delete(link.id); }
  /** Jemand ist gegangen. Allein endet der Anruf, außer ich habe ihn eben erst begonnen und es klingelt noch. */
  #drop(link) {
    const { call } = link;
    call.gone.add(link.id + link.s); this.#part(link);
    if (!call.links.size && call.state !== 'call') { if (call.since || !call.out) return this.#over(call, 'end'); if (this.io.now() - call.j > (RING + PATIENCE) * 1000) return this.#over(call, 'none'); call.state = 'call'; }
    this.#fit(call); this.changed();
  }
  #fit(call) { for (const l of call.links.values()) if (l.was) l.fit(call.links.size); }
  /** Zwei Anrufe derselben Gruppe, fast gleichzeitig begonnen: Alle ziehen in den mit der kleineren Kennung. */
  #merge(id) {
    const call = this.call, a = this.#known.get(call?.id), b = this.#known.get(id), room = this.rooms.get(id);
    if (!this.busy || !call.group || call.state === 'ring' || !a || !b || b.conv !== call.conv || id >= call.id || Math.abs(a.ts - b.ts) > TWINS || !room?.people.size) return;
    this.say(call, 'bye', { why: 'end' }); this.#note(call.id, { s: 'same' });
    for (const l of [...call.links.values()]) this.#part(l);
    this.#renew(call); Object.assign(call, { id, out: false });
    this.#enter(call);
  }
  /** Meldungen aus Gruppenanrufen, auch wenn ich nicht dabei bin. → war das neu? */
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
  /** Räumt weg, wer sich nicht mehr meldet; der Raum selbst bleibt eine Weile, damit Verspätetes ihn nicht wieder öffnet. */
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
  /** Blockiert, aus der Gruppe entfernt oder selbst gegangen: ok(Person) sagt, wer noch darf. */
  recheck(conv, ok) {
    const { call } = this;
    for (const [id, r] of this.rooms) if (r.conv === conv) { let n = 0; for (const [who, p] of r.people) if (!ok(who)) { r.people.delete(who); r.ended.add(who + p.s); n++; } if (n) this.#emptied(id, r); }
    if (!this.busy || call.conv !== conv) return;
    if (!ok(null)) return this.hangup();
    for (const l of [...call.links.values()]) if (!ok(l.id)) this.#drop(l);
  }

  // --- Messen ---
  /** Einmal je Sekunde messen, vom ersten Verbinden an: Nur so ist die Datenmenge später vollständig. */
  #measure(call) {
    if (call.meter) return;
    call.meter = new Meter(this.io);
    let stop; const go = () => { call.meter.take([...call.links.values()]); stop = this.io.later(go, 1000); };
    stop = this.io.later(go, 0); call.stop.add(() => stop());
  }
  /** Hebt auf, was an Daten seit dem letzten Mal dazukam. */
  #bill(call) {
    const { up, down } = call.meter.total, { up: u, down: d } = call.billed ?? { up: 0, down: 0 };
    if (up + down > u + d) { call.billed = { up, down }; this.io.data(call.id, { up: up - u, down: down - d }); }
  }
  #meet(call, from, s) {
    const link = new Link(this, call, from, s, call.s < s);
    link.met = this.io.now(); call.links.set(from, link); this.#measure(call);
    return link;
  }
  /** quiet: Die anderen wissen es schon. */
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
    // Erst aufheben, was gemessen ist (die Seite geht vielleicht gerade zu), dann den Rest seit der letzten Messung
    if (call.meter) { this.#bill(call); Promise.all([...call.links.values()].map(l => call.meter.read(l))).then(() => this.#bill(call)); }
    for (const link of call.links.values()) link.close();
    this.#release(call.media); call.media = {};
    if (call.id) { this.#past.delete(call.id); this.#past.set(call.id, { call, at: 0 }); if (this.#past.size > 20) this.#past.delete(this.#past.keys().next().value); }
    log('Anruf', () => `${cut(call.id)} vorbei: ${why}, ${secs} s`);
    this.changed();
  }
  /** Mikrofon und Kamera gehen hier aus, egal wie der Anruf endet. */
  #release(media) { for (const t of Object.values(media)) t?.stop(); }
  /** App geht zu. */
  close() { if (this.busy) this.#over(this.call, 'end'); this.#sweep?.(); this.#sweep = null; this.rooms.clear(); }

  // --- Flüchtiges von der anderen Seite; from ist geprüft. mine: von einem anderen meiner Geräte, nur in Gruppen ---
  heard(conv, from, x, mine = false) {
    const { c, s, t, n, y } = x ?? {}, call = this.call, group = this.io.many(conv);
    if (typeof c !== 'string' || c.length > 100 || !HEX.test(s) || !Number.isSafeInteger(n)) return;
    if (group && mine) { if (y === 'in' && this.busy && call.id === c && call.state !== 'ring' && Number.isSafeInteger(x.j) && x.j > call.j) this.#over(call, 'other', { quiet: true }); return; }
    if (group) { this.#roomed(conv, from, x); if (y === 'in') this.#merge(c); }
    if (this.#past.has(c) && !(this.busy && this.call.id === c)) { // Mein Auflegen ging verloren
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
    if (link) return this.say(call, 'bye', { to: from, t: s, why: 'other' }); // ein zweites Gerät war einen Moment später
    if (call.state !== 'call') return;
    call.state = 'link';
    this.#meet(call, from, s).hear(y, x); this.changed();
  }
  /** Jeder Zähler gilt einmal; was weit zurückliegt, gilt nie mehr. Sitzungen zählen je Person, damit niemand die einer anderen verbraucht. */
  #new(call, from, s, n) {
    const id = from + s, old = call.heard.get(id) ?? { top: 0, seen: new Set() };
    if (old.seen.has(n) || n <= old.top - 500 || (!call.heard.has(id) && [...call.heard.keys()].filter(k => k.startsWith(from)).length > 30)) return false;
    old.seen.add(n); old.top = Math.max(old.top, n); call.heard.set(id, old);
    if (old.seen.size > 1000) for (const k of old.seen) if (k <= old.top - 500) old.seen.delete(k);
    return true;
  }
  /** Im Gruppenanruf: in und bye gelten allen, der Rest nur mir. */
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
    if (y === 'in') { const now = this.#peer(call, from, x); now?.shows(x); return; }
    // Verbindungsdaten können die erste Meldung überholen
    const own = link?.s === s ? link : ['here', 'desc'].includes(y) ? this.#peer(call, from, { s, j: room?.people.get(from)?.s === s ? room.people.get(from).j : link ? 0 : NaN }) : null;
    own?.hear(y, x);
  }
  #bye(call, from, { s, why }, link) {
    if (link ? link.s !== s : call.state === 'ring' && s !== call.host) return;
    if (why === 'other') { if (call.state === 'link') this.#over(call, 'other', { quiet: true }); return; }
    if (call.state === 'call' && !['no', 'busy'].includes(why)) return;
    this.#over(call, call.state === 'ring' ? 'missed' : call.state === 'call' ? why : torn(why), { quiet: true });
  }
  /** Bleibende Vermerke zu einem Anruf, auch von meinen anderen Geräten. */
  noted(id, from, mine, { s, why, on } = {}) {
    const call = this.call;
    if (!this.busy || call.id !== id) return;
    if (mine) { if (call.state === 'ring') this.#over(call, 'other', { quiet: true }); return; }
    if (call.group) { if (call.state === 'ring' && s === 'end' && !on && from === call.from) this.#over(call, 'missed', { quiet: true }); return; }
    if (s === 'end') return this.#over(call, call.state === 'ring' ? 'missed' : torn(why), { quiet: true });
    if (call.state === 'call' && (s === 'no' || s === 'busy')) this.#over(call, s, { quiet: true });
  }

  // --- Von den Verbindungen ---
  linked(link) {
    const { call } = link;
    if (!this.#mine(call)) return;
    call.state = 'on'; call.since ||= call.began || this.io.now();
    log('Anruf', () => `${cut(call.id)} verbunden`);
    link.tell(); if (call.group) link.fit(call.links.size); this.changed();
  }
  left(link) { if (!this.#mine(link.call) || link.call.links.get(link.id) !== link) return; if (link.call.group) this.#drop(link); else this.#over(link.call, 'end', { quiet: true }); }
  /** In der Gruppe bleibt der Anruf, solange ich mit irgendwem verbunden bin; eine einzelne Verbindung versucht es weiter. */
  #stuck({ call }, why) { if (!this.#mine(call)) return; if (!call.group || [...call.links.values()].every(l => l.failed && !l.up)) this.#over(call, why); else this.changed(); }
  unreachable(link) { this.#stuck(link, 'path'); }
  lost(link) { this.#stuck(link, 'lost'); }

  // --- Während des Anrufs ---
  mute(on) { const { audio } = this.call?.media ?? {}; if (audio) { audio.enabled = !on; this.#tell(); } }
  /** Das System hat Kamera oder Mikrofon weggenommen. */
  ended(track) { const { media } = this.call ?? {}; if (this.busy && track) for (const k of ['audio', 'video']) if (media[k] === track) { if (k === 'video') this.use(k, null); else this.changed(); } }
  /** Neue Spur für Bild oder Ton, null schaltet die Kamera ganz aus. Die alte wird beendet. */
  use(kind, track) {
    const call = this.call;
    if (!this.busy || call.state === 'ring') return track?.stop();
    const old = call.media[kind];
    if (kind === 'audio' && old && track) track.enabled = old.enabled;
    call.media = { ...call.media, [kind]: track }; if (old !== track) old?.stop();
    for (const l of call.links.values()) l.use(kind, track);
    if (call.group && track) this.#fit(call);
    this.#tell();
  }
  #tell() { for (const l of this.call.links.values()) l.tell(); this.changed(); }
  /** Das Netz hat gewechselt. */
  refresh() { if (this.busy) for (const l of this.call.links.values()) if (l.was) l.mend(); }

  view() {
    const c = this.call;
    return c && { id: c.id, conv: c.conv, group: !!c.group, from: c.from, state: c.state, why: c.why, out: c.out, video: c.video, there: c.there, since: c.since, secs: c.secs ?? 0, media: c.media, meter: c.meter, ...this.shows(),
      people: [...c.links.values()].map(l => ({ id: l.id, up: l.up, was: l.was, failed: l.failed, tracks: l.tracks, ...l.their })) };
  }
  /** Person → Lautstärke 0…1 */
  levels() { return new Map(this.busy ? [...this.call.links.values()].filter(l => l.up).map(l => [l.id, l.level()]) : []); }
}
