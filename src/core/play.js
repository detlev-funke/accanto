// Games made of messages: every move names its predecessor. This gives the same game on all devices, whatever order the moves arrive in.
export const RESIGN = 'aufgeben';
const LIMIT = 2000, TRIES = 8; // TRIES: more moves on the same position are rubbish and should cost nothing

/**
 * players: [starts, sent the invite]; moves: [{ id, from, prev, move, ts }].
 * Resigning always counts and cannot be taken back. If someone moved twice on the same position (two devices, cheating), the move the other side replied to counts, otherwise the earlier one.
 * told: what the side to move has already reported about the last move without moving yet (engine.tell), otherwise null.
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
      const player = players.indexOf(m.from), after = m.move === RESIGN ? { ...state, over: { winner: 1 - player, reason: 'resigned' } } : engine.play(state, player, m.move);
      if (after) { best = { m, player, after }; break; }
    }
    if (!best) break;
    state = best.after; last = best.m.id;
    played.push({ id: last, player: best.player, move: best.m.move, ts: best.m.ts });
  }
  let told = null;
  if (engine.tell && !state.over) for (const m of (next.get(last) ?? []).filter(m => players[state.turn] === m.from).sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1)).slice(0, TRIES)) told ??= engine.tell(state, m.move);
  return { state, last, moves: played, told };
}

/** Every position of a game played in turns, from the start to now. Resigning does not change the board and is no position of its own. */
export function positions(engine, moves) {
  const all = [engine.start()];
  for (const { player, move } of moves) if (move !== RESIGN) all.push(engine.play(all.at(-1), player, move));
  return all;
}

/** For real-time games and those without turns (engine.live, engine.free): the moves are reports from both sides. Each counts on its own, even if they cross on the way. */
export function gather(engine, id, players, moves) {
  const played = []; let state = engine.start();
  for (const m of moves.filter(m => players.includes(m.from)).sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1))) {
    const player = players.indexOf(m.from), after = engine.play(state, player, m.move, m.id);
    if (after) { state = after; played.push({ id: m.id, player, move: m.move, ts: m.ts }); }
  }
  return { state, last: played.at(-1)?.id ?? id, moves: played };
}
