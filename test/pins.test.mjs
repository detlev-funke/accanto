// Mentions in groups, pinned messages and decisions
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { mentionRanges, mentions } from '../src/core/mention.js';
import { connect, texts, until, user } from './helpers.mjs';

const people = [{ id: 'a', name: 'Ben' }, { id: 'b', name: 'Ben Olsen' }, { id: 'c', name: 'Zoë' }, { id: 'all', name: 'alle' }];
test('Who is meant by a name', () => {
  const who = text => mentions(text, people).map(p => p.id).join();
  assert.equal(who('Hallo @Ben, kommst du?'), 'a'); assert.equal(who('@ben olsen: bitte'), 'b'); assert.equal(who('@Benjamin und mail@ben.de'), ''); assert.equal(who('(@Zoë) und @alle!'), 'c,all'); assert.equal(who('Ben kommt'), '');
  assert.equal(mentions('@Ben', [...people, { id: 'd', name: 'ben' }]).length, 2, 'the same name twice: both are meant');
  assert.deepEqual(mentionRanges('x @Ben Olsen @Ben', people).map(([a, b]) => [a, b]), [[2, 12], [13, 17]]);
});
test('Mentions, pins and decisions reach everyone in the group', async () => {
  const s = await startServer(0), [a, b, c] = await Promise.all(['Anna', 'Ben', 'Caro'].map(n => user(s, n)));
  try {
    await Promise.all([connect(a, b), connect(a, c)]);
    const g = await a.createGroup([b.me.pubkey, c.me.pubkey], 'Team'); await until(() => b.conversation(g) && c.conversation(g), 'group');
    const x = await a.send(g, { text: 'Schau mal, @Ben' }), y = await a.send(g, { text: `Und @${a.everyone}: Montag geht es los` });
    await until(async () => (await texts(b, g)).length === 2 && (await texts(c, g)).length === 2, 'both messages');
    assert.deepEqual([b.calls(b.message(x.id)), c.calls(c.message(x.id)), b.calls(b.message(y.id)), b.calls(b.message(y.id), true), a.calls(a.message(x.id))], [true, false, true, false, false]);
    assert.equal(b.conversation(g).called, true); await b.markRead(g); assert.equal(b.conversation(g).called, false);
    assert.equal((await a.send(b.me.pubkey, { text: '@Ben' })).at, undefined, 'only in groups');
    await b.pin(y.id, 'decision'); await c.pin(x.id, 'pin');
    for (const m of [a, b, c]) await until(async () => (await m.pinned(g)).length === 2, 'pins');
    assert.deepEqual((await a.pinned(g)).map(p => [p.msg.id, p.what, p.by]).sort(), [[x.id, 'pin', c.me.pubkey], [y.id, 'decision', b.me.pubkey]].sort());
    await a.pin(x.id, ''); await until(async () => (await c.pinned()).length === 1, 'unpinned'); assert.equal(c.message(x.id).pin, undefined);
    await a.pin(x.id, 'nonsense'); await a.remove(y.id, { everyone: true }); await until(async () => (await b.pinned(g)).length === 0, 'deleted messages are no longer pinned');
  } finally { await s.close(); }
});
