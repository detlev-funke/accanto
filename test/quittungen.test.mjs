// Ticks, “typing…” and games over real local relays
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import * as channel from '../src/core/channel.js';
import { replay } from '../src/core/play.js';
import ttt from '../src/games/ttt.js';
import { MemoryStore } from './memory-store.mjs';
import { connect, got, inject, link, pair, pause, secretOf, until, user } from './helpers.mjs';

const done = async (s, ...users) => { users.forEach(m => m.stop()); await s.close(); };
const server = () => startServer({ port: 0 });
/** Everything in a channel, decrypted */
const inside = (s, K) => [...s.events.values()].flatMap(e => { try { return e.kind === 1059 ? [channel.open(e, K)] : []; } catch { return []; } });

describe('Ticks', { concurrency: 4 }, () => {
  test('Delivered, then read; my own second device knows it too', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), b2 = await user(s, '', { nsec: b.me.nsec }); await until(() => b2.isContact(fromA), 'second device');
    const list = []; for (const text of ['eins', 'zwei', 'drei']) list.push(await a.send(toB, { text }));
    await got(a, list[2].id, x => x.got?.[toB] === 1); assert.equal(b.conversation(fromA).unread, 3); await got(b2, list[2].id);
    await b.markRead(fromA); for (const { id } of list) await got(a, id, x => x.got?.[toB] === 2);
    await until(() => b2.conversation(fromA).unread === 0, 'read on the second device');
    // bundled: not one envelope per message and device
    const n = inside(s, secretOf(a, toB)).filter(e => e.kind === 1015).length; assert.ok(n <= 4, `${n} receipts`);
    const a2 = await user(s, '', { nsec: a.me.nsec }); await got(a2, list[0].id, x => x.got?.[toB] === 2); await pause(200); assert.equal([...a2.ops.values()].filter(o => o.kind === 1015).length, 0); await done(s, a, a2, b, b2);
  });

  test('Without read receipts: the other side only learns “delivered”, own devices still learn “read”', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), b2 = await user(s, '', { nsec: b.me.nsec }); await until(() => b2.isContact(fromA), 'second device'); await b.setSettings({ receipts: false });
    const m = await a.send(toB, { text: 'psst' }); await got(b, m.id); await got(b2, m.id); await b.markRead(fromA); await until(() => b2.conversation(fromA).unread === 0, 'second device'); await got(a, m.id, x => x.got?.[toB]); await pause(300);
    assert.equal(a.message(m.id).got[toB], 1); assert.ok(!inside(s, secretOf(a, toB)).some(e => e.kind === 1015 && e.content === '2')); await done(s, a, b, b2);
  });

  test('Requests learn nothing until I accept', async () => {
    const s = await server(), a = await user(s, 'Anna'), b = await user(s, 'Ben'); await b.join(await link(a)); const toB = b.me.pubkey, fromA = a.me.pubkey, m = await b.send(fromA, { text: 'hallo?' }); await got(a, m.id); await a.markRead(toB); a.typing(toB);
    await pause(2300); assert.equal(b.message(m.id).got, undefined); assert.equal(inside(s, secretOf(a, toB)).filter(e => e.pubkey === fromA).length, 0); await a.acceptConversation(toB); await got(b, m.id, x => x.got?.[fromA] === 2); await done(s, a, b);
  });

  test('When delivered, when read: both stay, on the second device too; made-up times are corrected', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), m = await a.send(toB, { text: 'wann?' }); await got(a, m.id, x => x.gotAt?.[toB]?.[0]); const [came, seen] = a.message(m.id).gotAt[toB]; assert.ok(came >= m.ts); assert.equal(seen, 0);
    await pause(1100); await b.markRead(fromA); await got(a, m.id, x => x.gotAt[toB][1]); const both = a.message(m.id).gotAt[toB]; assert.equal(both[0], came); assert.ok(both[1] > came);
    const a2 = await user(s, '', { nsec: a.me.nsec }); await got(a2, m.id, x => x.gotAt?.[toB]?.every(Boolean)); assert.deepEqual(a2.message(m.id).gotAt[toB], both); const again = await user(s, '', { store: a.mem }); assert.deepEqual((await again.recall(m.id)).gotAt[toB], both); again.stop();
    const n = await a.send(toB, { text: 'zwei' }), K = secretOf(a, toB); await got(a, n.id, x => x.got?.[toB] === 1);
    for (const at of [n.ts - 5000, n.ts + 80_000]) await inject(s, b, K, { kind: 1015, content: '2', created_at: at, tags: [['p', fromA], ['e', n.id]] }); await got(a, n.id, x => x.got[toB] === 2); await pause(150);
    const when = a.message(n.id).gotAt[toB][1]; assert.ok(when >= n.ts && when <= Date.now() / 1000 + 1, String(when)); await done(s, a, a2, b);
  });

  test('Group: per person', async () => {
    const s = await server(), [a, b, toB] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const toC = c.me.pubkey, g = await a.createGroup([toB, toC], 'G'); await until(() => b.conversation(g) && c.conversation(g), 'group');
    const m = await a.send(g, { text: 'wer liest?' }); await got(b, m.id); await b.markRead(g); await got(a, m.id, x => x.got?.[toB] === 2 && x.got?.[toC] === 1); await done(s, a, b, c);
  });

  test('Nobody sends receipts for messages that are not theirs to confirm, or on behalf of others', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), K = secretOf(a, toB), m = await b.send(fromA, { text: 'meine' }); await got(a, m.id);
    await inject(s, b, K, { kind: 1015, content: '2', tags: [['p', fromA], ['e', m.id], ['e', 'quatsch']] }); await pause(200); assert.equal(a.message(m.id).unread, true); assert.equal(a.message(m.id).got, undefined); await done(s, a, b);
  });
});

