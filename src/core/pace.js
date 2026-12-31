// How fast bytes are moving: from the last few seconds, so it follows the network without jumping about.
const WINDOW = 6000, EARLIEST = 1000;

export class Pace {
  #points = [];
  constructor(now = Date.now) { this.now = now; }
  /** bytes: how many are through altogether. Fewer than before means it started over, for example at the next server. */
  add(bytes) {
    if (bytes < (this.#points.at(-1)?.bytes ?? 0)) this.#points = [];
    this.#points.push({ at: this.now(), bytes }); this.#trim();
  }
  /** One point from before the window stays, so that the whole window is measured */
  #trim() { const old = this.now() - WINDOW; while (this.#points[1]?.at <= old) this.#points.shift(); }
  /** Bytes per second; 0 if nothing moves any more, null as long as it is too early to tell */
  get rate() {
    this.#trim();
    const [first] = this.#points, time = first ? this.now() - first.at : 0;
    return time < EARLIEST ? null : (this.#points.at(-1).bytes - first.bytes) / time * 1000;
  }
  /** Seconds until all of them are through, null if that cannot be told */
  left(total) { const { rate } = this, rest = total - (this.#points.at(-1)?.bytes ?? 0); return rate > 0 && rest > 0 ? Math.ceil(rest / rate) : null; }
}
