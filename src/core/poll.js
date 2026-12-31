// Polls, planning poker and decision poker: a message with questions, everything else are small messages about it.
// Open ones: an answer (VOTE) names the choice, the newest per person counts. Hidden ones: first only a checksum goes out, so nobody can peek, not even whoever asked.
// Once the results are due, every device sends the matching answer (OPEN), and the others compare it with the checksum. Whoever asked can reveal, start another round and record the result (RULE).
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { bytesToHex, randomBytes, utf8ToBytes } from './bytes.js';

export const KINDS = ['form', 'plan', 'decide'], FIELDS = ['one', 'many', 'when', 'scale', 'number', 'text'];
export const MAX_FIELDS = 12, MAX_OPTIONS = 20, MAX_ROUNDS = 20, MAX_ANSWER = 6000, LEVELS = 4; // LEVELS: veto, concerns, can go along, all for it
/** Cards for planning poker; the unit is up to the interface */
export const DECKS = { days: ['0', '0.5', '1', '2', '3', '5', '8', '13', '20'], hours: ['1', '2', '4', '8', '16', '24', '40'], points: ['0', '1', '2', '3', '5', '8', '13', '21', '34'], shirts: ['XS', 'S', 'M', 'L', 'XL', 'XXL'] };
export const UNSURE = -1; // “no idea” in planning poker
const DAY = 86400, line = (x, n) => typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, n) : '', whole = (x, from, to) => Number.isInteger(x) && x >= from && x <= to;
const optionsOf = (list, n = 120) => Array.isArray(list) ? [...new Set(list.map(x => line(x, n)).filter(Boolean))].slice(0, MAX_OPTIONS) : [];

function cleanField(x) {
  if (!x || !FIELDS.includes(x.t)) return null;
  const f = { t: x.t, q: line(x.q, 200), ...(x.must === true && { must: true }) };
  if (x.t === 'one' || x.t === 'many') { const options = optionsOf(x.options); return options.length < 2 && x.own !== true ? null : { ...f, options, ...(x.own === true && { own: true }) }; }
  if (x.t === 'when') { const options = [...new Set((Array.isArray(x.options) ? x.options : []).filter(o => /^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/.test(o) && !Number.isNaN(Date.parse(o))))].sort().slice(0, MAX_OPTIONS); return options.length ? { ...f, options } : null; }
  if (x.t === 'scale') return { ...f, to: whole(x.to, 2, 10) ? x.to : 5, low: line(x.low, 40), high: line(x.high, 40) };
  if (x.t === 'number') return { ...f, unit: line(x.unit, 20) };
  return f;
}
/** A poll as it may be sent or shown, or null */
export function cleanPoll(x) {
  if (!x || !KINDS.includes(x.kind) || !line(x.title, 200)) return null;
  const poll = { kind: x.kind, title: line(x.title, 200) };
  if (x.kind === 'form') {
    const fields = Array.isArray(x.fields) ? x.fields.slice(0, MAX_FIELDS).map(cleanField) : []; if (!fields.length || fields.includes(null)) return null;
    return { ...poll, fields, ...(x.hidden === true && { hidden: true }), ...(whole(x.until, 1, 1e11) && { until: x.until }) };
  }
  const options = optionsOf(x.options, x.kind === 'plan' ? 12 : 120); if (options.length < (x.kind === 'plan' ? 2 : 1)) return null;
  return { ...poll, options, hidden: true, ...(x.kind === 'plan' && { unit: line(x.unit, 20) }), ...(x.kind === 'plan' && /^[0-9a-f]{64}$/.test(x.task) && { task: x.task }) };
}

