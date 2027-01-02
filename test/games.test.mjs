// Game rules: Tic-tac-toe, Four in a Row, Checkers, Chess, Battleship
import test from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { GAMES } from '../src/games/index.js';
import { fromFen, index } from '../src/games/chess.js';
import * as sea from '../src/games/ships.js';
import { RESIGN, positions, replay } from '../src/core/play.js';

const { ttt, vier, dame, chess, ships } = GAMES; // Pong is in real time, see pong.test.mjs
const random = (seed = 7) => () => (seed = seed * 48271 % 2147483647) / 2147483647;
const freeze = x => { if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); Object.values(x).forEach(freeze); } return x; };
/** Plays alternately; every move must be valid, and no state may change afterwards. */
const run = (game, moves, state = game.start()) => moves.reduce((s, m) => { const next = game.play(freeze(s), s.turn, m); assert.ok(next, `${m} rejected`); return next; }, state);
const words = s => s.trim().split(/\s+/);

const trap = new Proxy({}, { get() { throw new Error('angefasst'); } });
const JUNK = [undefined, null, 0, 4, NaN, true, {}, [], ['0'], ['e2e4'], new String('e2e4'), Symbol('x'), () => '0', trap, 10n, '', ' ', '9', '-1', '00', '0 ', '4\n', 'e2e4\n', ' e2e4', 'e2e5', 'e2e4q', 'E2E4', 'i9a1', 'a0a1',
  'c3', 'c3-', 'c3-c4', 'c3-d4\n', 'c3-d4-e5', 'c3xe5', 'c3-d4xf6', `c3${'xe5'.repeat(50)}`, '__proto__', 'constructor', 'x'.repeat(3e6), 'a1'.repeat(1e6), 'c3x'.repeat(1e6), `flotte ${'0'.repeat(3e6)}`,
  'flotte', `flotte ${'0'.repeat(64)}`, `flotte ${'0'.repeat(64)} ä`, `flotte ${'0'.repeat(64)} ${'A'.repeat(2001)}`, `flotte ${'G'.repeat(64)} AA`, 'schuss', 'schuss k1', 'schuss a11', 'schuss a0', 'treffer', 'wasser a1 a2', 'ende', 'zeig', 'zeig a b', `zeig ${'a'.repeat(32)} a1h5`, 'ende  '];
const refuses = (game, state) => { const legal = game.moves(state, state.turn); for (const m of JUNK) if (!legal.includes(m) || game === ships) for (const p of [0, 1, 2, '0', null, undefined]) assert.equal(game.play(freeze(state), p, m), null); };

test('All: same shape, garbage gives null, only the player whose turn it is may move', () => {
  for (const [id, game] of Object.entries(GAMES)) if (!game.live && !game.free) { // free: no turns, see talk.test.mjs
    const s = game.start();
    assert.equal(game.id, id); assert.ok(game.title); assert.equal(s.turn, 0); assert.equal(s.over, null); assert.deepEqual(JSON.parse(JSON.stringify(s)), s); assert.deepEqual(game.moves(s, 1), []);
    if (id === 'ttt' || id === 'vier') assert.equal(game.play(s, 0, 4), null, 'number instead of string');
    refuses(game, s);
  }
  assert.equal(chess.play(chess.start(), 1, 'e2e4'), null); assert.equal(chess.play(chess.start(), 0, 'e7e5'), null);
});

test('All: random games always end, moves and play agree', () => {
  const rnd = random();
  for (const [game, rounds] of [[ttt, 200], [vier, 120], [dame, 60], [chess, 12]]) for (let i = 0; i < rounds; i++) {
    let s = game.start(), n = 0;
    while (!s.over) {
      const list = game.moves(s, s.turn), before = s;
      assert.ok(list.length, 'still running, so there are moves'); assert.equal(new Set(list).size, list.length); assert.deepEqual(game.moves(s, 1 - s.turn), []);
      s = game.play(freeze(s), s.turn, list[Math.floor(rnd() * list.length)]);
      assert.equal(s.turn, 1 - before.turn); assert.ok(++n < 3000);
      if (n % 25 === 0) { refuses(game, s); if (!s.over) for (const m of game.moves(s, s.turn)) assert.ok(game.play(s, s.turn, m), m); }
    }
    assert.ok([0, 1, null].includes(s.over.winner) && s.over.reason); assert.deepEqual(game.moves(s, s.turn), []); assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
    refuses(game, s); assert.equal(game.play(s, s.turn, game.moves(game.start(), 0)[0]), null);
  }
});

