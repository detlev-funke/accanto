// Games: card in the chat, selection and game screen. Rules in src/games, the messenger sends the moves.
import { GAMES } from '../games/index.js';
import { RESIGN, positions } from '../core/play.js';
import { bytesToHex, randomBytes } from '../core/bytes.js';
import { COLUMNS, ROWS } from '../games/vier.js';
import { answer, commit, decodeFleet, encodeFleet, randomFleet, reveal } from '../games/ships.js';
import * as questions from '../games/talk.js';
import { avatar, confirmSheet, gameStatus, h, icon, iconBtn, menuSheet, sheet, toast } from './dom.js';
import { capital, date, t, tk, tn } from './lang.js';
import { fitKeyboard, live, page, section, topBar } from './parts.js';
import { gameArt } from './game-art.js';
import * as chat from './chat.js';
import * as pong from './pong.js';
import * as talk from './talk.js';

const ABOUT = {
  talk: tk('You both answer, then you see each other’s answers.'),
  pong: tk('Two players at once. First to 7 points wins.'),
  ttt: tk('Three in a row, over in no time.'), dame: tk('You have to capture. German rules.'),
  vier: tk('Line up four pieces. They always drop to the bottom.'),
  chess: tk('All the rules, castling and en passant included.'), ships: tk('Hidden fleets. Cheating comes out in the end.'),
};
const fail = e => toast(t(e.message));
const SVG = 'http://www.w3.org/2000/svg';
const svg = (box, ...paths) => { const el = document.createElementNS(SVG, 'svg'); el.setAttribute('viewBox', box); el.setAttribute('aria-hidden', 'true'); for (const d of paths) { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); el.append(p); } return el; };

/** Sends an invite. With Pong and the questions it goes straight there, because both can begin at once; otherwise done(). */
const SCREEN = { pong, talk };
const invite = (m, conv, game, done) => SCREEN[game] ? SCREEN[game].meet(m, conv).then(id => { location.hash = `#/game/${id}`; }, fail) : m.invitePlay(conv, game).then(done, fail);
/** Sheet with all games; done() after inviting. */
export function pickGame(m, conv, done) {
  const s = sheet(h('div', { class: 'rows' }, Object.values(GAMES).map(({ id, title }) => h('button', { class: 'row', onclick: () => { s.close(); invite(m, conv, id, done); } },
    h('span', { class: 'game-art small-art' }, gameArt(id)), h('span', { class: 'grow' }, t(title), h('span', { class: 'block muted small' }, t(ABOUT[id])))))), { title: t('Pick a game') });
}
/** All games as small cards, one tap invites. */
export const gameTiles = (m, conv, done) => h('div', { class: 'mini-games' }, Object.values(GAMES).map(({ id, title }) => h('button', { type: 'button', class: `mini-game tile-${id}`, onclick: () => invite(m, conv, id, done) }, h('span', { class: 'game-art' }, gameArt(id)), h('span', { class: 'mini-name' }, t(title)))));
const sign = id => svg('0 0 40 40', { talk: 'M5 8h22v14H15l-6 5v-5H5zM31 15h4v13h-3v5l-6-5H16M12 13h8M12 17h5', pong: 'M10 9h14M16 31h14M27 20a3 3 0 1 0 .01 0z', ttt: 'M8 8l10 10M18 8L8 18M31 22a6 6 0 1 0 .01 0zM20 4v32M4 20h32', dame: DISC, vier: 'M4 8v27h32V8M11 24a4 4 0 1 0 .01 0zM29 24a4 4 0 1 0 .01 0zM20 24a4 4 0 1 0 .01 0zM20 12a4 4 0 1 0 .01 0z', chess: PIECES.n, ships: 'M5 24h30l-4 8H9zM12 24v-6h7v-7h3v7h6v6z' }[id] ?? DISC);


