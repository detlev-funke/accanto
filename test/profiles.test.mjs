// Several profiles in one app: the list, what leaves the page, listening while asleep, calls, and one key only once.
import assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import { pack } from '../src/core/backup.js';
import { Phone } from '../src/core/call.js';
import { Messenger } from '../src/core/messenger.js';
import { databaseOf, FIRST, isPath, pathOf, Profiles, readPath, tagOf, together } from '../src/core/profiles.js';
import { user } from './helpers.mjs';
import { MemoryStore } from './memory-store.mjs';

suite('Profiles', { concurrency: true }, () => {
  test('The first one is what there has always been; adding, changing, removing', async () => {
    const store = new MemoryStore(), p = await new Profiles(store).load(); assert.deepEqual(p.list, [{ id: FIRST, name: '', kind: 'private' }]); assert.equal(databaseOf(p.list[0]), 'accanto');
    const work = await p.add({ kind: 'work', name: '  Firma\n Nord  ' }); assert.match(work.id, /^[0-9a-f]{8}$/); assert.equal(work.name, 'Firma Nord'); assert.equal(databaseOf(work), `accanto-${work.id}`);
    await p.change(work.id, { name: 'x'.repeat(80), kind: 'nonsense', id: 'other' });
    const again = await new Profiles(store).load(); assert.deepEqual(again.list[1], { id: work.id, name: 'x'.repeat(24), kind: 'private' });
    await again.remove(FIRST); assert.deepEqual(again.list.map(x => x.id), [work.id]); assert.equal((await again.add()).id, FIRST, 'the free place is used again');
    for (const x of [...again.list]) await again.remove(x.id); assert.deepEqual(again.list, [{ id: FIRST, name: '', kind: 'private' }]);
    for (let i = 0; i < 7; i++) await again.add(); await assert.rejects(again.add(), /as many profiles as fit/);
    await store.put('kv', { k: 'profiles', v: [{ id: '../x' }, null, { id: FIRST }, { id: FIRST, name: 'twice' }] }); assert.deepEqual((await new Profiles(store).load()).list, [{ id: FIRST, name: '', kind: 'private' }]);
  });

  test('Notifications and links name their profile, those of the first stay as they are', () => {
    const work = { id: '0123abcd' }; assert.equal(pathOf({ id: FIRST }, 'chat/ab'), 'chat/ab'); assert.equal(tagOf({ id: FIRST }, 'ab'), 'ab');
    for (const path of ['chat/ab', '', 'add/x?n=A%20B']) assert.deepEqual(readPath(pathOf(work, path)), { id: '0123abcd', path }); assert.equal(tagOf(work, 'ab'), '0123abcd-ab');
    assert.deepEqual(readPath('p/0123abcd'), { id: '0123abcd', path: '' }); for (const path of ['', 'chat/ab', 'profile', 'p']) assert.deepEqual(readPath(path), { id: null, path });
  });

  test('Asleep: same servers share connections, foreign ones never learn of the others', () => {
    const w = (relays, n, more = {}) => ({ relays, filters: [`f${n}`], slow: null, minutes: 360, near: false, ...more }), slow = a => JSON.stringify({ kinds: [30078], authors: [a] });
    const all = together([w(['a', 'b'], 1, { slow: slow('x') }), w(['firma'], 2, { minutes: 30 }), w(['b', 'a'], 3, { slow: slow('y'), near: true })]);
    assert.deepEqual(all.groups, [{ relays: ['a', 'b'], filters: ['f1', 'f3'], slow: JSON.stringify({ kinds: [30078], authors: ['x', 'y'] }) }, { relays: ['firma'], filters: ['f2'], slow: null }]);
    assert.deepEqual([all.minutes, all.near], [30, true]); assert.equal(together([w(['a'], 1), null]), null, 'one is busy: nobody sleeps'); assert.equal(together([]), null);
  });

  test('On the phone in one profile: the other is busy and cannot start a call', async () => {
    const sent = [], notes = []; let away = true;
    const p = new Phone({ elsewhere: () => away, send: (conv, to, x) => sent.push(x), note: async (id, x) => notes.push(x.s), invite: async () => 'id' }), x = { id: 'c1', conv: 'b', from: 'b', ts: Date.now() / 1000, video: false, s: 'ab'.repeat(8) };
    p.invited(x); assert.equal(p.busy, false); assert.deepEqual([sent[0].y, sent[0].why, notes[0]], ['bye', 'busy', 'busy']); await assert.rejects(p.start('b', {}), /already on a call/); assert.throws(() => p.join('c', 'b', {}), /already on a call/);
    away = false; p.invited({ ...x, id: 'c2' }); assert.equal(p.view().state, 'ring'); p.close();
  });

  test('The same key only once, neither typed in nor from a backup', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), make = () => new Messenger({ store: new MemoryStore(), defaults: { relays: [s.relay], blossom: [s.http] }, elsewhere: { has: key => key === a.me.pubkey } }).start();
    const b = await make(), again = /already have a profile/; await assert.rejects(b.importAccount(a.me.nsec), again); assert.equal(b.me, null);
    await assert.rejects(b.restore(await pack(a.mem, 'drei grüne Äpfel'), 'drei grüne Äpfel'), again); assert.equal(b.me, null);
    await b.createAccount('Anna K.'); assert.notEqual(b.me.pubkey, a.me.pubkey); b.stop(); await s.close();
  });
});

test('Addresses from outside: everything an invite can contain, nothing else', () => {
  for (const name of ['O\'Neil (neu)', 'Zoë & Söhne!', '*~_.-', '😀']) assert.ok(isPath(`add/Ab-_9?n=${encodeURIComponent(name)}`), name);
  for (const path of ['', 'chat/ab', 'p/0123abcd/add/x?n=A&t=B']) assert.ok(isPath(path), path);
  for (const path of [null, undefined, {}, 'add/x y', 'add/x"', 'a#b', 'https://example.org', '<b>', 'a\nb', 'x'.repeat(5000)]) assert.ok(!isPath(path), String(path).slice(0, 20));
});