test('“Typing…”: appears live, disappears with the message, is not stored and can be turned off', async () => {
  const s = await server(), [a, b, toB, fromA] = await pair(s), shown = () => b.conversation(fromA).typing.length; await until(() => !a.outbox.size && !b.outbox.size, 'quiet'); await pause(150); const before = s.events.size;
  a.typing(toB); await until(shown, 'typing'); assert.equal(s.events.size, before); assert.deepEqual(b.conversation(fromA).typing, [fromA]); assert.equal(a.conversation(toB).typing.length, 0);
  const m = await a.send(toB, { text: 'fertig' }); await got(b, m.id); assert.equal(shown(), 0);
  a.typed.clear(); a.typing(toB); await until(shown, 'again'); a.typing(toB, false); await until(() => !shown(), 'not after all');
  await a.setSettings({ typing: false }); a.typed.clear(); a.typing(toB); await pause(200); assert.equal(shown(), 0); await done(s, a, b);
});

describe('Games', { concurrency: 3 }, () => {
  test('Tic-tac-toe for two and on the second device; illegal moves are rejected', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), g = await a.invitePlay(toB, 'ttt'); await got(b, g.id); assert.equal(b.game(g.id).turn, true); assert.equal(a.game(g.id).turn, false); await assert.rejects(a.playMove(g.id, '0'), /can’t make that move/); await b.markRead(fromA);
    const step = async (x, y, move) => { await x.playMove(g.id, move); const n = x.game(g.id).moves.length; await until(() => y.game(g.id).moves.length === n, `move ${n}`); };
    await step(b, a, '4'); assert.equal(a.conversation(toB).unread, 1); await assert.rejects(a.playMove(g.id, '4')); await step(a, b, '0'); await step(b, a, '1'); await step(a, b, '2'); await step(b, a, '7');
    for (const m of [a, b]) assert.deepEqual([m.game(g.id).over.winner, m.game(g.id).turn], [0, false]); await assert.rejects(a.playMove(g.id, '8'));
    const a2 = await user(s, '', { nsec: a.me.nsec }); await until(() => a2.game(g.id)?.over, 'second device'); assert.deepEqual(a2.game(g.id).state, a.game(g.id).state); assert.equal(a2.game(g.id).me, 1); await done(s, a, a2, b);
  });

  test('Four in a Row over the relay: invalid moves from the other person do not count, both see the same win', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), g = await a.invitePlay(toB, 'vier'), K = secretOf(a, toB); await got(b, g.id); await assert.rejects(a.playMove(g.id, '3'), /can’t make that move/);
    const step = async (x, y, move) => { await x.playMove(g.id, move); const n = x.game(g.id).moves.length; await until(() => y.game(g.id).moves.length === n, `move ${n}`); };
    for (const move of ['7', '-1', '03', 'vier']) { await assert.rejects(b.playMove(g.id, move)); await inject(s, b, K, { kind: 1018, content: move, tags: [['p', fromA], ['e', g.id], ['prev', g.id]] }); }
    await pause(200); assert.equal(a.game(g.id).moves.length, 0); assert.equal(a.game(g.id).turn, false);
    for (const [i, move] of ['3', '3', '4', '4', '5', '5'].entries()) await step(...(i % 2 ? [a, b] : [b, a]), move);
    await step(b, a, '2');
    for (const m of [a, b]) { const { over, turn, state } = m.game(g.id); assert.deepEqual([over, turn, state.line], [{ winner: 0, reason: 'Four in a row' }, false, [37, 38, 39, 40]]); }
    assert.deepEqual(a.game(g.id).state, b.game(g.id).state); await assert.rejects(a.playMove(g.id, '0')); await done(s, a, b);
  });

  test('Overview of games: first where it is my turn, then those in progress, then finished ones', async () => {
    const s = await server(), [a, b, toB] = await pair(s), one = await a.invitePlay(toB, 'ttt'), two = await a.invitePlay(toB, 'dame'), three = await a.invitePlay(toB, 'chess'); await got(b, three.id); await got(b, two.id); await got(b, one.id);
    await b.playMove(three.id, 'aufgeben'); await b.playMove(two.id, b.game(two.id).engine.moves(b.game(two.id).state, 0)[0]); await until(() => a.game(three.id).over && a.game(two.id).turn, 'moves');
    assert.deepEqual(a.plays().map(g => g.id), [two.id, one.id, three.id]); assert.deepEqual(b.plays().map(g => g.id), [one.id, two.id, three.id]);
    await a.remove(one.id, {}); assert.equal(a.plays().length, 2);
  });
  test('Resigning and deleting', async () => {
    const s = await server(), [a, b, toB] = await pair(s), g = await a.invitePlay(toB, 'chess'); await got(b, g.id); await a.playMove(g.id, 'aufgeben'); await until(() => b.game(g.id).over, 'resigned'); assert.equal(b.game(g.id).over.winner, 0);
    await a.remove(g.id, { everyone: true }); await until(() => b.message(g.id).deleted, 'deleted'); assert.equal(b.game(g.id), null); await assert.rejects(a.invitePlay('0'.repeat(64), 'ttt')); await assert.rejects(a.invitePlay(toB, 'toString')); await done(s, a, b);
  });

  test('Junk moves and unknown games do no harm', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), g = await a.invitePlay(toB, 'ttt'), K = secretOf(a, toB), t = [['p', fromA], ['e', g.id]]; await got(b, g.id);
    await inject(s, b, K, { kind: 1018, content: '99', tags: [...t, ['prev', g.id]] }, { kind: 1018, content: '3', tags: t }, { kind: 1018, content: '3', tags: [...t, ['prev', 'x']] }, { kind: 1017, content: '{"game":"poker"}', tags: [['p', fromA]] }, { kind: 1017, content: 'null', tags: [['p', fromA]] });
    await until(async () => (await a.messages(toB)).some(m => m.game === 'poker'), 'unknown game'); assert.equal(a.game(g.id).moves.length, 0); assert.equal(a.game((await a.messages(toB)).find(m => m.game === 'poker').id), null); await b.playMove(g.id, '3'); await until(() => a.game(g.id).turn, 'my turn'); await done(s, a, b);
  });
});

