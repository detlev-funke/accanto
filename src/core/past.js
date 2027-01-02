// What was taken over from another messenger (takeover.js). It can be tens of thousands of messages that are rarely looked at, so none of them are in memory: at the start only how many there are and the last one, the rest in sections when someone scrolls or searches there.
// They stay on this device: never sent, not handed to my other devices and not to new members of a group. They are in the backup.
import { marksOf, wayOf } from './rows.js';

const SECTION = 1000, KEPT = 3000, SIGN = ' ~';
const pause = () => new Promise(r => setTimeout(r));
export const APPS = { whatsapp: 'WhatsApp', threema: 'Threema' };
export const isTaken = way => way.includes(SIGN);

export class Past {
  #blocks = new Map(); #near = new Map(); #convs = new Set(); // conversation → { way, took, n, first, last }[]; id → message fetched lately
  constructor(store) { this.store = store; }

  async #read(way) { const [conv, sign] = way.split(' '), { n, first, last } = await this.store.ends(way), rest = (this.#blocks.get(conv) ?? []).filter(b => b.way !== way); if (n) rest.push({ way, conv, took: sign.slice(1), n, first: this.#known(first), last: this.#known(last) }); if (rest.length) this.#blocks.set(conv, rest.sort((a, b) => a.first.ts - b.first.ts)); else this.#blocks.delete(conv); }
  async start(ways) { for (const w of ways) if (isTaken(w)) this.#convs.add(w.split(' ')[0]); await Promise.all(ways.filter(w => isTaken(w) && !w.endsWith(' -')).map(w => this.#read(w))); }
  /** [{ took, n, first, last }], one block per source, the oldest first */
  of(conv) { return this.#blocks.get(conv) ?? []; }
  /** Also those of which only tombstones are left */
  convs() { return [...this.#convs]; }
  last(conv) { return this.of(conv).reduce((a, b) => a && a.ts > b.last.ts ? a : b.last, null); }

  #known(row) { if (!row) return null; const old = this.#near.get(row.id); if (old) return old; const { way, marks, ...m } = row; this.#near.set(m.id, m); return m; }
  /** Fetched lately, otherwise undefined */
  get(id) { return this.#near.get(id); }
  async find(id) { const there = this.#near.get(id); if (there) return there; const row = await this.store.get('messages', id); return row?.took && !row.gone ? this.#known(row) : undefined; }
  /** Forget what nobody is looking at. keep(conversation): is it open? */
  rest(keep) { if (this.#near.size > KEPT) { const ends = new Set([...this.#blocks.values()].flat().flatMap(b => [b.first.id, b.last.id])); for (const [id, m] of this.#near) if (!keep(m.conv) && !ends.has(id)) this.#near.delete(id); } }

  /** Up to n messages right before or after this time, oldest first. Never ends in the middle of several with the same time, otherwise some would be missing from the next section. */
  async section(conv, range) { const found = await this.#section(conv, range); await Promise.all(found.list.map(m => m.replyTo && this.find(m.replyTo))); return found; } // what is quoted belongs to it
  async #section(conv, { before, after, n }) {
    const parts = await Promise.all(this.of(conv).map(b => this.store.slice(b.way, { before, after, n: n + 1 }))), all = parts.flat().sort((a, b) => a.ts - b.ts), back = before !== undefined;
    if (all.length <= n) return { list: all.map(r => this.#known(r)), more: false };
    const cut = back ? all.slice(-n - 1) : all.slice(0, n + 1), edge = (back ? cut[0] : cut.at(-1)).ts, list = cut.filter(r => r.ts !== edge);
    return { list: (list.length ? list : cut).map(r => this.#known(r)), more: true };
  }
  /** All of them, section by section; gives typing and drawing a turn in between. */
  async *scan(conv) {
    for (const c of conv ? [conv] : this.convs()) for (const { way } of this.of(c)) for (let after; ;) {
      const rows = await this.store.slice(way, { after, n: SECTION }); if (!rows.length) break;
      // same time at the edge: the rest of them comes along
      if (rows.length === SECTION) { const edge = rows.at(-1).ts, whole = rows.filter(r => r.ts < edge); if (whole.length) rows.splice(0, rows.length, ...whole); }
      yield rows; after = rows.at(-1).ts; await pause();
    }
  }
  /** The same, but only what has a picture, link … (marks in rows.js) */
  async *media(conv, type) { for (const c of conv ? [conv] : this.convs()) yield await this.store.marked(`${type} ~${c}`); }
  /** times: borders in seconds → how many in between */
  async tally(conv, times) { const all = await Promise.all(this.of(conv).map(b => this.store.tally(b.way, times))); return times.slice(1).map((_, i) => all.reduce((n, x) => n + x[i], 0)); }
  async firstAfter(conv, ts) { const { list } = await this.section(conv, { after: ts - .0001, n: 1 }); return list[0] ?? null; }

  /** rows as from takeover.js. Those already here and those deleted since stay as they are. → how many were new */
  add(rows) { return this.store.add('messages', rows.map(({ medium, ...m }) => ({ ...m, way: wayOf(m), marks: marksOf(m) }))); }
  /** After adding or removing: how far does it reach now? */
  async measure(conv, took) { this.#convs.add(conv); await this.#read(wayOf({ conv, took })); }
  async put(m) { await this.store.put('messages', { ...m, way: wayOf(m), marks: marksOf(m) }); }
  /** One message. The tombstone keeps the next takeover of the same file from bringing it back. */
  async bury({ id, conv, ts, took }) { const stone = { id, conv, ts, took, gone: true }; await this.put(stone); this.#near.delete(id); await this.measure(conv, took); }
  /** The whole takeover, along with its tombstones */
  async drop(conv, took) { for (const t of took ? [took] : Object.keys(APPS)) { const way = wayOf({ conv, took: t }); await this.store.drop([way, `${way} -`]); for (const [id, m] of this.#near) if (m.conv === conv && m.took === t) this.#near.delete(id); await this.measure(conv, t); } if (!took) this.#convs.delete(conv); }
}
