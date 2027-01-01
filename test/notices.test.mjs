// Notifications of the native shell: where tapping them leads
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import { connect, got, pair, pause, until, user } from './helpers.mjs';

Object.assign(globalThis, { matchMedia: () => ({ matches: false, addEventListener() {} }), document: { hidden: true, addEventListener() {} }, addEventListener() {} });
const outside = { tag: x => x, link: x => x, label: x => x };
const { startNotices } = await import('../src/ui/notices.js');

describe('Notifications', () => {
  let server; before(async () => { server = await startServer({ port: 0 }); }); after(() => server.close());

  test('Whatever belongs to a game leads into the game, everything else into the chat', async () => {
    const [a, b, toB, fromA] = await pair(server), told = []; let symbol, kind;
    startNotices({ m: b, outside }, { visible: false, on() {}, clear: async () => {}, ring: async () => {}, notify: async (tag, title, text, path, still, silent, game, k) => { told.push(path); symbol = game; kind = k; } }, Promise.resolve());
    const next = async (path, what, game, move = game) => { await until(() => told.length, what); assert.deepEqual(told.splice(0), [path], what); assert.equal(symbol, game, `${what}: symbol for games`); assert.equal(kind, move ? 'games' : 'messages', `${what}: how it vibrates`); };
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
    await a.playMove(id, '8'); await next(`game/${id}`, 'move next to an unread message', false, true);
    const c = await user(server, 'Cem'); await connect(a, c);
    const group = await a.createGroup([toB, c.me.pubkey], 'Runde'); await until(() => b.conversation(group), 'group arrived'); await a.send(group, { text: 'hallo zusammen' });
    await until(() => kind === 'others', 'a group is not a contact');
  });

  test('While it is quiet only an urgent message gets through, with a button to answer', async () => {
    const [a, b, toB, fromA] = await pair(server), told = [];
    startNotices({ m: b, outside }, { visible: false, on() {}, clear: async () => {}, ring: async () => {}, notify: async (tag, title, text, path, still, silent, game, kind, answer) => { told.push([text, answer]); } }, Promise.resolve());
    await b.setState({ s: 'dnd', hold: true }); await until(() => a.away(toB), 'quiet');
    await a.send(toB, { text: 'nur so' }); await until(() => b.byConv.get(fromA)?.at(-1)?.text === 'nur so', 'arrived'); await pause(150); assert.deepEqual(told, []);
    const { id } = await a.send(toB, { text: 'Rohrbruch', urgent: true }); await until(() => told.length, 'told');
    assert.match(told[0][0], /Urgent: Rohrbruch/); assert.equal(told[0][1].key, id); await b.refuse(id, told[0][1].label); await until(() => a.away(toB)?.why === 'refused', 'refused');
    await a.send(toB, { text: 'doch', urgent: true }); await until(() => b.byConv.get(fromA).at(-1).text === 'doch', 'arrived too'); await pause(150); assert.equal(told.length, 1, 'not again today');
  });

  test('Android starts out with rhythms that can also be chosen', async () => {
    const { RHYTHMS, rhythmOf } = await import('../src/ui/vibration.js'), java = await readFile(new URL('../android/java/org/accanto/app/Notes.java', import.meta.url), 'utf8');
    const start = [...java.split('long[] rhythm(String kind)')[1].split('\n')[0].matchAll(/new long\[\]\{([\d, ]+)\}/g)].map(m => m[1].split(', ').map(Number));
    assert.equal(start.length, 5);
    for (const p of start) assert.ok(Object.values(RHYTHMS).some(r => String(r) === String(p.length % 2 ? p.slice(0, -1) : p)), String(p));
    assert.deepEqual(rhythmOf([[1000, 1203], [1400, 1410], [1420, 9000]]), [0, 203, 197, 30, 30, 2000], 'knocked: exactly as pressed, only never too short or too long');
    assert.equal(rhythmOf(Array.from({ length: 30 }, (_, i) => [i * 300, i * 300 + 100])).length, 40, 'no more than Android is given');
  });

  test('Read on another of my devices: the notification goes, but not before everything there is read', async () => {
    const [a, b, toB, fromA] = await pair(server), b2 = await user(server, '', { nsec: b.me.nsec }), told = [], gone = [];
    await until(() => b2.isContact(fromA), 'second device');
    startNotices({ m: b2, outside }, { visible: false, on() {}, clear: async tag => { gone.push(tag); }, ring: async () => {}, notify: async tag => { told.push(tag); } }, Promise.resolve());
    for (const receipts of [true, false]) { // without read receipts only my own devices learn of it
      await b.setSettings({ receipts }); told.length = gone.length = 0;
      const x = await a.send(toB, { text: 'eins', thread: 'reise' }), y = await a.send(toB, { text: 'zwei' });
      await until(() => told.length === 2, 'both notified'); await Promise.all([x, y].map(({ id }) => got(b, id)));
      await b.markRead(fromA, 'reise'); await got(b2, x.id, m => !m.unread); await pause(50); assert.deepEqual(gone, [], 'one is still unread');
      await b.markRead(fromA); await until(() => gone.length, 'notification gone'); assert.deepEqual(gone, [fromA]);
    }
    // A move in a game, seen in the game itself
    const { id } = await a.invitePlay(toB, 'ttt'); await until(() => told.length === 3, 'invite'); await got(b, id); gone.length = 0;
    await b.markSeen(id); await until(() => gone.includes(fromA), 'invite seen');
  });

  test('A message that has been read does not stay because something else in the chat is still open', async () => {
    const [a, b, toB, fromA] = await pair(server), gone = [], told = [];
    startNotices({ m: b, outside }, { visible: false, on() {}, clear: async tag => { gone.push(tag); }, ring: async () => {}, notify: async tag => { told.push(tag); } }, Promise.resolve());
    const one = await a.invitePlay(toB, 'ttt'), two = await a.invitePlay(toB, 'vier'); await until(() => told.length === 2, 'both invites');
    await b.markSeen(one.id); await pause(50); assert.deepEqual(gone, [], 'the other one is what is shown'); await a.send(toB, { text: 'los gehts', play: one.id }); await until(() => told.length === 3, 'written in the game');
    await b.markRead(fromA, undefined, one.id); await until(() => gone.length, 'gone'); assert.deepEqual(gone, [fromA]); assert.equal(b.conversation(fromA).unread, 1, `${two.id} still waits`);
  });

  test('Battleship: the answer sent ahead arrives, and nobody is notified twice', async () => {
    const [a, b, toB, fromA] = await pair(server), told = [], ships = await import('../src/games/ships.js'), salt = 'a'.repeat(32), fleet = [ships.randomFleet(), ships.randomFleet()];
    startNotices({ m: b, outside }, { visible: false, on() {}, clear: async () => {}, ring: async () => {}, notify: async (tag, title, text, path) => { told.push(path); } }, Promise.resolve());
    const { id } = await b.invitePlay(fromA, 'ships'), turn = m => until(() => m.game(id)?.turn, 'turn'); // a was invited and starts
    await turn(a); await a.playMove(id, `flotte ${ships.commit(fleet[0], salt)} AAAA`); await turn(b); await b.playMove(id, `flotte ${ships.commit(fleet[1], salt)} AAAA`); await turn(a); await until(() => told.length === 1, 'fleet'); told.length = 0;
    await a.playMove(id, `schuss ${fleet[1][0][0]}`); await until(() => told.length === 1, 'shot'); await b.playMove(id, 'treffer'); await assert.rejects(b.playMove(id, 'treffer'), 'once is enough');
    await until(() => a.game(id).told?.result === 'treffer', 'hit known at once'); assert.equal(a.game(id).turn, false); assert.equal(b.game(id).turn, true); assert.equal(a.conversation(toB).unread, 0); assert.equal(told.length, 1); await b.playMove(id, 'treffer a1'); await turn(a); assert.equal(a.game(id).told, null);
  });

  test('Quiet times: nothing is shown and nothing rings, afterwards only what is still unread', async () => {
    const [a, b, toB, fromA] = await pair(server), c = await user(server, 'Cem'), told = [], rung = []; await connect(c, b);
    startNotices({ m: b, outside }, { visible: false, on() {}, clear: async () => {}, ring: async () => { rung.push(1); }, notify: async (tag, title, text, path, still) => { told.push([tag, text, still]); } }, Promise.resolve());
    await b.setState({ s: 'dnd' }); await a.send(toB, { text: 'eins' }); await a.send(toB, { text: 'zwei' }); const x = await c.send(toB, { text: 'drei' }); await until(() => b.conversation(fromA)?.unread === 2 && b.message(x.id), 'arrived'); await pause(80);
    assert.deepEqual([told, rung], [[], []]); await b.markRead(c.me.pubkey); await b.setState(null); await until(() => told.length, 'afterwards'); await pause(50); assert.deepEqual(told, [[fromA, 'zwei', false]]);
    const now = new Date(), from = (now.getHours() * 60 + now.getMinutes() + 1439) % 1440; await b.setSettings({ quiet: { on: true, times: [{ days: [0, 1, 2, 3, 4, 5, 6], from, to: (from + 60) % 1440 }] } });
    await a.send(toB, { text: 'vier' }); await until(() => b.conversation(fromA).last.text === 'vier', 'arrived'); await pause(50); assert.equal(told.length, 1); await b.setSettings({ quiet: { on: false, times: [] } }); await until(() => told.length === 2, 'switched off');
  });
});