describe('From the review', { concurrency: 5 }, () => {
  const settled = () => pause(2600); // longer than the bundling
  test('What was read silently is never revealed: not after turning it on, nor after a restart, accepting or via another device', async () => {
    const s = await server(), store = new MemoryStore(), a = await user(s, 'Anna'); let b = await user(s, 'Ben', { store }); await b.setSettings({ receipts: false }); await a.join(await link(b)); const toB = b.me.pubkey, fromA = a.me.pubkey;
    const eins = await a.send(toB, { text: 'eins' }); await got(b, eins.id); await b.markRead(fromA); await b.acceptConversation(fromA); await until(() => !a.conversation(toB).waiting, 'accepted');
    const zwei = await a.send(toB, { text: 'zwei' }); await got(b, zwei.id); await b.markRead(fromA); await b.setSettings({ receipts: true });
    const b2 = await user(s, '', { nsec: b.me.nsec }); await got(b2, zwei.id); b.stop(); b = await user(s, 'Ben', { store }); const drei = await a.send(toB, { text: 'drei' }); await got(b, drei.id); await b.markRead(fromA); await got(a, drei.id, x => x.got?.[toB] === 2); await settled();
    assert.deepEqual([eins, zwei].map(x => a.message(x.id).got[toB]), [1, 1]); await b.setSettings({ receipts: false }); await until(() => !b2.settings.receipts, 'applies on all devices'); await done(s, a, b, b2);
  });

  test('Something read silently comes via device sync before the own note is there: stays silent', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), m = await a.send(toB, { text: 'leise' }), offen = await a.send(toB, { text: 'offen' }); await got(b, m.id); await got(b, offen.id); assert.equal(b.settings.receipts, true);
    const row = x => { const { asleep, ...rest } = b.message(x.id); return { ...structuredClone(rest), unread: false }; }; await b.sync.host.take('messages', { ...row(m), quiet: true }); await b.sync.host.take('messages', row(offen));
    assert.equal(b.message(m.id).unread, false); await b.markRead(fromA); await got(a, offen.id, x => x.got?.[toB] === 2); await settled(); assert.equal(a.message(m.id).got[toB], 1); await done(s, a, b);
  });

  test('App closed right after reading: the receipt comes after the restart', async () => {
    const s = await server(), store = new MemoryStore(), a = await user(s, 'Anna'), b = await user(s, 'Ben', { store }); await connect(a, b); const toB = b.me.pubkey, m = await a.send(toB, { text: 'x' }); await got(b, m.id); await b.markRead(a.me.pubkey); b.stop();
    const again = await user(s, 'Ben', { store }); await got(a, m.id, x => x.got?.[toB] === 2); await done(s, a, again);
  });

  test('Deleted here while sending the receipt: stays deleted', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), m = await a.send(toB, { text: 'weg' }); await got(b, m.id); const put = b.mem.put.bind(b.mem); b.mem.put = async (t, v) => { if (t === 'outbox') { await pause(20); if (v.event.kind === 1015) await b.remove(m.id, {}); } return put(t, v); };
    await b.markRead(fromA); await until(() => !b.message(m.id), 'removed'); await pause(200); assert.equal((await b.mem.get('messages', m.id)).gone, true); await done(s, a, b);
  });

  test('Game: unread follows from the last move, read applies on all devices', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), a2 = await user(s, '', { nsec: a.me.nsec }), g = await a.invitePlay(toB, 'ttt'); await got(b, g.id); await b.playMove(g.id, '4'); await until(() => a.message(g.id).unread && a2.message(g.id)?.unread, 'new move on both'); await a.markSeen(g.id); await until(() => !a2.message(g.id).unread, 'read on both');
    await a.playMove(g.id, '0'); await until(() => b.game(g.id).turn, 'my turn'); const [a3, b3] = await Promise.all([a, b].map(x => user(s, '', { nsec: x.me.nsec }))); await until(() => a3.game(g.id)?.moves.length === 2 && b3.game(g.id)?.moves.length === 2, 'reloaded'); await pause(100);
    assert.deepEqual([a3.message(g.id).unread, b3.message(g.id).unread], [false, true]); assert.equal(b3.conversation(fromA).ts, b.conversation(fromA).ts); await done(s, a, a2, a3, b, b3);
  });

  test('No playing in requests or with blocked people; blocked group members learn nothing', async () => {
    const s = await server(), a = await user(s, 'Anna'), b = await user(s, 'Ben'), c = await user(s, 'Cem'); await b.join(await link(a)); const fromA = a.me.pubkey, g = await b.invitePlay(fromA, 'ttt'); await got(a, g.id); await assert.rejects(a.playMove(g.id, '4'), /request first/);
    await a.acceptConversation(b.me.pubkey); await connect(a, c); const id = await a.createGroup([b.me.pubkey, c.me.pubkey], 'G'); await until(() => c.conversation(id), 'group'); const m = await c.send(id, { text: 'hier' }); await got(a, m.id); await got(b, m.id); await a.block(c.me.pubkey); await a.markRead(id); a.typing(id); await b.markRead(id); await got(c, m.id, x => x.got?.[b.me.pubkey]); await settled();
    assert.notEqual(c.message(m.id).got[fromA], 2); assert.ok(!c.conversation(id).typing.includes(fromA)); await done(s, a, b, c);
  });
});

