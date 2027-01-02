// Modules: what is on by default, switching for all own devices, backup, and nobody stays visible by accident.
import assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import { pack, unpack } from '../src/core/backup.js';
import { cleanModules, MODULES, uses } from '../src/core/modules.js';
import { connect, texts, until, user } from './helpers.mjs';
import { MemoryStore } from './memory-store.mjs';
import { Air } from './radio.mjs';

suite('Modules', { concurrency: true }, () => {
  test('Everything there was before is on, writing with formatting and translating are not', () => {
    assert.deepEqual(Object.keys(MODULES).filter(id => !uses({}, id)), ['expenses', 'poker', 'tasks', 'pins', 'bridges', 'format', 'translate']); assert.equal(uses(undefined, 'play'), true); assert.equal(uses({ play: false }, 'play'), false);
    assert.deepEqual(cleanModules({ play: false, format: true, tags: 'no', nonsense: true, constructor: true }), { play: false, format: true });
    // Once one module: polls alone are there from the start, and whoever had both on keeps both
    assert.deepEqual([{}, { polls: true }, { polls: false }, { polls: true, poker: false }].map(x => [uses(x, 'polls'), uses(x, 'poker')]), [[true, false], [true, true], [false, false], [true, false]]);
    for (const x of [null, 'x', 7, undefined]) assert.deepEqual(cleanModules(x), {});
  });

  test('Applies to all own devices, survives a backup, and what others send still arrives', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), b = await user(s, 'Ben'), a2 = await user(s, '', { nsec: a.me.nsec }); await connect(a, b);
    await a.setSettings({ modules: { play: false, todos: false, nonsense: true } }); assert.deepEqual([a.uses('play'), a.uses('todos'), a.uses('tags')], [false, false, true]);
    await until(() => !a2.uses('play') && !a2.uses('todos'), 'second device'); assert.deepEqual(a2.settings.modules, { play: false, todos: false });
    await a.addTodo({ text: 'Milch' }); await a.setSettings({ typing: false }); assert.equal(a.uses('play'), false, 'other settings leave it alone');
    await b.send(a.me.pubkey, { text: 'Hallo #thema' }); await until(async () => (await texts(a, b.me.pubkey)).includes('Hallo #thema'), 'message');
    const copy = new MemoryStore(); await unpack(copy, await pack(a.mem, 'drei grüne Äpfel'), 'drei grüne Äpfel'); assert.deepEqual((await copy.getAll('self')).find(x => x.id === 'ich').modules, { play: false, todos: false });
    await a.setSettings({ modules: { ...a.settings.modules, todos: true } }); assert.equal(a.todos().length, 1, 'nothing was deleted'); await until(() => a2.uses('todos'), 'back on'); await s.close();
  });

  test('Switching off live typing ends it at once, and it stays off while writing', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), b = await user(s, 'Ben'); await connect(a, b); const { pubkey } = b.me, from = a.me.pubkey;
    await a.setLive(pubkey, true); a.typing(pubkey, true, { text: 'halb fertig' }); await until(() => b.draft(from)?.text === 'halb fertig', 'Ben reads along');
    await a.setSettings({ modules: { live: false } }); assert.equal(a.livesTo(pubkey), false); await until(() => !b.draft(from), 'gone for Ben', 3000);
    a.typing(pubkey, true, { text: 'geheim' }); await new Promise(r => setTimeout(r, 1200)); assert.equal(b.draft(from), null, 'only “typing…” goes along'); await s.close();
  });

  test('Switching off “New people nearby” makes you invisible at once', async () => {
    const s = await startServer({ port: 0 }), air = new Air(), a = await user(s, 'Anna'); await a.useRadio(air.radio()); await a.lightFire(); assert.equal(a.fire().on, true);
    await a.setSettings({ modules: { meet: false } }); assert.equal(a.fire().on, false); assert.equal(a.burning, false); await s.close();
  });
});
