// Battleships on 10×10 with 1×5, 2×4, 3×3, 4×2; ships do not touch, not even at corners. Strictly alternating:
//   'flotte <hash> <geheim>'     both commit without showing anything
//   'schuss <feld>'              only the very first shot
//   '<antwort> <feld>'           wasser | treffer | versenkt for the other's last shot, plus the player's own
//   '<antwort>'                  the answer alone, sent at once by the other app so that nobody has to wait for the next shot. No move of its own:
//                                it still belongs in front of the next shot, and only that counts
//   'ende <salt> <flotte>'       instead of an answer when the last ship falls: the loser reveals
//   'zeig <salt> <flotte>'       the winner reveals. Only now is the result final.
// What is revealed is checked against the commitment and all answers. Whoever lied loses.
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '../core/bytes.js';

const FLEET = [5, 4, 4, 3, 3, 3, 2, 2, 2, 2], AFLOAT = 30;
const CELLS = [...Array(100).keys()].map(i => 'abcdefghij'[i % 10] + (Math.floor(i / 10) + 1)), INDEX = new Map(CELLS.map((name, i) => [name, i]));

// All conceivable ship placements. Code: start, direction (h: a→j, v: 1→10), length, e.g. 'a1h5'. halo: squares all around that must stay free.
const PLACES = new Map();
for (const size of [5, 4, 3, 2]) for (let i = 0; i < 100; i++) for (const dir of ['h', 'v']) {
  if ((dir === 'h' ? i % 10 : Math.floor(i / 10)) + size > 10) continue;
  const cells = Array.from({ length: size }, (_, k) => i + k * (dir === 'h' ? 1 : 10));
  const near = (a, b) => Math.abs(a % 10 - b % 10) < 2 && Math.abs(Math.floor(a / 10) - Math.floor(b / 10)) < 2;
  PLACES.set(`${CELLS[i]}${dir}${size}`, { size, cells, halo: [...INDEX.values()].filter(c => !cells.includes(c) && cells.some(s => near(c, s))) });
}
const ALL = [...PLACES.values()];

// --- Fleet: list of ships, each a list of squares, e.g. [['a1', 'b1'], …] ---
function shortShip(ship) {
  if (!Array.isArray(ship) || ship.length < 2 || ship.length > 5) return null;
  const cells = Array.from(ship, name => INDEX.get(name) ?? -1).sort((a, b) => a - b), short = `${CELLS[cells[0]]}${cells[1] - cells[0] === 1 ? 'h' : 'v'}${cells.length}`;
  return PLACES.get(short)?.cells.every((c, i) => c === cells[i]) ? short : null;
}
function shorten(fleet) {
  if (!Array.isArray(fleet) || fleet.length !== FLEET.length) return null;
  const ships = Array.from(fleet, shortShip);
  if (ships.includes(null)) return null;
  const places = ships.map(s => PLACES.get(s)), taken = new Set();
  if (places.map(p => p.size).sort((a, b) => b - a).join() !== FLEET.join()) return null;
  for (const { cells, halo } of places) {
    if (cells.some(c => taken.has(c))) return null;
    for (const c of [...cells, ...halo]) taken.add(c);
  }
  return ships.sort((a, b) => PLACES.get(a).cells[0] - PLACES.get(b).cells[0]).join();
}
export const validFleet = fleet => shorten(fleet) !== null;
export function encodeFleet(fleet) {
  const text = shorten(fleet);
  if (text === null) throw new Error('Invalid fleet');
  return text;
}
/** null if the fleet is invalid or not written exactly as by encodeFleet */
export function decodeFleet(text) {
  if (typeof text !== 'string' || text.length > 80) return null;
  const fleet = text.split(',').map(s => PLACES.get(s)?.cells.map(c => CELLS[c]));
  return shorten(fleet) === text ? fleet : null;
}
export function randomFleet(rnd = Math.random) {
  for (;;) {
    let free = ALL; const fleet = [];
    for (const size of FLEET) {
      const fits = free.filter(p => p.size === size), ship = fits[Math.floor(rnd() * fits.length)];
      if (!ship) break;
      fleet.push(ship.cells.map(c => CELLS[c]));
      free = free.filter(p => !p.cells.some(c => ship.cells.includes(c) || ship.halo.includes(c)));
    }
    if (fleet.length === FLEET.length) return decodeFleet(encodeFleet(fleet));
  }
}

