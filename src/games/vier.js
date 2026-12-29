// Connect four on 7×6. Move: column '0'–'6' from the left; the piece falls to the lowest free square.
// Squares row by row from the top left, as in ttt.js.
export const COLUMNS = 7, ROWS = 6;
const WAYS = [[1, 0], [0, 1], [1, 1], [1, -1]];

/** Lowest free square of a column, -1 if it is full */
const drop = (board, column) => { for (let i = (ROWS - 1) * COLUMNS + column; i >= 0; i -= COLUMNS) if (board[i] === null) return i; return -1; };
const moves = (state, player) => state.over || player !== state.turn ? [] : state.board.slice(0, COLUMNS).flatMap((p, i) => p === null ? [String(i)] : []);

/** All squares that form a line of at least four with the new piece, including several lines at once */
function row(board, cell) {
  const found = new Set();
  for (const [dx, dy] of WAYS) {
    const line = [cell];
    for (const side of [1, -1]) for (let x = cell % COLUMNS + side * dx, y = Math.floor(cell / COLUMNS) + side * dy; x >= 0 && x < COLUMNS && y >= 0 && y < ROWS && board[y * COLUMNS + x] === board[cell]; x += side * dx, y += side * dy) line.push(y * COLUMNS + x);
    if (line.length > 3) line.forEach(i => found.add(i));
  }
  return found.size ? [...found].sort((a, b) => a - b) : null;
}

export default {
  id: 'vier', title: 'Four in a Row',
  start: () => ({ turn: 0, over: null, board: Array(COLUMNS * ROWS).fill(null), line: null, last: null }),
  moves,
  play(state, player, move) {
    if (!moves(state, player).includes(move)) return null;
    const cell = drop(state.board, Number(move)), board = state.board.map((p, i) => i === cell ? player : p), line = row(board, cell);
    const over = line ? { winner: player, reason: 'Four in a row' } : board.includes(null) ? null : { winner: null, reason: 'Draw' };
    return { turn: 1 - player, over, board, line, last: [cell] };
  },
};
