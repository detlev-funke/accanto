// Chess by FIDE rules. Move: 'e2e4', promotion 'e7e8q', castling as a king move 'e1g1'.
// A draw happens by itself: stalemate, insufficient material, threefold repetition, 50 moves per side without a capture or pawn move.
// Squares 0–63: 0 = a1, 7 = h1, 63 = h8. Capital letters are White (player 0).
export const square = i => 'abcdefgh'[i & 7] + ((i >> 3) + 1);
export const index = name => name.charCodeAt(0) - 97 + (name.charCodeAt(1) - 49) * 8;

const step = (i, [df, dr]) => { const f = (i & 7) + df, r = (i >> 3) + dr; return f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : -1; };
const ray = (i, dir) => { const out = []; while ((i = step(i, dir)) >= 0) out.push(i); return out; };
const FIELDS = [...Array(64).keys()];
/** RAYS[square][direction]: squares up to the edge. 0–3 straight (up, down, right, left), 4–5 diagonally up, 6–7 diagonally down */
export const RAYS = FIELDS.map(i => [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]].map(d => ray(i, d)));
const JUMPS = FIELDS.map(i => [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]].map(d => step(i, d)).filter(j => j >= 0));
const ways = { r: [0, 1, 2, 3], b: [4, 5, 6, 7], q: [0, 1, 2, 3, 4, 5, 6, 7], k: [0, 1, 2, 3, 4, 5, 6, 7] };
const UP = [4, 5], DOWN = [6, 7];

const owner = p => p === null ? null : p < 'a' ? 0 : 1;
const lower = p => p.toLowerCase();

function attacked(board, i, by) {
  if (JUMPS[i].some(j => board[j] === (by ? 'n' : 'N'))) return true;
  return RAYS[i].some((cells, d) => {
    const j = cells.find(c => board[c] !== null);
    if (j === undefined || owner(board[j]) !== by) return false;
    const p = lower(board[j]);
    return p === 'q' || p === (d < 4 ? 'r' : 'b') || (j === cells[0] && (p === 'k' || (p === 'p' && (by ? UP : DOWN).includes(d))));
  });
}
const inCheck = (board, player) => attacked(board, board.indexOf(player ? 'k' : 'K'), 1 - player);

function after(board, from, to, ep, promo) {
  const b = board.slice(), p = b[from];
  b[from] = null; b[to] = promo ? (owner(p) ? promo : promo.toUpperCase()) : p;
  if (lower(p) === 'p' && to === ep) b[to + (owner(p) ? 8 : -8)] = null;
  if (lower(p) === 'k' && Math.abs(to - from) === 2) { const [a, z] = to > from ? [from + 3, from + 1] : [from - 4, from - 1]; b[z] = b[a]; b[a] = null; }
  return b;
}

/** Target squares of one of the player's own pieces */
function targets({ board, turn, castle, ep }, from) {
  if (owner(board[from]) !== turn) return [];
  const p = lower(board[from]), out = [];
  if (p === 'n') out.push(...JUMPS[from].filter(j => owner(board[j]) !== turn));
  else if (p === 'p') {
    const ahead = RAYS[from][turn], far = from >> 3 === (turn ? 6 : 1) ? 2 : 1;
    for (const j of ahead.slice(0, far)) { if (board[j] !== null) break; out.push(j); }
    for (const d of turn ? DOWN : UP) { const j = RAYS[from][d][0]; if (j !== undefined && (owner(board[j]) === 1 - turn || j === ep)) out.push(j); }
  } else {
    for (const d of ways[p]) for (const j of RAYS[from][d]) {
      if (owner(board[j]) !== turn) out.push(j);
      if (board[j] !== null || p === 'k') break;
    }
    if (p === 'k' && castle) {
      const free = (...cells) => cells.every(c => board[c] === null), safe = c => !attacked(board, c, 1 - turn);
      if (castle.includes(turn ? 'k' : 'K') && free(from + 1, from + 2) && safe(from) && safe(from + 1)) out.push(from + 2);
      if (castle.includes(turn ? 'q' : 'Q') && free(from - 1, from - 2, from - 3) && safe(from) && safe(from - 1)) out.push(from - 2);
    }
  }
  return out.filter(to => !inCheck(after(board, from, to, ep), turn));
}
const promotes = (board, from, to) => lower(board[from]) === 'p' && (to < 8 || to > 55);

