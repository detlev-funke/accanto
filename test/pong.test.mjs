// Pong: rules and ball calculation, two sides in step over bad lines, scoring in the history
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import * as channel from '../src/core/channel.js';
import { Match } from '../src/core/match.js';
import * as nostr from '../src/core/nostr.js';
import { gather } from '../src/core/play.js';
import { Relay } from '../src/core/relay.js';
import * as pong from '../src/games/pong.js';
import { caughtUp, got, inject, pair, pause, secretOf, until, user } from './helpers.mjs';

const { advance, along, begin, BALL, WIDE, GOAL, SWING } = pong, engine = pong.default;
const random = (seed = 7) => () => (seed = seed * 48271 % 2147483647) / 2147483647;

// --- Rules ---
test('Ball calculation: stays on the court, integers only, the same on both devices', () => {
  const rnd = random();
  for (let i = 0; i < 5000; i++) {
    const f = { x: BALL + Math.floor(rnd() * (WIDE - 2 * BALL)), w: Math.round((rnd() * 2 - 1) * SWING) };
    for (const p of [0, .1, .37, .5, .9, 1]) { const x = along(f, p); assert.ok(x >= BALL && x <= WIDE - BALL, `${JSON.stringify(f)} ${p} ${x}`); }
    assert.equal(along(f, 0), f.x); assert.ok(Number.isInteger(along(f, 1)));
    const paddle = pong.clampPaddle(rnd() * WIDE), hit = pong.strike(f, paddle);
    assert.equal(hit.x, along(f, 1)); assert.ok(Number.isInteger(hit.w) && Math.abs(hit.w) <= SWING);
  }
  assert.ok(pong.flightTime(0) > pong.flightTime(5) && pong.flightTime(1000) >= 1000, 'slowly gets faster, but never too fast');
});

test('Hits: strict order, points only for the other side, up to 7', () => {
  let s = begin();
  for (const bad of [{ k: 1, x: 5000, w: 0, miss: false }, { k: 0, x: 5000, w: 0, miss: true }, { k: 0, x: 0, w: 0, miss: false }, { k: 0, x: 5000.5, w: 0, miss: false }, { k: 0, x: 5000, w: SWING + 1, miss: false }, { k: 0, x: 5000, w: NaN, miss: false }, { k: 0, x: '5000', w: 0, miss: false }, { k: 0, x: 5000, w: 0 }]) assert.equal(advance(s, bad), null, JSON.stringify(bad));
  s = advance(s, { k: 0, x: 5000, w: 3000, miss: false }); assert.deepEqual([s.flight.by, s.score], [0, [0, 0]]);
  assert.equal(advance(s, { k: 1, x: 5000, w: 0, miss: false }), null, 'return only where the ball arrives');
  s = advance(s, { k: 1, x: 8000, w: -500, miss: false }); assert.equal(s.flight.by, 1); assert.equal(s.n, 1);
  for (let k = 2; !s.over; k++) s = advance(s, k % 2 ? { k, x: along(s.flight, 1), w: 0, miss: false } : { k, x: 4000, w: 100, miss: true });
  assert.deepEqual(s.score, [0, GOAL]); assert.equal(s.flight, null); assert.equal(advance(s, { k: s.k + 1, x: 4000, w: 0, miss: true }), null);
});

