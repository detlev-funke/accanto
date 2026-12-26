// Mehrere Bilder in einer Kachel: Merkmal, Reihen, Löschen, Bluetooth, Schlafen
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { albumRun, isAlbum, newAlbum, sameAlbum } from '../src/core/album.js';
import { startServer } from '../dev/server.mjs';
import * as nostr from '../src/core/nostr.js';
import { Air } from './radio.mjs';
import { got, inject, pair, secretOf, until, user } from './helpers.mjs';

const bytes = n => new Uint8Array(500).fill(n), png = (n, more) => ({ bytes: bytes(n), mime: 'image/png', w: 4, h: 3, ...more });
const ids = list => list.map(x => x.id);

test('Reihen: nur direkt hintereinander, dieselbe Person, dasselbe Merkmal, nicht Stunden später', () => {
  const album = newAlbum(), x = (id, more = {}) => ({ id, from: 'a', ts: 100, album, ...more }), run = (list, i, skip) => ids(albumRun(list, i, skip)).join('');
  assert.ok(isAlbum(album)); for (const bad of [null, 7, '', 'x', album.toUpperCase() + 'g', album + '0', album.repeat(9)]) assert.ok(!isAlbum(bad));
  const list = [x('0', { album: undefined }), x('1'), x('2'), x('3'), x('4', { from: 'b' }), x('5'), x('6', { ts: 9000 }), x('7', { album: newAlbum(), ts: 9000 })];
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(i => run(list, i)), ['0', '123', '123', '123', '4', '5', '6', '7']);
  assert.equal(run([x('1'), x('2', { gone: true, album: undefined }), x('3')], 2, y => y.gone), '13');
  assert.ok(!sameAlbum(undefined, x('1')) && !sameAlbum(x('1', { album: undefined }), x('2', { album: undefined })));
});

describe('Kachel', { concurrency: 4 }, () => {
  test('Bilder tragen das Merkmal bis auf die Gegenseite; gelöschte und andere Nachrichten zählen nicht mit', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), album = newAlbum(), sent = [];
    for (let i = 0; i < 3; i++) sent.push(await a.sendFile(toB, png(i, { album })));
    const after = await a.send(toB, { text: 'und?' }), late = await a.sendFile(toB, png(9, { album }));
    await got(b, late.id); const at = b.message(sent[0].id); assert.equal(at.album, album); assert.equal(at.type, 'image');
    for (const m of [a, b]) { assert.deepEqual(ids(m.together(sent[1].id)), ids(sent)); assert.deepEqual(ids(m.together(late.id)), [late.id]); assert.deepEqual(ids(m.together(after.id)), [after.id]); }
    assert.deepEqual(b.together('gibt es nicht'), []);
    await a.react(sent[1].id, '👍'); await a.remove(sent[0].id, { everyone: true }); await got(b, sent[0].id, x => x.deleted);
    await until(() => b.message(sent[1].id).reactions[fromA], 'Reaktion'); assert.deepEqual(b.message(sent[2].id).reactions, {});
    assert.deepEqual(ids(b.together(sent[1].id)), ids(sent.slice(1))); assert.equal(b.message(sent[0].id).album, album);
    await b.remove(sent[1].id, { everyone: false }); assert.deepEqual(ids(b.together(sent[2].id)), [sent[2].id]);
    assert.equal((await b.media({ conv: fromA, type: 'image' })).length, 2);
  });

  test('Fremde Eingabe: Ein kaputtes, überlanges oder an Text gehängtes Merkmal gilt nicht', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), good = await a.sendFile(toB, png(1, { album: newAlbum() }));
    const { file } = await got(b, good.id), tags = [['p', toB], ['file-type', 'image/png'], ['encryption-algorithm', 'aes-gcm'], ['decryption-key', file.key], ['decryption-nonce', file.nonce]];
    const forged = (kind, ...album) => nostr.signEvent({ kind, content: file.url, created_at: nostr.now(), tags: [...tags, ['album', ...album]] }, nostr.decodeSecret(a.me.nsec));
    const bad = [forged(15, 'x'.repeat(20_000)), forged(15, '<img src=x>'), forged(15), forged(14, '0123456789abcdef')], fine = forged(15, '0123456789abcdef');
    await inject(s, a, secretOf(a, toB), ...bad, fine); assert.equal((await got(b, fine.id)).album, '0123456789abcdef');
    for (const e of bad) assert.ok(!('album' in await got(b, e.id)));
  });

  test('Ohne Internet über Bluetooth: Bilder kommen einzeln an und gehören trotzdem zusammen', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), air = new Air(), album = newAlbum(), sent = [];
    for (const m of [a, b]) { await m.setSettings({ near: true }); await m.useRadio(air.radio()); } await until(() => a.near.has(toB) && b.near.has(fromA), 'nah'); await s.close();
    await until(() => !a.relays()[0].connected, 'Netz weg');
    for (let i = 0; i < 5; i++) sent.push(await a.sendFile(toB, png(i, { album })));
    await got(b, sent[4].id); assert.deepEqual(ids(b.together(sent[4].id)), ids(sent)); assert.deepEqual(await b.fetchFile(b.message(sent[3].id)), bytes(3)); air.close();
  });

  test('Aus dem Schlaf geholte Bilder behalten ihr Merkmal; schon Gesichertes landet nicht doppelt in der Galerie', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), album = newAlbum(), me = a.me.pubkey, saved = []; a.album = { save: async () => { saved.push(1); return 'content://neu'; }, read: async () => null };
    const one = await a.sendFile(me, png(1, { album })), two = await a.sendFile(me, png(2, { album, saved: 'content://foto' })); assert.equal(a.message(two.id).saved, 'content://foto'); assert.equal(one.saved, null); assert.equal(saved.length, 0);
    a.stop(); const again = await user(s, 'Anna', { store: a.mem }), list = await again.messages(me); assert.deepEqual(list.map(x => x.album), [album, album]); assert.deepEqual(ids(again.together(two.id)), [one.id, two.id]);
  });
});
