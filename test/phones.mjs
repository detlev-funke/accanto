// Mock phones for test/call.test.mjs: their own clock, a lossy path and connections that behave like RTCPeerConnection.
import { Phone } from '../src/core/call.js';

export const fakeTrack = kind => ({ kind, enabled: true, readyState: 'live', getSettings: () => ({ width: 1280, height: 720 }), stop() { this.readyState = 'ended'; } });
const turns = async () => { for (let i = 0; i < 30; i++) await null; };
let count = 0;

class FakePc {
  connectionState = 'new'; iceGatheringState = 'new'; signalingState = 'stable'; localDescription = null; remoteDescription = null;
  #theirs = ''; #said = 0; #cands = []; #remote = new Set(); #ufrag = ''; #trs = []; #print = `AA:${(++count).toString(16).padStart(2, '0')}`;
  constructor(net, config) { Object.assign(this, { net, config, no: count }); net.pcs.push(this); }
  createDataChannel() { const line = { readyState: 'connecting', send: data => { if (line.readyState === 'open' && this.connectionState === 'connected') this.net.later(() => this.peer?.line.onmessage?.({ data }), 15); } }; return this.line = line; }
  addTransceiver(x, { direction }) { const t = this.#transceiver(x.kind ?? x, direction); t.sender.track = x.kind ? x : null; this.#trs.push(t); return t; }
  #transceiver(kind, direction) { const t = { direction, receiver: { track: { kind } }, sender: { track: null, p: { encodings: [{}] }, getParameters() { return structuredClone(this.p); }, async setParameters(p) { this.p = p; }, replaceTrack: async track => { this.net.replaced++; t.sender.track = track; } } }; return t; }
  getTransceivers() { return this.#trs; }
  get kinds() { return this.#trs; }
  #sdp() { return `v=0\r\na=ice-ufrag:${this.#ufrag}\r\na=fingerprint:sha-256 ${this.#print}\r\na=pc:${this.no}\r\n${this.#cands.map(c => `a=${c}\r\n`).join('')}`; }
  async createOffer({ iceRestart } = {}) { this.net.offers++; if (!this.#ufrag || iceRestart) this.next = `u${++count}`; return { type: 'offer', sdp: '' }; }
  async createAnswer() { if (this.signalingState !== 'have-remote-offer') throw new Error('kein Angebot'); if (!this.#ufrag || this.moved) this.next = `u${++count}`; return { type: 'answer', sdp: '' }; }
  async setLocalDescription({ type }) {
    if (this.connectionState === 'closed') throw new Error('zu');
    this.#ufrag = this.next ?? this.#ufrag; this.#cands = []; this.signalingState = type === 'offer' ? 'have-local-offer' : 'stable'; this.iceGatheringState = 'gathering';
    const pc = this, ufrag = this.#ufrag; this.localDescription = { type, get sdp() { return pc.#sdp(); } };
    [5, 60, this.net.lateBy].forEach((ms, i) => this.net.later(() => { if (this.#ufrag !== ufrag) return; const candidate = `candidate:${i} ${ufrag}`; this.#cands.push(candidate); this.onicecandidate?.({ candidate: { candidate, sdpMid: '0', sdpMLineIndex: 0 } }); if (i === 2) { this.iceGatheringState = 'complete'; this.onicegatheringstatechange?.(); } this.net.check(); }, ms));
  }
  async setRemoteDescription(d) {
    if (d.type === 'answer' ? this.signalingState !== 'have-local-offer' : this.signalingState !== 'stable') throw new Error(`falscher Moment für ${d.type}`);
    this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable'; const theirs = d.sdp.match(/^a=ice-ufrag:(.*)$/m)[1].trim(); this.moved = theirs !== this.#theirs; this.#theirs = theirs; this.remoteDescription = d; this.#remote = new Set([...d.sdp.matchAll(/^a=(candidate:.*)$/gm)].map(m => m[1].trim()));
    this.peer = this.net.pcs.find(p => p.no === Number(d.sdp.match(/^a=pc:(\d+)/m)[1]));
    if (d.type === 'offer') for (const x of this.peer.kinds.slice(this.#trs.length)) this.#trs.push(this.#transceiver(x.receiver.track.kind, 'recvonly'));
    for (; this.#said < this.#trs.length; this.#said++) { const i = this.#said, t = this.#trs[i], { peer } = this; this.net.later(() => this.ontrack?.({ transceiver: t, track: peer.kinds[i].sender.track ?? { kind: t.receiver.track.kind } }), 0); }
    this.net.check();
  }
  async addIceCandidate({ candidate }) { if (!this.remoteDescription) throw new Error('noch keine Beschreibung'); this.#remote.add(candidate); this.net.check(); }
  /** Two are connected when each knows a current path of the other. */
  knows(peer) { return peer.#cands.some(c => !c.startsWith('candidate:0') && this.#remote.has(c)); }
  become(state) { if (this.connectionState === 'closed' || this.connectionState === state) return; this.connectionState = state; if (state === 'connected') { this.since ??= this.net.time; if (this.line.readyState !== 'open') { this.line.readyState = 'open'; this.line.onopen?.(); } this.linked = this.#ufrag; } this.onconnectionstatechange?.(); }
  fresh() { return this.linked !== this.#ufrag; }
  /** Every connection sends and receives one byte per millisecond. */
  async getStats() { const n = this.since ? this.net.time - this.since : 0; return new Map([['p', { id: 'p', type: 'candidate-pair', nominated: true, state: 'succeeded', bytesSent: n, bytesReceived: n, currentRoundTripTime: .03 }]]); }
  close() { this.connectionState = 'closed'; this.line.readyState = 'closed'; }
}

/** Clock and path between all devices. drop(m), lag(from, to, m) and cut (no connection possible) can be set. */
export class Net {
  time = 1_800_000_000_000; pcs = []; notes = []; bills = []; offers = 0; replaced = 0; devices = []; drop = () => false; lag = () => 40; slowNotes = 0; cut = false; parted = () => false; group = []; watch() {}
  #jobs = []; #ids;
  constructor({ ids = [], late = 100 } = {}) { this.#ids = ids; this.lateBy = late; }
  later(fn, ms) { const job = { at: this.time + ms, fn, no: ++count }; this.#jobs.push(job); return () => { this.#jobs = this.#jobs.filter(j => j !== job); }; }
  device(who) {
    // Conversation “G” is the group, otherwise it is named after the other person
    const d = { who }, others = to => this.devices.filter(x => (to === 'G' ? this.group.includes(x.who) : x.who === to) && !x.gone && x !== d), seen = conv => conv === 'G' ? 'G' : who, post = (to, fn, m, ms = 0) => { for (const x of others(to)) this.later(() => fn(x), this.lag(who, x.who, m) + ms); };
    d.phone = new Phone({
      now: () => this.time, later: (fn, ms) => this.later(() => { if (!d.gone) fn(); }, ms), many: conv => conv === 'G', rtc: config => Object.assign(new FakePc(this, config), { owner: d }), servers: () => [{ urls: 'stun:test' }], change() {},
      send: (conv, to, x) => { const m = { from: who, to, x: structuredClone(x), y: x.y }; this.watch(m); if (!d.gone && !this.drop(m)) post(to, o => o.phone.heard(seen(conv), who, m.x, o.who === who), m); },
      invite: async (conv, x) => { const id = this.#ids.shift() ?? `anruf${++count}`, ts = Math.floor(this.time / 1000); post(conv, o => o.who !== who && o.phone.invited({ id, conv: seen(conv), from: who, ts, ...x })); return id; },
      data: (id, x) => this.bills.push({ who, id, ...x }),
      note: async (id, x) => { this.notes.push({ who, id, x }); if (d.gone) return; for (const o of this.devices) if (o !== d) this.later(() => o.phone.noted(id, who, o.who === who, x), this.lag(who, o.who, { y: 'note' }) + this.slowNotes); },
    });
    this.devices.push(d); return d;
  }
  check() {
    if (this.cut) return;
    for (const p of this.pcs) if (p.peer && p.peer.peer === p && p.fresh() && p.signalingState === 'stable' && p.peer.signalingState === 'stable' && p.knows(p.peer) && p.peer.knows(p) && !this.parted(p.owner, p.peer.owner)) this.later(() => { if (!this.cut) { p.become('connected'); p.peer.become('connected'); } }, 60);
  }
  /** Gone without a goodbye: the others notice from the connection after five seconds. */
  crash(d) { d.gone = true; const mates = this.pcs.filter(p => p.owner === d).map(p => p.peer); this.later(() => mates.forEach(p => p?.become('disconnected')), 5000); }
  async run(ms) {
    const end = this.time + ms;
    for (;;) {
      await turns();
      const next = this.#jobs.filter(j => j.at <= end).sort((a, b) => a.at - b.at || a.no - b.no)[0];
      if (!next) break;
      this.#jobs = this.#jobs.filter(j => j !== next); this.time = Math.max(this.time, next.at); next.fn();
    }
    this.time = end;
  }
  async until(ok, max = 10_000) { const end = this.time + max; while (!ok()) { if (this.time >= end) throw new Error('kam nicht zustande'); await this.run(20); } }
}

/** The same in real time, for whole messengers: m.rtc = live.rtc */
export class LiveNet extends Net {
  later(fn, ms) { const t = setTimeout(fn, ms); t.unref(); return () => clearTimeout(t); }
  rtc = ((net) => function (config) { return new FakePc(net, config); })(this);
}
