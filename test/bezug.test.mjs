// Message about an entry from “What I love”
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as nostr from '../src/core/nostr.js';
import { startServer } from '../dev/server.mjs';
import { got, inject, pair, secretOf, until } from './helpers.mjs';

test('The reference arrives, stays when editing and disappears when deleting', async () => {
  const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s);
  await b.saveFavorite({ title: 'Nachtwanderung', why: 'Sterne', topic: { id: 'wandern', text: 'Wandern' } });
  const [item] = await until(() => a.theirFavorites(toB).length && a.theirFavorites(toB), 'list arrives');
  const { id } = await a.send(toB, { text: 'Erzähl!', about: item }), want = { title: 'Nachtwanderung', topic: { id: 'wandern', text: 'Wandern' } };
  assert.deepEqual((await got(b, id)).about, want); assert.deepEqual(a.message(id).about, want);
  assert.deepEqual((await b.search('nachtwand')).messages.map(x => x.id), [id], 'can be found through the entry');
  await a.edit(id, { text: 'Erzähl mir alles!' }); assert.deepEqual((await got(b, id, x => x.editedAt)).about, want);
  await a.remove(id, { everyone: true }); assert.equal((await got(b, id, x => x.deleted)).about, undefined);
  const voice = await a.sendFile(toB, { bytes: new Uint8Array([1, 2]), mime: 'audio/webm', duration: 1, about: item }); assert.deepEqual((await got(b, voice.id)).about, want);
  // Foreign input is shortened and cleaned, incomplete input is dropped
  const now = Math.floor(Date.now() / 1000), event = love => nostr.signEvent({ kind: 14, created_at: now - 1, content: 'Test', tags: [['p', toB], love] }, nostr.decodeSecret(a.me.nsec));
  const long = event(['love', '\u202E' + 'x'.repeat(500), 'wandern', 'W'.repeat(90)]), half = event(['love', 'Nur ein Name']); await inject(s, a, secretOf(a, toB), long, half);
  const { about } = await got(b, long.id); assert.equal(about.title, 'x'.repeat(80)); assert.equal(about.topic.text, 'W'.repeat(40)); assert.equal((await got(b, half.id)).about, undefined);
  a.stop(); b.stop(); await s.close();
});
