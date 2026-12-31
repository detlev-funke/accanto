// Which country and which town a place is in, without a network
import test from 'node:test';
import assert from 'node:assert/strict';
import { isLand, landOf, shapes } from '../src/core/land.js';
import { townNear, townsIn } from '../src/core/towns.js';

const at = (lat, lon) => ({ lat, lon });
test('Countries, also close to a border, on islands and with a hole in them', async () => {
  for (const [id, lat, lon] of [['DE', 50.94, 6.96], ['CH', 46.2, 6.15], ['IT', 45.65, 13.77], ['LS', -29.31, 27.48], ['ZA', -26.2, 28.05], ['US', 21.31, -157.86], ['FJ', -18.14, 178.44], ['IS', 64.15, -21.94], ['JP', 35.68, 139.69]]) assert.equal(await landOf(at(lat, lon)), id);
  assert.equal(await landOf(at(40, -40)), '', 'open sea'); assert.ok((await shapes()).every(r => isLand(r.id)));
  for (const x of ['de', 'DEU', '', null, 7, '<b>']) assert.ok(!isLand(x));
});
test('Towns in the language of the app', async () => {
  const [de, en, sk] = await Promise.all(['de', 'en', 'sk'].map(townsIn));
  assert.equal(townNear(at(50.9, 7), de), 'Köln'); assert.equal(townNear(at(50.9, 7), en), 'Cologne'); assert.equal(townNear(at(50.08, 14.43), de), 'Prag'); assert.equal(sk, en, 'no names of its own');
  assert.equal(townNear(at(40, -40), de), ''); assert.ok(de.every(x => x.name && Math.abs(x.lat) <= 90 && Math.abs(x.lon) <= 180));
});