export const titled = (m, g) => t('{game} with {name}', { game: t(g.engine.title), name: m.displayName(g.conv) });
const waiting = (m, g) => g.turn || (!g.over && m.awaits(g.id));
/** Nobody has to do anything in it: questions have no end, they just rest until someone has another one */
const resting = g => !g.over && !g.turn && !!g.engine.pending && !g.engine.pending(g.state);
/** Games in progress, first those where someone is waiting on the playing field right now. In the chat, unanswered ones fade after three days. */
const current = (m, conv) => m.plays().filter(g => !g.over && (!conv || (g.conv === conv && (waiting(m, g) || Date.now() / 1000 - (g.moves.at(-1)?.ts ?? m.message(g.id).ts) < 3 * 86400))))
  .sort((a, b) => m.awaits(b.id) - m.awaits(a.id));

/** Overview: games in progress, all games as cards, the most recently finished ones. */
export function renderAll(root, _params, ctx) {
  const { m } = ctx, scroll = page(), body = scroll.firstChild;
  root.append(topBar(ctx, t('Games')), scroll);
  const line = g => h('a', { class: 'row', href: `#/game/${g.id}` }, h('span', { class: 'game-art small-art' }, gameArt(g.game)), h('span', { class: 'grow' }, h('b', { class: 'block ellipsis' }, titled(m, g)),
    h('span', { class: `block small ${waiting(m, g) ? 'my-turn' : 'muted'}` }, gameStatus(m, g))), icon('next'));
  const start = game => {
    const people = m.contacts().map(c => m.conversation(c.id)).sort((a, b) => b.near - a.near || b.ts - a.ts);
    if (!people.length) return ctx.go('add');
    const s = sheet(h('div', { class: 'rows' }, people.map(c => h('button', { class: 'row', onclick: () => { s.close(); invite(m, c.id, game, () => ctx.go(`chat/${c.id}`)); } }, avatar(c.id, c.name, { small: true }), h('span', { class: 'grow ellipsis' }, c.name, c.near && h('span', { class: 'near-dot', role: 'img', 'aria-label': t('Nearby') }))))), { title: t('Who would you like to play with?') });
  };
  function draw() {
    const all = m.plays(), open = all.filter(g => !g.over), over = all.filter(g => g.over).slice(0, 20), alone = !m.contacts().length;
    body.replaceChildren(...[
      open.length > 0 && section(t('Games in progress'), h('div', { class: 'rows' }, open.map(line))),
      section(open.length ? t('New game') : null, h('div', { class: 'game-cards' }, Object.values(GAMES).map(({ id, title }) => h('button', { type: 'button', class: `game-tile tile-${id}`, onclick: () => start(id) }, h('span', { class: 'game-art' }, gameArt(id)), h('span', { class: 'game-name' }, h('b', {}, t(title)), h('span', { class: 'small muted' }, t(ABOUT[id])))))),
        h('p', { class: 'muted small' }, alone ? t('Games are for two. Invite someone first.') : t('Pick a game and invite someone to play. It works over Bluetooth too.')),
        alone && h('a', { class: 'btn primary wide', href: '#/add' }, icon('qr'), t('Invite someone'))),
      over.length > 0 && section(t('Finished games'), h('div', { class: 'rows' }, over.map(line)))].filter(Boolean));
  }
  draw();
  return live(ctx, ['message', 'contacts', 'conversations', 'field'], draw, 250);
}
/** Tile on the start page: all games, with the number of matches in which someone is waiting for me */
export function gamesTile({ m }) {
  const n = h('span', { class: 'badge', hidden: true }), el = h('a', { class: 'games-tile', href: '#/games' }, icon('game'), h('span', {}, t('Games')), n);
  return { el, draw() {
    const turns = current(m).filter(g => waiting(m, g)).length, label = turns ? `${t('Games')}, ${tn(turns, 'It’s your turn in one game', 'It’s your turn in {n} games')}` : t('Games');
    n.hidden = !turns; n.textContent = turns; el.setAttribute('aria-label', label);
  } };
}
/** Games in progress on the start page: disappears when nothing is running. If there is only one or someone is waiting, it leads straight there. */
export function playsRow({ m }) {
  const mine = h('span', { class: 'grow ellipsis' }), el = h('a', { class: 'notice action', hidden: true }, icon('game'), mine, icon('down'));
  return { el, draw() {
    const open = current(m).filter(g => !resting(g)), turns = open.filter(g => waiting(m, g)).length, one = open.length === 1 || (open.length && m.awaits(open[0].id)) ? open[0] : null;
    el.hidden = !open.length; el.setAttribute('href', one ? `#/game/${one.id}` : '#/games');
    const status = one && gameStatus(m, one), named = status?.includes(m.displayName(one.conv).split(' ')[0]);
    mine.textContent = one ? `${named ? t(one.engine.title) : titled(m, one)}: ${status}` : turns ? tn(turns, 'It’s your turn in one game', 'It’s your turn in {n} games') : tn(open.length, 'One game in progress', '{n} games in progress');
  } };
}
/** Narrow row at the top of the chat: the game in progress */
export function createPlayStrip({ m }, id, quiet) {
  const el = h('a', { class: 'play-strip', hidden: true }); let sig = '';
  function draw() {
    const g = !quiet && m.isContact(id) ? current(m, id)[0] : null, status = g && gameStatus(m, g), next = g ? `${g.id} ${status}` : '';
    if (next === sig) return;
    sig = next; el.hidden = !g;
    if (!g) return;
    el.setAttribute('href', `#/game/${g.id}`); el.classList.toggle('turn', !!waiting(m, g));
    el.replaceChildren(sign(g.game), h('span', { class: 'grow ellipsis' }, h('b', {}, t(g.engine.title)), ` · ${status}`), icon('next'));
  }
  draw();
  return { el, draw };
}
/** Card in the bubble. */
export function gameCard(msg, { m, ctx }) {
  const g = m.game(msg.id);
  if (!g) return h('div', { class: 'game-card' }, h('span', { class: 'game-sign' }, sign()), h('span', { class: 'grow' }, h('b', {}, t('Unknown game')), h('span', { class: 'block small' }, t('Get the latest version of Accanto to join in.'))));
  return h('button', { type: 'button', class: `game-card ${waiting(m, g) ? 'turn' : ''}`, onclick: () => ctx.go(`game/${msg.id}`) }, h('span', { class: 'game-sign' }, sign(g.game)),
    h('span', { class: 'grow' }, h('b', {}, t(g.engine.title)), h('span', { class: 'block small' }, gameStatus(m, g))), icon('next'));
}

