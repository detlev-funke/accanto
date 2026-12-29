// To-dos and diary: what only I can see. Limits and rules live here, storing and syncing happen in messenger.js.
// To-do row: { text, done, top, created, from }. Deleted means text ''. top: larger is further up.
// Diary row: a single field entry = { day, text, style, created, past }, so that text, day and style always belong together. Deleted: only { past }.
import { bytesToHex, utf8ToBytes } from './bytes.js';
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { cleanStyle } from './styles.js';

// form: the template (ui/diary-forms.js), cuts: how long each answer is. text holds them one after another, so that search and older versions can read everything.
export const TODO_MAX = 500, ENTRY_BYTES = 30_000, PAST = 40, PARTS = 8, FORM = /^[a-z]{2,12}$/, GAP = '\n\n';
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const cleanNote = s => clean(s);
const clean = s => typeof s === 'string' ? s.replace(/[^\P{Cc}\n\t]|[\u202A-\u202E\u2066-\u2069]/gu, '').trim() : '';

export const cleanTodo = s => { const text = clean(s); return text.length > TODO_MAX ? `${text.slice(0, TODO_MAX - 1).toWellFormed().trimEnd()}…` : text; };
/** Calendar day where the device is: “2026-03-09” */
export const dayOf = (ts = Date.now() / 1000) => { const d = new Date(ts * 1000), two = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
/** Noon on that day, in seconds */
export const noonOf = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, 12).getTime() / 1000; };
/** Does the text fit into one entry? */
export const fits = text => utf8ToBytes(JSON.stringify(text)).length <= ENTRY_BYTES;
/** parts: the answers of a template, instead of text. → { day, text, style } and with a template { form, cuts } */
export function cleanEntry({ day, text, style, form, parts }) {
  const list = FORM.test(form ?? '') && Array.isArray(parts) ? parts.slice(0, PARTS).map(clean) : null;
  return { day: DAY.test(day ?? '') ? day : dayOf(), text: list ? list.filter(Boolean).join(GAP) : clean(text), style: cleanStyle(style), ...(list && { form, cuts: list.map(x => x.length) }) };
}
/** The answers of a template, empty ones as ''; null if the entry is free-form or the lengths do not match the text */
export function partsOf({ text, form, cuts }) {
  if (!form || !Array.isArray(cuts) || cuts.length > PARTS || !cuts.every(n => Number.isInteger(n) && n >= 0)) return null;
  const full = cuts.filter(Boolean); let at = 0;
  if (full.reduce((a, b) => a + b, 0) + Math.max(0, full.length - 1) * GAP.length !== text.length) return null;
  return cuts.map(n => { if (!n) return ''; const part = text.slice(at, at + n); at += n + GAP.length; return part; });
}

/** The same rescue gets the same ID on every device. */
export const rescueId = (id, { text }) => bytesToHex(sha256(utf8ToBytes(`${id}\n${text}`))).slice(0, 16);
/**
 * Two versions of an entry meet: if one knew the other (past), all is well. Otherwise they were written in two places at once;
 * then this returns the text that loses to the newer version winner and should stay as an entry of its own.
 */
export function lost(a, b, winner) {
  const [x, y] = [a, b].map(r => r.at.entry);
  if (!a.entry || !b.entry || (a.entry.text ?? '') === (b.entry.text ?? '') || a.entry.past?.includes(y) || b.entry.past?.includes(x)) return null;
  const loser = winner.at.entry === x && winner.entry.text === a.entry.text ? b.entry : a.entry;
  return loser.text ? loser : null;
}
