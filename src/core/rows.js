// Rows that sync between the user's own devices (contacts, groups, invites, own profile).
// Every field carries its own timestamp (at), the newer one wins. That way simultaneous changes to different fields are not lost.
// v counts the version of the whole row. Fields with “_” stay on this device.
const MAX_KEYS = 4;
export const blank = id => ({ id, v: 0, at: {} });

const canon = x => Array.isArray(x) ? x.map(canon) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canon(x[k])])) : x;
const json = x => JSON.stringify(canon(x)) ?? '';
export const shared = row => Object.fromEntries(Object.entries(row).filter(([k]) => k[0] !== '_'));
const content = ({ v, ...row }) => json(shared(row));
export const same = (a, b) => content(a) === content(b);

// Two fields are sets and have no timestamp:
// keys: secrets {id, k, ts, seen, relays}, newest first. seen = the other side has already used it.
// dead: ids of forgotten secrets. They never come back, not even through an old device, whatever the clocks say.
const joinKeys = (keys, dead = []) => {
  const all = new Map();
  for (const k of keys) {
    const old = all.get(k.id);
    if (!dead.includes(k.id)) all.set(k.id, old ? { ...old, ...k, ts: Math.max(old.ts, k.ts), ...((old.seen || k.seen) && { seen: true }), ...((old.relays ?? k.relays) && { relays: old.relays ?? k.relays }) } : k);
  }
  const list = [...all.values()].sort((a, b) => b.ts - a.ts || (a.id < b.id ? -1 : 1)), newest = seen => list.filter(k => !!k.seen === seen).slice(0, MAX_KEYS);
  // Limited separately, so that unproven ones never push out the proven ones and vice versa
  const kept = [...newest(true), ...newest(false)];
  return list.filter(k => kept.includes(k));
};
const joinDead = (...lists) => [...new Set(lists.flatMap(l => l ?? []))].sort();
const settle = row => { if (row.keys) row.keys = joinKeys(row.keys, row.dead); return row; };

/** Without ts: an action by the user, always wins. With ts: from a message, wins only against older values. times: the same for single fields. Returns the same row if nothing changes. */
export function patch(old, fields, now, { ts, times, key, dead } = {}) {
  const row = { ...old, at: { ...old.at } };
  for (const [f, value] of Object.entries(fields)) {
    if (value === undefined || (json(value) === json(old[f]) && f in old.at)) continue;
    const at = times?.[f] ?? ts ?? Math.max(now, (old.at[f] ?? 0) + 1);
    const before = old.at[f] ?? 0;
    if (at > before || (at === before && json(value) > json(old[f]))) { // tie as in merge
      row[f] = value; row.at[f] = at; }
  }
  if (dead?.length) row.dead = joinDead(row.dead, dead);
  if (key) row.keys = [...(row.keys ?? []), key];
  settle(row);
  if (same(old, row)) return old;
  row.v = Math.max(now, old.v + 1);
  return row;
}

/** Order does not matter, repetition does not matter. All devices arrive at the same content. */
export function merge(a, b) {
  const row = { ...a, at: { ...a.at } };
  for (const f of Object.keys(b.at)) {
    const x = a.at[f] ?? 0, y = b.at[f];
    if (y > x || (y === x && json(b[f]) > json(a[f]))) { row[f] = b[f]; row.at[f] = y; }
  }
  if (a.dead || b.dead) row.dead = joinDead(a.dead, b.dead);
  if (a.keys || b.keys) row.keys = [...(a.keys ?? []), ...(b.keys ?? [])];
  settle(row);
  const likeA = same(row, a), likeB = same(row, b);
  // Unless it already is the newest version of one side, it must be able to supersede the one on the relays.
  row.v = likeA && likeB ? Math.max(a.v, b.v) : likeA && a.v > b.v ? a.v : likeB && b.v > a.v ? b.v : Math.max(a.v, b.v) + 1;
  return row;
}

// --- Messages in the database (only on this device): keys for finding them again without reading them all ---
/** Conversation and secrets. Removed ones are kept separately, and so is what was taken over from another messenger (past.js). */
export const wayOf = ({ conv, via, gone, took }) => [conv, ...(took ? [`~${took}`] : via ?? []), ...(gone ? ['-'] : [])].join(' ');
/** 'wach': belongs entirely in memory after the start, even if it is old; 'bild': not yet in the gallery, received or from another of my devices */
export const marksOf = (m, awake) => m.took ? marksOfTaken(m) : [...(awake ? ['wach'] : []), ...(m.type === 'image' && !(m.mine && m.status) && !m.saved && !m.deleted && !m.gone ? ['bild'] : [])];
/** Taken over: what the overviews look for, per conversation. A picture or file counts as soon as it is in the gallery. */
const marksOfTaken = ({ conv, gone, type, saved, links }) => gone ? [] : [...(type !== 'text' && saved ? [`${type} ~${conv}`] : []), ...(links?.length ? [`link ~${conv}`] : [])];