test('Scoring: the loser is believed, the winner needs confirmation, a contradiction counts for nobody', () => {
  const rate = (...moves) => moves.reduce((s, [p, m]) => engine.play(s, p, m) ?? s, engine.start());
  const over = (...moves) => { const { over: o } = rate(...moves); return o && [o.winner, o.score && String(o.score), o.reason]; };
  assert.deepEqual(over([0, 'ergebnis 3:7']), [1, '3,7', 'Finished']); assert.deepEqual(over([0, 'ergebnis 3:7'], [1, 'ergebnis 3:7']), [1, '3,7', 'Finished']);
  const open = rate([0, 'ergebnis 7:3']); assert.equal(open.over, null); assert.equal(open.turn, 1); assert.deepEqual(open.score, [7, 3]);
  assert.deepEqual(over([0, 'ergebnis 7:3'], [1, 'ergebnis 7:3']), [0, '7,3', 'Finished']);
  for (const other of ['anders', 'ergebnis 2:7', 'absage']) assert.deepEqual(over([0, 'ergebnis 7:3'], [1, other]), [null, null, 'Two different results'], other);
  assert.deepEqual(over([0, 'ergebnis 7:3'], [1, 'ergebnis 7:5']), [0, null, 'Finished'], 'winner clear, score disputed'); assert.deepEqual(over([0, 'ergebnis 3:7'], [1, 'ergebnis 7:3']), [null, null, 'Two different results']);
  assert.deepEqual(over([1, 'aufgeben']), [0, null, 'resigned']); assert.deepEqual(over([1, 'absage']), [null, null, 'Called off']); assert.deepEqual(over([1, 'absage'], [0, 'absage']), [null, null, 'Called off']);
  for (const junk of ['anders', 'ergebnis 7:7', 'ergebnis 8:3', 'ergebnis 3:4', 'ergebnis 7:3 ', 'ergebnis 07:3', '', null, undefined, 7, {}, Symbol('x'), 10n, 'x'.repeat(1e6)]) for (const p of [0, 1, 2, '0', null]) assert.equal(engine.play(engine.start(), p, junk), null);
  assert.equal(engine.play(rate([0, 'ergebnis 7:3']), 0, 'ergebnis 3:7'), null, 'each side only once');
  // The order of arrival does not matter
  const moves = [{ id: 'b', from: 'B', prev: 'i', move: 'ergebnis 3:7', ts: 5 }, { id: 'a', from: 'A', prev: 'i', move: 'ergebnis 3:7', ts: 6 }, { id: 'c', from: 'X', prev: 'i', move: 'aufgeben', ts: 1 }];
  assert.deepEqual(gather(engine, 'i', ['A', 'B'], moves), gather(engine, 'i', ['A', 'B'], moves.toReversed())); assert.equal(gather(engine, 'i', ['A', 'B'], moves).moves.length, 2);
});

// --- Two sides, a simulated line, a simulated clock ---
class Wire {
  constructor({ delay = 100, jitter = 0, loss = 0, double = 0, seed = 3 } = {}) { Object.assign(this, { delay, jitter, loss, double, t: 0, queue: [], rnd: random(seed), log: [], events: [], jumps: 0, sides: [] }); }
  side(seat, skill = 1, name = seat) {
    const x = { seat, name, skill, done: [], on: true, miss: null };
    x.match = new Match({ seat, now: () => this.t, random: this.rnd, onchange: what => this.events.push([name, what, this.t]), ondone: (score, lost) => x.done.push([String(score), lost]),
      send: msg => { this.log.push({ t: this.t, name, msg }); if (this.cut || x.cut) return; for (const y of this.sides) if (y !== x) for (let i = 0; i < (this.rnd() < this.double ? 2 : 1); i++) if (this.rnd() >= this.loss) this.queue.push({ at: this.t + this.delay + this.rnd() * this.jitter, y, msg: JSON.parse(JSON.stringify(msg)), mine: y.seat === seat }); } });
    this.sides.push(x);
    return x;
  }
  /** Both move their paddle to the ball; skill: how often they hit it */
  run(ms, each = () => {}) {
    const end = this.t + ms;
    while (this.t < end) {
      this.t += 16;
      const due = this.queue.filter(q => q.at <= this.t); this.queue = this.queue.filter(q => q.at > this.t);
      for (const q of due.sort((a, b) => a.at - b.at)) q.y.match.receive(q.msg, q.mine);
      for (const x of this.sides) {
        const { ball } = x.match.view();
        if (ball && x.last && x.match.playing && x.was === x.match.rally.k) this.jumps = Math.max(this.jumps, Math.abs(ball.y - x.last.y));
        if (ball && x.last && x.was !== x.match.rally.k && x.match.rally.n) this.turnJump = Math.max(this.turnJump ?? 0, Math.abs(ball.y - x.last.y));
        x.last = ball; x.was = x.match.rally.k;
        const { flight, k } = x.match.rally;
        if (flight && flight.by !== x.seat && x.plan !== k) { x.plan = k; const to = along(flight, 1), hit = this.rnd() < x.skill; const at = hit ? to + (this.rnd() - .5) * 1800 : to < 5000 ? to + 4000 : to - 4000; x.match.aim((x.seat ? WIDE - at : at) / WIDE); }
        x.match.tick();
      }
      each();
    }
  }
}
const play = (opts, skills = [.8, .8]) => {
  const w = new Wire(opts), a = w.side(0, skills[0]), b = w.side(1, skills[1]);
  a.match.look(true); w.run(700); b.match.look(true);
  for (let i = 0; i < 60 && !(a.done.length && b.done.length); i++) w.run(10_000);
  return [w, a, b];
};

