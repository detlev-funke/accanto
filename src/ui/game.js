// Spiele: Karte im Chat, Auswahl und Spielbildschirm. Regeln in src/games, Züge verschickt der Messenger.
import { GAMES } from '../games/index.js';
import { RESIGN } from '../core/play.js';
import { bytesToHex, randomBytes } from '../core/bytes.js';
import { COLUMNS, ROWS } from '../games/vier.js';
import { answer, commit, decodeFleet, encodeFleet, randomFleet, reveal } from '../games/ships.js';
import { avatar, confirmSheet, gameStatus, h, icon, iconBtn, menuSheet, sheet, toast } from './dom.js';
import { capital, t, tk, tn } from './lang.js';
import { live, page, section, topBar } from './parts.js';
import { gameArt } from './game-art.js';
import * as pong from './pong.js';

const ABOUT = {
  pong: tk('Zu zweit gleichzeitig. Wer zuerst 7 Punkte hat, gewinnt.'),
  ttt: tk('Drei in einer Reihe, schnell gespielt.'), dame: tk('Schlagen ist Pflicht. Deutsche Regeln.'),
  vier: tk('Vier Steine in eine Reihe. Sie fallen immer nach unten.'),
  chess: tk('Alle Regeln, auch Rochade und en passant.'), ships: tk('Verdeckte Flotten. Schummeln fliegt am Ende auf.'),
};
const fail = e => toast(t(e.message));
const SVG = 'http://www.w3.org/2000/svg';
const svg = (box, ...paths) => { const el = document.createElementNS(SVG, 'svg'); el.setAttribute('viewBox', box); el.setAttribute('aria-hidden', 'true'); for (const d of paths) { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); el.append(p); } return el; };

/** Lädt ein. Bei Pong geht es gleich aufs Spielfeld, denn dort treffen sich beide; sonst done(). */
const invite = (m, conv, game, done) => GAMES[game].live ? pong.meet(m, conv).then(id => { location.hash = `#/game/${id}`; }, fail) : m.invitePlay(conv, game).then(done, fail);
/** Blatt mit allen Spielen; done() nach dem Einladen. */
export function pickGame(m, conv, done) {
  const s = sheet(h('div', { class: 'rows' }, Object.values(GAMES).map(({ id, title }) => h('button', { class: 'row', onclick: () => { s.close(); invite(m, conv, id, done); } },
    h('span', { class: 'game-art small-art' }, gameArt(id)), h('span', { class: 'grow' }, t(title), h('span', { class: 'block muted small' }, t(ABOUT[id])))))), { title: t('Spiel aussuchen') });
}
/** Alle Spiele als kleine Karten, ein Tipp lädt ein. */
export const gameTiles = (m, conv, done) => h('div', { class: 'mini-games' }, Object.values(GAMES).map(({ id, title }) => h('button', { type: 'button', class: `mini-game tile-${id}`, onclick: () => invite(m, conv, id, done) }, h('span', { class: 'game-art' }, gameArt(id)), h('span', { class: 'mini-name' }, t(title)))));
const sign = id => svg('0 0 40 40', { pong: 'M10 9h14M16 31h14M27 20a3 3 0 1 0 .01 0z', ttt: 'M8 8l10 10M18 8L8 18M31 22a6 6 0 1 0 .01 0zM20 4v32M4 20h32', dame: DISC, vier: 'M4 8v27h32V8M11 24a4 4 0 1 0 .01 0zM29 24a4 4 0 1 0 .01 0zM20 24a4 4 0 1 0 .01 0zM20 12a4 4 0 1 0 .01 0z', chess: PIECES.n, ships: 'M5 24h30l-4 8H9zM12 24v-6h7v-7h3v7h6v6z' }[id] ?? DISC);


