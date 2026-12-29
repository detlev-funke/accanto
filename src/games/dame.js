// German checkers on 8×8. Move: 'c3-d4', a capture is the whole path in one move: 'c3xe5xg7'.
// - Men move and capture only diagonally forwards, capturing over the neighbour onto the free square behind it.
// - The king moves any distance in all directions, captures from afar and lands on any free square behind the captured piece.
// - Capturing is mandatory and continues as long as possible. Among several captures the choice is free, including the shorter one.
// - Captured pieces leave the board only after the move: they block the way and count only once.
// - A man that reaches the last row becomes a king; that ends the move.
// - Whoever cannot move loses. Draw: the same position three times or 25 moves per side in which only kings move and nothing is captured.
// Squares as in chess.js (0 = a1). 'w' starts (player 0) and moves up, 'b' down, 'W' and 'B' are kings.
import { RAYS, index, square } from './chess.js';

const FIELDS = [...Array(64).keys()];
const owner = p => p === null ? null : p === 'w' || p === 'W' ? 0 : 1;
const isKing = p => p === 'W' || p === 'B';
const ways = p => isKing(p) ? [4, 5, 6, 7] : p === 'w' ? [4, 5] : [6, 7];

/** Possible jumps of p on square at as [landing square, victim]. The starting square must already be empty on board. */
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

/** Captured squares on the path, null if it is not possible that way. Calculates only this one path, because all capture sequences of a king can be very many. */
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
  id: 'dame', title: 'Checkers',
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
    const over = !left.length ? { winner: player, reason: 'All pieces captured' }
      : !left.some(i => steps(board, i).length) && !mustJump(board, turn) ? { winner: player, reason: 'No moves left' }
      : seen.filter(k => k === key).length > 2 ? { winner: null, reason: 'Threefold repetition' }
      : quiet >= 50 ? { winner: null, reason: '25 moves without progress' } : null;
    return { turn, over, board, last: path, quiet, seen };
  },
};
