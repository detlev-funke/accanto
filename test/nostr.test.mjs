import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bytesToHex, fromBase64, hexToBytes, randomBytes, toBase64 } from '../src/core/bytes.js';
import * as n from '../src/core/nostr.js';
import { normalizeRelayUrl } from '../src/core/relay.js';

// Offizielle Vektoren: github.com/paulmillr/nip44
const { valid, invalid } = JSON.parse(readFileSync(new URL('daten/nip44-vektoren.json', import.meta.url))).v2;

test('NIP-44: offizielle Vektoren', () => {
  for (const v of valid.get_conversation_key) assert.equal(bytesToHex(n.conversationKey(hexToBytes(v.sec1), v.pub2)), v.conversation_key);
  for (const [len, padded] of valid.calc_padded_len) assert.equal(n.paddedLength(len), padded);
  for (const v of valid.encrypt_decrypt) {
    const key = n.conversationKey(hexToBytes(v.sec1), n.getPublicKey(hexToBytes(v.sec2)));
    assert.equal(bytesToHex(key), v.conversation_key);
    assert.equal(n.encrypt44(v.plaintext, key, hexToBytes(v.nonce)), v.payload);
    assert.equal(n.decrypt44(v.payload, key), v.plaintext);
  }
  for (const v of invalid.get_conversation_key) assert.throws(() => n.conversationKey(hexToBytes(v.sec1), v.pub2), v.note);
  for (const v of invalid.decrypt) assert.throws(() => n.decrypt44(v.payload, hexToBytes(v.conversation_key)), v.note);
  for (const len of invalid.encrypt_msg_lengths) if (len < 1e6) assert.throws(() => n.encrypt44('x'.repeat(len), randomBytes(32)));
});

test('Base64 stimmt mit Buffer überein', () => {
  for (let len = 0; len < 70; len++) {
    const b = randomBytes(len);
    assert.equal(toBase64(b), Buffer.from(b).toString('base64'));
    assert.deepEqual(fromBase64(toBase64(b)), Uint8Array.from(b));
  }
});

test('Geheimer Schlüssel (NIP-19): Referenzwert und Fehler', () => {
  const sk = hexToBytes('67dea2ed018072d675f5415ecfaed7d2597555e202d85b3d65ea4e58d2d92ffa'), nsec = 'nsec1vl029mgpspedva04g90vltkh6fvh240zqtv9k0t9af8935ke9laqsnlfe5';
  assert.equal(n.nsecEncode(sk), nsec); assert.deepEqual(n.decodeSecret(nsec), sk);
  for (const bad of [nsec.replace('vl0', 'vl2'), 'npub10elfcs4fr0l0r8af98jlmgdh9c8tcxjvz9qkw038js35mp4dma8qzvjptg', 'Unsinn', '0'.repeat(64)]) assert.throws(() => n.decodeSecret(bad));
});

test('Relay-Adressen', () => {
  assert.equal(normalizeRelayUrl(' nos.lol/ '), 'wss://nos.lol');
  assert.equal(normalizeRelayUrl('ws://localhost:8787/relay'), 'ws://localhost:8787/relay');
  for (const s of ['http://x.de', 'ws://x.de', 'wss://a b', 'https://x.de', '']) assert.throws(() => normalizeRelayUrl(s), s);
});