test('In step: the same game at 20 to 1000 ms latency, jitter, loss, reordering and duplicates', () => {
  for (const [name, opts] of Object.entries({ Funk: { delay: 20 }, Relay: { delay: 150, jitter: 100 }, langsam: { delay: 600 }, zäh: { delay: 1000, jitter: 300 }, verlustreich: { delay: 200, jitter: 700, loss: .3, double: .3 }, wild: { delay: 50, jitter: 1500, loss: .15, double: 1 } })) for (const seed of [3, 11, 42]) {
    const [w, a, b] = play({ ...opts, seed });
    assert.equal(a.done.length, 1, `${name} ${seed}: finished`); assert.deepEqual(a.done[0][0], b.done[0][0], 'same score'); assert.notEqual(a.done[0][1], b.done[0][1]);
    assert.deepEqual(a.match.rally, b.match.rally); assert.equal(Math.max(...a.match.score), GOAL);
    if (!opts.loss) { assert.ok(w.jumps < .06, `${name}: ball flies without jumps (${w.jumps})`); assert.ok(w.turnJump < .2, `${name}: on the return too (${w.turnJump})`); assert.equal(w.events.filter(e => e[1] === 'pause').length, 0, `${name}: no pause`); }
  }
});

test('Economical: hits go out only once, paddles at most four times a second, few messages overall', () => {
  const [w] = play({ delay: 600 }, [.9, .9]), seconds = w.t / 1000;
  for (const name of [0, 1]) {
    const mine = w.log.filter(x => x.name === name), places = mine.filter(x => x.msg.t === 'ort');
    for (let i = 1; i < places.length; i++) assert.ok(places[i].t - places[i - 1].t >= 250);
    const strokes = mine.filter(x => x.msg.t === 'zug').map(x => x.msg.k); assert.ok(strokes.length - new Set(strokes).size <= 2, 'hardly any repeats without loss');
    assert.ok(mine.length / seconds < 3, `${mine.length / seconds} per second`);
  }
});

test('Starts only when both are there; leaving pauses, coming back resumes, being away too long ends it without a score', () => {
  const w = new Wire({ delay: 200 }), a = w.side(0, 1), b = w.side(1, 1);
  a.match.look(true); w.run(15_000); assert.equal(a.match.phase, 'warten'); assert.equal(a.match.view().here, false);
  b.match.look(true); w.run(1000); assert.ok(a.match.playing && b.match.playing); assert.equal(a.match.view().count, 3); assert.ok(b.match.view().count >= 2);
  w.run(15_000); const k = a.match.rally.k; assert.ok(k > 2);
  b.match.look(false); w.run(600); assert.ok(a.match.view().paused && b.match.view().paused); const y = a.match.view().ball.y;
  w.run(8000); assert.ok(Math.abs(a.match.view().ball.y - y) < .01, 'the ball stands still'); assert.ok(a.match.view().left < 25);
  b.match.look(true); w.run(1000); assert.ok(!a.match.view().paused && a.match.view().count > 0); w.run(10_000); assert.ok(a.match.rally.k > k + 1, 'it continues');
  w.cut = true; w.run(9000); assert.ok(a.match.view().paused && b.match.view().paused, 'connection gone'); w.cut = false; w.run(12_000); assert.ok(!a.match.view().paused && a.match.playing, 'back again');
  w.cut = true; w.run(45_000); assert.deepEqual([a.match.phase, a.match.note, b.match.phase], ['warten', 'weg', 'warten']); assert.deepEqual([a.done, b.done], [[], []]);
  w.cut = false; w.run(12_000); assert.ok(a.match.playing && b.match.playing, 'from the start'); assert.deepEqual(a.match.score, [0, 0]);
  b.match.quit(); w.run(1000); assert.deepEqual([a.match.phase, a.match.note], ['warten', 'ende']);
});

test('Reloaded or second device: only one plays, the other holds back', () => {
  const w = new Wire({ delay: 100 }), a = w.side(0, 1), b = w.side(1, 1), b2 = w.side(1, 1, 'b2');
  a.match.look(true); b.match.look(true); w.run(8000); assert.ok(a.match.playing && b.match.playing);
  b2.match.look(true); w.run(6000); assert.equal(b2.match.phase, 'woanders'); assert.ok(a.match.playing && b.match.playing); assert.equal(a.match.view().paused, false);
  b.match.phase = 'zu'; w.run(8000); w.run(40_000); // b has crashed, b2 takes over with a new game
  assert.ok(a.match.playing && b2.match.playing); assert.equal(a.match.peer.s, b2.match.s);
  // Both at once, before anyone is there
  const v = new Wire({ delay: 100 }), one = v.side(1, 1), two = v.side(1, 1, 'zwei'), foe = v.side(0, 1);
  one.match.look(true); two.match.look(true); v.run(3000); assert.deepEqual([one.match.phase, two.match.phase].sort(), ['warten', 'woanders']);
  foe.match.look(true); v.run(9000); assert.equal([one, two].filter(x => x.match.playing).length, 1); assert.ok(foe.match.playing);
});

