// Shared tasks: a message everyone in the chat can tick off, take on or change. Every change is a small message of its own; per field the newest one counts.
export const TITLE_MAX = 300, NOTE_MAX = 2000;
const LINK = /^\S{1,40} https:\/\/[^\s"<>]{1,500}$/;
const FIELDS = {
  title: x => typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX) || undefined : undefined,
  note: x => typeof x === 'string' ? x.trim().slice(0, NOTE_MAX) : undefined,
  who: x => x === '' || /^[0-9a-f]{64}$/.test(x) ? x : undefined, // account of whoever takes care of it
  due: x => x === '' || (/^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x))) ? x : undefined,
  size: x => typeof x === 'string' ? x.trim().slice(0, 40) : undefined, // estimate
  done: x => typeof x === 'boolean' ? x : undefined,
  link: x => typeof x === 'string' && (x === '' || LINK.test(x)) ? x : undefined, // where a bridge found it: “ABC-12 https://…”
};
/** Only the fields that are there and valid */
export function cleanChange(x) {
  const out = {};
  if (x && typeof x === 'object') for (const [k, clean] of Object.entries(FIELDS)) if (Object.hasOwn(x, k)) { const v = clean(x[k]); if (v !== undefined) out[k] = v; }
  return out;
}
export function cleanTask(x) { const { title, note = '', who = '', due = '', size = '', link } = cleanChange(x); return title ? { title, note, who, due, size, ...(link && { link }), done: false } : null; }
/** first: as it was created; changes: [{ id, from, ts, x }] → the task with { done, doneAt, doneBy, changed } */
export function foldTask(first, changes) {
  const task = { ...first };
  for (const { from, ts, x } of changes.toSorted((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1))) { Object.assign(task, x); if ('done' in x) Object.assign(task, { doneAt: x.done ? ts : 0, doneBy: x.done ? from : '' }); task.changed = ts; }
  return task;
}
/** Overdue ones and the next to come first, then those without a day, each in the order they were created */
export const byDue = (a, b) => (a.task.due || '9').localeCompare(b.task.due || '9') || a.ts - b.ts || (a.id < b.id ? -1 : 1);
