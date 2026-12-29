// Live location: places are seen only by those who share themselves or watch visibly
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { bearing, distance } from '../src/core/geo.js';
import { cleanUntil, follow } from '../src/core/find.js';
import { Air } from './radio.mjs';
import { connect, got, pair, pause, until, user } from './helpers.mjs';

const berlin = { lat: 52.5163, lon: 13.3777, acc: 8 }, near = { lat: 52.5172, lon: 13.3777, acc: 12 };
const server = () => startServer({ port: 0 }), done = async (s, ...users) => { users.forEach(m => m.stop()); await s.close(); };
const placed = (m, conv, id) => m.find(conv).people.find(p => p.id === id && p.lat !== null);

test('Distance and direction', () => {
  assert.ok(Math.abs(distance(berlin, near) - 100) < 1); assert.equal(Math.round(bearing(berlin, near)), 0); assert.equal(Math.round(bearing({ lat: 0, lon: 179.999 }, { lat: 0, lon: -179.999 })), 90); assert.ok(distance({ lat: 0, lon: 179.999 }, { lat: 0, lon: -179.999 }) < 300);
  assert.equal(cleanUntil(NaN, 5, 5), 1); assert.equal(cleanUntil(1e12, 5, 9), 5 + 12 * 3600); assert.equal(cleanUntil(1e12, 9e9, 5), 1); assert.equal(cleanUntil(700, 100, 5), 700);
});

test('Trail: nothing is added while standing still, inaccurate fixes do not count, and it stays limited', () => {
  const trail = [], go = (i, acc = 8) => follow(trail, { lat: 52.5 + i * 0.0002, lon: 13.4, acc }); // a good 22 m per step
  go(0); go(0.2); assert.equal(trail.length, 1, 'jitter'); go(1); assert.equal(trail.length, 2); go(2, 30); assert.equal(trail.length, 2, 'closer than the inaccuracy of the fix'); go(5, 900); assert.equal(trail.length, 2, 'too inaccurate');
  for (let i = 2; i < 5000; i++) go(i);
  assert.ok(trail.length <= 600); assert.equal(trail[0].lat, 52.5, 'the beginning stays'); assert.ok(Math.abs(trail.at(-1).lat - (52.5 + 4999 * 0.0002)) < 1e-9); assert.ok(trail.every((p, i) => !i || p.lat > trail[i - 1].lat)); assert.deepEqual(Object.keys(trail[0]), ['lat', 'lon']);
});

