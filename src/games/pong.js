// Pong, for two in real time. The rules, the ball calculation and the scoring live here; who says what when is in core/match.js.
//
// Playing field: 10 000 units wide. Player 0 (invited) stands on line 0 and serves first, player 1 opposite. All numbers are integers,
// so that both devices calculate the same. A shot { k, x, w, miss } states its number, where the ball sets off and how far it drifts sideways
// on the way to the other line (walls bounce it back). Whoever misses the ball says so themselves and serves again. So even numbers always belong to player 0.
export const WIDE = 10_000, BALL = 200, PADDLE = 2300, SWING = 12_000, GOAL = 7;
const LOW = BALL, SPAN = WIDE - 2 * BALL, SLOW = 1900, FAST = 1050, STEP = 40;

/** How long (ms) the ball flies after n shots in the same rally */
export const flightTime = n => Math.max(FAST, SLOW - STEP * n);
/** Sideways position after fraction p of the way, bouncing off the walls */
export function along({ x, w }, p) {
  const at = ((x - LOW + w * p) % (2 * SPAN) + 2 * SPAN) % (2 * SPAN);
  return LOW + (at > SPAN ? 2 * SPAN - at : at);
}
/** Is the ball flying right (1) or left (-1) at the end? */
const heading = ({ x, w }) => Math.sign(w) * (Math.floor((x - LOW + w) / SPAN) % 2 === 0 ? 1 : -1);
export const covers = (paddle, x) => Math.abs(x - paddle) <= PADDLE / 2 + BALL;
export const clampPaddle = x => Math.round(Math.min(Math.max(x, PADDLE / 2), WIDE - PADDLE / 2));
/** Hit near the edge it flies at an angle, in the middle it keeps some of its direction */
export function strike(flight, paddle) {
  const x = along(flight, 1), off = (x - paddle) / (PADDLE / 2 + BALL);
  return { x, w: Math.round(Math.min(Math.max(off * SWING * .8 + heading(flight) * Math.min(Math.abs(flight.w) * .25, SWING * .2), -SWING), SWING)) };
}
export const serve = (paddle, random = Math.random) => ({ x: Math.min(Math.max(paddle, BALL), WIDE - BALL), w: Math.round((random() < .5 ? -1 : 1) * (1500 + random() * 4500)) });

const whole = (n, low, high) => Number.isSafeInteger(n) && n >= low && n <= high;
export const begin = () => ({ k: -1, n: 0, score: [0, 0], flight: null, over: false });
/** The next shot; null if it cannot exist like that. Score, speed and starting point of a return never come from the message. */
export function advance(state, { k, x, w, miss }) {
  if (state.over || k !== state.k + 1 || typeof miss !== 'boolean' || (miss && !k) || !whole(x, BALL, WIDE - BALL) || !whole(w, -SWING, SWING)) return null;
  const by = k % 2, score = [...state.score], fresh = !k || miss;
  if (miss) score[1 - by]++;
  else if (k && x !== along(state.flight, 1)) return null;
  const over = score.includes(GOAL), n = fresh ? 0 : state.n + 1;
  return { k, n, score, over, flight: over ? null : { by, x, w, ms: flightTime(n), fresh } };
}

// --- Scoring: ordinary moves of the game, see core/play.js (gather) ---
// “ergebnis 7:3” (player 0 first), “absage”, “anders” (the reported result is wrong) or “aufgeben”. One from each side counts.
// Whoever says they lost is believed. Whoever says they won needs confirmation from the other side.
function claim(player, move) {
  if (move === 'aufgeben') return { loser: player };
  if (move === 'absage' || move === 'anders') return { [move]: true };
  const [, a, b] = typeof move === 'string' && move.length < 20 && move.match(/^ergebnis (\d):(\d)$/) || [], score = [Number(a), Number(b)];
  return a && Math.max(...score) === GOAL && Math.min(...score) < GOAL ? { score, loser: score[0] === GOAL ? 1 : 0 } : null;
}
/** If both state a score, it must be the same one. */
const same = (a, b) => a && (!b || String(a) === String(b)) ? a : null;
function judge(claims) {
  const [a, b] = claims, given = claims.filter(Boolean), score = given.find(c => c.score)?.score ?? null;
  const won = (winner, reason) => ({ winner, reason, score });
  if (!given.length) return null;
  if (a?.loser === 0 && b?.loser === 1) return { ...won(null, 'Two different results'), score: null }; // both claim to have lost
  for (const p of [0, 1]) if (claims[p]?.loser === p) return { ...won(1 - p, claims[p].score ? 'Finished' : 'resigned'), score: same(claims[p].score, claims[1 - p]?.score) };
  if (given.every(c => c.absage)) return won(null, 'Called off');
  return given.length === 2 ? { ...won(null, 'Two different results'), score: null } : null; // only a winner has reported: open
}

export default {
  id: 'pong', title: 'Pong', live: true, // live: it is nobody's “turn”, the moves are only the scoring
  start: () => ({ turn: null, over: null, claims: [null, null], score: null }),
  moves: () => [],
  play(state, player, move) {
    const mine = [0, 1].includes(player) && !state.claims[player] ? claim(player, move) : null;
    if (!mine || (mine.anders && !state.claims[1 - player]?.score)) return null;
    const claims = state.claims.map((c, i) => i === player ? mine : c), over = judge(claims);
    return { claims, over, score: over ? over.score : claims.find(c => c?.score)?.score ?? null, turn: !over && mine.score ? 1 - player : null }; // the other side should confirm
  },
};
