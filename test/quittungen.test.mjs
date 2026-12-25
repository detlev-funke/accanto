// Häkchen, „tippt gerade“ und Partien über echte lokale Relays
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import * as channel from '../src/core/channel.js';
import { replay } from '../src/core/play.js';
import ttt from '../src/games/ttt.js';
import { connect, got, inject, link, pair, pause, secretOf, until, user } from './helpers.mjs';

const done = async (s, ...users) => { users.forEach(m => m.stop()); await s.close(); };
const server = () => startServer({ port: 0 });
/** Alles, was in einem Kanal liegt, entschlüsselt */
const inside = (s, K) => [...s.events.values()].flatMap(e => { try { return e.kind === 1059 ? [channel.open(e, K)] : []; } catch { return []; } });

describe('Häkchen', { concurrency: 4 }, () => {
  test('Angekommen, dann gelesen; das eigene Zweitgerät weiß es auch', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), b2 = await user(s, '', { nsec: b.me.nsec }); await until(() => b2.isContact(fromA), 'Zweitgerät');
    const list = []; for (const text of ['eins', 'zwei', 'drei']) list.push(await a.send(toB, { text }));
    await got(a, list[2].id, x => x.got?.[toB] === 1); assert.equal(b.conversation(fromA).unread, 3); await got(b2, list[2].id);
    await b.markRead(fromA); for (const { id } of list) await got(a, id, x => x.got?.[toB] === 2);
    await until(() => b2.conversation(fromA).unread === 0, 'auf dem Zweitgerät gelesen');
    // gebündelt: nicht je Nachricht und Gerät ein Umschlag
    const n = inside(s, secretOf(a, toB)).filter(e => e.kind === 1015).length; assert.ok(n <= 4, `${n} Quittungen`);
    const a2 = await user(s, '', { nsec: a.me.nsec }); await got(a2, list[0].id, x => x.got?.[toB] === 2); await pause(200); assert.equal([...a2.ops.values()].filter(o => o.kind === 1015).length, 0); await done(s, a, a2, b, b2);
  });

  test('Ohne Lesebestätigung: Gegenseite erfährt nur „angekommen“, eigene Geräte trotzdem „gelesen“', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), b2 = await user(s, '', { nsec: b.me.nsec }); await until(() => b2.isContact(fromA), 'Zweitgerät'); await b.setSettings({ receipts: false });
    const m = await a.send(toB, { text: 'psst' }); await got(b, m.id); await got(b2, m.id); await b.markRead(fromA); await until(() => b2.conversation(fromA).unread === 0, 'Zweitgerät'); await got(a, m.id, x => x.got?.[toB]); await pause(300);
    assert.equal(a.message(m.id).got[toB], 1); assert.ok(!inside(s, secretOf(a, toB)).some(e => e.kind === 1015 && e.content === '2')); await done(s, a, b, b2);
  });

  test('Anfragen erfahren nichts, bis ich annehme', async () => {
    const s = await server(), a = await user(s, 'Anna'), b = await user(s, 'Ben'); await b.join(await link(a)); const toB = b.me.pubkey, fromA = a.me.pubkey, m = await b.send(fromA, { text: 'hallo?' }); await got(a, m.id); await a.markRead(toB); a.typing(toB);
    await pause(2300); assert.equal(b.message(m.id).got, undefined); assert.equal(inside(s, secretOf(a, toB)).filter(e => e.pubkey === fromA).length, 0); await a.acceptConversation(toB); await got(b, m.id, x => x.got?.[fromA] === 2); await done(s, a, b);
  });

  test('Gruppe: je Person', async () => {
    const s = await server(), [a, b, toB] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const toC = c.me.pubkey, g = await a.createGroup([toB, toC], 'G'); await until(() => b.conversation(g) && c.conversation(g), 'Gruppe');
    const m = await a.send(g, { text: 'wer liest?' }); await got(b, m.id); await b.markRead(g); await got(a, m.id, x => x.got?.[toB] === 2 && x.got?.[toC] === 1); await done(s, a, b, c);
  });

  test('Niemand quittiert fremde Nachrichten oder für andere', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), K = secretOf(a, toB), m = await b.send(fromA, { text: 'meine' }); await got(a, m.id);
    await inject(s, b, K, { kind: 1015, content: '2', tags: [['p', fromA], ['e', m.id], ['e', 'quatsch']] }); await pause(200); assert.equal(a.message(m.id).unread, true); assert.equal(a.message(m.id).got, undefined); await done(s, a, b);
  });
});