test('Replaying: any order; for double moves the reply decides, not the clock', () => {
  const m = (id, from, prev, move, ts) => ({ id, from, prev, move, ts }), play = list => replay(ttt, 'g', ['A', 'B'], list);
  const list = [m('1', 'A', 'g', '4', 10), m('2', 'B', '1', '0', 11), m('3', 'A', '2', '8', 12)]; assert.deepEqual(play(list), play(list.toReversed())); assert.equal(play(list).last, '3');
  // A slips in an older first move afterwards: but Ben's reply refers to the real one
  assert.deepEqual(play([...list, m('0', 'A', 'g', '1', 1)]).state, play(list).state);
  assert.equal(play([m('1', 'A', 'g', '4', 10), m('0', 'A', 'g', '1', 1)]).last, '0'); assert.equal(play([m('1', 'B', 'g', '4', 1), m('x', 'C', 'g', '4', 1)]).moves.length, 0);
  // Resigned is resigned, even if an older move is slipped in afterwards; junk on the same position costs nothing
  assert.equal(play([m('1', 'A', 'g', '4', 10), m('2', 'B', '1', 'aufgeben', 11), m('3', 'B', '1', '0', 1)]).state.over.winner, 0);
  let calls = 0; const counting = { ...ttt, play: (...x) => (calls++, ttt.play(...x)) }; replay(counting, 'g', ['A', 'B'], Array.from({ length: 500 }, (_, i) => m(`x${i}`, 'A', 'g', '99', i))); assert.ok(calls < 20);
});
