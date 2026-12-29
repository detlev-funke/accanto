import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { qrMatrix } from '../src/platform/qr.js';

const hash = text => createHash('sha256').update(qrMatrix(text).map(r => r.map(Number).join('')).join('\n')).digest('hex').slice(0, 16);

// These matrices were read with zxing-cpp and match the Python library “qrcode” bit for bit.
const REFERENCE = [
  ['Accanto', 1, '32d8509262d1499c'],
  ['npub10xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqpkge6d', 5, '8da9d9403aecfa5c'],
  ['https://accanto.example/#add/npub10xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqpkge6d?n=Zoë 🙂', 6, '04efc01c3912c9d7'],
  ['0123456789'.repeat(21), 10, '6ccbc8a29d5f9b74'],
  ['x'.repeat(412), 15, '1545cdf36ca5be9f'],
];

test('QR matrices match the verified references', () => {
  for (const [text, version, expected] of REFERENCE) {
    assert.equal(qrMatrix(text).length, version * 4 + 17);
    assert.equal(hash(text), expected);
  }
});

test('texts that are too long are rejected', () => {
  assert.throws(() => qrMatrix('x'.repeat(413)), /too long/);
});