function cleanValue(f, v) {
  if (v === null || v === undefined || v === '') return null;
  if (f.t === 'one' || f.t === 'many') {
    const list = [...new Set((Array.isArray(v) ? v : [v]).map(x => whole(x, 0, f.options.length - 1) ? x : f.own ? line(x, 120) || null : null).filter(x => x !== null))].map(x => { const i = f.options.indexOf(x); return i < 0 ? x : i; });
    return !list.length ? null : f.t === 'one' ? list.slice(0, 1) : [...new Set(list)].slice(0, MAX_OPTIONS);
  }
  if (f.t === 'when') return Array.isArray(v) && v.length === f.options.length && v.some(x => x !== null) ? v.map(x => whole(x, 0, 2) ? x : null) : null; // 0 no, 1 if need be, 2 yes
  if (f.t === 'scale') return whole(v, 1, f.to) ? v : null;
  if (f.t === 'number') return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e12 ? v : null;
  return typeof v === 'string' ? v.trim().slice(0, 1000) || null : null;
}
/** Answers in the order of the questions; planning poker: number of the card or UNSURE; decision poker: one level per option. null: nothing usable */
export function cleanAnswer(poll, a) {
  if (poll.kind === 'plan') return whole(a, UNSURE, poll.options.length - 1) ? a : null;
  if (poll.kind === 'decide') return Array.isArray(a) && a.length === poll.options.length && a.every(x => whole(x, 0, LEVELS - 1)) ? [...a] : null;
  if (!Array.isArray(a) || a.length !== poll.fields.length) return null;
  const all = a.map((v, i) => cleanValue(poll.fields[i], v)); return all.every(v => v === null) ? null : all;
}
/** Number of the first question that has to be answered and is not; -1 if all is well */
export const missing = (poll, a) => poll.kind !== 'form' ? -1 : poll.fields.findIndex((f, i) => f.must && (a?.[i] === null || a?.[i] === undefined || (f.t === 'when' && a[i].includes(null))));

const checksum = (id, who, round, salt, a) => bytesToHex(sha256(utf8ToBytes(JSON.stringify(['accanto/umfrage', id, who, round, salt, a]))));
export const parseVote = content => { let x; try { x = JSON.parse(content); } catch { return null; } return x && typeof x === 'object' && whole(x.r, 1, MAX_ROUNDS) ? x : null; };
const byTime = (a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1);

/**
 * What applies right now. msg: { id, from, poll }, votes, opens, rules: ops { id, from, ts, content }.
 * → { round, over, pick, rounds: [{ r, shown, voted: [account], answers: Map account → answer, closed: [account] whose device has not opened the answer yet, at }] }, the last round is the current one
 */
export function standing({ id, from, poll }, { votes, opens, rules }, now) {
  const say = rules.filter(o => o.from === from).sort(byTime).map(o => ({ ...parseVote(o.content), ts: o.ts })).filter(x => x.r), end = poll.until && poll.until <= now ? poll.until : 0;
  let round = 1; for (const x of say) if (x.do === 'again' && x.r === round + 1 && poll.kind !== 'form') round = x.r;
  const stop = say.find(x => x.do === 'end' && x.r === round), over = !!stop || !!end;
  const rounds = Array.from({ length: round }, (_, i) => {
    const r = i + 1, list = votes.map(o => ({ o, x: parseVote(o.content) })).filter(({ x }) => x?.r === r).sort((a, b) => byTime(a.o, b.o));
    if (!poll.hidden) {
      const last = Math.min(stop?.ts ?? Infinity, poll.until ?? Infinity), answers = new Map();
      for (const { o, x } of list) if (o.ts <= last) { const a = cleanAnswer(poll, x.a); if (a === null) answers.delete(o.from); else answers.set(o.from, a); }
      return { r, shown: true, voted: [...answers.keys()], answers, closed: [], at: stop?.ts ?? end };
    }
    const reveal = say.find(x => x.do === 'reveal' && x.r === r), counts = new Map();
    for (const { o, x } of list) if (/^[0-9a-f]{64}$/.test(x.h) && (reveal ? Array.isArray(reveal.c) && reveal.c.includes(o.id.slice(0, 16)) : o.ts <= (poll.until ?? Infinity))) counts.set(o.from, { ...x, id: o.id });
    const shown = !!reveal || !!end, answers = new Map(), closed = [];
    if (shown) for (const [who, x] of counts) {
      const found = opens.filter(o => o.from === who).map(o => parseVote(o.content)).find(y => y?.r === r && typeof y.s === 'string' && y.s.length <= 64 && checksum(id, who, r, y.s, y.a) === x.h), a = found ? cleanAnswer(poll, found.a) : null;
      if (a !== null) answers.set(who, a); else closed.push(who);
    }
    return { r, shown, voted: [...counts.keys()], answers, closed, own: counts, at: reveal?.ts ?? end };
  });
  return { round, over: over || (poll.kind === 'form' && !!poll.hidden && rounds[0].shown), rounds, pick: stop && whole(stop.pick, 0, (poll.options?.length ?? 0) - 1) ? stop.pick : null };
}

