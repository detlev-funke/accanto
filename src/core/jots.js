// To-dos und Tagebuch: was nur ich sehe. Hier stehen Grenzen und Regeln, gespeichert und abgeglichen wird in messenger.js.
// To-do-Zeile: { text, done, top, created, from }. Gelöscht heißt text ''. top: größer steht weiter oben.
// Tagebuch-Zeile: ein einziges Feld entry = { day, text, style, created, past }, damit Text, Tag und Stil immer zusammengehören. Gelöscht: nur { past }.
import { bytesToHex, utf8ToBytes } from './bytes.js';
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { cleanStyle } from './styles.js';

export const TODO_MAX = 500, ENTRY_BYTES = 30_000, PAST = 40;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const clean = s => typeof s === 'string' ? s.replace(/[^\P{Cc}\n\t]|[\u202A-\u202E\u2066-\u2069]/gu, '').trim() : '';

export const cleanTodo = s => { const text = clean(s); return text.length > TODO_MAX ? `${text.slice(0, TODO_MAX - 1).toWellFormed().trimEnd()}…` : text; };
/** Kalendertag am Ort des Geräts: „2026-03-09“ */
export const dayOf = (ts = Date.now() / 1000) => { const d = new Date(ts * 1000), two = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
/** Mittags an diesem Tag, in Sekunden */
export const noonOf = day => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, 12).getTime() / 1000; };
/** Passt der Text in einen Eintrag? */
export const fits = text => utf8ToBytes(JSON.stringify(text)).length <= ENTRY_BYTES;
/** → { day, text, style } */
export const cleanEntry = ({ day, text, style }) => ({ day: DAY.test(day ?? '') ? day : dayOf(), text: clean(text), style: cleanStyle(style) });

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
