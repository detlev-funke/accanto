// Another round of a game: whoever presses, and even if both do so at once, there is only one
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import { Messenger } from '../src/core/messenger.js';
import { got, pair, until, user } from './helpers.mjs';

describe('Another round', () => {
  let server; before(async () => { server = await startServer({ port: 0 }); }); after(() => server.close());
  const finished = async (game = 'ttt') => {
    const [a, b, toB, fromA] = await pair(server), { id } = await a.invitePlay(toB, game); await got(b, id);
    await a.playMove(id, game === 'pong' ? 'absage' : 'aufgeben'); await until(() => b.game(id).over, 'over');
    return { a, b, toB, fromA, id };
  };
  const games = async (m, conv) => (await m.messages(conv)).filter(x => x.game).map(x => x.id);

  test('One after the other: the second person joins', async () => {
    const { a, b, toB, fromA, id } = await finished();
    assert.equal(a.nextRound(id), null);
    const next = await a.playAgain(id); await got(b, next);
    assert.equal(b.nextRound(id).id, next); assert.equal(await b.playAgain(id), next); assert.equal(await a.playAgain(id), next, 'not a third one either');
    assert.deepEqual([await games(a, toB), await games(b, fromA)], [[id, next], [id, next]]);
    await a.playMove(next, 'aufgeben'); await until(() => b.game(next).over, 'over');
    const third = await b.playAgain(id); await got(a, third);
    assert.ok(![id, next].includes(third)); assert.equal(await a.playAgain(id), third, 'from the first game, too, it goes on to the latest round'); assert.equal(await a.playAgain(next), third);
  });

  for (const game of ['ttt', 'pong']) test(`At the same moment: both land in the same one (${game})`, async () => {
    const { a, b, toB, fromA, id } = await finished(game), a2 = await user(server, '', { nsec: a.me.nsec });
    const both = await Promise.all([a.invitePlay(toB, game, id), b.invitePlay(fromA, game, id)]), ids = both.map(x => x.id), one = [...ids].sort()[0];
    await until(() => a2.game(id)?.over && a2.isContact(toB) && ids.every(x => a.message(x) && b.message(x) && a2.message(x)), 'both invites everywhere');
    for (const [m, conv] of [[a, toB], [b, fromA], [a2, toB]]) {
      assert.deepEqual(ids.map(x => m.game(x).id), [one, one]); assert.equal(m.nextRound(id).id, one);
      assert.deepEqual(m.plays().map(g => g.id).sort(), [id, one].sort()); assert.deepEqual(await games(m, conv), [id, one]);
      assert.equal(m.conversation(conv).last.id, one);
    }
    if (game === 'pong') return;
    const [first, second] = a.game(one).turn ? [a, b] : [b, a], other = ids.find(x => x !== one);
    await first.playMove(other, '4'); await until(() => second.game(one).turn, 'move arrived'); // even over the one that disappeared
    assert.equal(first.game(one).moves.length, 1);
    const said = await a.send(toB, { text: 'los', play: other }); await got(b, said.id); assert.equal(b.playOf(b.message(said.id)), one);
    b.stop(); const again = await new Messenger({ store: b.mem, defaults: { relays: [server.relay], blossom: [server.http] } }).start();
    assert.deepEqual(again.plays().map(g => g.id).sort(), [id, one].sort(), 'after a restart'); again.stop();
  });

  test('A move in the other one before both invites are known: the one with moves counts', async () => {
    const { a, b, toB, fromA, id } = await finished(), both = await Promise.all([a.invitePlay(toB, 'ttt', id), b.invitePlay(fromA, 'ttt', id)]), late = both.map(x => x.id).sort()[1];
    const mine = a.message(late)?.mine ? b : a, theirs = mine === a ? b : a; // whoever was invited begins
    await until(() => both.every(x => a.message(x.id) && b.message(x.id)), 'both invites');
    const known = mine.msgs.get(both.map(x => x.id).sort()[0]); mine.msgs.delete(known.id); // as if it had not arrived yet
    await mine.playMove(late, '0'); mine.msgs.set(known.id, known);
    await until(() => theirs.game(late).id === late && theirs.game(late).moves.length, 'move arrived');
    assert.deepEqual([a, b].map(m => m.nextRound(id).id), [late, late]);
  });
});
