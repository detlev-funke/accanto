// To-dos und Tagebuch: was nur ich sehe. Hier stehen Grenzen und Regeln, gespeichert und abgeglichen wird in messenger.js.
// To-do-Zeile: { text, done, top, created, from }. Gelöscht heißt text ''. top: größer steht weiter oben.
// Tagebuch-Zeile: ein einziges Feld entry = { day, text, style, created, past }, damit Text, Tag und Stil immer zusammengehören. Gelöscht: nur { past }.
import { bytesToHex, utf8ToBytes } from './bytes.js';
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { cleanStyle } from './styles.js';

// form: die Vorlage (ui/diary-forms.js), cuts: wie lang jede Antwort ist. text enthält sie hintereinander, damit Suche und ältere Fassungen alles lesen können.
export const TODO_MAX = 500, ENTRY_BYTES = 30_000, PAST = 40, PARTS = 8, FORM = /^[a-z]{2,12}$/, GAP = '\n\n';
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const cleanNote = s => clean(s);
const clean = s => typeof s === 'string' ? s.replace(/[^\P{Cc}\n\t]|[\u202A-\u202E\u2066-\u2069]/gu, '').trim() : '';

export const cleanTodo = s => { const text = clean(s); return text.length > TODO_MAX ? `${text.slice(0, TODO_MAX - 1).toWellFormed().trimEnd()}…` : text; };
/** Kalendertag am Ort des Geräts: „2026-03-09“ */
export const dayOf = (ts = Date.now() / 1000) => { const d = new Date(ts * 1000), two = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
/** Mittags an diesem Tag, in Sekunden */
export const noonOf = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, 12).getTime() / 1000; };
/** Passt der Text in einen Eintrag? */
export const fits = text => utf8ToBytes(JSON.stringify(text)).length <= ENTRY_BYTES;
/** parts: die Antworten einer Vorlage, statt text. → { day, text, style } und bei einer Vorlage { form, cuts } */
export function cleanEntry({ day, text, style, form, parts }) {
  const list = FORM.test(form ?? '') && Array.isArray(parts) ? parts.slice(0, PARTS).map(clean) : null;
  return { day: DAY.test(day ?? '') ? day : dayOf(), text: list ? list.filter(Boolean).join(GAP) : clean(text), style: cleanStyle(style), ...(list && { form, cuts: list.map(x => x.length) }) };
}
/** Die Antworten einer Vorlage, leere als ''; null, wenn der Eintrag frei ist oder die Längen nicht zum Text passen */
export function partsOf({ text, form, cuts }) {
  if (!form || !Array.isArray(cuts) || cuts.length > PARTS || !cuts.every(n => Number.isInteger(n) && n >= 0)) return null;
  const full = cuts.filter(Boolean); let at = 0;
  if (full.reduce((a, b) => a + b, 0) + Math.max(0, full.length - 1) * GAP.length !== text.length) return null;
  return cuts.map(n => { if (!n) return ''; const part = text.slice(at, at + n); at += n + GAP.length; return part; });
}

/** Dieselbe Rettung bekommt auf jedem Gerät dieselbe Kennung. */
export const rescueId = (id, { text }) => bytesToHex(sha256(utf8ToBytes(`${id}\n${text}`))).slice(0, 16);
/**
 * Zwei Fassungen eines Eintrags treffen sich: Kannte eine die andere (past), ist alles gut. Sonst wurde an zwei Orten zugleich geschrieben;
 * dann liefert das hier den Text, der gegen die jüngere Fassung winner verliert und als eigener Eintrag bleiben soll.
 */
export function lost(a, b, winner) {
  const [x, y] = [a, b].map(r => r.at.entry);
  if (!a.entry || !b.entry || (a.entry.text ?? '') === (b.entry.text ?? '') || a.entry.past?.includes(y) || b.entry.past?.includes(x)) return null;
  const loser = winner.at.entry === x && winner.entry.text === a.entry.text ? b.entry : a.entry;
  return loser.text ? loser : null;
}
