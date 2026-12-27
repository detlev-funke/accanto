// Pong, zu zweit in Echtzeit. Hier stehen die Regeln, die Ballrechnung und die Wertung; wer wann was sagt, steht in core/match.js.
//
// Spielfeld: 10 000 Einheiten breit. Spieler 0 (eingeladen) steht auf Linie 0 und schlägt zuerst auf, Spieler 1 gegenüber. Alle Zahlen sind ganz,
// damit beide Geräte dasselbe ausrechnen. Ein Schlag { k, x, w, miss } nennt seine Nummer, wo der Ball losfliegt und wie weit er bis zur anderen Linie
// zur Seite wandert (Wände werfen ihn zurück). Wer den Ball verfehlt, sagt das selbst und schlägt neu auf. So gehören gerade Nummern immer Spieler 0.
export const WIDE = 10_000, BALL = 200, PADDLE = 2300, SWING = 12_000, GOAL = 7;
const LOW = BALL, SPAN = WIDE - 2 * BALL, SLOW = 1900, FAST = 1050, STEP = 40;

/** So lange (ms) fliegt der Ball nach n Schlägen im selben Ballwechsel */
export const flightTime = n => Math.max(FAST, SLOW - STEP * n);
/** Seitliche Stelle nach dem Anteil p des Weges, mit Rückprall an den Wänden */
export function along({ x, w }, p) {
  const at = ((x - LOW + w * p) % (2 * SPAN) + 2 * SPAN) % (2 * SPAN);
  return LOW + (at > SPAN ? 2 * SPAN - at : at);
}
/** Fliegt der Ball am Ende nach rechts (1) oder links (-1)? */
const heading = ({ x, w }) => Math.sign(w) * (Math.floor((x - LOW + w) / SPAN) % 2 === 0 ? 1 : -1);
export const covers = (paddle, x) => Math.abs(x - paddle) <= PADDLE / 2 + BALL;
export const clampPaddle = x => Math.round(Math.min(Math.max(x, PADDLE / 2), WIDE - PADDLE / 2));
/** Außen getroffen fliegt er schräg, in der Mitte behält er etwas von seiner Richtung */
export function strike(flight, paddle) {
  const x = along(flight, 1), off = (x - paddle) / (PADDLE / 2 + BALL);
  return { x, w: Math.round(Math.min(Math.max(off * SWING * .8 + heading(flight) * Math.min(Math.abs(flight.w) * .25, SWING * .2), -SWING), SWING)) };
}
export const serve = (paddle, random = Math.random) => ({ x: Math.min(Math.max(paddle, BALL), WIDE - BALL), w: Math.round((random() < .5 ? -1 : 1) * (1500 + random() * 4500)) });

const whole = (n, low, high) => Number.isSafeInteger(n) && n >= low && n <= high;
export const begin = () => ({ k: -1, n: 0, score: [0, 0], flight: null, over: false });
/** Der nächste Schlag; null, wenn es ihn so nicht geben kann. Zählerstand, Tempo und Abschlagsort eines Rückschlags kommen nie aus der Nachricht. */
export function advance(state, { k, x, w, miss }) {
  if (state.over || k !== state.k + 1 || typeof miss !== 'boolean' || (miss && !k) || !whole(x, BALL, WIDE - BALL) || !whole(w, -SWING, SWING)) return null;
  const by = k % 2, score = [...state.score], fresh = !k || miss;
  if (miss) score[1 - by]++;
  else if (k && x !== along(state.flight, 1)) return null;
  const over = score.includes(GOAL), n = fresh ? 0 : state.n + 1;
  return { k, n, score, over, flight: over ? null : { by, x, w, ms: flightTime(n), fresh } };
}

// --- Wertung: gewöhnliche Züge der Partie, siehe core/play.js (gather) ---
// „ergebnis 7:3“ (Spieler 0 zuerst), „absage“, „anders“ (das gemeldete Ergebnis stimmt nicht) oder „aufgeben“. Von jeder Seite zählt eines.
// Wer sagt, dass er verloren hat, dem wird geglaubt. Wer sagt, dass er gewonnen hat, braucht die Bestätigung der anderen Seite.
function claim(player, move) {
  if (move === 'aufgeben') return { loser: player };
  if (move === 'absage' || move === 'anders') return { [move]: true };
  const [, a, b] = typeof move === 'string' && move.length < 20 && move.match(/^ergebnis (\d):(\d)$/) || [], score = [Number(a), Number(b)];
  return a && Math.max(...score) === GOAL && Math.min(...score) < GOAL ? { score, loser: score[0] === GOAL ? 1 : 0 } : null;
}
/** Nennen beide einen Stand, muss es derselbe sein. */
const same = (a, b) => a && (!b || String(a) === String(b)) ? a : null;
function judge(claims) {
  const [a, b] = claims, given = claims.filter(Boolean), score = given.find(c => c.score)?.score ?? null;
  const won = (winner, reason) => ({ winner, reason, score });
  if (!given.length) return null;
  if (a?.loser === 0 && b?.loser === 1) return { ...won(null, 'Zwei verschiedene Ergebnisse'), score: null }; // beide wollen verloren haben
  for (const p of [0, 1]) if (claims[p]?.loser === p) return { ...won(1 - p, claims[p].score ? 'Zu Ende gespielt' : 'aufgegeben'), score: same(claims[p].score, claims[1 - p]?.score) };
  if (given.every(c => c.absage)) return won(null, 'Abgesagt');
  return given.length === 2 ? { ...won(null, 'Zwei verschiedene Ergebnisse'), score: null } : null; // nur ein Sieger hat sich gemeldet: offen
}

export default {
  id: 'pong', title: 'Pong', live: true, // live: niemand ist „dran“, die Züge sind nur die Wertung
  start: () => ({ turn: null, over: null, claims: [null, null], score: null }),
  moves: () => [],
  play(state, player, move) {
    const mine = [0, 1].includes(player) && !state.claims[player] ? claim(player, move) : null;
    if (!mine || (mine.anders && !state.claims[1 - player]?.score)) return null;
    const claims = state.claims.map((c, i) => i === player ? mine : c), over = judge(claims);
    return { claims, over, score: over ? over.score : claims.find(c => c?.score)?.score ?? null, turn: !over && mine.score ? 1 - player : null }; // die andere Seite soll bestätigen
  },
};
