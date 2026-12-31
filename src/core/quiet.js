// Quiet times: when a profile holds back its notifications, for each day of the week. And the status that contacts see.
export const STATES = ['free', 'away', 'dnd', 'meeting', 'vacation'], STATE_TEXT = 80;
const MOST = 10, MINUTES = 1440, whole = (x, min, max) => Number.isSafeInteger(x) && x >= min && x <= max;

/** { s, text, until (seconds, 0: until changed) } or null. s '' with a text is only a text. */
export function cleanState(x) {
  if (!x || typeof x !== 'object') return null;
  const s = STATES.includes(x.s) ? x.s : '', text = String(typeof x.text === 'string' ? x.text : '').replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim().slice(0, STATE_TEXT);
  return s || text ? { s, text, until: whole(x.until, 1, 1e11) ? x.until : 0 } : null;
}
export const current = (state, now = Date.now() / 1000) => (state?.s || state?.text) && (!state.until || state.until > now) ? state : null;

/** times: [{ days: 0 = Sunday … 6, from, to: minutes since midnight }]; to ≤ from runs into the next day, the same twice is the whole day */
export function cleanQuiet(x) {
  const times = (Array.isArray(x?.times) ? x.times : []).filter(r => r && Array.isArray(r.days) && whole(r.from, 0, MINUTES - 1) && whole(r.to, 0, MINUTES - 1))
    .map(({ days, from, to }) => ({ days: [...new Set(days.filter(d => whole(d, 0, 6)))].sort(), from, to })).filter(r => r.days.length).slice(0, MOST);
  return { on: x?.on === true, times };
}
/** Milliseconds at which the quiet time running at this moment ends, 0 if there is none. Ones that join up count as one. */
export function quietUntil(quiet, now = Date.now()) {
  if (!quiet?.on) return 0;
  let at = now;
  for (let round = 0; round < 40; round++) {
    let end = 0; const d = new Date(at), day = k => new Date(d.getFullYear(), d.getMonth(), d.getDate() + k), on = (base, min) => new Date(base.getFullYear(), base.getMonth(), base.getDate(), 0, min).getTime();
    for (const { days, from, to } of quiet.times) for (const k of [-1, 0]) {
      const base = day(k); if (!days.includes(base.getDay())) continue;
      const a = on(base, from), b = on(to > from ? base : day(k + 1), to); if (a <= at && at < b) end = Math.max(end, b);
    }
    if (!end) break;
    at = end;
  }
  return at > now ? at : 0;
}