test('Tic-tac-toe: row and draw', () => {
  const won = run(ttt, words('0 3 1 4 2'));
  assert.deepEqual([won.over.winner, won.line, won.board], [0, [0, 1, 2], [0, 0, 0, 1, 1, null, null, null, null]]);
  assert.deepEqual(run(ttt, words('0 2 3 4 1 6')).line, [2, 4, 6]);
  const draw = run(ttt, words('0 1 2 4 3 5 7 6 8')); assert.deepEqual([draw.over.winner, draw.line], [null, null]);
  assert.equal(ttt.play(run(ttt, ['4']), 1, '4'), null, 'occupied');
});

// --- Four in a Row ---
/** Position from six rows from the top: x begins, o answers */
const four = (rows, turn = 0) => ({ ...vier.start(), turn, board: words(rows).flatMap(r => [...r].map(c => ({ x: 0, o: 1 })[c] ?? null)) });
const place = (column, height) => (6 - height) * 7 + column; // column from 0, height from 1
/** Checks independently of the game rule whether four of the same lie in a line anywhere */
const lines = [...Array(42).keys()].flatMap(i => [[1, 0], [0, 1], [1, 1], [-1, 1]].flatMap(([dx, dy]) => { const x = i % 7, y = Math.floor(i / 7); return x + 3 * dx > 6 || x + 3 * dx < 0 || y + 3 * dy > 5 ? [] : [[0, 1, 2, 3].map(k => i + k * (dy * 7 + dx))]; }));

test('Four in a Row: pieces fall and stack, full columns are closed', () => {
  assert.equal(lines.length, 69);
  const s = run(vier, words('3 3 3 0')); assert.deepEqual([s.board[place(3, 1)], s.board[place(3, 2)], s.board[place(3, 3)], s.board[place(0, 1)], s.last, s.turn], [0, 1, 0, 1, [place(0, 1)], 0]); assert.equal(s.board.filter(p => p !== null).length, 4);
  const full = run(vier, words('2 2 2 2 2 2')); assert.equal(full.over, null); assert.deepEqual(vier.moves(full, 0), words('0 1 3 4 5 6'));
  assert.equal(vier.play(full, 0, '2'), null, 'column full'); assert.equal(vier.play(full, 1, '3'), null, 'not their turn');
  for (const move of ['7', '-1', '3 ', '03', '3.0', 3, ['3'], { toString: () => '3' }, 'aufgeben']) assert.equal(vier.play(full, 0, move), null, String(move));
});

test('Four in a Row: each of the 69 lines wins, for both and with any piece last', () => {
  for (const line of lines) for (const player of [0, 1]) for (const last of line) {
    // Filled alternately below so that nothing else counts; there is nothing above the last piece
    const board = Array(42).fill(null), top = Object.groupBy(line, i => i % 7);
    if (Object.values(top).some(l => l.length > 1) && last !== Math.min(...line)) continue; // vertically the top one falls last
    for (const i of line) { if (i !== last) board[i] = player; for (let j = i + 7; j < 42; j += 7) if (!line.includes(j)) board[j] = 2; }
    const s = vier.play(freeze({ ...vier.start(), turn: player, board }), player, String(last % 7));
    assert.deepEqual([s.over, s.line, s.last], [{ winner: player, reason: 'Four in a row' }, line.toSorted((a, b) => a - b), [last]]); assert.deepEqual(vier.moves(s, 1 - player), []);
  }
});

