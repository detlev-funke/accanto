// Sync between one's own devices: if one was away for longer than servers keep envelopes, it asks the others, and one of them sends exactly what is missing.
// Question and answer are ordinary envelopes to myself (notes channel), only someone with my key can read them. They wait there until a device wakes up.
// ASK  { q, d, w, from, have }: q ID of the question, d device, w where it runs, from since when, have pack with the IDs (beginning) and the state of what is already there
// GIVE { q, d, w, n, full } “I will take it, n are missing”, then per pack { q, d, w, n, full, i, of, pack }. full: the answering device has no gap itself.
// Pack: { z, b } small and directly in the envelope, or { z, url, x, key, nonce } as an encrypted file that is deleted after being fetched. z: gzip
import { bytesToHex, bytesToUtf8, concatBytes, fromBase64, hexToBytes, randomBytes, toBase64, utf8ToBytes } from './bytes.js';
import { cut, log } from './trace.js';

const DAY = 86400, INLINE = 20_000, PART = 1_500_000, BATCH = 500, SHORT = 6, ENTRY = SHORT + 1, MAX_PACK = 60_000_000, MAX_PARTS = 2000, LINES = 80;
export const AWAY = 6 * DAY; // A week is the shortest retention time, including that of the others. The device was away this much longer than usual.
const LATE = 7 * DAY; // look again from this much earlier: what someone wrote without a network carries an older time
const AGAIN = 5 * DAY, GIVE_UP = 90 * DAY, HALF = 30 * DAY, TAKEN = 600; // Renew the question, give up, settle for something with gaps, how long “I will take it” is valid
const gzip = typeof CompressionStream === 'function';
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const short = like => typeof like === 'string' && /^[0-9a-f]{16}$/.test(like);
const count = (x, max) => Number.isInteger(x) && x >= 0 && x <= max;
/** How far along a message is: 1 read, plus 2 delivered or 4 read by the other side */
const stateOf = m => (m.unread ? 0 : 1) | [0, 2, 4][Math.max(0, ...Object.values(m.got ?? {}))];
const further = (mine, theirs) => (mine & 1) > (theirs & 1) || (mine >> 1) > (theirs >> 1);

