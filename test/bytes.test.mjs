// Base64 muss jede Länge und jeden Wert überstehen und Kaputtes ablehnen
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromBase64, toBase64 } from '../src/core/bytes.js';

test('Base64: hin und zurück wie bei allen anderen', () => {
  for (let n = 0; n < 300; n++) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n * 11) & 255), text = toBase64(bytes);
    assert.equal(text, Buffer.from(bytes).toString('base64')); assert.deepEqual(fromBase64(text), bytes); assert.deepEqual(fromBase64(text.replace(/=+$/, '')), bytes);
  }
  const big = new Uint8Array(1_000_000).map((_, i) => i * 7); assert.equal(toBase64(big.subarray(1)), Buffer.from(big.subarray(1)).toString('base64'));
  for (const bad of ['a b=', 'ab\n=', 'äöüß', 'ab-_', 'a=bc']) assert.throws(() => fromBase64(bad), /Base64/, bad);
});
