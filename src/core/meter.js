// Measurements of a call from getStats(): round-trip time, data rates, data volume. Without DOM.
//
// Counting is per connection and per path (candidate pair), and only what was added since last time. If a path disappears after an ICE restart or someone leaves, what was counted stays;
// if a counter starts over, it counts from zero.
const GAP = 2500, PATIENCE = 2000;

/** What a report says about the connection */
function digest(stats) {
  const all = [...stats.values()], pairs = all.filter(s => s.type === 'candidate-pair'), picked = all.find(s => s.type === 'transport' && s.selectedCandidatePairId)?.selectedCandidatePairId;
  const pair = pairs.find(p => p.id === picked) ?? pairs.find(p => p.selected) ?? pairs.find(p => p.nominated && p.state === 'succeeded'), films = type => all.filter(s => s.type === type && s.kind === 'video' && s.frameWidth);
  // With a shared screen there are two pictures: of those arriving, the larger one counts, of mine, the camera (mid 1)
  const film = films('inbound-rtp').sort((a, b) => b.frameWidth * b.frameHeight - a.frameWidth * a.frameHeight)[0], mine = films('outbound-rtp').sort((a, b) => (a.mid ?? '').localeCompare(b.mid ?? ''))[0];
  return { pairs, rtt: Number.isFinite(pair?.currentRoundTripTime) ? pair.currentRoundTripTime * 1000 : null, relay: !!pair && all.some(s => (s.id === pair.localCandidateId || s.id === pair.remoteCandidateId) && s.candidateType === 'relay'),
    width: film?.frameWidth ?? 0, height: film?.frameHeight ?? 0, ...(mine && { sent: [mine.frameWidth, mine.frameHeight] }) };
}

export class Meter {
  /** The last minute: { at, rtt in ms, up and down in bit/s }; null means not measured. With several people, the sum of the rates and the highest round-trip time. */
  points = [];
  /** Person → { rtt, relay, width, height, sent: [width, height] of my picture } */
  people = new Map();
  /** Bytes since the start */
  total = { up: 0, down: 0 };
  onpoint = null;
  #pcs = new WeakMap(); #last = 0; #before = { up: 0, down: 0 };
  constructor({ now = Date.now, later, keep = 60_000 }) { Object.assign(this, { now, later, keep }); }

  /** Reads a connection { id, pc, up }. Always one after another, otherwise an overtaken report would look like a counter that started over. → did it work? */
  read({ id, pc, up }) {
    const own = this.#pcs.get(pc) ?? this.#pcs.set(pc, { seen: new Map(), turn: null }).get(pc);
    return own.turn = Promise.resolve(own.turn).then(async () => {
      let stop;
      const stats = await Promise.race([Promise.resolve().then(() => pc.getStats()).catch(() => null), new Promise(ok => { stop = this.later(() => ok(null), PATIENCE); })]);
      stop();
      if (!stats) return false;
      const { pairs, rtt, ...more } = digest(stats);
      for (const p of pairs) {
        const old = own.seen.get(p.id) ?? { up: 0, down: 0 }, now = { up: p.bytesSent ?? 0, down: p.bytesReceived ?? 0 };
        for (const way of ['up', 'down']) this.total[way] += now[way] >= old[way] ? now[way] - old[way] : now[way];
        own.seen.set(p.id, now);
      }
      this.people.set(id, { ...more, rtt: up ? rtt : null });
      return true;
    });
  }
  /** Measures all existing connections; this becomes one point of the curves. */
  async take(links) {
    const whole = (await Promise.all(links.map(l => this.read(l)))).every(Boolean), at = this.now(), span = at - this.#last;
    for (const id of this.people.keys()) if (!links.some(l => l.id === id)) this.people.delete(id);
    const rtts = [...this.people.values()].map(p => p.rtt).filter(x => x !== null), rate = way => whole && this.#last && span > 0 && span <= GAP ? (this.total[way] - this.#before[way]) * 8000 / span : null;
    this.points.push({ at, rtt: whole && rtts.length ? Math.max(...rtts) : null, up: rate('up'), down: rate('down') });
    while (this.points[0].at < at - this.keep) this.points.shift();
    if (whole) { this.#last = at; this.#before = { ...this.total }; }
    this.onpoint?.();
  }
}

/** Bars of a curve: n bins over the last span, the last one ends at the newest point. Rate: mean, round-trip time: highest value. Where nothing was measured, there is null. */
export function bins(points, key, span = 60_000, n = 30) {
  const wide = span / n, last = Math.floor((points.at(-1)?.at ?? 0) / wide), all = Array.from({ length: n }, () => []);
  for (const p of points) { const i = n - 1 - last + Math.floor(p.at / wide); if (i >= 0 && p[key] !== null) all[i].push(p[key]); } // fixed bins, so that nothing flickers
  return all.map(l => !l.length ? null : key === 'rtt' ? Math.max(...l) : l.reduce((a, b) => a + b) / l.length);
}
/** Round upper limit of an axis: 1, 2 or 5 times a power of ten, at least least */
export function ceiling(max, least) {
  const x = Math.max(max, least), ten = 10 ** Math.floor(Math.log10(x));
  return [1, 2, 5, 10].map(n => n * ten).find(n => n >= x);
}
