// Zeilen, die sich zwischen den eigenen Geräten abgleichen (Kontakte, Gruppen, Einladungen, eigenes Profil).
// Jedes Feld trägt seinen eigenen Zeitstempel (at), das jüngere gewinnt. So gehen gleichzeitige Änderungen an verschiedenen Feldern nicht verloren.
// v zählt die Fassung der ganzen Zeile. Felder mit „_“ bleiben auf diesem Gerät.
const MAX_KEYS = 4;
export const blank = id => ({ id, v: 0, at: {} });

const canon = x => Array.isArray(x) ? x.map(canon) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, canon(x[k])])) : x;
const json = x => JSON.stringify(canon(x)) ?? '';
export const shared = row => Object.fromEntries(Object.entries(row).filter(([k]) => k[0] !== '_'));
const content = ({ v, ...row }) => json(shared(row));
export const same = (a, b) => content(a) === content(b);

// Zwei Felder sind Mengen und haben keinen Zeitstempel:
// keys: Geheimnisse {id, k, ts, seen, relays}, neueste zuerst. seen = Die Gegenseite hat es schon benutzt.
// dead: ids vergessener Geheimnisse. Sie kommen auch durch ein altes Gerät nie zurück, egal wie die Uhren gehen.
const joinKeys = (keys, dead = []) => {
  const all = new Map();
  for (const k of keys) {
    const old = all.get(k.id);
    if (!dead.includes(k.id)) all.set(k.id, old ? { ...old, ...k, ts: Math.max(old.ts, k.ts), ...((old.seen || k.seen) && { seen: true }), ...((old.relays ?? k.relays) && { relays: old.relays ?? k.relays }) } : k);
  }
  const list = [...all.values()].sort((a, b) => b.ts - a.ts || (a.id < b.id ? -1 : 1)), newest = seen => list.filter(k => !!k.seen === seen).slice(0, MAX_KEYS);
  // Getrennt begrenzt, damit unbewährte nie die bewährten verdrängen und umgekehrt
  const kept = [...newest(true), ...newest(false)];
  return list.filter(k => kept.includes(k));
};
const joinDead = (...lists) => [...new Set(lists.flatMap(l => l ?? []))].sort();
const settle = row => { if (row.keys) row.keys = joinKeys(row.keys, row.dead); return row; };

/** Ohne ts: Handlung des Nutzers, gewinnt immer. Mit ts: aus einer Nachricht, gewinnt nur gegen Älteres. Liefert dieselbe Zeile, wenn sich nichts ändert. */
export function patch(old, fields, now, { ts, key, dead } = {}) {
  const row = { ...old, at: { ...old.at } };
  for (const [f, value] of Object.entries(fields)) {
    if (value === undefined || (json(value) === json(old[f]) && f in old.at)) continue;
    const at = ts ?? Math.max(now, (old.at[f] ?? 0) + 1);
    const before = old.at[f] ?? 0;
    if (at > before || (at === before && json(value) > json(old[f]))) { // Gleichstand wie in merge
      row[f] = value; row.at[f] = at; }
  }
  if (dead?.length) row.dead = joinDead(row.dead, dead);
  if (key) row.keys = [...(row.keys ?? []), key];
  settle(row);
  if (same(old, row)) return old;
  row.v = Math.max(now, old.v + 1);
  return row;
}

/** Reihenfolge egal, Wiederholung egal. Alle Geräte kommen auf denselben Inhalt. */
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
  // Ist es nicht schon die jüngste Fassung einer Seite, muss es die auf den Relays ablösen können.
  row.v = likeA && likeB ? Math.max(a.v, b.v) : likeA && a.v > b.v ? a.v : likeB && b.v > a.v ? b.v : Math.max(a.v, b.v) + 1;
  return row;
}

// --- Nachrichten in der Datenbank (nur auf diesem Gerät): Schlüssel, unter denen sie sich wiederfinden, ohne alle zu lesen ---
/** Gespräch und Geheimnisse. Entfernte liegen für sich. */
export const wayOf = ({ conv, via, gone }) => [conv, ...(via ?? []), ...(gone ? ['-'] : [])].join(' ');
/** 'wach': gehört nach dem Start ganz in den Arbeitsspeicher, auch wenn sie alt ist; 'bild': noch nicht in der Galerie, empfangen oder von einem meiner anderen Geräte */
export const marksOf = (m, awake) => [...(awake ? ['wach'] : []), ...(m.type === 'image' && !(m.mine && m.status) && !m.saved && !m.deleted && !m.gone ? ['bild'] : [])];
