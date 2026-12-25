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

/** Geheimnisse sammeln sich an, neueste zuerst; was vor dem Vergessen (cut) galt, kommt nie zurück. */
const joinKeys = (keys, cut = 0) => {
  const all = new Map();
  for (const k of keys) if (k.ts > cut && !(all.get(k.k)?.ts >= k.ts)) all.set(k.k, k);
  return [...all.values()].sort((a, b) => b.ts - a.ts || (a.k < b.k ? -1 : 1)).slice(0, MAX_KEYS);
};
const settle = row => { if (row.keys) row.keys = joinKeys(row.keys, row.cut); return row; };

/** Ohne ts: Handlung des Nutzers, gewinnt immer. Mit ts: aus einer Nachricht, gewinnt nur gegen Älteres. Liefert dieselbe Zeile, wenn sich nichts ändert. */
export function patch(old, fields, now, { ts, key } = {}) {
  const row = { ...old, at: { ...old.at } };
  for (const [f, value] of Object.entries(fields)) {
    if (value === undefined || (json(value) === json(old[f]) && f in old.at)) continue;
    const at = ts ?? Math.max(now, (old.at[f] ?? 0) + 1);
    if (at > (old.at[f] ?? 0)) { row[f] = value; row.at[f] = at; }
  }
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
  if (a.keys || b.keys) row.keys = [...(a.keys ?? []), ...(b.keys ?? [])];
  settle(row);
  const likeA = same(row, a), likeB = same(row, b);
  // Ist es nicht schon die jüngste Fassung einer Seite, muss es die auf den Relays ablösen können.
  row.v = likeA && likeB ? Math.max(a.v, b.v) : likeA && a.v > b.v ? a.v : likeB && b.v > a.v ? b.v : Math.max(a.v, b.v) + 1;
  return row;
}