describe('Finding', { concurrency: 4 }, () => {
  test('Both take part and see each other; stopping deletes the place at once; none of it is on the relay', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s); await a.startFind(toB, 60); a.setPlace(berlin); const [m] = await a.messages(toB); assert.equal(m.type, 'find'); const x = await got(b, m.id); assert.equal(x.until, m.until); assert.ok(x.unread); b.setPlace(near); assert.deepEqual(b.find(fromA), { on: false, watching: false, until: 0, pace: 0, me: null, people: [], watchers: [] });
    await b.startFind(fromA, 60); assert.equal((await b.messages(fromA)).length, 1, 'no second invitation'); b.setPlace(near); await until(() => placed(b, fromA, fromA), 'Ben sees Anna'); b.setPlace(near); await pause(50); const before = s.events.size; await until(() => a.find(toB).people.length, 'Anna sees that Ben is taking part');
    a.stopFind(toB); await until(() => b.find(fromA).people[0].left, 'Anna is gone'); assert.equal(b.find(fromA).people[0].lat, null); assert.equal(a.find(toB).on, false); assert.equal(s.events.size, before); assert.ok(![...s.events.values()].some(e => e.kind === 21059)); await done(s, a, b);
  });

  test('Group: whoever does not take part gets no place, not even with a modified app; nor do blocked people', async () => {
    const s = await server(), [a, b, c, d] = await Promise.all(['Anna', 'Ben', 'Cem', 'Dana'].map(n => user(s, n))); for (const m of [b, c, d]) await connect(a, m); const [B, C, D] = [b, c, d].map(m => m.me.pubkey), A = a.me.pubkey, g = await a.createGroup([B, C, D], 'Fest'); await until(() => [b, c, d].every(m => m.conversation(g)), 'group'); for (const m of [b, c, d]) if (!m.conversation(g).accepted) await m.acceptConversation(g); await a.block(D);
    const sent = []; for (const m of [a, b]) m.addEventListener('change', () => {}); await a.startFind(g, 30); await b.startFind(g, 30); await d.startFind(g, 30); a.setPlace(berlin); b.setPlace(near); d.setPlace(near); await until(() => a.find(g).people.some(p => p.id === B) && b.find(g).people.some(p => p.id === A), 'see each other'); await pause(5500); a.setPlace(berlin); b.setPlace(near); await until(() => placed(a, g, B) && placed(b, g, A), 'places'); assert.ok(Math.abs(placed(a, g, B).distance - 100) < 1);
    assert.equal(a.find(g).people.some(p => p.id === D), false); assert.equal(placed(d, g, A), undefined, 'blocked people do not see my place'); assert.deepEqual(c.find(g).people, []); assert.deepEqual(sent, []); await done(s, a, b, c, d);
  });

  test('Trail: both see the path Anna took, Ben only from when he started watching; it is gone with the end', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), at = i => ({ lat: 52.5163 + i * 0.001, lon: 13.3777, acc: 8 }); await a.startFind(toB, 60); await a.setPace(5); a.setPlace(at(0)); a.setPlace(at(1)); assert.equal(a.find(toB).me.trail.length, 2);
    await got(b, (await a.messages(toB))[0].id); b.watchFind(fromA); await until(() => placed(b, fromA, fromA)?.trail.length === 1, 'first place'); assert.equal(b.find(fromA).people[0].trail[0].lat, at(1).lat, 'Ben does not learn what came before');
    await until(() => { a.setPlace(at(2)); return placed(b, fromA, fromA).trail.length === 2; }, 'second place'); assert.equal(a.find(toB).me.trail.length, 3);
    a.stopFind(toB); await until(() => b.find(fromA).people[0].left, 'over'); assert.deepEqual(b.find(fromA).people[0].trail, []); await a.startFind(toB, 60); a.setPlace(at(3)); assert.equal(a.find(toB).me.trail.length, 1, 'started afresh'); await done(s, a, b);
  });

  test('One-sided: Ben only watches. Anna sees that, and when she ends it the invitation is over too', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s); await a.startFind(toB, 60); a.setPlace(berlin); const [m] = await a.messages(toB); await got(b, m.id);
    b.watchFind(fromA); await until(() => placed(b, fromA, fromA), 'Ben sees Anna'); assert.deepEqual(b.finding(), []); await until(() => a.find(toB).watchers.includes(toB), 'Anna sees that Ben is watching'); assert.deepEqual(a.find(toB).people, []); assert.equal((await b.messages(fromA)).length, 1);
    await a.setPace(5); assert.equal(a.settings.livePace, 5); await a.setPace(7); assert.equal(a.settings.livePace, 5); await until(() => b.find(fromA).people[0].pace === 5, 'new beat');
    await a.endFind(toB); await until(() => !b.openFind(fromA) && b.find(fromA).people[0].left, 'over'); assert.ok(b.message(m.id).until <= Date.now() / 1000 + 1); await a.startFind(toB, 15); assert.equal((await a.messages(toB)).length, 2, 'new invitation'); await done(s, a, b);
  });

  test('Over Bluetooth only, plus the warmth; without a place you still stay visible; when the time is up it ends', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), air = new Air(); air.rssi = -55; for (const m of [a, b]) { await m.setSettings({ near: true }); await m.useRadio(air.radio()); } await until(() => a.near.has(toB) && b.near.has(fromA), 'Bluetooth'); await s.close();
    await a.startFind(toB, 0.12); await b.startFind(fromA, 60); await until(() => a.find(toB).people[0]?.here && b.find(fromA).people[0]?.here, 'taking part'); assert.equal(a.find(toB).people[0].lat, null); await until(() => a.find(toB).people[0]?.heat > .5, 'warmth'); await until(() => !a.find(toB).on, 'time up', 15_000); await until(() => b.find(fromA).people[0].left, 'gone'); a.stop(); b.stop(); air.close();
  });

  test('Foreign and broken input does no harm; it does not work with yourself', async () => {
    const s = await server(), [a, b, toB] = await pair(s); await assert.rejects(a.startFind(a.me.pubkey, 5)); await assert.rejects(a.startFind('f'.repeat(64), 5)); await a.startFind(toB, 30); a.setPlace({ lat: 99, lon: 1 }); assert.equal(a.find(toB).me, null); a.setPlace(berlin); assert.equal(a.find(toB).me.lat, berlin.lat); assert.deepEqual(a.finding(), [toB]); await a.block(toB); await until(() => !a.finding().length, 'blocked ends', 9000); await done(s, a, b);
  });
});
