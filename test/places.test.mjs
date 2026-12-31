// Places with a name of one's own: who learns it, and when it goes again
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { cleanPlaces, placeAt, placeIn, PLACES } from '../src/core/places.js';
import { region } from '../src/core/geo.js';
import { connect, pause, until, user } from './helpers.mjs';

const HUT = { lat: 51.0301, lon: 8.4002 }, AWAY = { lat: 51.2, lon: 8.9 }, hut = { id: 'a', name: 'Hütte', ...HUT, show: true };
test('A name counts close by; nonsense does not', () => {
  const far = { id: 'b', name: 'Dorf', lat: 51.034, lon: 8.4, show: false }, all = [far, hut];
  assert.equal(placeAt({ ...HUT, acc: 20 }, all), hut); assert.equal(placeAt({ ...HUT, lat: 51.045, acc: 20 }, all), null); assert.equal(placeAt({ ...HUT, lat: 51.045, acc: 1500 }, all), far);
  assert.equal(placeIn(region(HUT), [hut]), hut); assert.equal(placeIn(region(AWAY), [hut]), null);
  assert.deepEqual(cleanPlaces([hut, null, 7, { ...hut, lat: 99 }, { ...hut, name: ' \u202e ' }, { ...hut, id: '<b>' }, { ...hut, id: 'c', name: `  ${'x'.repeat(90)}`, show: 'ja', evil: 1 }]), [hut, { ...hut, id: 'c', name: 'x'.repeat(40), show: false }]);
  assert.equal(cleanPlaces(Array.from({ length: 300 }, (_, i) => ({ ...hut, id: `p${i}` }))).length, PLACES); assert.deepEqual(cleanPlaces('x'), []);
});
test('Contacts who see my rough location learn the name, never where exactly; renamed, hidden, left', async () => {
  const s = await startServer({ port: 0 }), [a, b, c] = await Promise.all(['Anna', 'Ben', 'Cem'].map(n => user(s, n))); await connect(a, b); await connect(a, c); const A = a.me.pubkey, name = () => b.placeOf(A)?.name;
  await a.shareArea(b.me.pubkey, true); await a.setSettings({ places: [hut] }); await a.setArea({ ...HUT, acc: 20 }); await until(() => name() === 'Hütte', 'named'); assert.equal(a.placeOf().name, 'Hütte');
  assert.ok(!JSON.stringify(b.contact(A)).includes('51.03')); assert.equal(c.placeOf(A), null); assert.ok(!('place' in a.placeOf()));
  await a.setSettings({ places: [{ ...hut, name: 'Waldhütte' }] }); await until(() => name() === 'Waldhütte', 'renamed');
  await a.setSettings({ places: [{ ...hut, show: false }] }); await until(() => b.placeOf(A) && !name(), 'hidden'); assert.equal(a.placeOf().name, 'Hütte', 'still there for me');
  await a.setSettings({ places: [hut] }); await until(name, 'shown again'); await a.setArea({ ...AWAY, acc: 20 }); await until(() => !name(), 'left'); await pause(50); assert.equal(a.placeOf().name, undefined);
  [a, b, c].forEach(m => m.stop()); await s.close();
});
