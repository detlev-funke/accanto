// News in a contact's list appears as a line in the history
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as backup from '../src/core/backup.js';
import { startServer } from '../dev/server.mjs';
import { connect, got, pause, until, user } from './helpers.mjs';

const lines = (m, id) => (m.byConv.get(id) ?? []).filter(x => x.type === 'love' && !x.gone).map(x => x.loves.map(l => l.title));
const add = (m, title, topic = 'wandern') => m.saveFavorite({ title, topic: { id: topic, text: topic } });

test('News appears as one line, does not count as unread and disappears with the entry', async () => {
  const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), b = await user(s, 'Ben');
  await add(b, 'Alte Liebe'); await connect(a, b);
  const toB = b.me.pubkey, fromA = a.me.pubkey;
  await until(() => a.theirFavorites(toB).length === 1, 'first list'); assert.deepEqual(lines(a, toB), [], 'the first list is not news');
  await got(b, (await a.send(toB, { text: 'Hallo' })).id);
  const c = await user(s, 'Anna 2', { nsec: a.me.nsec }); await until(() => c.isContact(toB) && c.theirFavorites(toB).length === 1, 'second device');
  await add(b, 'Nachtwanderung'); await add(b, 'Sauerteig', 'kochen');
  await until(() => lines(a, toB).length, 'line', 15_000);
  assert.deepEqual(lines(a, toB).map(l => l.toSorted()), [['Nachtwanderung', 'Sauerteig']]); assert.equal(a.conversation(toB).unread, 0); assert.equal(a.conversation(toB).last.type, 'love');
  await until(() => lines(c, toB).length, 'on the second device too'); assert.equal(c.conversation(toB).last.id, a.conversation(toB).last.id);
  assert.deepEqual(lines(b, fromA), []); assert.deepEqual((await a.search('Nachtwanderung')).messages, []);
  const { way, marks, links, ...row } = await a.store.get('messages', a.conversation(toB).last.id); assert.equal(backup.check('messages', row).loves.length, 2);
  // right after that something else is added, an entry is renamed, a new reason is not news
  const [night] = b.favorites().filter(f => f.title === 'Nachtwanderung'), [bread] = b.favorites().filter(f => f.title === 'Sauerteig');
  await b.saveFavorite({ ...night, title: 'Sternwanderung' }); await b.saveFavorite({ ...bread, why: 'duftet' });
  await until(() => lines(a, toB)[0].includes('Sternwanderung'), 'renamed', 15_000); assert.deepEqual(lines(a, toB).map(l => l.toSorted()), [['Sauerteig', 'Sternwanderung']]);
  for (const f of b.favorites()) if (f.title !== 'Alte Liebe') await b.removeFavorite(f.id);
  await until(() => !lines(a, toB).length, 'disappeared', 15_000); await pause(300);
  assert.equal(a.conversation(toB).last.text, 'Hallo'); assert.deepEqual([...s.events.values()].filter(e => e.kind === 1).length, 0);
  for (const m of [a, b, c]) m.stop(); await s.close();
});
