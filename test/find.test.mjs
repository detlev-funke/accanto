// Live-Standort: Orte sehen nur, die selbst teilen oder sichtbar zusehen
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { bearing, distance } from '../src/core/geo.js';
import { cleanUntil } from '../src/core/find.js';
import { Air } from './radio.mjs';
import { connect, got, pair, pause, until, user } from './helpers.mjs';

const berlin = { lat: 52.5163, lon: 13.3777, acc: 8 }, near = { lat: 52.5172, lon: 13.3777, acc: 12 };
const server = () => startServer({ port: 0 }), done = async (s, ...users) => { users.forEach(m => m.stop()); await s.close(); };
const placed = (m, conv, id) => m.find(conv).people.find(p => p.id === id && p.lat !== null);

test('Entfernung und Richtung', () => {
  assert.ok(Math.abs(distance(berlin, near) - 100) < 1); assert.equal(Math.round(bearing(berlin, near)), 0); assert.equal(Math.round(bearing({ lat: 0, lon: 179.999 }, { lat: 0, lon: -179.999 })), 90); assert.ok(distance({ lat: 0, lon: 179.999 }, { lat: 0, lon: -179.999 }) < 300);
  assert.equal(cleanUntil(NaN, 5, 5), 1); assert.equal(cleanUntil(1e12, 5, 9), 5 + 12 * 3600); assert.equal(cleanUntil(1e12, 9e9, 5), 1); assert.equal(cleanUntil(700, 100, 5), 700);
});

describe('Finden', { concurrency: 4 }, () => {
  test('Beide machen mit und sehen sich; Aufhören löscht den Ort sofort; nichts davon liegt auf dem Relay', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s); await a.startFind(toB, 60); a.setPlace(berlin); const [m] = await a.messages(toB); assert.equal(m.type, 'find'); const x = await got(b, m.id); assert.equal(x.until, m.until); assert.ok(x.unread); b.setPlace(near); assert.deepEqual(b.find(fromA), { on: false, watching: false, until: 0, pace: 0, me: null, people: [], watchers: [] });
    await b.startFind(fromA, 60); assert.equal((await b.messages(fromA)).length, 1, 'keine zweite Einladung'); b.setPlace(near); await until(() => placed(b, fromA, fromA), 'Ben sieht Anna'); b.setPlace(near); await pause(50); const before = s.events.size; await until(() => a.find(toB).people.length, 'Anna sieht, dass Ben dabei ist');
    a.stopFind(toB); await until(() => b.find(fromA).people[0].left, 'Anna ist weg'); assert.equal(b.find(fromA).people[0].lat, null); assert.equal(a.find(toB).on, false); assert.equal(s.events.size, before); assert.ok(![...s.events.values()].some(e => e.kind === 21059)); await done(s, a, b);
  });

  test('Gruppe: Wer nicht mitmacht, bekommt keinen Ort, auch nicht mit veränderter App; Blockierte auch nicht', async () => {
    const s = await server(), [a, b, c, d] = await Promise.all(['Anna', 'Ben', 'Cem', 'Dana'].map(n => user(s, n))); for (const m of [b, c, d]) await connect(a, m); const [B, C, D] = [b, c, d].map(m => m.me.pubkey), A = a.me.pubkey, g = await a.createGroup([B, C, D], 'Fest'); await until(() => [b, c, d].every(m => m.conversation(g)), 'Gruppe'); for (const m of [b, c, d]) if (!m.conversation(g).accepted) await m.acceptConversation(g); await a.block(D);
    const sent = []; for (const m of [a, b]) m.addEventListener('change', () => {}); await a.startFind(g, 30); await b.startFind(g, 30); await d.startFind(g, 30); a.setPlace(berlin); b.setPlace(near); d.setPlace(near); await until(() => a.find(g).people.some(p => p.id === B) && b.find(g).people.some(p => p.id === A), 'sehen sich'); await pause(5500); a.setPlace(berlin); b.setPlace(near); await until(() => placed(a, g, B) && placed(b, g, A), 'Orte'); assert.ok(Math.abs(placed(a, g, B).distance - 100) < 1);
    assert.equal(a.find(g).people.some(p => p.id === D), false); assert.equal(placed(d, g, A), undefined, 'Blockierte sehen meinen Ort nicht'); assert.deepEqual(c.find(g).people, []); assert.deepEqual(sent, []); await done(s, a, b, c, d);
  });

  test('Einseitig: Ben sieht nur zu. Anna sieht das, und mit ihrem Ende ist auch die Einladung vorbei', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s); await a.startFind(toB, 60); a.setPlace(berlin); const [m] = await a.messages(toB); await got(b, m.id);
    b.watchFind(fromA); await until(() => placed(b, fromA, fromA), 'Ben sieht Anna'); assert.deepEqual(b.finding(), []); await until(() => a.find(toB).watchers.includes(toB), 'Anna sieht, dass Ben zusieht'); assert.deepEqual(a.find(toB).people, []); assert.equal((await b.messages(fromA)).length, 1);
    await a.setPace(5); assert.equal(a.settings.livePace, 5); await a.setPace(7); assert.equal(a.settings.livePace, 5); await until(() => b.find(fromA).people[0].pace === 5, 'neuer Takt');
    await a.endFind(toB); await until(() => !b.openFind(fromA) && b.find(fromA).people[0].left, 'vorbei'); assert.ok(b.message(m.id).until <= Date.now() / 1000 + 1); await a.startFind(toB, 15); assert.equal((await a.messages(toB)).length, 2, 'neue Einladung'); await done(s, a, b);
  });

  test('Nur über Funk, dazu die Wärme; ohne Ort bleibt man trotzdem sichtbar; mit der Zeit ist Schluss', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), air = new Air(); air.rssi = -55; for (const m of [a, b]) { await m.setSettings({ near: true }); await m.useRadio(air.radio()); } await until(() => a.near.has(toB) && b.near.has(fromA), 'Funk'); await s.close();
    await a.startFind(toB, 0.12); await b.startFind(fromA, 60); await until(() => a.find(toB).people[0]?.here && b.find(fromA).people[0]?.here, 'dabei'); assert.equal(a.find(toB).people[0].lat, null); await until(() => a.find(toB).people[0]?.heat > .5, 'Wärme'); await until(() => !a.find(toB).on, 'Zeit um', 15_000); await until(() => b.find(fromA).people[0].left, 'weg'); a.stop(); b.stop(); air.close();
  });

  test('Fremdes und Kaputtes schadet nicht; mit sich selbst geht es nicht', async () => {
    const s = await server(), [a, b, toB] = await pair(s); await assert.rejects(a.startFind(a.me.pubkey, 5)); await assert.rejects(a.startFind('f'.repeat(64), 5)); await a.startFind(toB, 30); a.setPlace({ lat: 99, lon: 1 }); assert.equal(a.find(toB).me, null); a.setPlace(berlin); assert.equal(a.find(toB).me.lat, berlin.lat); assert.deepEqual(a.finding(), [toB]); await a.block(toB); await until(() => !a.finding().length, 'blockiert endet', 9000); await done(s, a, b);
  });
});