test('Forged and old messages change nothing and cost little', () => {
  const w = new Wire({ delay: 100 }), a = w.side(0, 1), b = w.side(1, 1);
  a.match.look(true); b.match.look(true); w.run(9000);
  const s = b.match.s, z = a.match.s, old = w.log.filter(x => x.name === 1).map(x => x.msg), sent = () => w.log.filter(x => x.name === 0).length;
  const state = () => JSON.stringify([a.match.rally, a.match.phase, a.match.peer.s]), before = state(), count = sent();
  const base = { s, z, n: 1e6 }, next = a.match.rally.k + 1; w.queue = [];
  const junk = [undefined, null, 1, 'x', [], {}, { t: 'da' }, { ...base, t: 'zug' }, { ...base, t: 'zug', k: next, x: 1, w: 0, m: 0, c: 0 }, { ...base, t: 'zug', k: next + 1, x: 5000, w: 0, m: 0, c: 0 }, { ...base, t: 'zug', k: next + 2, x: 5000, w: 0, m: 1, c: 0 }, { ...base, t: 'zug', k: '3', x: 5000, w: 0, m: 0, c: 0 },
    { ...base, t: 'zug', k: next, x: 5000, w: 1e9, m: 1, c: 0 }, { ...base, t: 'zug', k: next, x: 5000, w: 0, m: 1, c: 1e12 }, { ...base, z: '0'.repeat(16), t: 'zug', k: next, x: 5000, w: 0, m: 1, c: 0 }, { ...base, s: 'f'.repeat(16), n: 1, t: 'da' }, { ...base, s: '__proto__', t: 'da' }, { ...base, n: 1e300, t: 'da' }, { ...base, n: -1, t: 'aus' }, { ...base, z: '1'.repeat(16), t: 'aus' }, { ...base, t: 'ort', x: 'NaN' }, { ...base, t: 'ort', x: 1e9 }];
  for (const x of [...junk, ...old.filter(x => x.t !== 'zug' || x.k < next)]) { a.match.receive(x); w.t += 50; }
  assert.equal(state(), before); assert.ok(Math.abs(a.match.foeAt) <= WIDE);
  for (let i = 0; i < 5000; i++) a.match.receive({ s, z: '', n: 2e6 + i, t: 'da' });
  assert.ok(sent() - count < 20, `${sent() - count} replies to 5000 messages`);
  // Too early: the ball cannot be on the other side yet
  const v = new Wire({ delay: 20 }), c = v.side(0, 1), d = v.side(1, 1); c.match.look(true); d.match.look(true); v.run(500); assert.equal(c.match.rally.k, 0); d.cut = true;
  c.match.receive({ s: d.match.s, z: c.match.s, n: 5000, t: 'zug', k: 1, x: 5000, w: 0, m: 1, c: 0 }); assert.equal(c.match.rally.k, 0);
});

// --- Over real messengers and the local relay ---
const now = performance.now.bind(performance);
/** The clock runs eight times as fast, so that a game is over in a few seconds. */
const hurry = t => { performance.now = () => now() * 8; t.after(() => { performance.now = now; }); };
/** Plays for this side; skill: how often it hits */
function player(match, skill) {
  let plan = -1;
  const timer = setInterval(() => {
    const { flight, k } = match.rally;
    if (flight && flight.by !== match.seat && plan !== k) { plan = k; const to = along(flight, 1), at = Math.random() < skill ? to : to < 5000 ? to + 4500 : to - 4500; match.aim((match.seat ? WIDE - at : at) / WIDE); }
    match.tick();
  }, 5);
  return () => clearInterval(timer);
}
const stored = s => [...s.events.values()].filter(e => e.kind === 1059).length;

