// Geplante Nachrichten: Sie warten auf genau diesem Gerät und gehen von hier raus, wenn es so weit ist. Kein Server weiß davon.
// Zeile: { id, conv, at, text, style, replyTo, thread, about, silent, created }; begun: Senden hat angefangen; failed: Es ging nicht.
// Die Erinnerung ans Tagebuch ist dieselbe Zeile an mich selbst, nur mit clock ('21:00', jeden Tag) und last (die zuletzt verschickte).
import { bytesToHex, randomBytes, utf8ToBytes } from './bytes.js';
import { dayOf } from './jots.js';
import { cleanStyle } from './styles.js';

export const DIARY = 'tagebuch', LATE = 3600; // Sekunden: Was so lange überfällig ist, passt vielleicht nicht mehr. Dann entscheidet ein Mensch
const LOOK = 10 * 60_000, MAX = 200, MAX_BYTES = 30_000, AHEAD = 366 * 86400;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Wann es das nächste Mal so spät ist, nach dem Kalender des Geräts */
export function nextAt(clock, now = Date.now() / 1000) {
  const [h, min] = clock.split(':').map(Number), d = new Date(now * 1000), on = plus => new Date(d.getFullYear(), d.getMonth(), d.getDate() + plus, h, min).getTime() / 1000;
  return on(0) > now ? on(0) : on(1);
}

