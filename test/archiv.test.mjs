// Chats kept at the top and in the archive: on all own devices, only for myself
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import { pack, unpack } from '../src/core/backup.js';
import * as nostr from '../src/core/nostr.js';
import { Messenger } from '../src/core/messenger.js';
import { place } from '../src/ui/nav.js';
import { MemoryStore } from './memory-store.mjs';
import { connect, got, pair, pause, until, user } from './helpers.mjs';

const at = (m, id) => { const { top, archived } = m.conversation(id); return [top, archived]; };

describe('Kept at the top, archive', { concurrency: 4 }, () => {
  let server; before(async () => { server = await startServer({ port: 0 }); }); after(() => server.close());

  test('Kept at the top: first in the list, among themselves by last message, on the other device too', async () => {
    const [a, b, toB, fromA] = await pair(server), c = await user(server, 'Cem'), d = await user(server, 'Dora'); await connect(a, c); await connect(a, d);
    const a2 = await user(server, 'Anna', { nsec: a.me.nsec }), toC = c.me.pubkey, toD = d.me.pubkey, order = m => m.conversations().map(x => x.id);
    await until(() => [toB, toC, toD].every(p => a2.isContact(p)), 'contacts on the second device');
    for (const to of [toB, toC, toD]) { await a.send(to, { text: 'hallo' }); await pause(1100); } // times are in whole seconds
    assert.deepEqual(order(a), [toD, toC, toB]);
    await a.keepOnTop(toB, true); await a.keepOnTop(toC, true); assert.deepEqual(order(a), [toC, toB, toD]);
    await until(() => order(a2).join() === [toC, toB, toD].join(), 'same order on the second device');
    await a.send(toB, { text: 'noch was' }); assert.deepEqual(order(a), [toB, toC, toD]);
    await a2.keepOnTop(toB, false); await until(() => !a.conversation(toB).top, 'taken down again');
    assert.deepEqual(at(b, fromA), [false, false], 'the other side notices nothing');
  });

  test('Archive: a new message brings it back, also on the other device; a muted one stays', async () => {
    const [a, b, toB, fromA] = await pair(server), b2 = await user(server, 'Ben', { nsec: b.me.nsec });
    await until(() => b2.isContact(fromA), 'contact on the second device'); await got(b, (await a.send(toB, { text: 'eins' })).id);
    await b.keepOnTop(fromA, true); await b.archive(fromA, true); assert.deepEqual(at(b, fromA), [false, true]); assert.equal(b.conversation(fromA).unread, 1, 'archiving does not count as reading');
    await until(() => b2.conversation(fromA).archived, 'archived on the second device'); await pause(1100);
    await got(b, (await a.send(toB, { text: 'zwei' })).id); assert.equal(b.conversation(fromA).archived, false); await until(() => !b2.conversation(fromA).archived, 'back on the second device');
    await b.archive(fromA, true); await b.mute(fromA, nostr.now() + 9); await pause(1100);
    await got(b, (await a.send(toB, { text: 'drei' })).id); assert.equal(b.conversation(fromA).archived, true); assert.equal(b.conversation(fromA).unread, 3);
    await b.mute(fromA, 0); assert.equal(b.conversation(fromA).archived, false, 'no longer muted: what came in the meantime brings it back');
    await b.archive(fromA, true); await b.archive(fromA, false); assert.equal(b.conversation(fromA).archived, false);
    await b.archive(fromA, true); await b.keepOnTop(fromA, true); assert.deepEqual(at(b, fromA), [true, false], 'at the top means out of the archive');
    assert.deepEqual(at(a, toB), [false, false]);
  });

  test('A message that was on its way while archiving counts as new, whatever the clock says', async () => {
    const [a, b, toB, fromA] = await pair(server), { id } = await a.send(toB, { text: 'vorher' }); await got(b, id); await b.archive(fromA, true);
    assert.equal(b.rows.contacts.get(fromA).archived, b.message(id).ts);
  });

  test('Group and notes to self, survives the restart, goes along into the backup', async () => {
    const [a, b, toB] = await pair(server), c = await user(server, 'Cem'); await connect(a, c);
    const g = await a.createGroup([toB, c.me.pubkey], 'Runde'), me = a.me.pubkey; await a.send(me, { text: 'merken' });
    await a.archive(g, true); await a.keepOnTop(me, true); await a.archive(toB, true); assert.deepEqual([at(a, g), at(a, me), at(a, toB)], [[false, true], [true, false], [false, true]], 'without any messages too');
    const again = await new Messenger({ store: a.mem, defaults: { relays: [server.relay], blossom: [server.http] } }).start(); assert.deepEqual([at(again, g), at(again, me)], [[false, true], [true, false]]); again.stop();
    const copy = new MemoryStore(); await unpack(copy, await pack(a.mem, 'langes Kennwort'), 'langes Kennwort');
    const back = await new Messenger({ store: copy, defaults: { relays: [server.relay], blossom: [server.http] } }).start(); assert.deepEqual([at(back, g), at(back, me), at(back, toB)], [[false, true], [true, false], [false, true]]); back.stop();
    const a2 = await user(server, 'Anna', { nsec: a.me.nsec }); await until(() => a2.conversation(g)?.archived && a2.rows.self.get('ich')?.top, 'on the second device');
    await a.archive(me, true); assert.deepEqual(at(a, me), [false, true]); await pause(1100); await a.send(me, { text: 'neu' }); assert.equal(a.conversation(me).archived, false, 'a new note brings the notes back');
  });

  test('Nothing of it stays when the contact or the group goes', async () => {
    const [a, , toB] = await pair(server), c = await user(server, 'Cem'); await connect(a, c); const g = await a.createGroup([toB, c.me.pubkey], 'Runde');
    await a.keepOnTop(toB, true); await a.archive(g, true); await a.removeContact(toB); await a.deleteConversation(g);
    for (const row of [a.rows.contacts.get(toB), a.rows.groups.get(g)]) assert.deepEqual([row.top, row.archived], [false, 0]);
  });

  test('From a chat in the archive, back leads to the archive', () => {
    assert.deepEqual(place([''], 'archive'), { path: 'archive', below: [''] });
    assert.deepEqual(place(['', 'archive'], 'chat/ab'), { path: 'chat/ab', below: ['', 'archive'] });
  });
});
