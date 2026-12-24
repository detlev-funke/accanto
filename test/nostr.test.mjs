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

test('NIP-19: Referenzwerte und Fehler', () => {
  const hex = '7e7e9c42a91bfef19fa929e5fda1b72e0ebc1a4c1141673e2794234d86addf4e', npub = 'npub10elfcs4fr0l0r8af98jlmgdh9c8tcxjvz9qkw038js35mp4dma8qzvjptg';
  assert.equal(n.npubEncode(hex), npub);
  for (const s of [npub, npub.toUpperCase(), hex, `nostr:${npub}`, `https://x.example/#/add/${npub}?n=Ute`]) assert.equal(n.decodePubkey(s), hex);
  assert.equal(n.decodePubkey('nprofile1qqsrhuxx8l9ex335q7he0f09aej04zpazpl0ne2cgukyawd24mayt8gpp4mhxue69uhhytnc9e3k7mgpz4mhxue69uhkg6nzv9ejuumpv34kytnrdaksjlyr9p'), '3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d');
  const sk = hexToBytes('67dea2ed018072d675f5415ecfaed7d2597555e202d85b3d65ea4e58d2d92ffa');
  assert.equal(n.nsecEncode(sk), 'nsec1vl029mgpspedva04g90vltkh6fvh240zqtv9k0t9af8935ke9laqsnlfe5');
  assert.deepEqual(n.decodeSecret(n.nsecEncode(sk)), sk);
  assert.throws(() => n.decodePubkey(npub.replace('elf', 'elg')));
  assert.throws(() => n.decodePubkey(n.nsecEncode(sk)), /geheimer/);
  assert.throws(() => n.decodeSecret(npub));
});

test('Gift Wrap: Empfänger liest, Dritte nicht, falscher Absender fliegt auf', () => {
  const [a, b, c] = [n.generateKey(), n.generateKey(), n.generateKey()];
  const B = n.getPublicKey(b), rumor = n.createRumor({ kind: 14, content: 'Hallo 👋', tags: [['p', B]] }, n.getPublicKey(a));
  const wrap = n.wrapRumor(rumor, a, B);
  assert.ok(n.verifyEvent(wrap));
  assert.deepEqual(n.unwrapRumor(wrap, b), rumor);
  assert.throws(() => n.unwrapRumor(wrap, c));
  assert.ok(wrap.pubkey !== rumor.pubkey && wrap.created_at <= n.now());
  // C behauptet, die Nachricht sei von A
  assert.throws(() => n.unwrapRumor(n.wrapRumor(rumor, c, B), b), /Absender/);
  assert.equal(n.verifyEvent({ ...wrap, content: 'x' }), false);
});

test('Relay-Adressen', () => {
  assert.equal(normalizeRelayUrl(' nos.lol/ '), 'wss://nos.lol');
  assert.equal(normalizeRelayUrl('ws://localhost:8787/relay'), 'ws://localhost:8787/relay');
  for (const s of ['http://x.de', 'ws://x.de', 'wss://a b', 'https://x.de', '']) assert.throws(() => normalizeRelayUrl(s), s);
});