export class Planned {
  #rows = new Map(); #busy = null; #again = false; #timer = 0;
  /** env: { store, now, later(fn, ms), me(), exists(conv), send(row) → Nachricht, sent(row) → gibt es sie schon?, remove(id), wrote(day), changed({ conv, message }) } */
  constructor(env) { this.env = env; }
  async load() { for (const row of await this.env.store.getAll('planned')) this.#rows.set(row.id, row); return this; }
  get busy() { return !!this.#busy; }
  #own(row) { return row.conv === this.env.me(); }
  #late(row) { return !!row.failed || (!this.#own(row) && this.env.now() - row.at > LATE); }
  /** Ohne die Erinnerung ans Tagebuch, die nächste zuerst. late: überfällig, geht nicht mehr von selbst raus */
  list(conv) { return [...this.#rows.values()].filter(r => !r.clock && (!conv || r.conv === conv) && this.env.exists(r.conv)).map(r => ({ ...r, late: this.#late(r) })).sort((a, b) => a.at - b.at || a.created - b.created); }
  /** Was von selbst rausgeht, mit der Erinnerung */
  next() { return [...this.#rows.values()].filter(r => !this.#late(r) && this.env.exists(r.conv)).sort((a, b) => a.at - b.at); }

  async #put(row) { this.#rows.set(row.id, row); await this.env.store.put('planned', row); }
  async #drop(id) { this.#rows.delete(id); await this.env.store.delete('planned', id); }
  #when(at) {
    if (!Number.isFinite(at) || at <= this.env.now()) throw new Error('Dieser Zeitpunkt ist schon vorbei');
    if (at > this.env.now() + AHEAD) throw new Error('So weit im Voraus geht es nicht');
    return Math.floor(at);
  }
  #text(text) {
    text = String(text ?? '').trim();
    if (!text) throw new Error('Schreib erst die Nachricht');
    if (utf8ToBytes(JSON.stringify(text)).length > MAX_BYTES) throw new Error('Die Nachricht ist zu lang');
    return text;
  }
  async add(conv, { at, text, style, replyTo, thread, about, silent }) {
    text = this.#text(text);
    if (this.#rows.size >= MAX) throw new Error('Mehr lässt sich nicht planen');
    if (!this.env.exists(conv)) throw new Error('Gespräch nicht gefunden');
    const row = { id: bytesToHex(randomBytes(8)), conv, at: this.#when(at), text, style: cleanStyle(style), replyTo: replyTo ?? null, thread: thread ?? null, about: about ?? null, silent: !!silent, created: this.env.now() };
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
  /** Das Gespräch hat jetzt eine andere Kennung. */
  async rename(from, to) { for (const row of [...this.#rows.values()]) if (row.conv === from) await this.#put({ ...row, conv: to }); }
  /** Jetzt, auch wenn sie noch nicht dran oder schon überfällig ist */
  async now(id) { await this.#busy; const row = this.#rows.get(id); if (row) await this.#send(row, true); }

  // --- Tagebuch ---
  get clock() { return this.#rows.get(DIARY)?.clock ?? ''; }
  /** clock '' schaltet ab. text: was in der Erinnerung steht, in der Sprache der Oberfläche */
  async remind(clock, text) {
    const old = this.#rows.get(DIARY);
    if (!CLOCK.test(clock)) { if (old) { await this.#drop(DIARY); await this.#tidy(old); this.#tell(old); } return; }
    const row = { ...old, id: DIARY, conv: this.env.me(), clock, text, at: old?.clock === clock ? old.at : nextAt(clock, this.env.now()), created: old?.created ?? this.env.now() };
    await this.#put(row); this.#tell(row); this.run();
  }
  async #tidy(row) { if (row.last) await this.env.remove(row.last).catch(() => {}); }
  /** Für heute steht etwas da: Die Erinnerung hat sich erledigt. */
  async written() { const row = this.#rows.get(DIARY); if (row?.last) { await this.#put({ ...row, last: null }); await this.#tidy(row); } this.#tell(row); }

  // --- Verschicken ---
  #tell(row, message) { this.env.changed({ conv: row?.conv, message }); }
  /** Schickt los, was dran ist. Mehrfach gerufen schadet nicht. */
  run() {
    if (this.#busy) { this.#again = true; return this.#busy; }
    return this.#busy = this.#round().catch(e => console.error('Geplant', e)).finally(() => { this.#busy = null; if (this.#again) { this.#again = false; this.run(); } else this.#arm(); });
  }
  #arm() {
    const turn = ++this.#timer, next = this.next()[0];
    if (next) this.env.later(() => { if (turn === this.#timer) this.run(); }, Math.min(LOOK, Math.max(0, next.at * 1000 - Date.now()) + 50));
  }
  async #round() {
    for (const row of [...this.#rows.values()]) {
      if (!this.env.exists(row.conv)) { await this.#drop(row.id); this.#tell(row); continue; }
      if (row.at > this.env.now()) continue;
      if (row.clock) await this.#recall(row); else if (!this.#late(row)) await this.#send(row); else if (!row.told) { await this.#put({ ...row, told: true }); this.#tell(row); }
    }
  }
  async #send(row, asked) {
    // Ging die App mitten im Senden aus, ist sie vielleicht schon draußen
    if (row.begun && await this.env.sent(row)) { await this.#drop(row.id); return this.#tell(row); }
    const { failed, ...rest } = row; await this.#put({ ...rest, begun: this.env.now() });
    try { const message = await this.env.send(row); await this.#drop(row.id); this.#tell(row, message); } catch (e) {
      const { begun, ...open } = rest; await this.#put({ ...open, failed: true }); this.#tell(row);
      if (asked) throw e;
      console.warn('Geplant', e.message);
    }
  }
  /** Erst der nächste Termin, dann die Erinnerung: Lieber einmal keine als eine doppelt. Ein verpasster Tag wird nicht nachgeholt. */
  async #recall(row) {
    const day = dayOf(row.at), due = day === dayOf(this.env.now()) && !this.env.wrote(day);
    await this.#put({ ...row, at: nextAt(row.clock, this.env.now()), ...(due && { last: null }) });
    if (!due) return this.#tell(row);
    await this.#tidy(row); // höchstens eine steht in den Notizen
    const message = await this.env.send(row), now = this.#rows.get(DIARY);
    if (now) await this.#put({ ...now, last: message?.id ?? null });
    this.#tell(row, message);
  }
}
