// Channels, invites and merging shared rows
import test from 'node:test';
import assert from 'node:assert/strict';
import { bytesToHex, randomBytes } from '../src/core/bytes.js';
import * as c from '../src/core/channel.js';
import * as n from '../src/core/nostr.js';
import * as rows from '../src/core/rows.js';

const [host, guest, eve] = [n.generateKey(), n.generateKey(), n.generateKey()], pub = n.getPublicKey;

test('Invite: link there and back, garbage is detected', () => {
  const invite = { pubkey: pub(host), secret: c.newSecret(), relays: ['wss://a.example', 'wss://b.example'] }, code = c.encodeInvite(invite);
  assert.deepEqual(c.decodeInvite(`https://x.example/app/#/add/${code}?n=Anna%20100%25`), { ...invite, code, name: 'Anna 100%' });
  assert.deepEqual(c.decodeInvite(` ${c.encodeInvite({ ...invite, relays: [] })}\n`).relays, []);
  assert.equal(c.decodeInvite(`Schau: https://x.example/#/add/${code}?n=%E0%A4%A und tschüss`).name, '');
  for (const bad of ['', 'hallo', 'https://x.example/#/add/abc', `https://x.example/#/add/${code.slice(0, 60)}`, 'B'.repeat(70), 'npub10elfcs4fr0l0r8af98jlmgdh9c8tcxjvz9qkw038js35mp4dma8qzvjptg']) assert.throws(() => c.decodeInvite(bad), bad);
});

test('Both sides arrive at the same secret; a different one per invite', () => {
  const invite = { pubkey: pub(host), secret: c.newSecret() }, hello = n.signEvent({ kind: 1011, content: '{}', tags: [['p', pub(host)]] }, eve); // Account eve, guest is the throwaway key
  const wrap = c.sealHello(hello, guest, invite), { K, event } = c.openHello(wrap, host, invite.secret);
  assert.deepEqual(event, hello); assert.deepEqual(K, c.joinKey(guest, invite));
  assert.notDeepEqual(c.joinKey(guest, { ...invite, secret: c.newSecret() }), K);
  // Neither account nor name nor secret are in the open on the relay
  for (const secret of [pub(eve), pub(host), invite.secret, bytesToHex(K)]) assert.ok(!JSON.stringify(wrap).includes(secret));
  assert.ok(n.verifyEvent(wrap));
});

test('Link with a planted account key: whoever crafted it cannot read along', () => {
  // Eve hands out a link made out to Anna (host) and knows the secret in it.
  const forged = { pubkey: pub(host), secret: c.newSecret() }, wrap = c.sealHello(n.signEvent({ kind: 1011 }, guest), guest, forged);
  assert.throws(() => c.openHello(wrap, eve, forged.secret));
});

test('Envelope: readable only with the secret, forgery is detected', () => {
  const K = randomBytes(32), event = n.signEvent({ kind: 14, content: 'Hallo 👋' }, guest), wrap = c.seal(event, K);
  assert.deepEqual(c.open(wrap, K), event); assert.throws(() => c.open(wrap, randomBytes(32)));
  assert.equal(wrap.tags[0][1], c.address(K)); assert.ok(wrap.created_at <= n.now() && wrap.pubkey !== event.pubkey);
  assert.throws(() => c.open(c.seal({ ...event, content: 'gefälscht' }, K), K)); assert.throws(() => c.open(c.seal({ ...event, pubkey: pub(eve) }, K), K));
});

test('Rows: simultaneous changes to different fields survive, order does not matter', () => {
  const base = rows.patch(rows.blank('x'), { status: 'contact', name: 'Ben' }, 100, { key: { id: 'k1', ts: 100 } });
  const a = rows.patch(base, { name: 'Benni' }, 110), b = rows.patch(base, { status: 'blocked' }, 105, { key: { id: 'k2', ts: 105 } });
  const ab = rows.merge(a, b), ba = rows.merge(b, a);
  assert.ok(rows.same(ab, ba)); assert.deepEqual([ab.name, ab.status, ab.keys.map(k => k.id)], ['Benni', 'blocked', ['k2', 'k1']]);
  assert.ok(ab.v > a.v && ab.v > b.v, 'supersedes both versions'); assert.ok(rows.same(rows.merge(ab, a), ab)); assert.equal(rows.merge(ab, b).v, ab.v);
  assert.equal(rows.patch(base, { name: 'Ben' }, 200), base, 'nothing changed'); assert.equal(rows.patch(a, { name: 'alt' }, 200, { ts: 50 }), a, 'older data loses');
});

test('Rows: a forgotten secret does not come back through an old device', () => {
  const old = rows.patch(rows.blank('x'), { status: 'contact' }, 100, { key: { id: 'k1', ts: 100 } });
  const gone = rows.patch(old, { status: 'gone' }, 120, { dead: ['k1'] }), again = rows.patch(gone, { status: 'contact' }, 130, { key: { id: 'k2', ts: 130 } });
  assert.deepEqual(gone.keys, []); assert.deepEqual(rows.merge(old, gone).keys, []); assert.deepEqual(rows.merge(old, again).keys.map(k => k.id), ['k2']);
  // not even if the clock of the old device is fast
  assert.deepEqual(rows.merge(rows.patch(old, {}, 500, { key: { id: 'k1', ts: 500 } }), again).keys.map(k => k.id), ['k2']);
});

test('Rows: any order leads to the same state everywhere', () => {
  let seed = 7; const rnd = m => (seed = seed * 48271 % 2147483647) % m;
  for (let round = 0; round < 3000; round++) {
    const start = rows.patch(rows.blank('x'), { name: 'a' }, 10), devices = [start, start, start], all = [start];
    for (let i = 0; i < 12; i++) {
      const d = rnd(3), t = 10 + rnd(6), gone = rnd(4) === 0, key = rnd(2) ? { id: `k${rnd(7)}`, ts: t, ...(rnd(2) && { seen: true }) } : undefined;
      const f = gone ? { status: 'gone' } : [{ name: `n${rnd(4)}` }, { status: ['contact', 'blocked', 'request'][rnd(3)] }][rnd(2)];
      devices[d] = rnd(3) ? rows.patch(devices[d], f, t, gone ? { dead: (devices[d].keys ?? []).map(k => k.id) } : { key }) : rows.merge(devices[d], all[rnd(all.length)]);
      all.push(devices[d]);
    }
    const x = devices.reduce(rows.merge), y = [...devices].reverse().reduce(rows.merge), z = [...all].sort(() => rnd(2) - .5).reduce(rows.merge);
    assert.ok(rows.same({ ...x, keys: null }, { ...z, keys: null }));
    // After the exchange everyone has the same, and it stays that way
    const xy = rows.merge(x, y); assert.ok(rows.same(xy, rows.merge(y, x))); assert.equal(rows.merge(xy, x).v, xy.v); assert.equal(rows.merge(xy, y).v, xy.v);
  }
});
