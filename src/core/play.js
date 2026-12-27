// Partien aus Nachrichten: Jeder Zug nennt seinen Vorgänger. So ergibt sich auf allen Geräten dieselbe Partie, egal in welcher Reihenfolge Züge eintreffen.
export const RESIGN = 'aufgeben';
const LIMIT = 2000, TRIES = 8; // TRIES: mehr Züge auf dieselbe Stellung sind Müll und sollen nichts kosten

/**
 * players: [beginnt, hat eingeladen]; moves: [{ id, from, prev, move, ts }].
 * Aufgeben gilt immer und lässt sich nicht zurücknehmen. Hat jemand zweimal auf dieselbe Stellung gezogen (zwei Geräte, Schummeln), gilt der Zug, auf den die Gegenseite geantwortet hat, sonst der frühere.
 */
export function replay(engine, id, players, moves) {
  const next = new Map();
  for (const m of moves) if (players.includes(m.from)) next.set(m.prev, [...(next.get(m.prev) ?? []), m]);
  const rank = m => m.move === RESIGN ? 0 : next.get(m.id)?.some(r => r.from !== m.from) ? 1 : 2, played = [];
  let state = engine.start(), last = id;
  while (!state.over && played.length < LIMIT) {
    let best = null;
    const list = (next.get(last) ?? []).filter(m => m.move === RESIGN || players[state.turn] === m.from);
    for (const m of list.sort((a, b) => rank(a) - rank(b) || a.ts - b.ts || (a.id < b.id ? -1 : 1)).slice(0, TRIES)) {
      const player = players.indexOf(m.from), after = m.move === RESIGN ? { ...state, over: { winner: 1 - player, reason: 'aufgegeben' } } : engine.play(state, player, m.move);
      if (after) { best = { m, player, after }; break; }
    }
    if (!best) break;
    state = best.after; last = best.m.id;
    played.push({ id: last, player: best.player, move: best.m.move, ts: best.m.ts });
  }
  return { state, last, moves: played };
}

/** Für Echtzeitspiele (engine.live): Die Züge sind Meldungen beider Seiten. Jede zählt für sich, auch wenn sie sich unterwegs kreuzen. */
export function gather(engine, id, players, moves) {
  const played = []; let state = engine.start();
  for (const m of moves.filter(m => players.includes(m.from)).sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1))) {
    const player = players.indexOf(m.from), after = engine.play(state, player, m.move);
    if (after) { state = after; played.push({ id: m.id, player, move: m.move, ts: m.ts }); }
  }
  return { state, last: played.at(-1)?.id ?? id, moves: played };
}
