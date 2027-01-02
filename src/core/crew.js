// Who is in a group, step by step. Every change (add, remove, admins, how much history newcomers get) is a signed step built on the one before it, and comes with a new group key.
// A step travels in the channel of the step before. The new key is in it once per remaining member, sealed for that person: whoever was removed sees that something changed, but can no longer open anything.
// Two admins can change something at the same moment. Then there are two branches, and every device picks the same one, in whatever order they arrive (path). Whoever lost out repeats their change on top.
// Admins are ordered by when they became one. Nobody can touch those before them; a branch with a step by someone further ahead wins. So someone who was removed cannot undo it by building on an old step.
import { bytesToHex, hexToBytes, isHex64, randomBytes } from './bytes.js';
import { cleanTeam, teamDiff, teamWith } from './team.js';
import { decrypt44, deriveKey, encrypt44, isPoint } from './nostr.js';

export const MAX_MEMBERS = 100, PASTS = [0, 1, 7, 30, 3650]; // days of history for newcomers
const KEEP = 12, WAITING = 12, NEVER = 1e12; // steps remembered per group; steps whose predecessor is missing
const listKey = key => deriveKey(hexToBytes(key), 'accanto/mitglieder');
export const has = (step, who) => step.members.some(m => m.pubkey === who);

/** The state in a row of the groups table as a step. Before the first change the group itself is the step everything builds on. */
export const stepOf = g => ({ id: g.id, v: 0, prev: '', by: g.creator, ts: g.created ?? 0, ...g.step, key: g.key, members: g.members, admins: g.admins ?? [g.creator], past: g.past ?? 0, ...(g.team && { team: g.team }), ...(g.out && { out: true }) });
/** May this step follow that one? out: I am no longer in it and cannot read who still is. */
export function follows(prev, next) {
  const rank = prev.admins.indexOf(next.by), { admins, members } = next;
  if (rank < 0 || prev.out || next.prev !== prev.id || next.v !== prev.v + 1) return false;
  return !!next.out || (members.length > 0 && members.length <= MAX_MEMBERS && new Set(members.map(m => m.pubkey)).size === members.length && new Set(admins).size === admins.length
    && admins.every(a => has(next, a)) && prev.admins.slice(0, rank).every((a, i) => admins[i] === a));
}
/** From the oldest known step to the one that counts */
export function path(steps) {
  const best = node => {
    let top = null;
    for (const next of steps) if (next.prev === node.id && follows(node, next)) {
      const way = [next, ...best(next)], rank = Math.min(...way.map(s => { const i = node.admins.indexOf(s.by); return i < 0 ? NEVER : i; }));
      if (!top || rank < top.rank || (rank === top.rank && (way.length > top.way.length || (way.length === top.way.length && next.id < top.way[0].id)))) top = { way, rank };
    }
    return top?.way ?? [];
  };
  const first = steps.find(s => !steps.some(p => p.id === s.prev));
  return first ? [first, ...best(first)] : [];
}
/** Until when someone could speak: NEVER while they are in, 0 if they never were */
export function until(way, who) {
  const i = way.findLastIndex(s => !s.out && has(s, who));
  return i < 0 ? 0 : way[i + 1]?.ts ?? NEVER;
}
/** What a step changed: { add: members, remove: accounts, raise, lower: accounts, past, left: [[account, id of the goodbye]] } */
export function difference(prev, next) {
  const team = teamDiff(prev.team, next.team), add = next.members.filter(m => !has(prev, m.pubkey)), remove = prev.members.map(m => m.pubkey).filter(p => !has(next, p));
  return { add, remove, raise: next.admins.filter(a => !prev.admins.includes(a)), lower: prev.admins.filter(a => !next.admins.includes(a) && has(next, a)), ...(next.past !== prev.past && { past: next.past }), ...(team && { team }), left: next.left ?? [] };
}
/** The state after a change by me; what I may not or need not do is left out. null if nothing remains. */
export function changed(step, me, { add = [], remove = [], raise = [], lower = [], past, team, left = [] }) {
  const rank = step.admins.indexOf(me);
  if (rank < 0) return null;
  const mine = p => !step.admins.includes(p) || step.admins.indexOf(p) >= rank, out = remove.filter(p => has(step, p) && mine(p));
  const members = [...step.members.filter(m => !out.includes(m.pubkey)), ...add.filter(m => !has(step, m.pubkey))], inside = p => members.some(m => m.pubkey === p);
  const admins = [...step.admins.filter(a => inside(a) && !(lower.includes(a) && mine(a))), ...raise.filter(a => inside(a) && !step.admins.includes(a))];
  const next = { members, admins, past: PASTS.includes(past) ? past : step.past, ...((team || step.team) && { team: team ? teamWith(step.team, team) : step.team }), left: left.filter(([p]) => out.includes(p)) }, d = difference(step, next);
  return d.add.length || d.remove.length || d.raise.length || d.lower.length || 'past' in d || d.team ? next : null;
}
/** Content of a step; box(account, text) seals for one person. The order says nothing about who is who. */
export function sealStep(prev, next, key, box) {
  const boxes = next.members.map(m => [bytesToHex(randomBytes(4)), m.pubkey]).sort().map(([, p]) => box(p, key));
  const { members, admins, past, team, left } = next;
  return JSON.stringify({ v: prev.v + 1, prev: prev.id, boxes, body: encrypt44(JSON.stringify({ members, admins, past, ...(team && { team }), ...(left?.length && { left }) }), listKey(key)) });
}
/** Step from a signed event; null if it is garbage. unbox(text) opens something sealed for me or throws. clean(members) checks the list. */
export function openStep({ id, pubkey: by, content, created_at: ts }, unbox, clean) {
  let x; try { x = JSON.parse(content); } catch { return null; }
  if (!x || !Number.isInteger(x.v) || x.v < 1 || !isHex64(x.prev) || !Array.isArray(x.boxes) || x.boxes.length > MAX_MEMBERS || typeof x.body !== 'string') return null;
  const step = { id, v: x.v, prev: x.prev, by, ts }; let key;
  for (const b of x.boxes) try { key = unbox(b); break; } catch { /* for someone else */ }
  if (key === undefined) return { ...step, out: true, key: '', members: [], admins: [], past: 0 };
  try {
    const { members, admins, past, left, team: about } = JSON.parse(decrypt44(x.body, listKey(key))), team = cleanTeam(about), list = clean(members);
    if (!isHex64(key) || !list || !Array.isArray(admins) || !admins.every(isHex64)) return null;
    return { ...step, key, members: list, admins, past: PASTS.includes(past) ? past : 0, ...(team && { team }), ...(Array.isArray(left) && { left: left.filter(l => Array.isArray(l) && l.length === 2 && l.every(isHex64)).slice(0, MAX_MEMBERS) }) };
  } catch { return null; }
}
export const cleanMembers = (list, name, relays) => {
  if (!Array.isArray(list) || !list.length || list.length > MAX_MEMBERS || !list.every(m => isHex64(m?.pubkey) && isPoint(m.pubkey)) || new Set(list.map(m => m.pubkey)).size !== list.length) return null;
  return list.map(m => { const r = relays(m.relays); return { pubkey: m.pubkey, name: name(m.name), ...(r.length && { relays: r }) }; });
};

