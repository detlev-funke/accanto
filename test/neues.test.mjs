// Neues in der Liste eines Kontakts erscheint als Zeile im Verlauf
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as backup from '../src/core/backup.js';
import { startServer } from '../dev/server.mjs';
import { connect, got, pause, until, user } from './helpers.mjs';

const lines = (m, id) => (m.byConv.get(id) ?? []).filter(x => x.type === 'love' && !x.gone).map(x => x.loves.map(l => l.title));
const add = (m, title, topic = 'wandern') => m.saveFavorite({ title, topic: { id: topic, text: topic } });

test('Neues erscheint als eine Zeile, zählt nicht als ungelesen und verschwindet mit dem Eintrag', async () => {
  const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), b = await user(s, 'Ben');
  await add(b, 'Alte Liebe'); await connect(a, b);
  const toB = b.me.pubkey, fromA = a.me.pubkey;
  await until(() => a.theirFavorites(toB).length === 1, 'erste Liste'); assert.deepEqual(lines(a, toB), [], 'die erste Liste ist keine Neuigkeit');
  await got(b, (await a.send(toB, { text: 'Hallo' })).id);
  const c = await user(s, 'Anna 2', { nsec: a.me.nsec }); await until(() => c.isContact(toB) && c.theirFavorites(toB).length === 1, 'zweites Gerät');
  await add(b, 'Nachtwanderung'); await add(b, 'Sauerteig', 'kochen');
  await until(() => lines(a, toB).length, 'Zeile', 15_000);
  assert.deepEqual(lines(a, toB).map(l => l.toSorted()), [['Nachtwanderung', 'Sauerteig']]); assert.equal(a.conversation(toB).unread, 0); assert.equal(a.conversation(toB).last.type, 'love');
  await until(() => lines(c, toB).length, 'auch auf dem zweiten Gerät'); assert.equal(c.conversation(toB).last.id, a.conversation(toB).last.id);
  assert.deepEqual(lines(b, fromA), []); assert.deepEqual((await a.search('Nachtwanderung')).messages, []);
  const { way, marks, links, ...row } = await a.store.get('messages', a.conversation(toB).last.id); assert.equal(backup.check('messages', row).loves.length, 2);
  // gleich danach kommt noch etwas dazu, ein Eintrag wird umbenannt, eine neue Begründung ist keine Neuigkeit
  const [night] = b.favorites().filter(f => f.title === 'Nachtwanderung'), [bread] = b.favorites().filter(f => f.title === 'Sauerteig');
  await b.saveFavorite({ ...night, title: 'Sternwanderung' }); await b.saveFavorite({ ...bread, why: 'duftet' });
  await until(() => lines(a, toB)[0].includes('Sternwanderung'), 'umbenannt', 15_000); assert.deepEqual(lines(a, toB).map(l => l.toSorted()), [['Sauerteig', 'Sternwanderung']]);
  for (const f of b.favorites()) if (f.title !== 'Alte Liebe') await b.removeFavorite(f.id);
  await until(() => !lines(a, toB).length, 'verschwunden', 15_000); await pause(300);
  assert.equal(a.conversation(toB).last.text, 'Hallo'); assert.deepEqual([...s.events.values()].filter(e => e.kind === 1).length, 0);
  for (const m of [a, b, c]) m.stop(); await s.close();
});
