// Meetups: a message with what, when and where. Whoever suggested it can change it or call it off (small messages naming the new fields, as for tasks), everyone else answers.
// Several dates are a choice, a single one is settled: settling means leaving only one. Answers belong to the moment itself, so a date that moves is asked about anew.
import { utf8ToBytes } from './bytes.js';
import { isPlace } from './geo.js';
import { printable } from './text.js';

export const TITLE_MAX = 120, PLACE_MAX = 120, NOTE_MAX = 1000, DATES = 10, NO = 0, MAYBE = 1, YES = 2;
const OPEN_END = 3 * 3600, LONGEST = 14 * 86400, EARLIEST = 1e9, LATEST = 1e10, HEX64 = /^[0-9a-f]{64}$/; // OPEN_END: without an end it counts as over after this long
const moment = x => Number.isSafeInteger(x) && x >= EARLIEST && x < LATEST, line = (x, n) => typeof x === 'string' ? printable(x.replace(/\s+/g, ' ')).slice(0, n).toWellFormed() : '';
const digits = x => Number(x.toFixed(5)); // about a metre

/** Dates as they may be sent or shown: [{ at, end? }] in seconds, each start once, the first one first */
export function cleanWhen(list) {
  if (!Array.isArray(list)) return [];
  const all = new Map(); for (const x of list.slice(0, 50)) if (moment(x?.at)) all.set(x.at, { at: x.at, ...(moment(x.end) && x.end > x.at && x.end <= x.at + LONGEST && { end: x.end }) });
  return [...all.values()].sort((a, b) => a.at - b.at).slice(0, DATES);
}
/** { name, lat?, lon? }; null: no place */
function cleanPlace(x) {
  const name = line(x?.name, PLACE_MAX), spot = isPlace(x) && { lat: digits(x.lat), lon: digits(x.lon) };
  return name || spot ? { name, ...spot } : null;
}
const FIELDS = {
  title: x => line(x, TITLE_MAX) || undefined,
  when: x => { const all = cleanWhen(x); return all.length ? all : undefined; },
  place: x => x === null || typeof x === 'object' ? cleanPlace(x) : undefined,
  note: x => typeof x === 'string' ? x.replace(/[^\P{Cc}\n]|[\u202A-\u202E\u2066-\u2069]/gu, '').trim().slice(0, NOTE_MAX).toWellFormed() : undefined,
  off: x => typeof x === 'boolean' ? x : undefined,
};
/** Only the fields that are there and valid */
export function cleanMeetupChange(x) {
  const out = {};
  if (x && typeof x === 'object') for (const [k, clean] of Object.entries(FIELDS)) if (Object.hasOwn(x, k)) { const v = clean(x[k]); if (v !== undefined) out[k] = v; }
  return out;
}
/** A meetup as it may be sent or shown, or null */
export function cleanMeetup(x) {
  const { title, when, place = null, note = '', off } = cleanMeetupChange(x); return title && when ? { title, when, place, note, ...(off && { off }) } : null;
}
/** { start: level } for the dates there are; null: nothing usable */
function cleanReply(x, when) {
  const out = {}; for (const { at } of when) if (x && typeof x === 'object' && Object.hasOwn(x, at) && [NO, MAYBE, YES].includes(x[at])) out[at] = x[at];
  return Object.keys(out).length ? out : null;
}
/** As it is stored: newcomers get earlier answers along with it. Nobody can send those along with a meetup of their own, see #addMessage. */
export function cleanStored(x) {
  const meetup = cleanMeetup(x); if (!meetup || !x.replies || typeof x.replies !== 'object') return meetup;
  const replies = Object.entries(x.replies).slice(0, 200).map(([who, r]) => [who, HEX64.test(who) && cleanReply(r, meetup.when)]).filter(([, r]) => r); return { ...meetup, ...(replies.length && { replies: Object.fromEntries(replies) }) };
}
const byTime = (a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1);
/** first: as it was suggested; changes: [{ id, ts, x }] by the one who suggested it */
export const foldMeetup = (first, changes) => Object.assign({}, first, ...changes.toSorted(byTime).map(c => c.x));
/** When it is over, at the latest */
export const overAt = ({ when }) => Math.max(...when.map(x => x.end ?? x.at + OPEN_END));
/** Who comes when. x: the meetup as it is now, votes: [{ id, from, ts, a: { start: level } }]. Whoever suggested it is in unless they say otherwise. → Map account → { start: level } */
export function replies(x, from, votes, people) {
  const all = new Map([[from, {}], ...Object.entries(x.replies ?? {})]);
  for (const v of votes.toSorted(byTime)) all.set(v.from, v.a);
  const out = new Map(); for (const [who, a] of all) if (people.includes(who)) { const r = cleanReply(who === from ? { ...Object.fromEntries(x.when.map(d => [d.at, YES])), ...a } : a, x.when); if (r) out.set(who, r); }
  return out;
}

// --- Calendar file, RFC 5545 ---
const stamp = ts => new Date(ts * 1000).toISOString().replace(/[-:]|\.\d+/g, ''), escaped = s => s.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
/** At most 75 bytes per line, never in the middle of a character */
function folded(text) {
  let out = '', room = 75; for (const c of text) { const n = utf8ToBytes(c).length; if (n > room) { out += '\r\n '; room = 74; } out += c; room -= n; }
  return out;
}
/** A settled meetup for the calendar of the device. Without an end it gets an hour, calendars need one. The same id: taking it over again replaces it. */
export function calendarFile(id, { title, when: [{ at, end }], place, note }, now) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Accanto//Meetup//EN', 'BEGIN:VEVENT', `UID:${id.slice(0, 32)}@accanto`, `DTSTAMP:${stamp(now)}`, `SEQUENCE:${Math.max(0, Math.floor(now - EARLIEST))}`, `DTSTART:${stamp(at)}`, `DTEND:${stamp(end ?? at + 3600)}`, `SUMMARY:${escaped(title)}`,
    place?.name && `LOCATION:${escaped(place.name)}`, place?.lat !== undefined && `GEO:${place.lat};${place.lon}`, note && `DESCRIPTION:${escaped(note)}`, 'END:VEVENT', 'END:VCALENDAR', ''].filter(x => typeof x === 'string').map(folded).join('\r\n');
}
