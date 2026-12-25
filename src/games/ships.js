// Schiffe versenken auf 10×10 mit 1×5, 2×4, 3×3, 4×2; Schiffe berühren sich nicht, auch nicht über Eck. Streng abwechselnd:
//   'flotte <hash> <geheim>'     beide legen sich fest, ohne etwas zu zeigen
//   'schuss <feld>'              nur der allererste Schuss
//   '<antwort> <feld>'           wasser | treffer | versenkt auf den letzten Schuss des anderen, dazu der eigene
//   'ende <salt> <flotte>'       statt einer Antwort, wenn das letzte Schiff fällt: Der Verlierer deckt auf
//   'zeig <salt> <flotte>'       der Sieger deckt auf. Erst jetzt steht das Ergebnis fest.
// Aufgedecktes wird gegen Festlegung und alle Antworten geprüft. Wer gelogen hat, verliert.
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '../core/bytes.js';

const FLEET = [5, 4, 4, 3, 3, 3, 2, 2, 2, 2], AFLOAT = 30;
const CELLS = [...Array(100).keys()].map(i => 'abcdefghij'[i % 10] + (Math.floor(i / 10) + 1)), INDEX = new Map(CELLS.map((name, i) => [name, i]));

// Alle denkbaren Schiffslagen. Kürzel: Anfang, Richtung (h: a→j, v: 1→10), Länge, z. B. 'a1h5'. halo: Felder ringsum, die frei bleiben müssen.
const PLACES = new Map();
for (const size of [5, 4, 3, 2]) for (let i = 0; i < 100; i++) for (const dir of ['h', 'v']) {
  if ((dir === 'h' ? i % 10 : Math.floor(i / 10)) + size > 10) continue;
  const cells = Array.from({ length: size }, (_, k) => i + k * (dir === 'h' ? 1 : 10));
  const near = (a, b) => Math.abs(a % 10 - b % 10) < 2 && Math.abs(Math.floor(a / 10) - Math.floor(b / 10)) < 2;
  PLACES.set(`${CELLS[i]}${dir}${size}`, { size, cells, halo: [...INDEX.values()].filter(c => !cells.includes(c) && cells.some(s => near(c, s))) });
}
const ALL = [...PLACES.values()];

// --- Flotte: Liste von Schiffen, jedes eine Liste von Feldern, z. B. [['a1', 'b1'], …] ---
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
  if (text === null) throw new Error('Ungültige Flotte');
  return text;
}
/** null, wenn die Flotte ungültig oder nicht genau so geschrieben ist wie von encodeFleet */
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

// --- Festlegen und Aufdecken ---
const SALT = '[A-Za-z0-9+/=_-]{16,128}', FIELD = '[a-j](?:10|[1-9])', SHIP = `${FIELD}[hv][2-5]`;
const seal = (text, salt) => bytesToHex(sha256(utf8ToBytes(`${salt}|${text}`)));
const checkSalt = salt => { if (typeof salt !== 'string' || !new RegExp(`^${SALT}$`).test(salt)) throw new Error('Ungültiges Salt'); return salt; };
/** salt: 16–128 Zeichen aus Hex, Base64 oder Base64url, zufällig und geheim bis zum Aufdecken */
export const commit = (fleet, salt) => seal(encodeFleet(fleet), checkSalt(salt));
export const reveal = (fleet, salt) => `zeig ${checkSalt(salt)} ${encodeFleet(fleet)}`;