// --- Results ---
const number = s => { const n = Number(String(s).replace(',', '.')); return String(s).trim() !== '' && Number.isFinite(n) ? n : null; };
export function numbers(list) {
  const all = list.filter(x => x !== null).sort((a, b) => a - b); if (!all.length) return null;
  const mid = all.length >> 1; return { n: all.length, min: all[0], max: all.at(-1), mean: all.reduce((a, b) => a + b, 0) / all.length, median: all.length % 2 ? all[mid] : (all[mid - 1] + all[mid]) / 2 };
}
/** One question of a poll, answers: Map account → answer */
export function tally(poll, i, answers) {
  const f = poll.fields[i], given = [...answers].map(([who, a]) => [who, a[i]]).filter(([, v]) => v !== null);
  if (f.t === 'one' || f.t === 'many') {
    const rows = f.options.map(label => ({ label, who: [] })), own = new Map();
    for (const [who, v] of given) for (const x of v) if (typeof x === 'number') rows[x].who.push(who); else { const key = x.toLowerCase(); if (!own.has(key)) own.set(key, { label: x, who: [], own: true }); own.get(key).who.push(who); }
    return { n: given.length, rows: [...rows, ...own.values()] };
  }
  if (f.t === 'when') {
    const rows = f.options.map((label, k) => { const at = level => given.filter(([, v]) => v[k] === level).map(([who]) => who); return { label, yes: at(2), maybe: at(1), no: at(0) }; }), worth = x => x.yes.length * 1000 + x.maybe.length, best = Math.max(...rows.map(worth));
    return { n: given.length, rows: rows.map(x => ({ ...x, best: best > 0 && worth(x) === best })) };
  }
  if (f.t === 'text') return { n: given.length, rows: given.map(([who, text]) => ({ who, text })) };
  return { n: given.length, stats: numbers(given.map(([, v]) => v)), rows: f.t === 'scale' ? Array.from({ length: f.to }, (_, k) => ({ label: k + 1, who: given.filter(([, v]) => v === k + 1).map(([who]) => who) })) : given.map(([who, value]) => ({ who, value })) };
}
/** Planning poker: how the cards fell. near: number of the card closest to the middle, a suggestion. */
export function estimate(poll, answers) {
  const cards = [...answers.values()].filter(x => x !== UNSURE), values = poll.options.map(number), counted = values.every(v => v !== null), stats = counted ? numbers(cards.map(i => values[i])) : null;
  const order = cards.toSorted((a, b) => a - b), near = !order.length ? null : counted ? values.reduce((best, v, i) => Math.abs(v - stats.mean) < Math.abs(values[best] - stats.mean) - 1e-9 ? i : best, 0) : order[order.length >> 1];
  return { n: answers.size, unsure: answers.size - cards.length, low: order[0] ?? null, high: order.at(-1) ?? null, stats, near, agreed: cards.length > 1 && order[0] === order.at(-1) && cards.length === answers.size };
}
/** Decision poker: the options, the one with the most support first; one with a veto comes after all without. */
export function ranking(poll, answers) {
  const all = [...answers];
  return poll.options.map((label, i) => { const who = Array.from({ length: LEVELS }, (_, l) => all.filter(([, a]) => a[i] === l).map(([p]) => p)); return { i, label, who, veto: who[0].length, sum: all.reduce((n, [, a]) => n + a[i], 0) }; })
    .sort((a, b) => a.veto - b.veto || b.sum - a.sum || a.who[1].length - b.who[1].length || a.i - b.i);
}

