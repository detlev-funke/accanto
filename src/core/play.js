// Partien aus Nachrichten: Jeder Zug nennt seinen Vorgänger. So ergibt sich auf allen Geräten dieselbe Partie, egal in welcher Reihenfolge Züge eintreffen.
export const RESIGN = 'aufgeben';
const LIMIT = 2000;

/**
 * players: [beginnt, hat eingeladen]; moves: [{ id, from, prev, move, ts }].
 * Hat jemand zweimal auf dieselbe Stellung gezogen (zwei Geräte, Schummeln), gilt der Zug, auf den die Gegenseite geantwortet hat, sonst der frühere.
 */
export function replay(engine, id, players, moves) {
  const next = new Map();
  for (const m of moves) if (players.includes(m.from)) next.set(m.prev, [...(next.get(m.prev) ?? []), m]);
  const answered = m => next.get(m.id)?.some(r => r.from !== m.from) ? 0 : 1, played = [];
  let state = engine.start(), last = id;
  while (!state.over && played.length < LIMIT) {
    let best = null;
    for (const m of (next.get(last) ?? []).sort((a, b) => answered(a) - answered(b) || a.ts - b.ts || (a.id < b.id ? -1 : 1))) {
      const player = players.indexOf(m.from), after = m.move === RESIGN ? { ...state, over: { winner: 1 - player, reason: 'aufgegeben' } } : engine.play(state, player, m.move);
      if (after) { best = { m, player, after }; break; }
    }
    if (!best) break;
    state = best.after; last = best.m.id;
    played.push({ id: last, player: best.player, move: best.m.move, ts: best.m.ts });
  }
  return { state, last, moves: played };
}
