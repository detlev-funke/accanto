// Dialling after off and on: dead IDs take up no slot, and whoever leaves in the middle of the greeting is only dialled again after a new signal
import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { Near } from '../src/core/near.js';
import { pause, until } from './helpers.mjs';

/** Radio by hand: every dial hangs until the test ends it. */
const all = [];
async function setup() {
  const dials = [], radio = { start: async () => {}, rotate: async () => {}, stop: async () => {}, close: async () => {}, send: async () => {}, connect: id => new Promise((ok, fail) => dials.push({ id, ok, fail })) };
  const near = new Near({ radio, me: 'a'.repeat(64), contacts: () => [], onpeer() {}, onmessage() {}, onpair() {}, onagreed() {} });
  await near.start(); near.id = '000000000000'; all.push(near); // the smallest ID dials
  return { dials, radio, see: id => radio.onevent({ t: 'seen', id: id.repeat(6), rssi: -50 }), ids: () => dials.map(d => d.id.slice(0, 2)) };
}
after(() => all.splice(0).forEach(n => n.stop()));

describe('Dialling', { concurrency: true }, () => {
  test('Two dead IDs do not hold up the new one', async () => {
    const { see, ids } = await setup();
    see('d1'); see('d2'); see('d3'); assert.deepEqual(ids(), ['d1', 'd2'], 'at most two at once while both are sending');
    await pause(3100); see('e1'); assert.deepEqual(ids(), ['d1', 'd2', 'e1']);
  });
  test('When a slot frees up, whoever was sending just now is next at once', async () => {
    const { dials, see, ids } = await setup();
    see('d1'); see('d2'); see('e1'); assert.equal(dials.length, 2);
    dials[0].fail(Object.assign(new Error('weg'), { code: 'unseen' }));
    await until(() => dials.length === 3, 'the next dial', 300); assert.deepEqual(ids(), ['d1', 'd2', 'e1']);
  });
  test('Hung up in the middle of the greeting: only a new signal counts', async () => {
    const { dials, radio, see } = await setup();
    see('d1'); dials[0].ok('v1'); await pause(20);
    radio.onevent({ t: 'closed', link: 'v1', bye: true });
    await pause(900); assert.equal(dials.length, 1, 'not to the dead ID');
    see('d1'); assert.equal(dials.length, 2, 'at once with a new signal');
  });
  test('If the greeting merely breaks off, it continues without a new signal', async () => {
    const { dials, radio, see } = await setup();
    see('d1'); dials[0].ok('v1'); await pause(20);
    radio.onevent({ t: 'closed', link: 'v1' });
    await until(() => dials.length === 2, 'new attempt', 1500);
  });
});
