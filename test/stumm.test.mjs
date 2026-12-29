// Muting: applies on all own devices, messages still arrive
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import * as nostr from '../src/core/nostr.js';
import { Messenger } from '../src/core/messenger.js';
import { got, pair, until, user } from './helpers.mjs';

describe('Muting', () => {
  let server; before(async () => { server = await startServer({ port: 0 }); }); after(() => server.close());

  test('Contact and group, on both devices, and back again', async () => {
    const [a, b, toB, fromA] = await pair(server), b2 = await user(server, 'Ben', { nsec: b.me.nsec });
    await until(() => b2.isContact(fromA), 'contact on the second device');
    await b.mute(fromA, nostr.now() + 3600);
    await until(() => b2.conversation(fromA).muted, 'muted on the second device');
    const { id } = await a.send(toB, { text: 'hörst du mich' });
    await got(b, id); assert.equal(b.conversation(fromA).unread, 1);
    await b2.mute(fromA, 0);
    await until(() => !b.conversation(fromA).muted, 'unmuted again');
    assert.equal(b.mutedUntil(fromA), 0);
    assert.equal(a.conversation(toB).muted, false, 'the other side notices nothing');
  });
  test('Expires by itself, survives the restart and ends with the contact', async () => {
    const [, b, , fromA] = await pair(server);
    await b.mute(fromA, nostr.now() - 1); assert.equal(b.isMuted(fromA), false);
    await b.mute(fromA, nostr.now() + 99); b.stop();
    const again = await new Messenger({ store: b.mem, defaults: { relays: [server.relay], blossom: [server.http] } }).start();
    assert.equal(again.isMuted(fromA), true);
    await again.removeContact(fromA); assert.equal(again.rows.contacts.get(fromA).muted, 0); again.stop();
  });
  test('Notifications are on by default and can be turned off per device', async () => {
    const m = await user(server, 'Cleo');
    assert.deepEqual([m.settings.notes, m.settings.noteText, m.settings.noteNew], [true, true, true]);
    await m.setSettings({ noteText: false }); assert.equal(m.settings.noteText, false);
  });
});