// --- Battleship: what the app takes care of by itself ---
const mySecret = (m, g) => { try { const { fleet, salt } = JSON.parse(m.openForMe(g.state.geheim[g.me])); return { fleet: decodeFleet(fleet), salt }; } catch { return null; } };
const busy = new Set();
/** Say at once whether a shot hit, reveal games played to the end and answers to questions: there is nothing to decide in doing so. */
async function settle(m, id) {
  const g = m.game(id);
  if (g?.game === 'talk') return show(m, g);
  if (g?.game !== 'ships' || !m.isContact(g.conv) || !g.turn || g.state.phase === 'flotte' || busy.has(id)) return;
  const mine = mySecret(m, g), said = x => x?.end ?? (g.told ? null : x?.reply), move = mine && (g.state.phase === 'zeig' ? reveal(mine.fleet, mine.salt) : said(answer(g.state, g.me, mine.fleet, mine.salt)));
  if (!move) return;
  busy.add(id);
  try { await m.playMove(id, move); } catch (e) { console.warn('Reveal', e); } finally { busy.delete(id); }
}
/** The other person has answered my question: now my answer, too, no longer needs to be hidden */
async function show(m, { id, conv, me, state }) {
  const q = state.asked.find(x => x.stage === 'answered' && x.by === me), own = q && m.isContact(conv) && !busy.has(id) && questions.mine(q, x => m.openForMe(x));
  if (!own) return;
  busy.add(id);
  try { await m.playMove(id, questions.reveal(q, own)); } catch (e) { console.warn('Reveal', e); } finally { busy.delete(id); }
}
export function watchGames(m) {
  m.addEventListener('change', ({ detail: { type, message } }) => { if (type === 'message' && ['ships', 'talk'].includes(message.game)) settle(m, message.id); });
  for (const g of m.plays()) if (g.game === 'talk') settle(m, g.id); // the app may have been closed just before
}

