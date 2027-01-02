// Planned messages: they wait on exactly this device and go out from here when the time comes. No server knows about them.
// Row: { id, conv, at, text, style, replyTo, thread, play, about, silent, created, meetup, start }; begun: sending has started; failed: it did not work.
// meetup: a reminder of it, start: when it begins. If that moves, the reminder moves along; if it is called off, the reminder goes.
// The diary reminder is the same row to myself, only with clock ('21:00', every day) and last (the one sent most recently).
import { bytesToHex, randomBytes, utf8ToBytes } from './bytes.js';
import { dayOf } from './jots.js';
import { cleanStyle } from './styles.js';

export const DIARY = 'tagebuch', LATE = 3600; // Seconds: anything overdue this long may no longer be fitting. Then a human decides
const LOOK = 10 * 60_000, MAX = 200, MAX_BYTES = 30_000, AHEAD = 366 * 86400;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** When it is next this time of day, by the device's calendar */
export function nextAt(clock, now = Date.now() / 1000) {
  const [h, min] = clock.split(':').map(Number), d = new Date(now * 1000), on = plus => new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus, h, min).getTime() / 1000;
  return on(0) > now ? on(0) : on(1);
}

export class Planned {
  #rows = new Map(); #busy = null; #again = false; #timer = 0;
  /** env: { store, now, later(fn, ms), me(), exists(conv), send(row) → message, sent(row) → does it exist already?, remove(id), meets(id) → { start, text } or null, wrote(day), changed({ conv, message, meetup }) } */
  constructor(env) { this.env = env; }
  async load() { for (const row of await this.env.store.getAll('planned')) this.#rows.set(row.id, row); return this; }
  get busy() { return !!this.#busy; }
  #own(row) { return row.conv === this.env.me(); }
  #late(row) { return !!row.failed || (!this.#own(row) && this.env.now() - row.at > LATE); }
  /** Without the diary reminder, the next one first. late: overdue, no longer goes out by itself */
  list(conv) { return [...this.#rows.values()].filter(r => !r.clock && (!conv || r.conv === conv) && this.env.exists(r.conv)).map(r => ({ ...r, late: this.#late(r) })).sort((a, b) => a.at - b.at || a.created - b.created); }
  /** What goes out by itself, including the reminder */
  next() { return [...this.#rows.values()].filter(r => !this.#late(r) && this.env.exists(r.conv)).sort((a, b) => a.at - b.at); }

  async #put(row) { this.#rows.set(row.id, row); await this.env.store.put('planned', row); }
  async #drop(id) { this.#rows.delete(id); await this.env.store.delete('planned', id); }
  #when(at) {
    if (!Number.isFinite(at) || at <= this.env.now()) throw new Error('That time has already passed');
    if (at > this.env.now() + AHEAD) throw new Error('That’s too far ahead');
    return Math.floor(at);
  }
  #text(text) {
    text = String(text ?? '').trim();
    if (!text) throw new Error('Write the message first');
    if (utf8ToBytes(JSON.stringify(text)).length > MAX_BYTES) throw new Error('The message is too long');
    return text;
  }
  async add(conv, { at, text, style, md, replyTo, thread, play, about, silent, meetup, start }) {
    text = this.#text(text);
    if (this.#rows.size >= MAX) throw new Error('You can’t schedule any more');
    if (!this.env.exists(conv)) throw new Error('Conversation not found');
    const row = { id: bytesToHex(randomBytes(8)), conv, at: this.#when(at), text, style: cleanStyle(style), ...(md && { md: true }), replyTo: replyTo ?? null, thread: thread ?? null, ...(play && { play }), about: about ?? null, silent: !!silent, ...(meetup && { meetup, start }), created: this.env.now() };
    await this.#put(row); this.#tell(row); this.run();
    return row;
  }
  async change(id, { at, text, silent }) {
    const row = this.#rows.get(id);
    if (!row) return;
    const { begun, failed, told, ...rest } = row;
    await this.#put({ ...rest, at: this.#when(at), ...(text !== undefined && { text: this.#text(text) }), ...(silent !== undefined && { silent: !!silent }) }); this.#tell(row); this.run();
  }
  async drop(id) { const row = this.#rows.get(id); if (row) { await this.#drop(id); this.#tell(row); } }
  async dropAll(conv) { for (const row of [...this.#rows.values()]) if (row.conv === conv && !row.clock) await this.drop(row.id); }
  attached(meetup) { return [...this.#rows.values()].find(r => r.meetup === meetup); }
  /** Remind me of this meetup at that time instead of the time before, 0 never */
  async attach(meetup, at) {
    const old = this.attached(meetup), to = at && this.env.meets(meetup); if (at && !to) throw new Error('Message not available');
    if (!at) return old && this.drop(old.id);
    return old ? this.change(old.id, { at }) : this.add(this.env.me(), { at, text: to.text, meetup, start: to.start });
  }
  /** The conversation now has a different ID. */
  async rename(from, to) { for (const row of [...this.#rows.values()]) if (row.conv === from) await this.#put({ ...row, conv: to }); }
  /** Now, even if it is not due yet or already overdue */
  async now(id) { await this.#busy; const row = this.#rows.get(id); if (row) await this.#send(row, true); }

  // --- Diary ---
  get clock() { return this.#rows.get(DIARY)?.clock ?? ''; }
  /** clock '' turns it off. text: what the reminder says, in the language of the UI */
  async remind(clock, text) {
    const old = this.#rows.get(DIARY);
    if (!CLOCK.test(clock)) { if (old) { await this.#drop(DIARY); await this.#tidy(old); this.#tell(old); } return; }
    const row = { ...old, id: DIARY, conv: this.env.me(), clock, text, at: old?.clock === clock ? old.at : nextAt(clock, this.env.now()), created: old?.created ?? this.env.now() };
    await this.#put(row); this.#tell(row); this.run();
  }
  async #tidy(row) { if (row.last) await this.env.remove(row.last).catch(() => {}); }
  /** There is something written for today: the reminder is no longer needed. */
  async written() { const row = this.#rows.get(DIARY); if (row?.last) { await this.#put({ ...row, last: null }); await this.#tidy(row); } this.#tell(row); }

  // --- Sending ---
  #tell(row, message) { this.env.changed({ conv: row?.conv, message, ...(row?.meetup && { meetup: row.meetup }) }); }
  /** Sends off what is due. Calling it several times does no harm. */
  run() {
    if (this.#busy) { this.#again = true; return this.#busy; }
    return this.#busy = this.#round().catch(e => console.error('Planned', e)).finally(() => { this.#busy = null; if (this.#again) { this.#again = false; this.run(); } else this.#arm(); });
  }
  #arm() {
    const turn = ++this.#timer, next = this.next()[0];
    if (next) this.env.later(() => { if (turn === this.#timer) this.run(); }, Math.min(LOOK, Math.max(0, next.at * 1000 - Date.now()) + 50));
  }
  async #round() {
    for (let row of [...this.#rows.values()]) {
      row = this.#rows.get(row.id); if (!row) continue; // taken off in the meantime
      const to = row.meetup && this.env.meets(row.meetup);
      if (!this.env.exists(row.conv) || (row.meetup && !to)) { await this.#drop(row.id); this.#tell(row); continue; }
      if (to && (to.start !== row.start || to.text !== row.text)) { row = { ...row, at: row.at + to.start - row.start, start: to.start, text: to.text }; await this.#put(row); this.#tell(row); }
      if (row.at > this.env.now()) continue;
      if (row.clock) await this.#recall(row); else if (!this.#late(row)) await this.#send(row); else if (!row.told) { await this.#put({ ...row, told: true }); this.#tell(row); }
    }
  }
  async #send(row, asked) {
    // If the app went off in the middle of sending, it may be out already
    if (row.begun && await this.env.sent(row)) { await this.#drop(row.id); return this.#tell(row); }
    const { failed, ...rest } = row; await this.#put({ ...rest, begun: this.env.now() });
    try { const message = await this.env.send(row); await this.#drop(row.id); this.#tell(row, message); } catch (e) {
      const { begun, ...open } = rest; await this.#put({ ...open, failed: true }); this.#tell(row);
      if (asked) throw e;
      console.warn('Planned', e.message);
    }
  }
  /** First the next date, then the reminder: better none for once than one twice. A missed day is not made up for. */
  async #recall(row) {
    const day = dayOf(row.at), due = day === dayOf(this.env.now()) && !this.env.wrote(day);
    await this.#put({ ...row, at: nextAt(row.clock, this.env.now()), ...(due && { last: null }) });
    if (!due) return this.#tell(row);
    await this.#tidy(row); // at most one is in the notes
    const message = await this.env.send(row), now = this.#rows.get(DIARY);
    if (now) await this.#put({ ...now, last: message?.id ?? null });
    this.#tell(row, message);
  }
}