/** Keeps the steps of all groups of one account. */
export class Crew {
  #redoing = new Set(); #leaving = new Set();
  dice = Math.random; // fixed in tests
  /**
   * host: { me(), now(), later(fn, ms), row(id): group or null, ids(), write(id, fields): for all my devices, keep(id, fields): only here, box(account, text), unbox(account, text), members(list): checked list,
   * send(id, { content, created_at }, { key, peers }) → event, handled by take before it goes out, invite(account, content), notes(id, way, lost): lines for the history, again(id, since): send my own once more under the new key,
   * greet(id, news), settled(id): after a look at it, handOver(account, id, days) }
   */
  constructor(host) { this.host = host; }
  steps(row) { return row._steps?.length ? row._steps : [stepOf(row)]; }
  path(id) { const row = this.host.row(id); return row ? path(this.steps(row)) : []; }
  /** Admins in order, the ones further ahead cannot be touched by those behind them */
  admins(id) { const row = this.host.row(id); return row ? stepOf(row).admins : []; }
  /** Can I remove this person or take away their rights? */
  over(id, who) { const all = this.admins(id), me = all.indexOf(this.host.me()), them = all.indexOf(who); return me >= 0 && who !== this.host.me() && (them < 0 || them > me); }
  /** Keys still being listened to: someone may not know about the change yet */
  keys(row) { return [...new Set([row.key, ...(row._steps ?? []).map(s => s.key)])].filter(Boolean); }
  /** Everyone who was in when something was written under this step; undefined if that was too many steps ago */
  crowd(id, step) { const row = this.host.row(id); return row && this.steps(row).find(s => s.id === step)?.members.map(m => m.pubkey); }
  /** Something written under an earlier step goes out late: → { key, peers } of that time if someone has joined since, who must not get it; null if the current key will do; undefined if it is too long ago */
  era(id, step) {
    const row = this.host.row(id), then = row && this.steps(row).find(s => s.id === step), now = row && stepOf(row); if (!then?.key) return undefined;
    return now.members.every(m => has(then, m.pubkey)) ? null : { key: then.key, peers: now.members.map(m => m.pubkey).filter(p => p !== this.host.me() && has(then, p)) };
  }
  speaks(id, who, at) { return at <= until(this.path(id), who); }