test('Four in a Row: played games in all directions', () => {
  assert.deepEqual(run(vier, words('0 0 1 1 2 2 3')).line, [35, 36, 37, 38], 'horizontal');
  assert.deepEqual(run(vier, words('0 1 0 1 0 1 0')).line, [14, 21, 28, 35], 'vertical');
  assert.deepEqual(run(vier, words('0 1 1 2 2 3 2 3 3 6 3')).line, [place(3, 4), place(2, 3), place(1, 2), place(0, 1)], 'rising');
  assert.deepEqual(run(vier, words('6 5 5 4 4 3 4 3 3 0 3')).line, [place(3, 4), place(4, 3), place(5, 2), place(6, 1)], 'falling');
  const second = run(vier, words('6 0 6 1 5 2 5 3')); assert.deepEqual([second.over.winner, second.line], [1, [35, 36, 37, 38]]);
  assert.equal(run(vier, words('4 0 5 0 6 1')).over, null, 'three are not enough'); assert.equal(run(vier, words('4 0 5 0 6 1 1')).over, null, 'not around the edge');
  assert.deepEqual(run(vier, ['3'], four('....... ....... ....... ....... ....... xxx.xxx')).line, [35, 36, 37, 38, 39, 40, 41], 'seven at once');
  assert.equal(run(vier, ['3'], four('....... ....... x...... ox..... oox.... xxx....')).line.length, 7, 'two rows at the same time');
});

test('Four in a Row: full board', () => {
  const rows = 'xxoo.xo ooxxoox xxooxxo ooxxoox xxooxxo ooxxoox', before = four(rows, 1), draw = run(vier, ['4'], before);
  assert.ok(!lines.some(l => l.every(i => draw.board[i] === draw.board[l[0]]))); assert.deepEqual([draw.over, draw.line], [{ winner: null, reason: 'Draw' }, null]); for (const p of [0, 1]) for (let c = 0; c < 7; c++) assert.equal(vier.play(draw, p, String(c)), null);
  assert.equal(run(vier, ['0'], four('.xoxoxo xoxoxox xoxoxox xoxoxox oxoxoxo oxoxoxo')).over.reason, 'Four in a row', 'the last piece can still win');
});

test('Four in a Row: random games, the win agrees with a second calculation', () => {
  const rnd = random(11);
  for (let i = 0; i < 300; i++) for (let s = vier.start(); !s.over;) {
    const list = vier.moves(s, s.turn), player = s.turn; s = vier.play(s, player, list[Math.floor(rnd() * list.length)]);
    const won = [...new Set(lines.filter(l => l.every(j => s.board[j] === player)).flat())].sort((a, b) => a - b); assert.deepEqual(s.line ?? [], won); assert.equal(s.over?.winner ?? null, won.length ? player : null);
  }
});

// --- Chess ---
const perft = (s, depth) => { const list = chess.moves(s, s.turn); return depth < 2 ? list.length : list.reduce((n, m) => n + perft(chess.play(s, s.turn, m), depth - 1), 0); };