// --- Committing and revealing ---
const SALT = '[A-Za-z0-9+/=_-]{16,128}', FIELD = '[a-j](?:10|[1-9])', SHIP = `${FIELD}[hv][2-5]`;
const seal = (text, salt) => bytesToHex(sha256(utf8ToBytes(`${salt}|${text}`)));
const checkSalt = salt => { if (typeof salt !== 'string' || !new RegExp(`^${SALT}$`).test(salt)) throw new Error('Invalid salt'); return salt; };
/** salt: 16–128 characters of hex, Base64 or Base64url, random and secret until the reveal */
export const commit = (fleet, salt) => seal(encodeFleet(fleet), checkSalt(salt));
export const reveal = (fleet, salt) => `zeig ${checkSalt(salt)} ${encodeFleet(fleet)}`;

/** The honest answer to the nth shot */
function truth(fleet, shots, n) {
  const ship = fleet.find(s => s.includes(shots[n].cell));
  return !ship ? 'wasser' : ship.every(c => shots.slice(0, n + 1).some(s => s.cell === c)) ? 'versenkt' : 'treffer';
}
/** Answer to the other's open shot. null if none is open or fleet and salt do not match the player's own commitment */
export function answer(state, player, fleet, salt) {
  const shots = state.shots[1 - player];
  if (state.phase !== 'schuss' || state.turn !== player || !shots.length || !validFleet(fleet) || commit(fleet, salt) !== state.hash[player]) return null;
  const reply = truth(fleet, shots, shots.length - 1), sunk = reply === 'versenkt' ? fleet.find(s => s.includes(shots.at(-1).cell)) : [];
  return fleet.flat().every(c => shots.some(s => s.cell === c)) ? { end: `ende ${salt} ${encodeFleet(fleet)}`, sunk } : { reply, sunk };
}
/** What is wrong with the reveal, otherwise null */
function lie(hash, salt, text, shots) {
  if (seal(text, salt) !== hash) return 'Cheated: the fleet isn’t the one placed at the start';
  const fleet = decodeFleet(text);
  if (!fleet) return 'Cheated: invalid fleet';
  return shots.every((s, n) => s.result === truth(fleet, shots, n)) ? null : 'Cheated: false answer';
}

// --- What can be ruled out even without a reveal ---
const WATER = 1, HIT = 2, SUNK = 3;
function chart(shots) {
  const sea = Array(100).fill(0), left = [...FLEET];
  for (const { cell, result, sunk } of shots) {
    if (result === 'versenkt') { for (const c of sunk) sea[INDEX.get(c)] = SUNK; left.splice(left.indexOf(sunk.length), 1); }
    else if (result) sea[INDEX.get(cell)] = result === 'wasser' ? WATER : HIT;
  }
  return { sea, left };
}
/** Enters the answer to the last shot. null if no permitted fleet could answer like that */
function reported(shots, result) {
  const last = shots.at(-1), before = shots.slice(0, -1), shot = { cell: last.cell, result };
  if (result === 'versenkt') {
    const { sea, left } = chart(before); sea[INDEX.get(last.cell)] = HIT;
    // Because ships do not touch, it is exactly the run of connected hits.
    const ship = ALL.find(p => left.includes(p.size) && p.cells.includes(INDEX.get(last.cell)) && p.cells.every(c => sea[c] === HIT) && !p.halo.some(c => sea[c] >= HIT));
    if (!ship) return null;
    shot.sunk = ship.cells.map(c => CELLS[c]);
  }
  const all = [...before, shot], { sea, left } = chart(all), hits = all.filter(s => s.result !== 'wasser').length;
  // Every ship still afloat has at least one intact square, and there must be room for each.
  if (hits > AFLOAT - left.length) return null;
  const fits = ALL.filter(p => left.includes(p.size) && p.cells.every(c => sea[c] === 0 || sea[c] === HIT) && p.cells.some(c => sea[c] === 0) && !p.halo.some(c => sea[c] >= HIT));
  const reach = new Set(fits.flatMap(p => p.cells));
  if (reach.size < left.reduce((a, b) => a + b, 0)) return null;
  return left.every(size => fits.some(p => p.size === size)) && sea.every((s, c) => s !== HIT || reach.has(c)) ? { all, left } : null;
}

