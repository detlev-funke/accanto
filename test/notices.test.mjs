// Notifications of the native shell: where tapping them leads
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import { pair, until } from './helpers.mjs';

Object.assign(globalThis, { matchMedia: () => ({ matches: false, addEventListener() {} }), document: { hidden: true, addEventListener() {} }, addEventListener() {} });
const { startNotices } = await import('../src/ui/notices.js');

describe('Notifications', () => {
  let server; before(async () => { server = await startServer({ port: 0 }); }); after(() => server.close());

  test('Whatever belongs to a game leads into the game, everything else into the chat', async () => {
    const [a, b, toB, fromA] = await pair(server), told = [];
    startNotices({ m: b }, { visible: false, on() {}, clear: async () => {}, ring: async () => {}, notify: async (tag, title, text, path) => { told.push(path); } }, Promise.resolve());
    const next = async (path, what) => { await until(() => told.length, what); assert.deepEqual(told.splice(0), [path], what); };
    const { id } = await a.invitePlay(toB, 'ttt');
    await next(`game/${id}`, 'invite');
    const mine = () => b.game(id).turn;
    if (mine()) await b.playMove(id, '0');
    await until(() => a.game(id).turn, 'their turn');
    await a.playMove(id, '4');
    await next(`game/${id}`, 'move');
    await a.send(toB, { text: 'gut gespielt', play: id });
    await next(`game/${id}`, 'written in the game');
    await a.send(toB, { text: 'bis morgen' });
    await next(`chat/${fromA}`, 'ordinary message');
  });
});