test('Chess: Perft', () => {
  assert.deepEqual([1, 2, 3].map(d => perft(chess.start(), d)), [20, 400, 8902]);
  assert.deepEqual([1, 2].map(d => perft(fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -'), d)), [48, 2039]);
  assert.deepEqual([1, 2, 3].map(d => perft(fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -'), d)), [14, 191, 2812]);
  assert.deepEqual([1, 2, 3].map(d => perft(fromFen('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1'), d)), [6, 264, 9467]);
  assert.deepEqual([1, 2].map(d => perft(fromFen('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8'), d)), [44, 1486]);
});

test('Chess: checkmate, stalemate, special moves', () => {
  const mate = run(chess, words('f2f3 e7e5 g2g4 d8h4')); assert.deepEqual(mate.over, { winner: 1, reason: 'Checkmate' }); assert.ok(mate.check); assert.deepEqual(mate.last, [index('d8'), index('h4')]);
  assert.deepEqual(run(chess, words('e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7')).over, { winner: 0, reason: 'Checkmate' });
  assert.deepEqual(run(chess, ['c7b6'], fromFen('k7/2Q5/8/8/8/8/8/7K w - -')).over, { winner: null, reason: 'Stalemate' });
  const ep = run(chess, words('e2e4 a7a6 e4e5 d7d5')), taken = run(chess, ['e5d6'], ep);
  assert.equal(taken.board[index('d5')], null); assert.equal(taken.board[index('d6')], 'P'); assert.equal(chess.play(run(chess, words('a2a3 a6a5'), ep), 0, 'e5d6'), null, 'only immediately');
  const castle = fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq -');
  const short = run(chess, ['e1g1'], castle), long = run(chess, ['e8c8'], run(chess, ['a1b1'], castle));
  assert.deepEqual([short.board[index('g1')], short.board[index('f1')], short.board[index('h1')]], ['K', 'R', null]); assert.deepEqual([long.board[index('c8')], long.board[index('d8')], long.board[index('a8')]], ['k', 'r', null]);
  assert.equal(chess.play(run(chess, words('h1h2 a8a7 h2h1 a7a8'), castle), 0, 'e1g1'), null, 'rook has moved'); assert.equal(chess.play(fromFen('5r2/8/8/8/8/8/8/4K2R w K -'), 0, 'e1g1'), null, 'through check');
  const pawn = fromFen('8/P6k/8/8/8/8/8/K7 w - -');
  assert.equal(chess.play(pawn, 0, 'a7a8'), null); assert.equal(chess.play(pawn, 0, 'a7a8k'), null); assert.equal(chess.play(pawn, 0, 'a1b1q'), null); assert.equal(run(chess, ['a7a8n'], fromFen('8/P5pk/8/8/8/8/8/K7 w - -')).board[56], 'N');
});

test('Chess: draw', () => {
  const back = words('g1f3 g8f6 f3g1 f6g8');
  assert.equal(run(chess, back).over, null); assert.deepEqual(run(chess, [...back, ...back]).over, { winner: null, reason: 'Threefold repetition' });
  // Lost castling right: the same pieces, but a different position
  const rooks = fromFen('4k2r/8/8/8/8/8/8/4K2R w Kk -'), shuffle = words('h1h2 h8h7 h2h1 h7h8');
  assert.equal(run(chess, [...shuffle, ...shuffle], rooks).over, null); assert.ok(run(chess, [...shuffle, ...shuffle, 'h1h2', 'h8h7'], rooks).over);
  assert.deepEqual(run(chess, ['a1a2'], fromFen('7k/8/8/8/8/8/7r/R3K3 w - - 99')).over, { winner: null, reason: 'Fifty-move rule' });
  assert.equal(run(chess, ['a1a8'], fromFen('6k1/5ppp/8/8/8/8/8/R3K3 w - - 99')).over.reason, 'Checkmate', 'checkmate takes precedence');
  for (const [fen, over] of [['8/8/8/8/8/8/8/K1k5', true], ['8/8/8/8/8/8/N7/K1k5', true], ['8/8/8/8/8/b7/8/K2k4', true], ['8/8/8/8/8/b7/7B/K2k4', true], ['8/8/8/8/8/b7/6B1/K2k4', false], ['8/8/8/8/8/b7/3B4/K6k', true], ['8/8/8/8/8/8/NN6/K1k5', false], ['8/8/8/8/8/8/P7/K1k5', false]]) assert.equal(fromFen(`${fen} w - -`).over?.reason === 'Not enough pieces', over, fen);
});

test('Chess: replaying 200 moves takes less than 100 ms', () => {
  const rnd = random(5); let list = [], s = chess.start();
  while (list.length < 200) { if (s.over) { list = []; s = chess.start(); } const m = chess.moves(s, s.turn); list.push(m[Math.floor(rnd() * m.length)]); s = chess.play(s, s.turn, list.at(-1)); }
  const times = [1, 2, 3].map(() => { const t = performance.now(); let x = chess.start(); for (const m of list) x = chess.play(x, x.turn, m); assert.deepEqual(x, s); return performance.now() - t; });
  assert.ok(Math.min(...times) < 100, `${times}`);
});

// --- Checkers ---
const draughts = (pieces, turn = 0) => { const board = Array(64).fill(null); for (const p of words(pieces)) board[index(p.slice(1))] = p[0]; return { ...dame.start(), board, turn }; };
const at = (s, name) => s.board[index(name)];

test('Checkers: mandatory capture and multiple capture', () => {
  assert.equal(dame.moves(dame.start(), 0).length, 7); assert.deepEqual(dame.moves(run(dame, words('c3-d4 f6-e5')), 0), ['d4xf6']);
  assert.equal(dame.play(run(dame, words('c3-d4 f6-e5')), 0, 'a3-b4'), null, 'capturing is mandatory');
  const s = draughts('wc3 wa1 bd4 bf6 bh8'), done = run(dame, ['c3xe5xg7'], s);
  assert.deepEqual(dame.moves(s, 0), ['c3xe5xg7']); for (const m of ['c3xe5', 'c3-e5', 'c3xg7', 'a1-b2', 'c3xe5xg7xh8']) assert.equal(dame.play(s, 0, m), null, m);
  assert.deepEqual([at(done, 'c3'), at(done, 'd4'), at(done, 'f6'), at(done, 'g7')], [null, null, null, 'w']); assert.deepEqual(done.last, ['c3', 'e5', 'g7'].map(index));
  assert.deepEqual(dame.moves(draughts('we5 bd4 bh8'), 0).sort(), ['e5-d6', 'e5-f6'], 'men do not capture backwards');
  assert.deepEqual(dame.moves(draughts('wc3 bd4 bb4 bb6'), 0).sort(), ['c3xa5xc7', 'c3xe5'], 'free choice, including the shorter capture');
  assert.deepEqual(dame.moves(draughts('ba1 bc3 wb2 bd6 we5', 1), 1), ['d6xf4']);
});

test('Checkers: promotion ends the move, the king flies', () => {
  const crowned = run(dame, ['d6xf8'], draughts('wd6 be7 bg7 ba7')); assert.equal(at(crowned, 'f8'), 'W'); assert.equal(at(crowned, 'g7'), 'b');
  assert.equal(at(run(dame, ['b2-a1'], draughts('bb2 wh2', 1)), 'a1'), 'B');
  assert.equal(dame.moves(draughts('Wa1 bb8'), 0).length, 7); assert.deepEqual(dame.moves(draughts('Wa1 be5 bb8'), 0), ['a1xf6', 'a1xg7', 'a1xh8']);
  assert.deepEqual(dame.moves(draughts('Wa1 be5 bf6'), 0), ['a1-b2', 'a1-c3', 'a1-d4'], 'two in a row block');
  // Captured pieces stay until the end: no second time, no flying through
  const round = draughts('Wc1 bd2 bf2 bf4 bd4 ba7'), all = dame.moves(round, 0);
  assert.ok(all.includes('c1xe3xg1') && all.includes('c1xe3xg5')); for (const m of all) { const n = m.split('x').length - 1; assert.equal(run(dame, [m], round).board.filter(p => p === 'b').length, 5 - n, m); }
});

test('Checkers: end of the game', () => {
  assert.deepEqual(run(dame, ['a1xc3'], draughts('wa1 bb2')).over, { winner: 0, reason: 'All pieces captured' });
  assert.deepEqual(run(dame, ['g1-h2'], draughts('wg1 wa3 wb4 wc3 ba5')).over, { winner: 0, reason: 'No moves left' });
  const kings = draughts('Wa1 Bb8'), back = words('a1-b2 b8-a7 b2-a1 a7-b8');
  assert.deepEqual(run(dame, [...back, ...back, 'a1-b2'], kings).over, { winner: null, reason: 'Threefold repetition' });
  assert.deepEqual(run(dame, ['a1-b2'], { ...kings, quiet: 49 }).over, { winner: null, reason: '25 moves without progress' }); assert.equal(run(dame, ['h2-g3'], { ...draughts('wh2 Bb8'), quiet: 49 }).quiet, 0);
});

// --- Battleship ---
const salts = ['a'.repeat(32), 'b'.repeat(32)];
const fleetA = sea.decodeFleet('a1h5,g1h4,a3h4,f3h3,a5h3,e5h3,a7h2,d7h2,g7h2,a9h2');
const begin = fleets => run(ships, fleets.map((f, p) => `flotte ${sea.commit(f, salts[p])} Z2VoZWlt`));
/** Plays honestly to the end; aim picks the target, bend falsifies a move. */
function battle(fleets, aim, bend = m => m, stop = () => false) {
  let s = begin(fleets);
  for (let n = 0; s.phase !== 'vorbei' && !stop(s); n++) {
    const me = s.turn, a = s.phase === 'schuss' ? sea.answer(s, me, fleets[me], salts[me]) : null;
    const m = s.phase === 'zeig' ? sea.reveal(fleets[me], salts[me]) : a?.end ?? `${a?.reply ?? 'schuss'} ${aim(s, me)}`;
    const next = ships.play(freeze(s), me, bend(m, s, me)); assert.ok(next, `${m} rejected`); assert.ok(n < 210); s = next;
  }
  return s;
}
const picker = rnd => (s, me) => { const list = ships.moves(s, me); return list[Math.floor(rnd() * list.length)]; };

test('Battleship: check and write the fleet', () => {
  const rnd = random();
  for (let i = 0; i < 200; i++) { const f = sea.randomFleet(rnd), text = sea.encodeFleet(f); assert.ok(sea.validFleet(f)); assert.deepEqual(sea.decodeFleet(text), f); assert.equal(sea.encodeFleet([...f].reverse().map(x => [...x].reverse())), text); assert.ok(text.length < 70 && !/\s/.test(text)); }
  for (const edge of [() => 0, () => .9999]) assert.ok(sea.validFleet(sea.randomFleet(edge)));
  assert.deepEqual(fleetA[0], ['a1', 'b1', 'c1', 'd1', 'e1']); assert.equal(fleetA.flat().length, 30);
  const swap = (i, ship) => fleetA.map((s, k) => k === i ? ship : s);
  for (const bad of [null, 'a1h5', [], {}, fleetA.slice(1), [...fleetA, ['j10', 'j9']], swap(9, ['a8', 'b8']), swap(9, ['c8', 'd9']), swap(9, ['c6', 'c7']), swap(9, ['j9', 'a10']), swap(9, ['i9', 'i9']), swap(9, ['i9', 'k9']), swap(9, null), swap(9, ['h9', 'i9', 'j9']), Array(10)]) { assert.equal(sea.validFleet(bad), false); assert.throws(() => sea.encodeFleet(bad)); }
  assert.ok(!sea.validFleet(swap(9, ['c8', 'd8'])), 'touching at a corner'); for (const bad of [undefined, 5, '', 'a1h5', sea.encodeFleet(fleetA).toUpperCase(), sea.encodeFleet(fleetA).split(',').reverse().join(), 'a1h5,'.repeat(1e5)]) assert.equal(sea.decodeFleet(bad), null);
  assert.throws(() => sea.commit(fleetA, 'kurz')); assert.notEqual(sea.commit(fleetA, salts[0]), sea.commit(fleetA, salts[1]));
});

test('Battleship: whole games, played honestly', () => {
  const rnd = random(3), won = [0, 0];
  for (let i = 0; i < 25; i++) {
    const fleets = [sea.randomFleet(rnd), sea.randomFleet(rnd)], s = battle(fleets, picker(rnd), (m, state) => { if (rnd() < .02) refuses(ships, state); return m; });
    const { winner, reason } = s.over; assert.equal(reason, 'Fleet sunk'); won[winner]++;
    assert.deepEqual(s.fleets, fleets); assert.deepEqual(s.geheim, ['Z2VoZWlt', 'Z2VoZWlt']); assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
    const sunk = s.shots[winner].filter(x => x.result === 'versenkt').map(x => x.sunk); assert.deepEqual(new Set(sunk.map(x => x.join())), new Set(fleets[1 - winner].map(x => x.join())));
    assert.deepEqual(ships.moves(s, s.turn), []); refuses(ships, s);
  }
  assert.ok(won[0] && won[1]);
});

test('Battleship: sequence and illegal moves', () => {
  const start = ships.start(), hash = sea.commit(fleetA, salts[0]), one = ships.play(start, 0, `flotte ${hash} AA==`);
  assert.deepEqual([one.phase, one.turn, one.hash[0], one.geheim[0]], ['flotte', 1, hash, 'AA==']); assert.equal(ships.play(one, 1, `flotte ${hash} AA==`), null, 'copied commitment'); assert.equal(ships.play(one, 1, 'schuss a1'), null);
  const s = begin([fleetA, fleetA]), shot = ships.play(s, 0, 'schuss a1');
  assert.equal(ships.moves(s, 0).length, 100); assert.equal(sea.answer(s, 0, fleetA, salts[0]), null); for (const m of ['wasser a1', sea.reveal(fleetA, salts[0]), `flotte ${'1'.repeat(64)} A`]) assert.equal(ships.play(s, 0, m), null);
  assert.deepEqual(shot.shots, [[{ cell: 'a1', result: null }], []]); assert.deepEqual(sea.answer(shot, 1, fleetA, salts[1]), { reply: 'treffer', sunk: [] }); assert.equal(sea.answer(shot, 1, fleetA, salts[0]), null, 'not their own salt'); assert.equal(sea.answer(shot, 0, fleetA, salts[0]), null);
  for (const m of ['schuss a2', 'versenkt a2', `ende ${salts[1]} ${sea.encodeFleet(fleetA)}`, sea.reveal(fleetA, salts[1]), 'treffer']) assert.equal(ships.play(shot, 1, m), null, m);
  // A two-square ship: a7, b7
  const hit = run(ships, words('schuss_a7 treffer_j10 wasser_b7').map(m => m.replace('_', ' ')), s);
  assert.deepEqual(sea.answer(hit, 1, fleetA, salts[1]), { reply: 'versenkt', sunk: ['a7', 'b7'] }); assert.equal(ships.play(hit, 1, 'versenkt j10'), null, 'already shot at');
  const sunk = ships.play(hit, 1, 'versenkt j9'); assert.deepEqual(sunk.shots[0][1], { cell: 'b7', result: 'versenkt', sunk: ['a7', 'b7'] }); assert.ok(!ships.moves(sunk, 0).includes('a7'));
  // No ship can lie next to a sunk one, not even at a corner
  const near = ships.play(sunk, 0, 'wasser c8'); assert.equal(ships.play(near, 1, 'treffer a1'), null); assert.ok(ships.play(near, 1, 'wasser a1'));
  const diagonal = run(ships, ['schuss e5', 'treffer a1', 'treffer f6'], s); assert.equal(ships.play(diagonal, 1, 'treffer a2'), null); assert.ok(ships.play(diagonal, 1, 'wasser a2'));
  // A hit in the corner, water all around: the last answer “wasser” would be impossible
  const corner = run(ships, ['schuss a1', 'treffer j1', 'wasser b1', 'wasser j2', 'wasser a2'], s); assert.equal(ships.play(corner, 1, 'wasser j3'), null); assert.ok(ships.play(corner, 1, 'treffer j3'));
});

test('Battleship: always “treffer” or always “wasser” does not go well for long', () => {
  for (const [reply, most] of [['treffer', 5], ['wasser', 70]]) {
    const start = begin([fleetA, fleetA]), cells = ships.moves(start, 0); let s = ships.play(start, 0, 'schuss a1'), n = 0;
    for (;; n++) { const told = ships.play(s, 1, `${reply} ${cells[n]}`); if (!told) break; s = ships.play(told, 0, `${sea.answer(told, 0, fleetA, salts[0]).reply} ${cells[n + 1]}`); }
    assert.ok(n > 3 && n <= most, `${reply}: ${n}`);
  }
});

test('Battleship: cheating is exposed at the reveal', () => {
  const other = sea.decodeFleet('a1v5,c1v4,e1v4,g1v3,i1v3,g5v2,i5v2,c6v3,e6v2,a7v2'), target = (list, late) => (s, me) => { const free = ships.moves(s, me); return list[me].find(c => free.includes(c)) ?? (late ? free.at(-1) : free[0]); };
  const water = f => ships.moves(begin([fleetA, other]), 0).filter(c => !f.flat().includes(c));
  // Player 0 always hits, player 1 never: 0 wins, 1 reveals first
  const aim = target([other.flat(), water(fleetA)]), fleets = [fleetA, other];
  const fair = battle(fleets, aim); assert.deepEqual(fair.over, { winner: 0, reason: 'Fleet sunk' });
  const shown = battle(fleets, aim, undefined, s => s.phase === 'zeig'), last = battle(fleets, aim, undefined, s => s.phase === 'schuss' && s.turn === 1 && !!sea.answer(s, 1, other, salts[1])?.end);
  assert.equal(shown.turn, 0); assert.equal(shown.over, null); assert.deepEqual(shown.fleets, [null, other]); assert.deepEqual(ships.moves(shown, 0), []); refuses(ships, shown);
  for (const m of ['treffer', 'wasser', 'versenkt']) assert.equal(ships.play(last, 1, `${m} ${ships.moves(last, 1)[0]}`), null, 'the last ship has fallen');
  // Loser reveals something different
  for (const m of [`ende ${salts[0]} ${sea.encodeFleet(other)}`, `ende ${salts[1]} ${sea.encodeFleet(fleetA)}`]) { const s = ships.play(last, 1, m); assert.equal(s.over.winner, 0); assert.match(s.over.reason, /Cheated.*placed at the start/); assert.equal(s.phase, 'vorbei'); }
  // Winner likewise; wrongly built data does not count
  for (const m of ['zeig', `zeig ${salts[0]}`, `zeig ${salts[0]} a1h5`, `zeig kurz ${sea.encodeFleet(fleetA)}`, `ende ${salts[0]} ${sea.encodeFleet(fleetA)}`, `${sea.reveal(fleetA, salts[0])} `]) assert.equal(ships.play(shown, 0, m), null, m);
  const wrong = ships.play(shown, 0, sea.reveal(fleetA, salts[1])); assert.equal(wrong.over.winner, 1); assert.match(wrong.over.reason, /Cheated/);

  // Player 0 denies a hit and seemingly wins
  let lied = false;
  const liar = battle(fleets, target([other.flat(), ['a1', ...water(fleetA)]]), (m, s, me) => { if (me === 0 && m.startsWith('treffer ')) { lied = true; return m.replace('treffer', 'wasser'); } return m; });
  assert.ok(lied); assert.deepEqual(liar.over, { winner: 1, reason: 'Cheated: false answer' }); assert.deepEqual(liar.fleets, fleets);

  // The committed fleet was never valid (ships touch): player 0 poses as the winner
  const text = sea.encodeFleet(fleetA).replace('a9h2', 'a8h2');
  const fake = { ...shown, hash: [createHash('sha256').update(`${salts[0]}|${text}`).digest('hex'), shown.hash[1]] }, bad = ships.play(fake, 0, `zeig ${salts[0]} ${text}`); assert.deepEqual(bad.over, { winner: 1, reason: 'Cheated: invalid fleet' }); assert.equal(bad.fleets[0], null);
});

test('Looking back: every position from the start to now, resigning is none of its own', () => {
  const rnd = random(5);
  for (const game of [ttt, vier, dame, chess]) {
    const list = [], shown = [game.start()];
    while (!shown.at(-1).over && list.length < 40) {
      const s = shown.at(-1), legal = game.moves(s, s.turn), move = legal[Math.floor(rnd() * legal.length)];
      list.push({ id: `m${list.length}`, from: `p${s.turn}`, prev: list.at(-1)?.id ?? 'start', move, ts: list.length }); shown.push(game.play(s, s.turn, move));
    }
    const played = replay(game, 'start', ['p0', 'p1'], list);
    assert.deepEqual(positions(game, played.moves), shown); assert.deepEqual(shown.at(-1), played.state);
  }
  const given = replay(ttt, 'start', ['p0', 'p1'], [{ id: 'a', from: 'p0', prev: 'start', move: '4', ts: 1 }, { id: 'b', from: 'p0', prev: 'a', move: RESIGN, ts: 2 }]);
  assert.equal(given.moves.length, 2); assert.equal(positions(ttt, given.moves).length, 2);
});

test('Battleship: the answer sent ahead is known at once, but changes nothing about the game', () => {
  const secret = 'Z2VoZWlt', ids = ['x', 'y'], log = []; let last = 'g', n = 0;
  const add = (from, move, prev = last) => { const m = { id: `m${++n}`, from: ids[from], prev, move, ts: 100 + n }; log.push(m); return m; }, go = (from, move) => { last = add(from, move).id; }, now = () => replay(ships, 'g', ids, log);
  [fleetA, fleetA].forEach((f, p) => go(p, `flotte ${sea.commit(f, salts[p])} ${secret}`)); assert.equal(now().told, null);
  go(0, 'schuss a7'); assert.equal(now().told, null); add(0, 'treffer'); assert.equal(now().told, null, 'only the one who was shot at'); add(1, 'daneben'); add(1, 'versenkt'); assert.equal(now().told, null, 'sunk with one hit is impossible');
  add(1, 'treffer'); add(1, 'wasser'); assert.deepEqual(now().told, { cell: 'a7', result: 'treffer' }); assert.deepEqual([now().moves.length, now().state.turn, now().last], [3, 1, last]);
  go(1, 'treffer j10'); assert.equal(now().told, null); assert.equal(now().moves.length, 4); go(0, 'wasser b7'); add(1, 'versenkt'); assert.deepEqual(now().told, { cell: 'b7', result: 'versenkt', sunk: ['a7', 'b7'] });
});
