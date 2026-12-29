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
    const [a, b, toB, fromA] = await pair(server), told = []; let symbol;
    startNotices({ m: b }, { visible: false, on() {}, clear: async () => {}, ring: async () => {}, notify: async (tag, title, text, path, still, silent, game) => { told.push(path); symbol = game; } }, Promise.resolve());
    const next = async (path, what, game) => { await until(() => told.length, what); assert.deepEqual(told.splice(0), [path], what); assert.equal(symbol, game, `${what}: symbol for games`); };
    const { id } = await a.invitePlay(toB, 'ttt');
    await next(`game/${id}`, 'invite', true);
    const mine = () => b.game(id).turn;
    if (mine()) await b.playMove(id, '0');
    await until(() => a.game(id).turn, 'their turn');
    await a.playMove(id, '4');
    await next(`game/${id}`, 'move', true);
    await a.send(toB, { text: 'gut gespielt', play: id });
    await next(`game/${id}`, 'written in the game', false);
    await a.send(toB, { text: 'bis morgen' });
    await next(`chat/${fromA}`, 'ordinary message', false);
    // A move while a message is still unread must not hide that
    if (b.game(id).turn) { await b.playMove(id, '1'); await until(() => a.game(id).turn, 'their turn again'); }
    await a.playMove(id, '8'); await next(`game/${id}`, 'move next to an unread message', false);
  });

  test('Battleship: the answer sent ahead arrives, and nobody is notified twice', async () => {
    const [a, b, toB, fromA] = await pair(server), told = [], ships = await import('../src/games/ships.js'), salt = 'a'.repeat(32), fleet = [ships.randomFleet(), ships.randomFleet()];
    startNotices({ m: b }, { visible: false, on() {}, clear: async () => {}, ring: async () => {}, notify: async (tag, title, text, path) => { told.push(path); } }, Promise.resolve());
    const { id } = await b.invitePlay(fromA, 'ships'), turn = m => until(() => m.game(id)?.turn, 'turn'); // a was invited and starts
    await turn(a); await a.playMove(id, `flotte ${ships.commit(fleet[0], salt)} AAAA`); await turn(b); await b.playMove(id, `flotte ${ships.commit(fleet[1], salt)} AAAA`); await turn(a); await until(() => told.length === 1, 'fleet'); told.length = 0;
    await a.playMove(id, `schuss ${fleet[1][0][0]}`); await until(() => told.length === 1, 'shot'); await b.playMove(id, 'treffer'); await assert.rejects(b.playMove(id, 'treffer'), 'once is enough');
    await until(() => a.game(id).told?.result === 'treffer', 'hit known at once'); assert.equal(a.game(id).turn, false); assert.equal(b.game(id).turn, true); assert.equal(a.conversation(toB).unread, 0); assert.equal(told.length, 1); await b.playMove(id, 'treffer a1'); await turn(a); assert.equal(a.game(id).told, null);
  });
});
