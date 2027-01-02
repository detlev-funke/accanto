// Shared expenses: a message with what was paid, by whom and for whom, or that someone gave someone else money back. Only whoever entered it can change or delete it (small messages with the whole new state, the newest counts).
// Every device adds up by itself. Everything is whole cents and sums do not depend on the order, so whatever was entered without a network falls into place the same way everywhere.
import { isCurrency, plainAmount } from './currency.js';
import { csv, printable } from './text.js';

export const TITLE_MAX = 120, MOST = 1e12, MAX_PEOPLE = 100;
/** In a chat of two nobody is named by key: over Bluetooth there are only throwaway ones, and they change once contacts are exchanged. FROM: whoever entered it, TO: the other one */
export const FROM = 'from', TO = 'to';
const HEX64 = /^[0-9a-f]{64}$/, EXACT = 14, byKey = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const isDay = x => typeof x === 'string' && /^20\d\d-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x)) && new Date(x).toISOString().startsWith(x), whole = (x, from) => Number.isSafeInteger(x) && x >= from && x <= MOST;

/**
 * As it may be sent or shown, or null: { title, sum, cur, by, for: { person: fixed share or null for an equal part of the rest }, day, back?: money given back, off?: deleted }.
 * pair: chat of two (true), group (false) or either (undefined)
 */
export function cleanExpense(x, pair) {
  if (!x || typeof x !== 'object' || !x.for || typeof x.for !== 'object' || !whole(x.sum, 1) || !isCurrency(x.cur) || !isDay(x.day)) return null;
  const who = p => typeof p === 'string' && ([FROM, TO].includes(p) ? pair !== false : pair !== true && HEX64.test(p)), all = Object.entries(x.for), back = x.back === true, title = back ? '' : typeof x.title === 'string' ? printable(x.title.replace(/\s+/g, ' ')).slice(0, TITLE_MAX).toWellFormed() : '';
  if (!who(x.by) || !all.length || all.length > MAX_PEOPLE || !all.every(([p, n]) => who(p) && (n === null || whole(n, 0)))) return null;
  if (back ? all.length !== 1 || all[0][0] === x.by || all[0][1] !== null : !title) return null;
  const fixed = all.reduce((s, [, n]) => s + (n ?? 0), 0); if (all.some(([, n]) => n === null) ? fixed > x.sum : fixed !== x.sum) return null;
  return { title, sum: x.sum, cur: x.cur, by: x.by, for: Object.fromEntries(all.sort((a, b) => byKey(a[0], b[0]))), day: x.day, ...(back && { back }), ...(x.off === true && { off: true }) };
}
/** As it is stored. Newcomers to a group get the state at that time: last: [time, id] of the newest change in it, slim: from before their time, so without what it was for. Nobody can send those along with an expense of their own. */
export function cleanStored(x) {
  const slim = x?.slim === true, { last } = x ?? {}, out = cleanExpense(slim && !x.back ? { ...x, title: '-' } : x); if (!out) return null;
  return { ...out, ...(slim && { title: '', slim }), ...(Array.isArray(last) && last.length === 2 && whole(last[0], 0) && HEX64.test(last[1]) && { last: [...last] }) };
}
const after = (a, b) => a[0] - b[0] || byKey(a[1], b[1]);
/** Everything it has been, the newest last: [{ ts, id, x }]. changes: [{ id, ts, x: expense or null }] by whoever entered it */
export function versions(first, ts, changes) {
  const { last, slim, ...x } = first; return [{ ts: last?.[0] ?? ts, id: last?.[1], x }, ...changes.filter(c => c.x && (!last || after([c.ts, c.id], last) > 0)).sort((a, b) => after([a.ts, a.id], [b.ts, b.id]))];
}
/** The state to hand over to someone new; slim: it is older than what they may read */
export function handedOver(first, ts, changes, slim) {
  const { id, ts: at, x } = versions(first, ts, changes).at(-1); return { ...x, ...((slim || first.slim) && { title: '', slim: true }), ...(id && { last: [at, id] }) };
}
/** Someone comes back to the group and is handed the state again: the newer one counts, and what it was for stays known */
export function freshest(known, handed) {
  if (!handed?.last || (known.last && after(known.last, handed.last) >= 0)) return known;
  const { slim, ...x } = handed; return slim && !known.slim ? { ...x, title: known.title } : handed;
}