export class Sync {
  #state = null; #lines = []; #asks = new Map(); #parts = new Set(); #busy = 0; #running = null; #met = 0; #closed = false;
  dice = Math.random; // how long to wait before answering, fixed in tests
  /**
   * host: { store, now(), later(fn, ms), get(k), set(k, v), on(): “Multiple devices” on?, ready(): servers synced?, ask(x), give(x), upload(bytes) → file, download(file) → bytes, remove(file),
   * wants(row): does this row belong on my other devices?, take(table, row): file it → true if new, changed(what, detail) }
   */
  constructor(host, where = 'web') { this.host = host; this.where = where; }
  async load() {
    this.#state = { id: bytesToHex(randomBytes(8)), at: null, gap: null, asks: [], ...(await this.host.get('geraet')) };
    this.#lines = (await this.host.get('abgleich')) ?? [];
    for (const a of this.#state.asks) this.#asks.set(a.q, a);
    return this;
  }
  close() { this.#closed = true; }
  get busy() { return this.#busy > 0 || !!this.#running || this.#met > 0; }
  /** For display: { id, at last up to date, waiting: since when a question has been open or 0, lines: [{ at, what, … }] } */
  view() { const { id, at, gap } = this.#state; return { id: id.slice(0, 4), where: this.where, at, waiting: gap && !gap.half ? gap.since : 0, lines: this.#lines.toReversed() }; }

  #save() { this.#state.asks = [...this.#asks.values()]; return this.host.set('geraet', this.#state); }
  async #note(what, more) {
    log('Devices', () => `${what} ${JSON.stringify(more ?? {})}`);
    this.#lines = [...this.#lines, { at: this.host.now(), what, ...more }].slice(-LINES);
    await this.host.set('abgleich', this.#lines); this.host.changed('line');
  }

  /** A new account or one that is already complete here: nothing to fetch. */
  async fresh() { this.#state.at = this.host.now(); this.#state.gap = null; await this.#save(); }
  /** A server has been synced, or some time has passed. */
  meet() {
    if (this.#met || this.#closed) return;
    this.#met = this.host.now();
    const look = () => {
      if (this.#closed) return;
      const waited = this.host.now() - this.#met;
      if (this.host.ready(waited > 15)) this.#check().catch(e => console.warn('Sync', e.message)).finally(() => { this.#met = 0; });
      else if (waited > 60) this.#met = 0; else this.host.later(look, 1000); // without a network it continues with the next connection
    };
    this.host.later(look, 1200);
  }
  async #check() {
    const s = this.#state, now = this.host.now();
    if (this.host.on()) {
      if (s.at === null || now - s.at > AWAY) {
        const from = s.at === null ? 0 : Math.max(0, s.at - LATE);
        s.gap = { from: s.gap ? Math.min(from, s.gap.from) : from, since: now };
        await this.#note(s.at === null ? 'neu' : 'weg', { since: s.at });
      }
      if (s.gap?.half && now - s.gap.since > HALF) s.gap = null;
      if (s.gap && !s.gap.half && now - s.gap.since > GIVE_UP) { s.gap = null; await this.#note('ohne'); }
    } else s.gap = null;
    s.at = now; await this.#save();
    if (this.#closed) return;
    if (s.gap && !s.gap.half && now - (s.gap.asked ?? 0) > AGAIN) await this.#ask();
    for (const [q, a] of this.#asks) if (now - a.ts > GIVE_UP) this.#asks.delete(q);
    this.#serve();
  }

  // --- Asking ---
  async #ask() {
    const { gap } = this.#state, ids = [];
    await this.#each(['messages', 'ops'], (table, x) => { if (x.ts >= gap.from - DAY && !x.took) ids.push(concatBytes(hexToBytes(x.id.slice(0, SHORT * 2)), Uint8Array.of(table === 'messages' ? stateOf(x) : 1))); });
    const q = bytesToHex(randomBytes(8));
    const have = await this.#pack(concatBytes(...ids));
    if (this.#closed || this.#state.gap !== gap) return;
    Object.assign(gap, { q, asked: this.host.now(), got: [], news: 0 }); await this.#save();
    await this.host.ask({ q, d: this.#state.id, w: this.where, from: gap.from, have });
    await this.#note('frage', { n: ids.length, since: gap.from });
  }
  /** A question. My own comes back from the server and does not count. */
  async onAsk(x, ts) {
    if (!short(x.q) || !short(x.d) || x.d === this.#state.id || !count(x.from, 1e11) || !x.have || this.#asks.has(x.q)) return;
    for (const [q, a] of this.#asks) if (a.d === x.d && a.ts < ts) { if (!a.done && a.have) this.#clean(a.have); this.#asks.delete(q); } // outdated
    this.#asks.set(x.q, { q: x.q, d: x.d, w: x.w === 'app' ? 'app' : 'web', from: x.from, have: x.have, ts, done: false });
    await this.#save(); this.meet();
  }

  // --- Answering ---
  #serve() { this.#running ??= this.#serveAll().catch(e => console.warn('Sync', e.message)).finally(() => { this.#running = null; }); }
  async #serveAll() {
    for (const a of [...this.#asks.values()].sort((x, y) => x.ts - y.ts)) {
      if (this.#closed || !this.host.on()) return;
      if (a.done || this.host.now() - a.ts > GIVE_UP) continue;
      // Two devices that are awake should not both answer: wait briefly, or longer if this one has a gap itself
      await new Promise(r => this.host.later(r, 200 + this.dice() * 1500 + (this.#state.gap ? 4000 : 0)));
      const other = a.taken > this.host.now() - TAKEN;
      if (this.#closed || a.done) continue;
      if (other) { this.host.later(() => this.#serve(), (a.taken + TAKEN - this.host.now() + 5) * 1000); continue; }
      this.#busy++;
      try { await this.#answer(a); } catch (e) { await this.#note('fehler', { d: a.d.slice(0, 4), w: a.w }); console.warn('Sync', e.message); this.host.later(() => this.#serve(), 120_000); } finally { this.#busy--; }
    }
  }
  async #answer(a) {
    const raw = await this.#open(a.have), theirs = new Map(), lists = { messages: [], ops: [] };
    for (let i = 0; i + ENTRY <= raw.length; i += ENTRY) theirs.set(bytesToHex(raw.subarray(i, i + SHORT)), raw[i + SHORT]);
    let n = 0;
    await this.#each(['ops', 'messages'], (table, x) => {
      if (x.ts < a.from || x.gone || !this.host.wants(x)) return;
      const there = theirs.get(x.id.slice(0, SHORT * 2));
      if (there === undefined ? true : table === 'messages' && further(stateOf(x), there)) { lists[table].push(x.id); if (table === 'messages' && there === undefined) n++; }
    });
    const mine = { q: a.q, d: this.#state.id, w: this.where, n, full: !this.#state.gap }, all = lists.ops.length + lists.messages.length;
    if (all) await this.host.give(mine); // Let them know: the others leave it, the asking device shows it
    const packs = []; let lines = [], size = 0, bytes = 0;
    const flush = async () => { const pack = await this.#pack(utf8ToBytes(lines.join('\n'))); bytes += pack.size; delete pack.size; packs.push(pack); lines = []; size = 0; };
    for (const table of ['ops', 'messages']) for (const id of lists[table]) {
      const x = await this.host.store.get(table, id);
      if (!x || x.gone) continue;
      const { way, marks, links, ...rest } = x, line = JSON.stringify([table, rest]);
      lines.push(line); if ((size += line.length) > PART) await flush();
      if (this.#closed) return;
    }
    if (lines.length || !packs.length) await flush();
    for (const [i, pack] of packs.entries()) await this.host.give({ ...mine, i, of: packs.length, pack });
    a.done = true; this.#clean(a.have); delete a.have; await this.#save();
    await this.#note(all ? 'gegeben' : 'nichts', { d: a.d.slice(0, 4), w: a.w, n, bytes });
  }
  /** Answer from one of my devices: for me or for a third one. */
  async onGive(x, ts) {
    if (!short(x.q) || !short(x.d) || x.d === this.#state.id || !count(x.n, 1e9)) return;
    const { gap } = this.#state, from = { d: x.d.slice(0, 4), w: x.w === 'app' ? 'app' : 'web' }, a = this.#asks.get(x.q);
    if (a) { // Someone else is already answering
      a.taken = Math.max(a.taken ?? 0, ts);
      if (x.full && x.pack) { a.seen = [...new Set([...(a.seen ?? []), x.i])]; if (a.seen.length >= x.of) { a.done = true; delete a.have; } }
      return void await this.#save();
    }
    if (gap?.q !== x.q || (gap.half && !x.full)) return;
    if (!x.pack) { if (gap.told !== x.d) { gap.told = x.d; await this.#save(); await this.#note('beginn', { ...from, n: x.n }); this.host.changed('start', { n: x.n }); } return; }
    const part = `${x.d}:${x.i}`;
    if (!count(x.i, MAX_PARTS) || !count(x.of, MAX_PARTS) || x.i >= x.of || gap.got.includes(part) || this.#parts.has(part)) return;
    this.#parts.add(part); this.#busy++;
    // Not in the receive queue: a large file should not hold up new messages
    this.#collect(x, gap, part, from).catch(async e => { console.warn('Sync', e.message); if (!this.#closed) await this.#note('fehler', from); }).finally(() => { this.#parts.delete(part); this.#busy--; });
  }
  async #collect(x, gap, part, from) {
    let raw;
    for (let tries = 0; ; tries++) try { raw = await this.#open(x.pack); break; } catch (e) { if (this.#closed || tries >= 4 || !e.passing) throw e; await new Promise(r => this.host.later(r, 3000 * 2 ** tries)); }
    let news = 0, at = 0;
    for (const line of bytesToUtf8(raw).split('\n')) {
      if (this.#closed) return;
      let table, row;
      try { [table, row] = JSON.parse(line); } catch { continue; }
      if (['messages', 'ops'].includes(table) && await this.host.take(table, row) && table === 'messages') news++;
      if (++at % 50 === 0) await new Promise(r => setTimeout(r)); // let the UI draw in between
    }
    if (this.#closed) return;
    gap.got.push(part); gap.news += news;
    if (this.#state.gap === gap && gap.got.filter(p => p.startsWith(`${x.d}:`)).length === x.of) {
      if (x.full) this.#state.gap = null; else gap.half = true;
      const n = gap.news; gap.news = 0;
      await this.#save(); await this.#note('fertig', { ...from, n, half: !x.full }); this.host.changed('done', { n });
    } else await this.#save();
    this.#clean(x.pack);
  }

  // --- Packs ---
  async #each(tables, fn) { for (const table of tables) for (let last, rows; (rows = await this.host.store.part(table, last, BATCH)).length && !this.#closed; last = rows.at(-1).id) for (const x of rows) fn(table, x); }
  async #pack(bytes) {
    const z = gzip && bytes.length > 200, data = z ? await through(bytes, new CompressionStream('gzip')) : bytes;
    return data.length <= INLINE ? { z, b: toBase64(data), size: data.length } : { z, ...(await this.host.upload(data)), size: data.length };
  }
  async #open(pack) {
    const data = typeof pack.b === 'string' ? fromBase64(pack.b) : await this.host.download(pack);
    if (data.length > MAX_PACK) throw new Error('oversized');
    return pack.z ? through(data, new DecompressionStream('gzip')) : data;
  }
  #clean(pack) { if (pack?.url) { log('Devices', () => `Pack ${cut(pack.x)} is being deleted`); this.host.remove(pack); } }
}
