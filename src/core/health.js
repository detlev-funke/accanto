// Gesundheitstagebuch: Ereignisse (etwa eine Migräne) und Maßnahmen (etwa ein Triptan). Nur für mich. Hier stehen Regeln und Auswertung, gespeichert und abgeglichen wird in messenger.js.
// Zeile: { kind: 'case' | 'step', name, begin (außerhalb des Speichers at, das dort schon die Zeitstempel sind), to, level, note, of, help, created }. Gelöscht heißt name ''.
// Maßnahmen sind eigene Zeilen mit of = Ereignis ('' ohne Bezug): So geht nichts verloren, wenn zwei Geräte zugleich etwas eintragen.
import { cleanNote, dayOf } from './jots.js';

export const NAME_MAX = 60, NOTE_MAX = 2000, LEVELS = 10, HELPS = ['yes', 'some', 'no'];
const clip = (s, max) => { const text = cleanNote(s); return text.length > max ? `${text.slice(0, max - 1).toWellFormed().trimEnd()}…` : text; };
const cleanName = s => clip(s, NAME_MAX).replace(/\s+/g, ' ');

/** Nur bekannte Felder. at und to in Sekunden, to 0: läuft noch; level 0: keine Angabe; help '': noch offen */
export function cleanHealth({ name, at, to, level, note, help }, old, now) {
  const out = {};
  if (name !== undefined) { out.name = cleanName(name); if (!out.name) throw new Error('Gib dem Eintrag einen Namen'); }
  if (at !== undefined) out.begin = Math.floor(at);
  if (to !== undefined) out.to = Math.floor(to);
  const from = out.begin ?? old?.begin, end = out.to ?? old?.to ?? 0;
  if (!Number.isFinite(from) || !Number.isFinite(end)) throw new Error('Diese Uhrzeit stimmt nicht');
  if (from > now + 60 || end > now + 60) throw new Error('Das liegt in der Zukunft');
  if (end && end < from) throw new Error('Das Ende liegt vor dem Beginn');
  if (level !== undefined) out.level = Math.min(LEVELS, Math.max(0, Math.round(level) || 0));
  if (note !== undefined) out.note = clip(note, NOTE_MAX);
  if (help !== undefined) out.help = HELPS.includes(help) ? help : '';
  return out;
}

/** → [{ id, kind, name, at, to, level, note, steps }], neueste zuerst. Maßnahmen stehen bei ihrem Ereignis, ohne eines für sich. */
export function arrange(rows) {
  const all = [...rows].filter(r => r.name).map(({ id, kind, name, begin: at, to = 0, level = 0, note = '', of = '', help = '' }) => ({ id, kind, name, at, to, level, note, of, help })), cases = new Map(all.filter(r => r.kind === 'case').map(r => [r.id, { ...r, steps: [] }]));
  const single = [];
  for (const r of all) if (r.kind === 'step') (cases.get(r.of)?.steps ?? single).push(r);
  for (const c of cases.values()) c.steps.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  return [...cases.values(), ...single].sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
}

/** Zuletzt Benutztes zuerst; near: Name eines Ereignisses, dessen Maßnahmen voranstehen */
export function names(list, kind, near) {
  const seen = new Map(), add = (x, plus) => { const key = x.name.toLowerCase(), e = seen.get(key); if (!e || e.ts < x.at + plus) seen.set(key, { name: x.name, ts: x.at + plus }); };
  for (const x of list) { if (x.kind === kind) add(x, 0); if (kind === 'step') for (const s of x.steps ?? []) add(s, x.name === near ? 1e11 : 0); }
  return [...seen.values()].sort((a, b) => b.ts - a.ts).map(x => x.name);
}

const DAY = 86400, noon = ts => { const d = new Date(ts * 1000); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12) / 1000; };
/** Alle Kalendertage, die ein Ereignis berührt; was genau um Mitternacht endet, zählt nicht für den neuen Tag */
export function daysOf({ at, to }, now) {
  const last = noon(Math.max(at, (to || now) - 1)), out = [];
  for (let d = noon(at); d <= last + 3 * 3600 && out.length < 1000; d = noon(d + DAY)) out.push(dayOf(d));
  return out;
}
/**
 * from: Beginn des Zeitraums in Sekunden. → { days, cases: [{ name, days, n, open, hours, level }], steps: [{ name, days, n, asked, helped }], marks: Tag → { level, case, step } }
 * hours und level: Durchschnitt über das, wozu es eine Angabe gibt, sonst null. only: nur dieses Ereignis und seine Maßnahmen
 */
export function review(list, { from, now, only }) {
  const first = dayOf(from), today = dayOf(now), inside = day => day >= first && day <= today, cases = new Map(), steps = new Map(), marks = new Map();
  const mark = (day, more) => { const m = marks.get(day) ?? marks.set(day, { level: 0, case: false, step: false }).get(day); m.level = Math.max(m.level, more.level ?? 0); m.case ||= !!more.case; m.step ||= !!more.step; };
  const sum = (map, name) => map.get(name.toLowerCase()) ?? map.set(name.toLowerCase(), { name, days: new Set(), n: 0, open: 0, spans: [], levels: [], asked: 0, helped: 0 }).get(name.toLowerCase());
  const step = s => { const day = dayOf(s.at); if (!inside(day)) return; const e = sum(steps, s.name); e.n++; e.days.add(day); if (s.help) { e.asked++; if (s.help !== 'no') e.helped++; } mark(day, { step: true }); };
  for (const x of list) {
    if (only && x.name.toLowerCase() !== only.toLowerCase()) continue;
    if (x.kind === 'step') { step(x); continue; }
    x.steps.forEach(step);
    const days = daysOf(x, now).filter(inside);
    if (!days.length) continue;
    const e = sum(cases, x.name); e.n++; if (x.to) e.spans.push(x.to - x.at); else e.open++; if (x.level) e.levels.push(x.level);
    for (const d of days) { e.days.add(d); mark(d, { case: true, level: x.level }); }
  }
  const mean = l => l.length ? l.reduce((a, b) => a + b, 0) / l.length : null, sorted = map => [...map.values()].sort((a, b) => b.days.size - a.days.size || b.n - a.n);
  return {
    days: daysOf({ at: from, to: now + 1 }, now).length, marks,
    cases: sorted(cases).map(e => ({ name: e.name, days: e.days.size, n: e.n, open: e.open, hours: e.spans.length ? mean(e.spans) / 3600 : null, level: mean(e.levels) })),
    steps: sorted(steps).map(e => ({ name: e.name, days: e.days.size, n: e.n, asked: e.asked, helped: e.helped })),
  };
}
/** Tabelle für Excel und Co., älteste zuerst, je Maßnahme eine Zeile unter ihrem Ereignis. head: acht Überschriften; time(ts), help(kennung): Texte */
export function table(list, { head, time, help }) {
  const cell = x => { const s = String(x ?? ''); return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; }; // sonst hielte Excel den Text für eine Formel
  const step = (s, of) => ['', '', of, '', time(s.at), s.name, help(s.help), s.note];
  const rows = [...list].reverse().flatMap(x => x.kind === 'step' ? [step(x, '')] : [[time(x.at), x.to ? time(x.to) : '', x.name, x.level || '', '', '', '', x.note], ...x.steps.map(s => step(s, x.name))]);
  return `\uFEFF${[head, ...rows].map(r => r.map(cell).join(';')).join('\r\n')}\r\n`;
}