/** Who bears how much, to the cent: [[person, amount]]. What does not divide evenly goes round one cent each, first to whoever paid, then by key. */
export function sharesOf({ sum, by, for: who }) {
  const all = Object.entries(who), even = all.filter(([, n]) => n === null).map(([p]) => p).sort((a, b) => (b === by) - (a === by) || byKey(a, b)), rest = all.reduce((s, [, n]) => s - (n ?? 0), sum);
  return all.map(([p, n]) => [p, n ?? Math.floor(rest / even.length) + (even.indexOf(p) < rest % even.length ? 1 : 0)]);
}
/** all: [{ cur, sum, by, shares, off }] → Map currency → Map person → amount; above 0: gets something back */
export function balances(all) {
  const out = new Map();
  for (const { cur, sum, by, shares, off } of all) if (!off) {
    if (!out.has(cur)) out.set(cur, new Map()); const b = out.get(cur), add = (p, n) => b.set(p, (b.get(p) ?? 0) + n);
    add(by, sum); for (const [p, n] of shares) add(p, -n);
  }
  return new Map([...out].sort((a, b) => byKey(a[0], b[0])));
}
/** As few payments as possible that leave everyone even: [{ from, to, sum }]. The same on every device; with very many people who do not pair off it may be a few more. */
export function payments(balance) {
  const open = [...balance].filter(([, n]) => n).sort((a, b) => byKey(a[0], b[0])), groups = [];
  for (let i = 0; i < open.length; i++) { const k = open.findIndex((x, j) => j > i && x[1] === -open[i][1]); if (k > 0) { groups.push([open[i], open[k]]); open.splice(k, 1); open.splice(i--, 1); } }
  groups.push(...open.length > EXACT ? [open] : split(open));
  return groups.flatMap(settle);
}
/** As many groups as possible that come out even among themselves: each saves one payment */
function split(open) {
  const n = open.length, size = 1 << n, sum = new Float64Array(size), best = new Uint8Array(size), even = mask => sum[mask] === 0 ? 1 : 0;
  for (let mask = 1; mask < size; mask++) {
    const low = 31 - Math.clz32(mask & -mask); sum[mask] = sum[mask & (mask - 1)] + open[low][1];
    let most = 0; for (let i = 0; i < n; i++) if (mask >> i & 1) most = Math.max(most, best[mask ^ 1 << i]);
    best[mask] = most + even(mask);
  }
  const groups = []; let group = [];
  for (let mask = size - 1; mask;) { let i = 0; while (!(mask >> i & 1) || best[mask ^ 1 << i] + even(mask) !== best[mask]) i++; group.push(open[i]); mask ^= 1 << i; if (even(mask) || !mask) { groups.push(group); group = []; } }
  return groups;
}
function settle(group) {
  const left = new Map(group), out = [], top = sign => [...left].filter(([, n]) => n * sign > 0).sort((a, b) => (b[1] - a[1]) * sign || byKey(a[0], b[0]))[0];
  for (;;) { const to = top(1), from = top(-1); if (!to || !from) return out; const sum = Math.min(to[1], -from[1]); out.push({ from: from[0], to: to[0], sum }); left.set(to[0], to[1] - sum); left.set(from[0], from[1] + sum); }
}

/** Table for Excel and the like, oldest first: one column per person with their share. head: five headings, back: word for money given back, dec: decimal sign */
export function expenseTable(all, { head, back, name, dec }) {
  const people = [...new Set(all.flatMap(x => [x.by, ...x.shares.map(([p]) => p)]))].sort(byKey), rows = all.toSorted(byDay).reverse().map(x => { const s = new Map(x.shares); return [x.day, x.back ? back : x.title, name(x.by), plainAmount(x.sum, x.cur, dec), x.cur, ...people.map(p => s.has(p) ? plainAmount(s.get(p), x.cur, dec) : '')]; });
  return csv([[...head, ...people.map(name)], ...rows], dec === ',' ? ';' : ',');
}
/** The newest day first */
export const byDay = (a, b) => byKey(b.day, a.day) || b.ts - a.ts || byKey(a.id, b.id);