const COMMIT = /^flotte ([0-9a-f]{64}) ([A-Za-z0-9+/=]{1,2000})$/, FIRST = new RegExp(`^schuss (${FIELD})$`);
const NEXT = new RegExp(`^(wasser|treffer|versenkt) (${FIELD})$`), SHOW = new RegExp(`^(ende|zeig) (${SALT}) (${SHIP}(?:,${SHIP}){9})$`);
const put = (pair, player, value) => pair.map((x, i) => i === player ? value : x);

export default {
  id: 'ships', title: 'Battleship',
  start: () => ({ turn: 0, over: null, phase: 'flotte', shots: [[], []], hash: [null, null], geheim: [null, null], fleets: [null, null] }),
  /** Possible target squares, the answer still goes in front */
  moves: (state, player) => state.phase !== 'schuss' || player !== state.turn ? [] : CELLS.filter(c => !state.shots[player].some(s => s.cell === c)),
  /** The answer sent ahead for the open shot → { cell, result, sunk }, or null if it cannot be true */
  tell({ phase, turn, shots }, move) {
    const open = shots[1 - turn];
    return phase === 'schuss' && open.length && ['wasser', 'treffer', 'versenkt'].includes(move) ? reported(open, move)?.all.at(-1) ?? null : null;
  },
  play(state, player, move) {
    if (state.over || player !== state.turn || typeof move !== 'string' || move.length > 2100) return null;
    const { phase, shots } = state, other = 1 - player, theirs = shots[other], next = { ...state, turn: other };
    const fire = (cell, list) => shots[player].some(s => s.cell === cell) ? null : { ...next, shots: put(put(shots, other, list), player, [...shots[player], { cell, result: null }]) };
    let m;
    if (phase === 'flotte') {
      if (!(m = COMMIT.exec(move)) || state.hash.includes(m[1])) return null; // something copied is not a commitment
      return { ...next, phase: player ? 'schuss' : 'flotte', hash: put(state.hash, player, m[1]), geheim: put(state.geheim, player, m[2]) };
    }
    if (phase === 'schuss' && !theirs.length) return (m = FIRST.exec(move)) && fire(m[1], theirs);
    if (phase === 'schuss' && (m = NEXT.exec(move))) {
      const told = reported(theirs, m[1]);
      return told?.left.length ? fire(m[2], told.all) : null; // For the last ship only 'ende' is valid
    }
    if (!(m = SHOW.exec(move)) || m[1] !== (phase === 'zeig' ? 'zeig' : 'ende')) return null;
    const [, , salt, text] = m;
    let list = theirs;
    if (phase === 'schuss') {
      const told = reported(theirs, 'versenkt');
      if (!told || told.left.length) return null;
      list = told.all;
    }
    const cheat = lie(state.hash[player], salt, text, list), shown = { ...next, shots: put(shots, other, list), fleets: put(state.fleets, player, decodeFleet(text)) };
    if (cheat) return { ...shown, phase: 'vorbei', over: { winner: other, reason: cheat } };
    return phase === 'schuss' ? { ...shown, phase: 'zeig' } : { ...shown, phase: 'vorbei', over: { winner: player, reason: 'Fleet sunk' } };
  },
};
