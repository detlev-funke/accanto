// Anwahl nach Aus und An: Tote Kennungen belegen keinen Platz, und wer mitten in der Begrüßung geht, wird erst nach einem neuen Signal wieder angewählt
import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { Near } from '../src/core/near.js';
import { pause, until } from './helpers.mjs';

/** Funk von Hand: Jede Anwahl bleibt hängen, bis der Test sie beendet. */
const all = [];
async function setup() {
  const dials = [], radio = { start: async () => {}, rotate: async () => {}, stop: async () => {}, close: async () => {}, send: async () => {}, connect: id => new Promise((ok, fail) => dials.push({ id, ok, fail })) };
  const near = new Near({ radio, me: 'a'.repeat(64), contacts: () => [], onpeer() {}, onmessage() {}, onpair() {}, onagreed() {} });
  await near.start(); near.id = '000000000000'; all.push(near); // die kleinste Kennung wählt
  return { dials, radio, see: id => radio.onevent({ t: 'seen', id: id.repeat(6), rssi: -50 }), ids: () => dials.map(d => d.id.slice(0, 2)) };
}
after(() => all.splice(0).forEach(n => n.stop()));

describe('Anwahl', { concurrency: true }, () => {
  test('Zwei tote Kennungen halten die neue nicht auf', async () => {
    const { see, ids } = await setup();
    see('d1'); see('d2'); see('d3'); assert.deepEqual(ids(), ['d1', 'd2'], 'höchstens zwei zugleich, solange beide senden');
    await pause(3100); see('e1'); assert.deepEqual(ids(), ['d1', 'd2', 'e1']);
  });
  test('Wird ein Platz frei, kommt gleich dran, wer eben noch gesendet hat', async () => {
    const { dials, see, ids } = await setup();
    see('d1'); see('d2'); see('e1'); assert.equal(dials.length, 2);
    dials[0].fail(Object.assign(new Error('weg'), { code: 'unseen' }));
    await until(() => dials.length === 3, 'die nächste Anwahl', 300); assert.deepEqual(ids(), ['d1', 'd2', 'e1']);
  });
  test('Mitten in der Begrüßung aufgelegt: erst ein neues Signal zählt', async () => {
    const { dials, radio, see } = await setup();
    see('d1'); dials[0].ok('v1'); await pause(20);
    radio.onevent({ t: 'closed', link: 'v1', bye: true });
    await pause(900); assert.equal(dials.length, 1, 'nicht an die tote Kennung');
    see('d1'); assert.equal(dials.length, 2, 'mit neuem Signal sofort');
  });
  test('Reißt die Begrüßung nur ab, geht es ohne neues Signal weiter', async () => {
    const { dials, radio, see } = await setup();
    see('d1'); dials[0].ok('v1'); await pause(20);
    radio.onevent({ t: 'closed', link: 'v1' });
    await until(() => dials.length === 2, 'neuer Versuch', 1500);
  });
});