const titled = (m, g) => t('{game} mit {name}', { game: t(g.engine.title), name: m.displayName(g.conv) });
const waiting = (m, g) => g.turn || (!g.over && m.awaits(g.id));
/** Laufende Partien, zuerst die, bei der gerade jemand auf dem Spielfeld wartet. Im Chat verblasst Unbeantwortetes nach drei Tagen. */
const current = (m, conv) => m.plays().filter(g => !g.over && (!conv || (g.conv === conv && (waiting(m, g) || Date.now() / 1000 - (g.moves.at(-1)?.ts ?? m.message(g.id).ts) < 3 * 86400))))
  .sort((a, b) => m.awaits(b.id) - m.awaits(a.id));

/** Übersicht: laufende Partien, alle Spiele als Karten, die letzten beendeten. */
export function renderAll(root, _params, ctx) {
  const { m } = ctx, scroll = page(), body = scroll.firstChild;
  root.append(topBar(ctx, t('Spiele')), scroll);
  const line = g => h('a', { class: 'row', href: `#/game/${g.id}` }, h('span', { class: 'game-art small-art' }, gameArt(g.game)), h('span', { class: 'grow' }, h('b', { class: 'block ellipsis' }, titled(m, g)),
    h('span', { class: `block small ${waiting(m, g) ? 'my-turn' : 'muted'}` }, gameStatus(m, g))), icon('next'));
  const start = game => {
    const people = m.contacts().map(c => m.conversation(c.id)).sort((a, b) => b.near - a.near || b.ts - a.ts);
    if (!people.length) return ctx.go('add');
    const s = sheet(h('div', { class: 'rows' }, people.map(c => h('button', { class: 'row', onclick: () => { s.close(); invite(m, c.id, game, () => ctx.go(`chat/${c.id}`)); } }, avatar(c.id, c.name, { small: true }), h('span', { class: 'grow ellipsis' }, c.name, c.near && h('span', { class: 'near-dot', role: 'img', 'aria-label': t('In der Nähe') }))))), { title: t('Mit wem möchtest du spielen?') });
  };
  function draw() {
    const all = m.plays(), open = all.filter(g => !g.over), over = all.filter(g => g.over).slice(0, 20), alone = !m.contacts().length;
    body.replaceChildren(...[
      open.length > 0 && section(t('Laufende Partien'), h('div', { class: 'rows' }, open.map(line))),
      section(open.length ? t('Neue Partie') : null, h('div', { class: 'game-cards' }, Object.values(GAMES).map(({ id, title }) => h('button', { type: 'button', class: `game-tile tile-${id}`, onclick: () => start(id) }, h('span', { class: 'game-art' }, gameArt(id)), h('span', { class: 'game-name' }, h('b', {}, t(title)), h('span', { class: 'small muted' }, t(ABOUT[id])))))),
        h('p', { class: 'muted small' }, alone ? t('Gespielt wird zu zweit. Lade zuerst jemanden ein.') : t('Such dir ein Spiel aus und lade jemanden dazu ein. Das geht auch über Bluetooth.')),
        alone && h('a', { class: 'btn primary wide', href: '#/add' }, icon('qr'), t('Jemanden einladen'))),
      over.length > 0 && section(t('Beendete Partien'), h('div', { class: 'rows' }, over.map(line)))].filter(Boolean));
  }
  draw();
  return live(ctx, ['message', 'contacts', 'conversations', 'field'], draw, 250);
}
/** Für die Kopfzeile der Startseite: alle Spiele, mit der Zahl der Partien, in denen jemand auf mich wartet */
export function gamesButton({ m, go }) {
  const n = h('span', { class: 'badge', hidden: true }), el = iconBtn('game', t('Spiele'), () => go('games'), { class: 'icon-btn games-btn' });
  el.append(n);
  return { el, draw() {
    const turns = current(m).filter(g => waiting(m, g)).length, label = turns ? `${t('Spiele')}, ${tn(turns, 'Du bist in einer Partie dran', 'Du bist in {n} Partien dran')}` : t('Spiele');
    n.hidden = !turns; n.textContent = turns; el.setAttribute('aria-label', label); el.title = label;
  } };
}
/** Laufende Partien auf der Startseite: verschwindet, wenn nichts läuft. Gibt es nur eine oder wartet jemand, geht es direkt dorthin. */
export function playsRow({ m }) {
  const mine = h('span', { class: 'grow ellipsis' }), el = h('a', { class: 'notice action', hidden: true }, icon('game'), mine, icon('down'));
  return { el, draw() {
    const open = current(m), turns = open.filter(g => waiting(m, g)).length, one = open.length === 1 || (open.length && m.awaits(open[0].id)) ? open[0] : null;
    el.hidden = !open.length; el.setAttribute('href', one ? `#/game/${one.id}` : '#/games');
    const status = one && gameStatus(m, one), named = status?.includes(m.displayName(one.conv).split(' ')[0]);
    mine.textContent = one ? `${named ? t(one.engine.title) : titled(m, one)}: ${status}` : turns ? tn(turns, 'Du bist in einer Partie dran', 'Du bist in {n} Partien dran') : tn(open.length, 'Eine Partie läuft', '{n} Partien laufen');
  } };
}
/** Schmale Zeile oben im Chat: die laufende Partie */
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
/** Karte in der Blase. */
export function gameCard(msg, { m, ctx }) {
  const g = m.game(msg.id);
  if (!g) return h('div', { class: 'game-card' }, h('span', { class: 'game-sign' }, sign()), h('span', { class: 'grow' }, h('b', {}, t('Unbekanntes Spiel')), h('span', { class: 'block small' }, t('Mit der neuesten Fassung von Accanto kannst du mitspielen.'))));
  return h('button', { type: 'button', class: `game-card ${waiting(m, g) ? 'turn' : ''}`, onclick: () => ctx.go(`game/${msg.id}`) }, h('span', { class: 'game-sign' }, sign(g.game)),
    h('span', { class: 'grow' }, h('b', {}, t(g.engine.title)), h('span', { class: 'block small' }, gameStatus(m, g))), icon('next'));
}