/** host: { me(), now(), later(fn, ms), msg(id): message or null, ops(id): { votes, opens, rules }, mine(): ids I voted in, people(conv): everyone who can vote, post(conv, poll), vote | open | rule(msg, content), seal(text), unseal(text), changed(id), done(msg, pick) } */
export class Polls {
  #busy = new Set(); #timers = new Set();
  constructor(host) { this.host = host; }
  /** Everything about a poll for showing it; null if it is not one or is not awake */
  view(msg) {
    if (!msg?.poll || msg.deleted) return null;
    const { host } = this, me = host.me(), x = standing(msg, host.ops(msg.id), host.now()), now = x.rounds.at(-1), people = host.people(msg.conv);
    return { id: msg.id, conv: msg.conv, poll: msg.poll, ...x, now, people, host: msg.from === me, me, own: this.#own(msg, x.round)?.a ?? null, left: people.filter(p => !now.voted.includes(p)), open: !x.over && !(msg.poll.hidden && now.shown) };
  }
  /** What I answered myself, also from another of my devices */
  #own(msg, r) {
    const mine = this.host.ops(msg.id).votes.filter(o => o.from === this.host.me()).map(o => ({ o, x: parseVote(o.content) })).filter(({ x }) => x?.r === r).sort((a, b) => byTime(a.o, b.o)).at(-1); if (!mine) return null;
    if (!msg.poll.hidden) return { a: cleanAnswer(msg.poll, mine.x.a), o: mine.o };
    try { const [s, a] = JSON.parse(this.host.unseal(mine.x.m)); return { s, a: cleanAnswer(msg.poll, a), o: mine.o }; } catch { return null; }
  }
  start(conv, x, thread) { const poll = cleanPoll(x); if (!poll) throw new Error('Something is still missing'); if (poll.until && poll.until <= this.host.now()) throw new Error('That time has already passed'); return this.host.post(conv, poll, thread); }
  async #need(id, host) { const v = this.view(await this.host.msg(id)); if (!v || (host && !v.host)) throw new Error(v ? 'Only whoever asked can do that' : 'Message not available'); return v; }
  /** answer null takes back an open answer */
  async vote(id, answer) {
    const v = await this.#need(id), msg = await this.host.msg(id); if (!v.open) throw new Error('Voting is over');
    const a = answer === null ? null : cleanAnswer(v.poll, answer); if (a === null && (answer !== null || v.poll.hidden)) throw new Error('Something is still missing');
    if (a !== null && missing(v.poll, a) >= 0) throw new Error('Something is still missing');
    if (JSON.stringify(a).length > MAX_ANSWER) throw new Error('The message is too long');
    const s = v.poll.hidden && bytesToHex(randomBytes(16));
    await this.host.vote(msg, JSON.stringify(v.poll.hidden ? { r: v.round, h: checksum(id, v.me, v.round, s, a), m: this.host.seal(JSON.stringify([s, a])) } : { r: v.round, a }));
  }
  async #rule(v, x) { await this.host.rule(await this.host.msg(v.id), JSON.stringify({ r: v.round, ...x })); }
  /** Show the hidden answers, with a list of the ones that count */
  async reveal(id) { const v = await this.#need(id, true); if (!v.poll.hidden || v.now.shown) return; if (!v.now.voted.length) throw new Error('Nobody has voted yet'); await this.#rule(v, { do: 'reveal', c: [...v.now.own.values()].map(x => x.id.slice(0, 16)) }); }
  async again(id) { const v = await this.#need(id, true); if (v.over || !v.now.shown || v.poll.kind === 'form') return; if (v.round >= MAX_ROUNDS) throw new Error('Start a new one instead'); await this.#rule(v, { r: v.round + 1, do: 'again' }); }
  /** It is settled; pick: number of the option agreed on */
  async end(id, pick) {
    const v = await this.#need(id, true); if (v.over) return;
    if (v.poll.hidden && !v.now.shown) return this.reveal(id);
    await this.#rule(v, { do: 'end', ...(whole(pick, 0, (v.poll.options?.length ?? 0) - 1) && { pick }) }); await this.host.done(await this.host.msg(id), pick);
  }
  /** Something about a poll arrived, or its time is up: open my answer, and reveal once everyone has played a card */
  async tend(id) {
    if (this.#busy.has(id)) return; this.#busy.add(id);
    try {
      const msg = await this.host.msg(id), v = this.view(msg); if (!v || !v.poll.hidden) return;
      const me = v.me, opened = new Set(this.host.ops(id).opens.filter(o => o.from === me).map(o => parseVote(o.content)?.r));
      for (const x of v.rounds) if (x.shown && x.own.has(me) && !x.answers.has(me) && !opened.has(x.r)) {
        const vote = this.host.ops(id).votes.find(o => o.id === x.own.get(me).id); let s, a; try { [s, a] = JSON.parse(this.host.unseal(parseVote(vote.content).m)); } catch { continue; }
        await this.host.open(msg, JSON.stringify({ r: x.r, a, s }));
      }
      if (v.host && !v.now.shown && !v.over && v.poll.kind !== 'form' && v.people.length > 1 && !v.left.length) await this.reveal(id);
      if (!v.now.shown && v.poll.until) this.#wake(id, v.poll.until);
    } finally { this.#busy.delete(id); }
  }
  #wake(id, at) {
    if (this.#timers.has(id)) return; this.#timers.add(id);
    this.host.later(() => { this.#timers.delete(id); this.host.changed(id); this.tend(id).catch(e => console.warn('Poll', e.message)); }, Math.min(Math.max(at - this.host.now(), 0) + 1, DAY) * 1000);
  }
  /** After starting: open what became due while the app was closed */
  async begin() { for (const id of this.host.mine()) await this.tend(id).catch(e => console.warn('Poll', e.message)); }
}