  /** Something here changed: the row came from another of my devices, or a new step was added. Brings row and steps together. */
  async look(id) {
    const row = this.host.row(id); if (!row) return;
    const own = stepOf(row); let steps = this.steps(row);
    if (!steps.some(s => s.id === own.id)) {
      const way = path(steps), top = way.at(-1);
      if (steps.some(s => s.id === own.prev && follows(s, own))) steps = [...steps, own]; else if (own.v > top.v || top.out) steps = [own];
      if (steps !== row._steps) await this.host.keep(id, { _steps: steps });
    }
    await this.#settle(id); await this.host.settled(id);
  }
  async #settle(id) {
    const row = this.host.row(id), before = stepOf(row); let steps = this.steps(row), way = path(steps); const top = way.at(-1);
    if (way.length > KEEP) { const cut = new Set(steps.map(s => s.id)); way = way.slice(-KEEP); cut.delete(way[0].id); steps = steps.filter(s => { for (let x = s; x; x = steps.find(p => p.id === x.prev)) if (x.id === way[0].id) return true; return false; }); await this.host.keep(id, { _steps: steps }); }
    if (top.id === before.id) return;
    const shared = way.findIndex(s => s.id === before.id), lost = steps.filter(s => !way.includes(s)), from = shared >= 0 ? way[shared + 1] : way.find(s => !this.#behind(steps, before, s)) ?? top;
    await this.host.write(id, top.out ? { out: top.ts || 1, step: this.#mark(top) } : { key: top.key, members: top.members, admins: top.admins, past: top.past, ...(top.team && { team: top.team }), out: 0, step: this.#mark(top) });
    await this.host.notes(id, way, lost);
    if (!top.out) { await this.host.again(id, from.ts); if (top.members.some(m => !has(before, m.pubkey))) this.host.greet(id); }
    this.#redo(id);
  }
  #mark({ id, v, prev, by, ts }) { return { id, v, prev, by, ts }; }
  #behind(steps, from, wanted) { for (let x = from; x; x = steps.find(s => s.id === x.prev)) if (x.id === wanted.id) return true; return false; }
  /** My change lost out against one made at the same time: once more on top, as far as it still makes sense */
  #redo(id) {
    if (this.#redoing.has(id)) return;
    const lost = () => { const row = this.host.row(id); if (!row) return []; const steps = this.steps(row), way = path(steps); return steps.filter(s => s.by === this.host.me() && !s.redone && !way.includes(s) && steps.some(p => p.id === s.prev)); };
    if (!lost().length) return;
    this.#redoing.add(id);
    this.host.later(async () => {
      try {
        for (const s of lost()) {
          const steps = this.steps(this.host.row(id)), d = difference(steps.find(p => p.id === s.prev), s);
          await this.host.keep(id, { _steps: steps.map(x => x.id === s.id ? { ...x, redone: true } : x) });
          if (!s.out) await this.change(id, d).catch(e => console.warn('Group', e.message));
        }
      } finally { this.#redoing.delete(id); }
    }, 300 + this.dice() * 1500);
  }

  /** A signed step from the group's channel. Without its predecessor it waits. */
  async take(event, id) {
    const row = this.host.row(id); if (!row) return;
    const steps = this.steps(row);
    if (steps.some(s => s.id === event.id)) return;
    const step = openStep(event, text => this.host.unbox(event.pubkey, text), this.host.members), prev = step && steps.find(s => s.id === step.prev);
    if (!step || (!step.out && !has(step, this.host.me()))) return;
    if (!prev) { if (step.v > steps[0].v && !row._wait?.some(e => e.id === event.id)) await this.host.keep(id, { _wait: [...row._wait ?? [], event].slice(-WAITING) }); return; }
    if (!follows(prev, step)) return;
    await this.host.keep(id, { _steps: [...steps, step], _wait: row._wait?.filter(e => e.id !== event.id) }); await this.#settle(id);
    for (const e of [...this.host.row(id)?._wait ?? []]) if (JSON.parse(e.content).prev === step.id) await this.take(e, id);
  }
  /** Invited by an admin into a group that is already running. x: content of the invitation, checked. → row fields or null */
  arrive(x, from) {
    const old = this.host.row(x.id), way = old ? path(this.steps(old)) : [], top = way.at(-1);
    if (!x.admins.includes(from) || !x.members.some(m => m.pubkey === from) || !x.members.some(m => m.pubkey === this.host.me()) || !x.admins.every(a => x.members.some(m => m.pubkey === a))) return null;
    if (top && !top.out && !(top.admins.includes(from) && x.step.v > top.v)) return null;
    return { key: x.key, members: x.members, admins: x.admins, past: x.past, ...(x.team && { team: x.team }), step: x.step, out: 0, from };
  }

  /** Change something as an admin; op as in difference. → the new state */
  async change(id, op, { quiet } = {}) {
    const row = this.host.row(id), me = this.host.me(), prev = row && path(this.steps(row)).at(-1);
    if (!prev || prev.out) throw new Error('You’re no longer in this group');
    if (!prev.admins.includes(me)) throw new Error('Only admins can do that');
    const next = changed(prev, me, op); if (!next) return null;
    if (next.members.length > MAX_MEMBERS) throw new Error(`${MAX_MEMBERS} members at most`);
    const key = bytesToHex(randomBytes(32)), peers = prev.members.map(m => m.pubkey).filter(p => p !== me), fresh = next.members.filter(m => !has(prev, m.pubkey)).map(m => m.pubkey);
    const event = await this.host.send(id, { content: sealStep(prev, next, key, (p, text) => this.host.box(p, text)), created_at: Math.max(this.host.now(), prev.ts + 1) }, { key: prev.key, peers });
    const now = this.host.row(id);
    if (now && now.step?.id === event.id) for (const p of fresh) {
      await this.host.invite(p, JSON.stringify({ nonce: now.nonce, creator: now.creator, key, name: now.name, named: now.at.name, members: next.members, admins: next.admins, past: next.past, ...(next.team && { team: next.team }), step: now.step }));
      if (!quiet) await this.host.handOver(p, id, next.past); // even without earlier messages: what people still owe each other holds for everyone
    }
    return next;
  }
  /** Someone says goodbye. The next admin present takes them off the list, so that they lose the key too. */
  async gone(id, who, goodbye, at) {
    const row = this.host.row(id); if (!row || !has(stepOf(row), who) || (row.step?.ts ?? 0) > at) return;
    await this.host.keep(id, { _left: { ...row._left, [who]: goodbye } }); this.clear(id);
  }
  clear(id) {
    const rank = this.admins(id).indexOf(this.host.me()), left = () => Object.entries(this.host.row(id)?._left ?? {}).filter(([p]) => has(stepOf(this.host.row(id)), p));
    if (rank < 0 || this.#leaving.has(id) || !left().length) return;
    this.#leaving.add(id);
    this.host.later(async () => {
      this.#leaving.delete(id);
      const all = left(); if (!all.length) return;
      await this.change(id, { remove: all.map(([p]) => p), left: all }).catch(e => console.warn('Group', e.message));
      if (this.host.row(id)) await this.host.keep(id, { _left: undefined });
    }, 500 + rank * 20_000 + this.dice() * 2000);
  }
}