// --- Schiffe versenken: Was die App von selbst erledigt ---
const mySecret = (m, g) => { try { const { fleet, salt } = JSON.parse(m.openForMe(g.state.geheim[g.me])); return { fleet: decodeFleet(fleet), salt }; } catch { return null; } };
const busy = new Set();
/** Zu Ende gebrachte Partien aufdecken: Dabei gibt es nichts zu entscheiden. */
async function settle(m, id) {
  const g = m.game(id);
  if (g?.game !== 'ships' || !m.isContact(g.conv) || !g.turn || g.state.phase === 'flotte' || busy.has(id)) return;
  const mine = mySecret(m, g), move = mine && (g.state.phase === 'zeig' ? reveal(mine.fleet, mine.salt) : answer(g.state, g.me, mine.fleet, mine.salt)?.end);
  if (!move) return;
  busy.add(id);
  try { await m.playMove(id, move); } catch (e) { console.warn('Aufdecken', e); } finally { busy.delete(id); }
}
export function watchGames(m) { m.addEventListener('change', ({ detail: { type, message } }) => { if (type === 'message' && message.game === 'ships') settle(m, message.id); }); }

// --- Spielbildschirm ---
export function render(root, { id }, ctx) {
  const { m } = ctx;
  if (m.game(id)?.engine.live) return pong.render(root, { id }, ctx);
  let path = [], fleet = null, sending = false, shown = '', fell = -Infinity;
  const bar = h('div'), body = h('div', { class: 'game' });
  root.append(bar, page(body));

  async function play(move) {
    if (sending) return;
    sending = true; path = [];
    try { await m.playMove(id, move); } catch (e) { fail(e); } finally { sending = false; draw(true); }
  }

  function draw(force) {
    const g = m.game(id);
    if (!g) { bar.replaceChildren(topBar(ctx, t('Spiel'))); return body.replaceChildren(h('div', { class: 'empty' }, h('p', {}, t('Dieses Spiel gibt es hier nicht mehr.')))); }
    if (!document.hidden) m.markSeen(id);
    const sig = `${g.last} ${path} ${m.displayName(g.conv)}`;
    if (!force && sig === shown) return;
    if (shown.split(' ')[0] !== g.last) { path = []; if (shown) fell = performance.now(); }
    shown = sig;
    const { over, state } = g, title = t(g.engine.title), foe = m.displayName(g.players[1 - g.me]);
    bar.replaceChildren(h('header', { class: 'bar' }, iconBtn('back', t('Zurück'), ctx.back), h('div', { class: 'title' }, h('h1', { class: 'ellipsis' }, title), h('div', { class: 'small muted ellipsis' }, t('mit {name}', { name: foe }))),
      iconBtn('more', t('Mehr'), () => menuSheet([{ icon: 'reply', label: t('Zum Chat'), run: () => ctx.go(`chat/${g.conv}`) }, !over && { icon: 'close', label: t('Aufgeben'), danger: true, run: giveUp }], { title }))));
    const status = gameStatus(m, g), reason = over && capital(t(over.reason));
    const column = [...body.querySelectorAll('.vier button')].indexOf(document.activeElement);
    body.replaceChildren(h('div', { class: `game-state ${g.turn ? 'turn' : ''}`, role: 'status' }, h('strong', {}, state.check && !over ? t('Schach! {status}', { status }) : status), reason && reason !== status && h('span', { class: 'small muted' }, reason)),
      { ttt: ticTacToe, vier: four, dame: squares, chess: squares, ships }[g.game](g),
      ...(!over ? [] : [h('button', { class: 'btn primary wide', onclick: () => m.invitePlay(g.conv, g.game).then(msg => ctx.go(`game/${msg.id}`, { replace: true }), fail) }, t('Noch eine Partie'))]));
    if (column >= 0) body.querySelectorAll('.vier button')[column].focus({ preventScroll: true });
  }
  const giveUp = async () => { if (await confirmSheet({ title: t('Partie aufgeben?'), text: t('Damit gewinnt die andere Person.'), ok: t('Aufgeben'), danger: true })) play(RESIGN); };

  function ticTacToe({ state, turn }) {
    return h('div', { class: 'ttt' }, state.board.map((p, i) => h('button', { type: 'button', class: `${state.line?.includes(i) ? 'win' : ''} ${state.last?.includes(i) ? 'last' : ''} p${p}`, disabled: !turn || p !== null, 'aria-label': `${t('Reihe {row}, Spalte {column}', { row: Math.floor(i / 3) + 1, column: i % 3 + 1 })}${p === null ? '' : `, ${p ? t('Kreis') : t('Kreuz')}`}`, onclick: () => play(String(i)) },
      p !== null && svg('0 0 40 40', p ? 'M20 9a11 11 0 1 0 .01 0z' : 'M10 10l20 20M30 10L10 30'))));
  }

  /** Vier gewinnt: Jede Spalte ist eine Taste. Nur ein eben gekommener Stein fällt; wird währenddessen neu gezeichnet, fällt er von dort weiter. */
  function four({ engine, state, turn, me, players }) {
    const free = turn ? engine.moves(state, me) : [], since = performance.now() - fell, names = [0, 1].map(p => p === me ? t('du') : m.displayName(players[p]));
    const cells = c => Array.from({ length: ROWS }, (_, r) => r * COLUMNS + c), said = i => [names[state.board[i]], state.last?.includes(i) && t('zuletzt'), state.line?.includes(i) && t('Gewinnreihe')].filter(Boolean).join(' – ');
    return h('div', { class: 'four' }, h('div', { class: `vier ${state.line ? 'won' : ''} ${since < 1500 ? 'fresh' : ''}`, role: 'group', 'aria-label': t('Spielbrett'), vars: { '--wait': `${-Math.round(Math.min(since, 1500))}ms` } }, Array.from({ length: COLUMNS }, (_, c) => {
      const stones = cells(c).filter(i => state.board[i] !== null).reverse(), open = free.includes(String(c));
      return h('button', { type: 'button', 'aria-label': stones.length ? t('Spalte {n}, von unten: {stones}', { n: c + 1, stones: stones.map(said).join(', ') }) : t('Spalte {n}, leer', { n: c + 1 }), 'aria-disabled': String(!open), onclick: () => open && play(String(c)) },
        cells(c).map((i, r) => h('span', { class: `${state.line?.includes(i) ? 'win' : ''} ${state.last?.includes(i) ? 'last' : ''}`, vars: { '--rows': r + 1 } }, state.board[i] !== null && coin(state.board[i]))));
    })), h('p', { class: 'four-who small', 'aria-hidden': 'true' }, [me, 1 - me].map(p => h('span', {}, coin(p), h('span', { class: 'ellipsis' }, p === me ? t('Du') : names[p])))));
  }

  /** Schach und Dame: Figur antippen, dann ihr Ziel. Bei Mehrfachschlägen Feld für Feld. */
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
      const s = sheet(h('div', { class: 'promote' }, full.map(({ move }) => h('button', { type: 'button', 'aria-label': { q: t('Dame|Figur'), r: t('Turm'), b: t('Läufer'), n: t('Springer') }[move[4]], onclick: () => { s.close(); play(move); } }, piece(me ? move[4] : move[4].toUpperCase())))), { title: t('Bauer wird zu') });
    };
    const order = [...Array(64).keys()].map(i => me ? (i & ~7) + 7 - (i & 7) : (7 - (i >> 3)) * 8 + (i & 7)); // eigene Seite unten
    return h('div', { class: `board ${game}`, role: 'group', 'aria-label': t('Spielbrett') }, order.map(i => {
      const sq = name(i), p = state.board[i];
      return h('button', { type: 'button', class: [(i + (i >> 3)) & 1 ? 'light' : 'dark', state.last?.includes(i) && 'last', path.includes(sq) && 'picked', path.length && next.has(sq) && 'target', !path.length && movable.has(sq) && 'movable'].filter(Boolean).join(' '),
        'aria-label': [sq, p && t((chess ? PIECE : STONE)[p]), path.length && next.has(sq) && t('möglich')].filter(Boolean).join(', '), 'aria-disabled': String(!turn), onclick: () => turn && !sending && tap(sq) }, p && (chess ? piece(p) : disc(p)));
    }));
  }

  function ships({ state, turn, me, players }) {
    if (state.phase === 'flotte' && !state.hash[me]) {
      fleet ??= randomFleet();
      return h('div', { class: 'stack' }, h('p', { class: 'muted small' }, t('So stehen deine Schiffe. Die andere Person sieht sie erst, wenn die Partie vorbei ist.')), sea({ ships: fleet }),
        h('button', { class: 'btn wide', onclick: () => { fleet = randomFleet(); draw(true); } }, icon('retry'), t('Anders aufstellen')),
        turn ? h('button', { class: 'btn primary wide', onclick: () => { const salt = bytesToHex(randomBytes(16)); play(`flotte ${commit(fleet, salt)} ${m.sealForMe(JSON.stringify({ fleet: encodeFleet(fleet), salt }))}`); } }, t('So bleiben sie stehen')) : h('p', { class: 'muted' }, t('Gleich kannst du deine Flotte aufstellen.')));
    }
    const mine = mySecret(m, { state, me }), incoming = state.shots[1 - me], pending = incoming.at(-1)?.result === null, reply = turn && pending && mine && answer(state, me, mine.fleet, mine.salt);
    const canFire = turn && state.phase === 'schuss' && mine && !reply?.end;
    const cell = incoming.at(-1)?.cell.toUpperCase(), said = reply && { wasser: t('Schuss auf {cell}: daneben.', { cell }), treffer: t('Schuss auf {cell}: getroffen.', { cell }), versenkt: t('Schuss auf {cell}: ein Schiff versenkt.', { cell }) }[reply.reply];
    return h('div', { class: 'stack' }, said && h('p', { class: 'small' }, said),
      turn && !mine && state.phase !== 'vorbei' && h('p', { class: 'danger' }, t('Deine Aufstellung lässt sich nicht lesen. Du kannst nur aufgeben.')),
      h('h2', {}, t('Bei {name}', { name: m.displayName(players[1 - me]) })), sea({ shots: state.shots[me], ships: state.fleets[1 - me], fire: canFire && (cell => play(!incoming.length ? `schuss ${cell}` : `${reply.reply} ${cell}`)) }),
      h('h2', {}, t('Deine Flotte')), sea({ shots: incoming, ships: mine?.fleet, small: true }));
  }
  /** Ein Meer mit 10×10 Feldern. Eigene Schiffe zeigen Treffer sofort, auch bevor die Antwort raus ist. */
  function sea({ shots = [], ships: list, fire, small }) {
    const at = new Map(shots.map(s => [s.cell, s])), sunk = new Set(shots.flatMap(s => s.sunk ?? [])), ship = new Set(list?.flat());
    return h('div', { class: `sea ${small ? 'small-sea' : ''} ${fire ? 'open' : ''}`, role: 'group', 'aria-label': small ? t('Deine Flotte') : t('Meer|Spielfeld') }, [...Array(100).keys()].map(i => {
      const cell = 'abcdefghij'[i % 10] + (Math.floor(i / 10) + 1), shot = at.get(cell), result = shot && (shot.result ?? (list ? ship.has(cell) ? 'treffer' : 'wasser' : 'offen'));
      const kind = sunk.has(cell) ? 'versenkt' : result ?? '', name = [cell.toUpperCase(), kind && t(SHOT[kind]), ship.has(cell) && t('Schiff')].filter(Boolean).join(', ');
      return h(fire && !shot ? 'button' : 'span', { class: `${kind} ${ship.has(cell) ? 'ship' : ''} ${shot && shot === shots.at(-1) ? 'last' : ''}`, 'aria-label': name, ...(fire && !shot ? { type: 'button', onclick: () => fire(cell) } : { role: 'img' }) });
    }));
  }

  const onChange = ({ detail: { type, message } }) => { if ((type === 'message' && message.id === id) || type === 'contacts') draw(); };
  const onShow = () => draw();
  m.addEventListener('change', onChange); document.addEventListener('visibilitychange', onShow);
  draw(); settle(m, id);
  return () => { m.removeEventListener('change', onChange); document.removeEventListener('visibilitychange', onShow); };
}