/** Chat below or next to the board: the same view as the conversation, only with what was written in this game */
function seat(table, id, ctx) {
  let talk = null, leave = null, at = '';
  return { leave: () => leave?.(), sit(conv) {
    if (at === conv) return;
    leave?.(); talk?.remove(); at = conv; talk = h('div', { class: 'game-chat' }); table.append(talk);
    leave = chat.render(talk, { id: conv, play: id }, ctx);
  } };
}

// --- Game screen ---
export function render(root, { id }, ctx) {
  const { m } = ctx;
  const own = SCREEN[m.game(id)?.game];
  if (own) { settle(m, id); return own.render(root, { id }, ctx, table => seat(table, id, ctx)); }
  let path = [], fleet = null, sending = false, gone = false, shown = '', fell = -Infinity;
  let step = null, all = { last: '', list: [] }; // Looking back: how many moves have been played on the board shown, null: all of them
  const bar = h('div'), body = h('div', { class: 'game' }), table = h('div', { class: 'game-table' }, page(body));
  root.append(bar, table);
  const status = h('div', { class: 'game-said', role: 'status' }), again = h('button', { type: 'button', class: 'btn primary', hidden: true, onclick: () => m.playAgain(id).then(to => ctx.go(`game/${to}`, { replace: true }), fail) });
  const top = h('div', { class: 'game-state' }, status, again), field = h('div');
  const range = h('input', { type: 'range', step: '1', 'aria-label': t('Browse the moves'), oninput: () => look(Number(range.value)) });
  const earlier = iconBtn('back', t('Previous move'), () => look(Number(range.value) - 1)), later = iconBtn('next', t('Next move'), () => look(Number(range.value) + 1));
  const latest = iconBtn('end', t('Back to the current position'), () => { look(Number(range.max)); point(); unpoint(); });
  const rewind = h('div', { class: 'rewind' }, icon('clock'), earlier, range, later, latest); // stays in place while being dragged
  function look(to) {
    fell = to === Number(step ?? range.max) + 1 ? performance.now() : -Infinity;
    step = to >= Number(range.max) ? null : Math.max(to, Number(range.min)); path = []; draw(true);
  }
  // Merely pressing the slider or the button for the current position makes the last move of the position shown stand out, until shortly after letting go
  let pointing;
  const point = () => { clearTimeout(pointing); field.classList.add('point'); }, unpoint = () => { clearTimeout(pointing); pointing = setTimeout(() => field.classList.remove('point'), 700); };
  for (const el of [range, latest]) el.addEventListener('pointerdown', () => { point(); for (const type of ['pointerup', 'pointercancel']) addEventListener(type, unpoint, { once: true }); });
  range.addEventListener('keydown', e => { if (e.key !== 'Tab') { point(); unpoint(); } });
  const beside = seat(table, id, ctx), unfit = fitKeyboard(root);

  async function play(move) {
    if (sending || step !== null) return;
    sending = true; path = [];
    try { await m.playMove(id, move); } catch (e) { fail(e); } finally { sending = false; draw(true); }
  }

  function draw(force) {
    const g = m.game(id);
    if (!g) { bar.replaceChildren(topBar(ctx, t('Game'))); return body.replaceChildren(h('div', { class: 'empty' }, h('p', {}, t('This game isn’t here anymore.')))); }
    if (g.id !== id) { // both wanted another round at once: the other invite counts
      if (!gone) { gone = true; ctx.go(`game/${g.id}`, { replace: true }); }
      return;
    }
    beside.sit(g.conv); if (!document.hidden) m.markSeen(id);
    const moves = g.moves.filter(x => x.move !== RESIGN), first = Math.min(g.game === 'ships' ? 2 : 0, moves.length); // with ships only once both fleets are in place
    if (step >= moves.length) step = null;
    const next = m.nextRound(id), theirs = next && !m.message(next.id).mine, sig = `${g.last} ${path} ${m.displayName(g.conv)} ${theirs} ${step} ${g.told?.result}`;
    if (!force && sig === shown) return;
    if (shown.split(' ')[0] !== g.last) { path = []; if (shown && step === null) fell = performance.now(); }
    shown = sig;
    const { over, state } = g, title = t(g.engine.title), foe = m.displayName(g.players[1 - g.me]);
    bar.replaceChildren(h('header', { class: 'bar' }, iconBtn('back', t('Back'), ctx.back), h('div', { class: 'title' }, h('h1', { class: 'ellipsis' }, title), h('div', { class: 'small muted ellipsis' }, t('with {name}', { name: foe }))),
      iconBtn('more', t('More'), () => menuSheet([{ icon: 'reply', label: t('Go to chat'), run: () => ctx.go(`chat/${g.conv}`) }, !over && { icon: 'close', label: t('Resign'), danger: true, run: giveUp }], { title }))));
    const now = gameStatus(m, g), reason = over && capital(t(over.reason));
    const column = [...body.querySelectorAll('.vier button')].indexOf(document.activeElement);
    if (step !== null && all.last !== g.last) all = { last: g.last, list: positions(g.engine, g.moves) };
    const past = step !== null, move = past && moves[step - 1], view = past ? { ...g, moves: moves.slice(0, step), turn: false, state: { ...all.list[step], ...(g.game === 'ships' && { fleets: state.fleets }) } } : g;
    top.style.minHeight = past ? top.style.minHeight || `${top.offsetHeight}px` : ''; // so that the board does not jump while sliding
    top.classList.toggle('turn', g.turn && !past); top.classList.toggle('over', !!over); again.hidden = !over; again.textContent = theirs ? t('Join in') : t('Play again');
    status.replaceChildren(...past ? [h('strong', {}, step > first ? t('Move {n} of {all}', { n: step - first, all: moves.length - first }) : t('Start of the game')),
      step > first && h('span', { class: 'small muted' }, `${move.player === g.me ? t('You') : foe} · ${date(move.ts, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`)].filter(Boolean)
      : [h('strong', {}, state.check && !over ? t('Check! {status}', { status: now }) : now), (theirs || (reason && reason !== now)) && h('span', { class: 'small muted' }, theirs ? t('{name} wants another game.', { name: foe }) : reason), g.game === 'ships' && !g.turn && shotLine(g.told)].filter(Boolean));
    field.replaceChildren({ ttt: ticTacToe, vier: four, dame: squares, chess: squares, ships }[g.game](view));
    rewind.hidden = moves.length === first; range.min = first; range.max = moves.length; range.value = step ?? moves.length;
    range.setAttribute('aria-valuetext', past ? status.firstChild.textContent : now); earlier.disabled = step === first; later.disabled = !past; latest.classList.toggle('idle', !past);
    if (top.parentNode !== body) body.replaceChildren(top, ...(g.game === 'ships' ? [rewind, field] : [field, rewind])); // two seas are too tall for having it below
    if (column >= 0) body.querySelectorAll('.vier button')[column].focus({ preventScroll: true });
  }
  const giveUp = async () => { if (await confirmSheet({ title: t('Resign this game?'), text: t('The other person wins.'), ok: t('Resign'), danger: true })) play(RESIGN); };

  function ticTacToe({ state, turn }) {
    return h('div', { class: 'ttt' }, state.board.map((p, i) => h('button', { type: 'button', class: `${state.line?.includes(i) ? 'win' : ''} ${state.last?.includes(i) ? 'last' : ''} p${p}`, disabled: !turn || p !== null, 'aria-label': `${t('Row {row}, column {column}', { row: Math.floor(i / 3) + 1, column: i % 3 + 1 })}${p === null ? '' : `, ${p ? t('Circle') : t('Cross')}`}`, onclick: () => play(String(i)) },
      p !== null && svg('0 0 40 40', p ? 'M20 9a11 11 0 1 0 .01 0z' : 'M10 10l20 20M30 10L10 30'))));
  }

  /** Four in a row: every column is a button. Only a piece that has just arrived falls; if it is redrawn meanwhile, it goes on falling from there. */
  function four({ engine, state, turn, me, players }) {
    const free = turn ? engine.moves(state, me) : [], since = performance.now() - fell, names = [0, 1].map(p => p === me ? t('you') : m.displayName(players[p]));
    const cells = c => Array.from({ length: ROWS }, (_, r) => r * COLUMNS + c), said = i => [names[state.board[i]], state.last?.includes(i) && t('latest'), state.line?.includes(i) && t('winning line')].filter(Boolean).join(' – ');
    return h('div', { class: 'four' }, h('div', { class: `vier ${state.line ? 'won' : ''} ${since < 1500 ? 'fresh' : ''}`, role: 'group', 'aria-label': t('Board'), vars: { '--wait': `${-Math.round(Math.min(since, 1500))}ms` } }, Array.from({ length: COLUMNS }, (_, c) => {
      const stones = cells(c).filter(i => state.board[i] !== null).reverse(), open = free.includes(String(c));
      return h('button', { type: 'button', 'aria-label': stones.length ? t('Column {n}, from the bottom: {stones}', { n: c + 1, stones: stones.map(said).join(', ') }) : t('Column {n}, empty', { n: c + 1 }), 'aria-disabled': String(!open), onclick: () => open && play(String(c)) },
        cells(c).map((i, r) => h('span', { class: `${state.line?.includes(i) ? 'win' : ''} ${state.last?.includes(i) ? 'last' : ''}`, vars: { '--rows': r + 1 } }, state.board[i] !== null && coin(state.board[i]))));
    })), h('p', { class: 'four-who small', 'aria-hidden': 'true' }, [me, 1 - me].map(p => h('span', {}, coin(p), h('span', { class: 'ellipsis' }, p === me ? t('You') : names[p])))));
  }

  /** Chess and checkers: tap a piece, then its destination. Square by square for multiple captures. */
  function squares({ game, engine, state, turn, me }) {
    const chess = game === 'chess', name = i => 'abcdefgh'[i & 7] + ((i >> 3) + 1);
    const options = (turn ? engine.moves(state, me) : []).map(move => ({ move, steps: chess ? [move.slice(0, 2), move.slice(2, 4)] : move.split(/[-x]/) }));
    const starts = p => options.filter(o => p.every((sq, i) => o.steps[i] === sq));
    const next = new Set(starts(path).map(o => o.steps[path.length])), movable = new Set(options.map(o => o.steps[0]));
    const tap = sq => {
      if (!path.length || !next.has(sq)) { path = movable.has(sq) && path[0] !== sq ? [sq] : []; return draw(); }
      const trail = [...path, sq], hits = starts(trail), full = hits.filter(o => o.steps.length === trail.length);
      if (!full.length) { path = trail; return draw(); }
      if (full.length === 1) return play(full[0].move);
      const s = sheet(h('div', { class: 'promote' }, full.map(({ move }) => h('button', { type: 'button', 'aria-label': { q: t('Queen|Chess'), r: t('Rook'), b: t('Bishop'), n: t('Knight') }[move[4]], onclick: () => { s.close(); play(move); } }, piece(me ? move[4] : move[4].toUpperCase())))), { title: t('Promote pawn to') });
    };
    const order = [...Array(64).keys()].map(i => me ? (i & ~7) + 7 - (i & 7) : (7 - (i >> 3)) * 8 + (i & 7)); // own side at the bottom
    return h('div', { class: `board ${game}`, role: 'group', 'aria-label': t('Board') }, order.map(i => {
      const sq = name(i), p = state.board[i];
      return h('button', { type: 'button', class: [(i + (i >> 3)) & 1 ? 'light' : 'dark', state.last?.includes(i) && 'last', path.includes(sq) && 'picked', path.length && next.has(sq) && 'target', !path.length && movable.has(sq) && 'movable'].filter(Boolean).join(' '),
        'aria-label': [sq, p && t((chess ? PIECE : STONE)[p]), path.length && next.has(sq) && t('possible')].filter(Boolean).join(', '), 'aria-disabled': String(!turn), onclick: () => turn && !sending && tap(sq) }, p && (chess ? piece(p) : disc(p)));
    }));
  }

  const shotLine = shot => shot && h('span', { class: `shot-said ${shot.result}` }, { wasser: t('Shot at {cell}: miss.', { cell: shot.cell.toUpperCase() }), treffer: t('Shot at {cell}: hit.', { cell: shot.cell.toUpperCase() }), versenkt: t('Shot at {cell}: a ship went down.', { cell: shot.cell.toUpperCase() }) }[shot.result]);
  let struck; // the user's last answered shot, to make the next one stand out as it arrives
  function ships({ state, turn, me, players, moves, told }) {
    if (state.phase === 'flotte' && !state.hash[me]) {
      fleet ??= randomFleet();
      return h('div', { class: 'stack' }, h('p', { class: 'muted small' }, t('These are your ships. The other person only sees them once the game is over.')), sea({ ships: fleet }),
        h('button', { class: 'btn wide', onclick: () => { fleet = randomFleet(); draw(true); } }, icon('retry'), t('Shuffle')),
        turn ? h('button', { class: 'btn primary wide', onclick: () => { const salt = bytesToHex(randomBytes(16)); play(`flotte ${commit(fleet, salt)} ${m.sealForMe(JSON.stringify({ fleet: encodeFleet(fleet), salt }))}`); } }, t('Keep them like this')) : h('p', { class: 'muted' }, t('You’ll get to place your fleet in a moment.')));
    }
    const mine = mySecret(m, { state, me }), incoming = state.shots[1 - me], pending = incoming.at(-1)?.result === null, reply = turn && pending && mine && answer(state, me, mine.fleet, mine.salt);
    const canFire = turn && state.phase === 'schuss' && mine && !reply?.end;
    const shooter = moves.findLast(x => /^(schuss|wasser|treffer|versenkt) /.test(x.move))?.player;
    const own = !turn && told ? [...state.shots[me].slice(0, -1), told] : state.shots[me], known = own.findLast(x => x.result)?.cell, fresh = step === null && struck !== undefined && known !== struck && known;
    if (step === null) struck = known ?? null;
    return h('div', { class: 'stack' }, reply && h('p', { class: 'small' }, shotLine({ cell: incoming.at(-1).cell, result: reply.reply })),
      turn && !mine && state.phase !== 'vorbei' && h('p', { class: 'danger' }, t('Your fleet can’t be read. All you can do is resign.')),
      h('h2', {}, t('{name}’s waters', { name: m.displayName(players[1 - me]) })), sea({ shots: own, ships: state.fleets[1 - me], newest: shooter === me, fresh, fire: canFire && (cell => play(!incoming.length ? `schuss ${cell}` : `${reply.reply} ${cell}`)) }),
      h('h2', {}, t('Your fleet')), sea({ shots: incoming, ships: mine?.fleet, newest: shooter === 1 - me, small: true }));
  }
  /** A sea with 10×10 squares. The user's own ships show hits at once, even before the answer has gone out. */
  function sea({ shots = [], ships: list, fire, small, newest, fresh }) {
    const at = new Map(shots.map(s => [s.cell, s])), sunk = new Set(shots.flatMap(s => s.sunk ?? [])), ship = new Set(list?.flat());
    return h('div', { class: `sea ${small ? 'small-sea' : ''} ${fire ? 'open' : ''} ${newest ? 'newest' : ''}`, role: 'group', 'aria-label': small ? t('Your fleet') : t('Sea|Board') }, [...Array(100).keys()].map(i => {
      const cell = 'abcdefghij'[i % 10] + (Math.floor(i / 10) + 1), shot = at.get(cell), result = shot && (shot.result ?? (list ? ship.has(cell) ? 'treffer' : 'wasser' : 'offen'));
      const kind = sunk.has(cell) ? 'versenkt' : result ?? '', name = [cell.toUpperCase(), kind && t(SHOT[kind]), ship.has(cell) && t('Ship')].filter(Boolean).join(', ');
      return h(fire && !shot ? 'button' : 'span', { class: `${kind} ${ship.has(cell) ? 'ship' : ''} ${shot && shot === shots.at(-1) ? 'last' : ''} ${cell === fresh ? 'struck' : ''}`, 'aria-label': name, ...(fire && !shot ? { type: 'button', onclick: () => fire(cell) } : { role: 'img' }) });
    }));
  }

  const onChange = ({ detail: { type, message } }) => { if ((type === 'message' && (message.id === id || message.type === 'game')) || ['contacts', 'moved'].includes(type)) draw(); };
  const onShow = () => draw();
  m.addEventListener('change', onChange); document.addEventListener('visibilitychange', onShow);
  draw(); settle(m, id);
  return () => { m.removeEventListener('change', onChange); document.removeEventListener('visibilitychange', onShow); beside.leave(); unfit(); };
}