test('„Tippt gerade“: erscheint live, verschwindet mit der Nachricht, wird nicht gespeichert und lässt sich abschalten', async () => {
  const s = await server(), [a, b, toB, fromA] = await pair(s), shown = () => b.conversation(fromA).typing.length; await until(() => !a.outbox.size && !b.outbox.size, 'ruhig'); await pause(150); const before = s.events.size;
  a.typing(toB); await until(shown, 'tippt'); assert.equal(s.events.size, before); assert.deepEqual(b.conversation(fromA).typing, [fromA]); assert.equal(a.conversation(toB).typing.length, 0);
  const m = await a.send(toB, { text: 'fertig' }); await got(b, m.id); assert.equal(shown(), 0);
  a.typed.clear(); a.typing(toB); await until(shown, 'wieder'); a.typing(toB, false); await until(() => !shown(), 'doch nicht');
  await a.setSettings({ typing: false }); a.typed.clear(); a.typing(toB); await pause(200); assert.equal(shown(), 0); await done(s, a, b);
});

describe('Partien', { concurrency: 3 }, () => {
  test('Tic-Tac-Toe zu zweit und auf dem Zweitgerät; Unerlaubtes wird abgelehnt', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), g = await a.invitePlay(toB, 'ttt'); await got(b, g.id); assert.equal(b.game(g.id).turn, true); assert.equal(a.game(g.id).turn, false); await assert.rejects(a.playMove(g.id, '0'), /geht gerade nicht/); await b.markRead(fromA);
    const step = async (x, y, move) => { await x.playMove(g.id, move); const n = x.game(g.id).moves.length; await until(() => y.game(g.id).moves.length === n, `Zug ${n}`); };
    await step(b, a, '4'); assert.equal(a.conversation(toB).unread, 1); await assert.rejects(a.playMove(g.id, '4')); await step(a, b, '0'); await step(b, a, '1'); await step(a, b, '2'); await step(b, a, '7');
    for (const m of [a, b]) assert.deepEqual([m.game(g.id).over.winner, m.game(g.id).turn], [0, false]); await assert.rejects(a.playMove(g.id, '8'));
    const a2 = await user(s, '', { nsec: a.me.nsec }); await until(() => a2.game(g.id)?.over, 'Zweitgerät'); assert.deepEqual(a2.game(g.id).state, a.game(g.id).state); assert.equal(a2.game(g.id).me, 1); await done(s, a, a2, b);
  });

  test('Aufgeben und Löschen', async () => {
    const s = await server(), [a, b, toB] = await pair(s), g = await a.invitePlay(toB, 'chess'); await got(b, g.id); await a.playMove(g.id, 'aufgeben'); await until(() => b.game(g.id).over, 'aufgegeben'); assert.equal(b.game(g.id).over.winner, 0);
    await a.remove(g.id, { everyone: true }); await until(() => b.message(g.id).deleted, 'gelöscht'); assert.equal(b.game(g.id), null); await assert.rejects(a.invitePlay('0'.repeat(64), 'ttt')); await assert.rejects(a.invitePlay(toB, 'toString')); await done(s, a, b);
  });

  test('Müllzüge und unbekannte Spiele stören nicht', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), g = await a.invitePlay(toB, 'ttt'), K = secretOf(a, toB), t = [['p', fromA], ['e', g.id]]; await got(b, g.id);
    await inject(s, b, K, { kind: 1018, content: '99', tags: [...t, ['prev', g.id]] }, { kind: 1018, content: '3', tags: t }, { kind: 1018, content: '3', tags: [...t, ['prev', 'x']] }, { kind: 1017, content: '{"game":"poker"}', tags: [['p', fromA]] }, { kind: 1017, content: 'null', tags: [['p', fromA]] });
    await until(async () => (await a.messages(toB)).some(m => m.game === 'poker'), 'unbekanntes Spiel'); assert.equal(a.game(g.id).moves.length, 0); assert.equal(a.game((await a.messages(toB)).find(m => m.game === 'poker').id), null); await b.playMove(g.id, '3'); await until(() => a.game(g.id).turn, 'dran'); await done(s, a, b);
  });
});

test('Nachspielen: beliebige Reihenfolge; auf Doppelzüge entscheidet die Antwort, nicht die Uhr', () => {
  const m = (id, from, prev, move, ts) => ({ id, from, prev, move, ts }), play = list => replay(ttt, 'g', ['A', 'B'], list);
  const list = [m('1', 'A', 'g', '4', 10), m('2', 'B', '1', '0', 11), m('3', 'A', '2', '8', 12)]; assert.deepEqual(play(list), play(list.toReversed())); assert.equal(play(list).last, '3');
  // A schiebt nachträglich einen älteren ersten Zug unter: Bens Antwort bezieht sich aber auf den echten
  assert.deepEqual(play([...list, m('0', 'A', 'g', '1', 1)]).state, play(list).state);
  assert.equal(play([m('1', 'A', 'g', '4', 10), m('0', 'A', 'g', '1', 1)]).last, '0'); assert.equal(play([m('1', 'B', 'g', '4', 1), m('x', 'C', 'g', '4', 1)]).moves.length, 0);
});
