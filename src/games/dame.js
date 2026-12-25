// Deutsche Dame auf 8×8. Zug: 'c3-d4', geschlagen wird der ganze Weg in einem Zug: 'c3xe5xg7'.
// - Steine ziehen und schlagen nur schräg vorwärts, geschlagen wird über den Nachbarn aufs freie Feld dahinter.
// - Die Dame zieht beliebig weit in alle Richtungen, schlägt aus der Ferne und landet auf einem beliebigen freien Feld hinter dem Geschlagenen.
// - Schlagen ist Pflicht und wird fortgesetzt, solange es geht. Unter mehreren Schlägen ist die Wahl frei, auch die kürzere.
// - Geschlagene Steine verlassen das Brett erst nach dem Zug: Sie versperren den Weg und zählen nur einmal.
// - Wer auf der letzten Reihe ankommt, wird Dame; damit endet der Zug.
// - Wer nicht ziehen kann, verliert. Remis: dreimal dieselbe Stellung oder 25 Züge je Seite, in denen nur Damen ziehen und nichts geschlagen wird.
// Felder wie in chess.js (0 = a1). 'w' beginnt (Spieler 0) und zieht nach oben, 'b' nach unten, 'W' und 'B' sind Damen.
import { RAYS, index, square } from './chess.js';

const FIELDS = [...Array(64).keys()];
const owner = p => p === null ? null : p === 'w' || p === 'W' ? 0 : 1;
const isKing = p => p === 'W' || p === 'B';
const ways = p => isKing(p) ? [4, 5, 6, 7] : p === 'w' ? [4, 5] : [6, 7];

/** Mögliche Sprünge von p auf Feld at als [Landefeld, Opfer]. Das Startfeld muss auf board schon leer sein. */
function hops(board, p, at, taken = []) {
  const out = [];
  for (const d of ways(p)) {
    const ray = RAYS[at][d]; let k = 0;
    if (isKing(p)) while (k < ray.length && board[ray[k]] === null) k++;
    const prey = ray[k];
    if (prey === undefined || owner(board[prey]) !== 1 - owner(p) || taken.includes(prey)) continue;
    while (++k < ray.length && board[ray[k]] === null) { out.push([ray[k], prey]); if (!isKing(p)) break; }
  }
  return out;
}
const lift = (board, from) => board.map((p, i) => i === from ? null : p);
const mine = (board, player) => FIELDS.filter(i => owner(board[i]) === player);
const mustJump = (board, player) => mine(board, player).some(i => hops(lift(board, i), board[i], i).length);

function steps(board, from) {
  const p = board[from], out = [];
  for (const d of ways(p)) for (const j of RAYS[from][d]) { if (board[j] !== null) break; out.push(j); if (!isKing(p)) break; }
  return out;
}
function chains(board, from) {
  const p = board[from], empty = lift(board, from), out = [];
  const go = (path, taken) => {
    const next = hops(empty, p, path.at(-1), taken);
    if (next.length) for (const [to, prey] of next) go([...path, to], [...taken, prey]);
    else if (taken.length) out.push(path);
  };
  go([from], []);
  return out;
}

/** Geschlagene Felder auf dem Weg, null wenn er so nicht geht. Rechnet nur diesen einen Weg durch, denn alle Schlagfolgen einer Dame können sehr viele sein. */
function follow(board, path) {
  const p = board[path[0]], empty = lift(board, path[0]), taken = [];
  for (let i = 1; i < path.length; i++) {
    const hop = hops(empty, p, path[i - 1], taken).find(([to]) => to === path[i]);
    if (!hop) return null;
    taken.push(hop[1]);
  }
  return hops(empty, p, path.at(-1), taken).length ? null : taken;
}

export default {
  id: 'dame', title: 'Dame',
  start: () => ({ turn: 0, over: null, board: FIELDS.map(i => (i + (i >> 3)) & 1 ? null : i < 24 ? 'w' : i > 39 ? 'b' : null), last: null, quiet: 0, seen: [] }),
  moves({ over, turn, board }, player) {
    if (over || player !== turn) return [];
    const own = mine(board, player), write = (path, sign) => path.map(square).join(sign);
    return mustJump(board, player) ? own.flatMap(i => chains(board, i)).map(path => write(path, 'x')) : own.flatMap(i => steps(board, i).map(to => write([i, to], '-')));
  },
  play(state, player, move) {
    if (state.over || player !== state.turn || typeof move !== 'string' || !/^[a-h][1-8](?:-[a-h][1-8]|(?:x[a-h][1-8]){1,12})$/.test(move)) return null;
    const path = move.split(/[-x]/).map(index), from = path[0], to = path.at(-1), p = state.board[from];
    if (owner(p) !== player) return null;
    const jump = move[2] === 'x', taken = jump ? follow(state.board, path) : steps(state.board, from).includes(to) && !mustJump(state.board, player) ? [] : null;
    if (!taken) return null;
    const board = state.board.map((q, i) => i === from || taken.includes(i) ? null : q);
    board[to] = to >> 3 === (player ? 0 : 7) ? p.toUpperCase() : p;

    const turn = 1 - player, quiet = jump || !isKing(p) ? 0 : state.quiet + 1, key = `${board.map(q => q ?? '-').join('')} ${turn}`;
    const seen = quiet ? [...state.seen, key] : [key], left = mine(board, turn);
    const over = !left.length ? { winner: player, reason: 'Alle Steine geschlagen' }
      : !left.some(i => steps(board, i).length) && !mustJump(board, turn) ? { winner: player, reason: 'Kein Zug mehr möglich' }
      : seen.filter(k => k === key).length > 2 ? { winner: null, reason: 'Dreifache Wiederholung' }
      : quiet >= 50 ? { winner: null, reason: '25 Züge ohne Fortschritt' } : null;
    return { turn, over, board, last: path, quiet, seen };
  },
};