// --- Pieces ---
const FOOT = 'M9 29h22v5H9z', DISC = 'M20 7a13 13 0 1 0 .01 0zM20 13a7 7 0 1 0 .01 0z', CROWN = 'M13 25l-2-10 5 4 4-7 4 7 5-4-2 10z';
const PIECES = {
  p: `M20 8a5.5 5.5 0 0 1 3.6 9.6c3 2 4.4 5.9 4.9 9.400h-17c.5-3.5 1.9-7.4 4.9-9.400A5.5 5.5 0 0 1 20 8z${FOOT}`,
  r: `M10 7h5v4h2.500V7h5v4H25V7h5v8l-3 3v9H13v-9l-3-3z${FOOT}`,
  n: `M13 27c0-6 5-7 5-12l-5 3.5-3.5-4L17 7l1-3.5 3 3c7 1 10 9 9 20.500z${FOOT}`,
  b: `M20 4a2.2 2.2 0 0 1 1.5 3.800c4 2.6 6 6.2 6 9.7 0 3-1.5 5-3.5 6.500l1 3H15l1-3c-2-1.5-3.5-3.5-3.5-6.5 0-3.5 2-7.1 6-9.700A2.2 2.2 0 0 1 20 4z${FOOT}`,
  q: `M7 11l6 7 1-11 6 10 6-10 1 11 6-7-3 16H10z${FOOT}`,
  k: `M18.5 4h3v3h3v3h-3v3.500c6-3 11 0 11 5 0 4-3 5.5-4 8.500h-17c-1-3-4-4.5-4-8.5 0-5 5-8 11-5V10h-3V7h3z${FOOT}`,
};
const PIECE = {
  P: tk('White pawn'), R: tk('White rook'), N: tk('White knight'), B: tk('White bishop'), Q: tk('White queen'), K: tk('White king'),
  p: tk('Black pawn'), r: tk('Black rook'), n: tk('Black knight'), b: tk('Black bishop'), q: tk('Black queen'), k: tk('Black king'),
};
const STONE = { w: tk('Light piece'), W: tk('Light king'), b: tk('Dark piece'), B: tk('Dark king') };
const SHOT = { wasser: tk('miss'), treffer: tk('hit'), versenkt: tk('sunk'), offen: tk('waiting') };
const colored = (el, white) => { el.setAttribute('class', `piece ${white ? 'white' : 'black'}`); return el; };
const piece = p => colored(svg('0 0 40 40', PIECES[p.toLowerCase()]), p === p.toUpperCase());
const disc = p => colored(svg('0 0 40 40', 'M20 5a15 15 0 1 0 .01 0z', p === p.toUpperCase() ? CROWN : 'M20 11a9 9 0 1 0 .01 0z'), p.toLowerCase() === 'w');
/** Piece in four in a row: ring for whoever starts, otherwise a dot */
const coin = p => { const el = svg('0 0 40 40', 'M20 4a16 16 0 1 0 .01 0z', p ? 'M20 14.500a5.500 5.500 0 1 0 .01 0z' : 'M20 11a9 9 0 1 0 .01 0z'); el.setAttribute('class', `coin p${p}`); return el; };