/** Die ehrliche Antwort auf den n-ten Schuss */
function truth(fleet, shots, n) {
  const ship = fleet.find(s => s.includes(shots[n].cell));
  return !ship ? 'wasser' : ship.every(c => shots.slice(0, n + 1).some(s => s.cell === c)) ? 'versenkt' : 'treffer';
}
/** Antwort auf den offenen Schuss des anderen. null, wenn keiner offen ist oder Flotte und Salt nicht zur eigenen Festlegung passen */
export function answer(state, player, fleet, salt) {
  const shots = state.shots[1 - player];
  if (state.phase !== 'schuss' || state.turn !== player || !shots.length || !validFleet(fleet) || commit(fleet, salt) !== state.hash[player]) return null;
  const reply = truth(fleet, shots, shots.length - 1), sunk = reply === 'versenkt' ? fleet.find(s => s.includes(shots.at(-1).cell)) : [];
  return fleet.flat().every(c => shots.some(s => s.cell === c)) ? { end: `ende ${salt} ${encodeFleet(fleet)}`, sunk } : { reply, sunk };
}
/** Was an der Aufdeckung nicht stimmt, sonst null */
function lie(hash, salt, text, shots) {
  if (seal(text, salt) !== hash) return 'Geschummelt: Flotte passt nicht zur Festlegung';
  const fleet = decodeFleet(text);
  if (!fleet) return 'Geschummelt: ungültige Flotte';
  return shots.every((s, n) => s.result === truth(fleet, shots, n)) ? null : 'Geschummelt: falsche Antwort';
}

// --- Was sich schon ohne Aufdeckung ausschließen lässt ---
const WATER = 1, HIT = 2, SUNK = 3;
function chart(shots) {
  const sea = Array(100).fill(0), left = [...FLEET];
  for (const { cell, result, sunk } of shots) {
    if (result === 'versenkt') { for (const c of sunk) sea[INDEX.get(c)] = SUNK; left.splice(left.indexOf(sunk.length), 1); }
    else if (result) sea[INDEX.get(cell)] = result === 'wasser' ? WATER : HIT;
  }
  return { sea, left };
}
/** Trägt die Antwort auf den letzten Schuss ein. null, wenn keine erlaubte Flotte so antworten könnte */
function reported(shots, result) {
  const last = shots.at(-1), before = shots.slice(0, -1), shot = { cell: last.cell, result };
  if (result === 'versenkt') {
    const { sea, left } = chart(before); sea[INDEX.get(last.cell)] = HIT;
    // Weil sich Schiffe nicht berühren, ist es genau die Reihe zusammenhängender Treffer.
    const ship = ALL.find(p => left.includes(p.size) && p.cells.includes(INDEX.get(last.cell)) && p.cells.every(c => sea[c] === HIT) && !p.halo.some(c => sea[c] >= HIT));
    if (!ship) return null;
    shot.sunk = ship.cells.map(c => CELLS[c]);
  }
  const all = [...before, shot], { sea, left } = chart(all), hits = all.filter(s => s.result !== 'wasser').length;
  // Jedes Schiff, das noch schwimmt, hat mindestens ein heiles Feld, und für jedes muss Platz sein.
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
  id: 'ships', title: 'Schiffe versenken',
  start: () => ({ turn: 0, over: null, phase: 'flotte', shots: [[], []], hash: [null, null], geheim: [null, null], fleets: [null, null] }),
  /** Mögliche Zielfelder, die Antwort gehört noch davor */
  moves: (state, player) => state.phase !== 'schuss' || player !== state.turn ? [] : CELLS.filter(c => !state.shots[player].some(s => s.cell === c)),
  play(state, player, move) {
    if (state.over || player !== state.turn || typeof move !== 'string' || move.length > 2100) return null;
    const { phase, shots } = state, other = 1 - player, theirs = shots[other], next = { ...state, turn: other };
    const fire = (cell, list) => shots[player].some(s => s.cell === cell) ? null : { ...next, shots: put(put(shots, other, list), player, [...shots[player], { cell, result: null }]) };
    let m;
    if (phase === 'flotte') {
      if (!(m = COMMIT.exec(move)) || state.hash.includes(m[1])) return null; // Abgeschriebenes ist keine Festlegung
      return { ...next, phase: player ? 'schuss' : 'flotte', hash: put(state.hash, player, m[1]), geheim: put(state.geheim, player, m[2]) };
    }
    if (phase === 'schuss' && !theirs.length) return (m = FIRST.exec(move)) && fire(m[1], theirs);
    if (phase === 'schuss' && (m = NEXT.exec(move))) {
      const told = reported(theirs, m[1]);
      return told?.left.length ? fire(m[2], told.all) : null; // Beim letzten Schiff gilt nur 'ende'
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
    return phase === 'schuss' ? { ...shown, phase: 'zeig' } : { ...shown, phase: 'vorbei', over: { winner: player, reason: 'Flotte versenkt' } };
  },
};