// --- Figuren ---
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
  P: tk('Bauer weiß'), R: tk('Turm weiß'), N: tk('Springer weiß'), B: tk('Läufer weiß'), Q: tk('Dame weiß'), K: tk('König weiß'),
  p: tk('Bauer schwarz'), r: tk('Turm schwarz'), n: tk('Springer schwarz'), b: tk('Läufer schwarz'), q: tk('Dame schwarz'), k: tk('König schwarz'),
};
const STONE = { w: tk('Stein hell'), W: tk('Dame hell'), b: tk('Stein dunkel'), B: tk('Dame dunkel') };
const SHOT = { wasser: tk('wasser'), treffer: tk('treffer'), versenkt: tk('versenkt'), offen: tk('offen') };
const colored = (el, white) => { el.setAttribute('class', `piece ${white ? 'white' : 'black'}`); return el; };
const piece = p => colored(svg('0 0 40 40', PIECES[p.toLowerCase()]), p === p.toUpperCase());
const disc = p => colored(svg('0 0 40 40', 'M20 5a15 15 0 1 0 .01 0z', p === p.toUpperCase() ? CROWN : 'M20 11a9 9 0 1 0 .01 0z'), p.toLowerCase() === 'w');
/** Stein bei Vier gewinnt: Ring für den, der beginnt, sonst Punkt */
const coin = p => { const el = svg('0 0 40 40', 'M20 4a16 16 0 1 0 .01 0z', p ? 'M20 14.500a5.500 5.500 0 1 0 .01 0z' : 'M20 11a9 9 0 1 0 .01 0z'); el.setAttribute('class', `coin p${p}`); return el; };
