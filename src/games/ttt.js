// Tic-Tac-Toe. Zug: Feld '0'–'8', zeilenweise ab links oben.
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

const moves = (state, player) => state.over || player !== state.turn ? [] : state.board.flatMap((p, i) => p === null ? [String(i)] : []);

export default {
  id: 'ttt', title: 'Tic-Tac-Toe',
  start: () => ({ turn: 0, over: null, board: Array(9).fill(null), line: null, last: null }),
  moves,
  play(state, player, move) {
    if (!moves(state, player).includes(move)) return null;
    const cell = Number(move), board = state.board.map((p, i) => i === cell ? player : p);
    const line = LINES.find(l => l.every(i => board[i] === player)) ?? null;
    const over = line ? { winner: player, reason: 'Drei in einer Reihe' } : board.includes(null) ? null : { winner: null, reason: 'Unentschieden' };
    return { turn: 1 - player, over, board, line, last: [cell] };
  },
};