test('Whole game over the relay: none of it is stored, both have the result and so does the second device', async t => {
  hurry(t);
  const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), a2 = await user(s, '', { nsec: a.me.nsec }), g = await a.invitePlay(toB, 'pong');
  await Promise.all([got(b, g.id), got(a2, g.id)]); assert.equal(b.game(g.id).me, 0, 'whoever is invited serves'); assert.equal(b.game(g.id).turn, false); assert.ok(b.plays().some(x => x.id === g.id));
  await caughtUp(a2, a); await until(() => !a.outbox.size && !b.outbox.size, 'quiet'); let before; do { before = stored(s); await pause(1500); } while (stored(s) !== before); const seen = []; b.addEventListener('change', e => { if (e.detail.type === 'field') seen.push('da'); });
  const ma = a.openMatch(g.id); assert.equal(a.openMatch(g.id), ma); ma.look(true); await until(() => b.awaits(g.id), 'Anna is there'); assert.ok(a2.awaits(g.id) === false); assert.ok(seen.includes('da')); assert.equal(b.inMatch(), false);
  const mb = b.openMatch(g.id); mb.look(true); await until(() => ma.playing && mb.playing, 'start'); assert.ok(a.inMatch()); assert.equal(stored(s), before, 'nothing stored');
  const stop = [player(ma, 1), player(mb, .1)]; await until(() => ma.phase === 'fertig' && mb.phase === 'fertig', 'finished', 40_000); stop.forEach(x => x());
  assert.deepEqual(ma.score, mb.score); const result = `ergebnis ${ma.score.join(':')}`;
  await until(() => [a, b, a2].every(m => m.game(g.id).over), 'result'); for (const m of [a, b, a2]) assert.deepEqual([m.game(g.id).over.winner, `ergebnis ${m.game(g.id).over.score?.join(':')}`], [1, result]);
  await pause(3500); assert.deepEqual(a.game(g.id).moves.map(x => x.move), [result], 'Whoever lost reports it, nothing more is needed'); assert.equal(a.conversation(toB).last.id, g.id);
  assert.equal(a.openMatch(g.id), null, 'over is over'); await assert.rejects(b.playMove(g.id, 'aufgeben')); assert.deepEqual([a.conversation(toB).unread, b.conversation(fromA).unread], [1, 0], 'it is only new for the other side'); await s.close();
});

test('Result without a counterpart, contradiction, calling off; foreign and stored messages do not count', async () => {
  const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), K = secretOf(a, toB), next = async () => { const g = await a.invitePlay(toB, 'pong'); await got(b, g.id); return g.id; };
  const one = await next(); await a.playMove(one, 'ergebnis 2:7'); await until(() => b.game(one).turn, 'asked to confirm'); assert.equal(a.game(one).over, null); assert.deepEqual(b.game(one).state.score, [2, 7]); assert.equal(b.conversation(fromA).unread > 0, true);
  await b.playMove(one, 'anders'); await until(() => a.game(one).over, 'disputed'); assert.deepEqual([a.game(one).over.winner, a.game(one).over.reason], [null, 'Two different results']);
  const two = await next(); await b.playMove(two, 'absage'); await until(() => a.game(two).over, 'called off'); assert.equal(a.game(two).over.reason, 'Called off'); assert.equal(a.openMatch(two), null);
  const three = await next(); a.openMatch(three).look(true); await b.playMove(three, 'aufgeben'); await until(() => a.game(three).over?.winner === 1, 'resigned'); assert.equal(a.inMatch(), false);
  // A sign of life as a permanent message, for another game or to the wrong recipient has no effect
  const four = await next(), t = [['p', fromA]], da = g => JSON.stringify({ g, t: 'da', s: 'a'.repeat(16), z: '', n: 1, w: 0 }), relay = new Relay(s.relay), sk = nostr.decodeSecret(b.me.nsec), live = (content, tags = t) => relay.publish(channel.sealLive(nostr.signEvent({ kind: 1031, content, tags }, sk), K));
  await inject(s, b, K, { kind: 1031, content: da(four), tags: t }); await live(da(four), [['p', toB]]); await live(da(four), []); await live(da(one)); await live(da('x')); await live('{'); await live(da(four).padEnd(500)); await live(JSON.stringify({ g: { toString: 1 } })); await pause(300); assert.equal(a.awaits(four), false);
  const ma = a.openMatch(four); ma.look(true); for (const x of ['null', '[]', '7', '{"g":null}']) await live(x); await live(da(four)); await until(() => a.awaits(four), 'there'); await until(() => ma.view().here, 'on the court'); assert.equal(ma.phase, 'warten'); relay.close();
  // Removed or blocked: no court any more
  await a.block(toB); assert.equal(a.openMatch(four), null); await s.close();
});