function barren(board) {
  const rest = FIELDS.filter(i => board[i] !== null && lower(board[i]) !== 'k');
  return rest.length < 2 ? rest.every(i => 'nb'.includes(lower(board[i])))
    : rest.every(i => lower(board[i]) === 'b') && new Set(rest.map(i => (i + (i >> 3)) & 1)).size === 1;
}

function settle({ board, turn, castle, ep, quiet, last, seen }) {
  // En passant only counts if it is really possible, otherwise identical positions would be treated as different.
  if (ep !== null && !(turn ? UP : DOWN).some(d => { const i = RAYS[ep][d][0]; return i !== undefined && board[i] === (turn ? 'p' : 'P') && targets({ board, turn, castle, ep }, i).includes(ep); })) ep = null;
  const key = `${board.map(p => p ?? '-').join('')} ${turn} ${castle} ${ep ?? ''}`;
  const state = { turn, over: null, board, check: inCheck(board, turn), last, castle, ep, quiet, seen: quiet ? [...seen, key] : [key] };
  const draw = reason => ({ winner: null, reason });
  if (!FIELDS.some(i => targets(state, i).length)) state.over = state.check ? { winner: 1 - turn, reason: 'Checkmate' } : draw('Stalemate');
  else if (barren(board)) state.over = draw('Not enough pieces');
  else if (state.seen.filter(k => k === key).length > 2) state.over = draw('Threefold repetition');
  else if (quiet >= 100) state.over = draw('Fifty-move rule');
  return state;
}

export function fromFen(fen) {
  const [rows, turn, castle, ep, quiet] = fen.split(' ');
  const board = rows.split('/').reverse().flatMap(row => [...row].flatMap(c => c > '0' && c < '9' ? Array(Number(c)).fill(null) : [c]));
  return settle({ board, turn: turn === 'w' ? 0 : 1, castle: castle === '-' ? '' : castle, ep: ep === '-' ? null : index(ep), quiet: Number(quiet ?? 0), last: null, seen: [] });
}

// If something moves away from there or is captured there, castling is gone.
const RIGHTS = { 0: /Q/, 4: /[KQ]/g, 7: /K/, 56: /q/, 60: /[kq]/g, 63: /k/ };

export default {
  id: 'chess', title: 'Chess',
  start: () => fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0'),
  moves: (state, player) => state.over || player !== state.turn ? [] : FIELDS.flatMap(from => targets(state, from).flatMap(to =>
    (promotes(state.board, from, to) ? ['q', 'r', 'b', 'n'] : ['']).map(promo => square(from) + square(to) + promo))),
  play(state, player, move) {
    if (state.over || player !== state.turn || typeof move !== 'string' || !/^(?:[a-h][1-8]){2}[qrbn]?$/.test(move)) return null;
    const { board } = state, from = index(move), to = index(move.slice(2)), promo = move[4];
    if (!targets(state, from).includes(to) || promotes(board, from, to) !== !!promo) return null;
    const pawn = lower(board[from]) === 'p', castle = [from, to].reduce((c, i) => RIGHTS[i] ? c.replace(RIGHTS[i], '') : c, state.castle);
    return settle({ board: after(board, from, to, state.ep, promo), turn: 1 - player, castle, ep: pawn && Math.abs(to - from) === 16 ? (from + to) / 2 : null,
      quiet: pawn || board[to] !== null ? 0 : state.quiet + 1, last: [from, to], seen: state.seen });
  },
};
