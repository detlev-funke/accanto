// Per contact: first met and encounters, chat colour, live typing
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import * as nostr from '../src/core/nostr.js';
import { Air } from './radio.mjs';
import { got, pair, pause, secretOf, until, user } from './helpers.mjs';

describe('Per contact', () => {
  let server; before(async () => { server = await startServer({ port: 0 }); }); after(() => server.close());

  test('First met is fixed, the colour travels to my second device, removing clears both away', async () => {
    const [a, b, toB, fromA] = await pair(server), b2 = await user(server, 'Ben', { nsec: b.me.nsec }), { since, n } = b.meetings(fromA);
    assert.ok(Math.abs(since - nostr.now()) < 30); assert.equal(n, 0, 'never seen over Bluetooth');
    await b.setColor(fromA, 'petrol'); await until(() => b2.color(fromA) === 'petrol', 'colour on the second device'); assert.equal(a.color(toB), '');
    await b.setColor(fromA, 'url(x)'); assert.equal(b.color(fromA), '');
    await b.block(fromA); await b.unblock(fromA); assert.equal(b.meetings(fromA).since, since, 'blocking does not change the date');
    await b.setColor(fromA, 'rot'); await b.setLive(fromA, true); await b.removeContact(fromA);
    const row = b.rows.contacts.get(fromA); assert.deepEqual([row.color, row.live, row.since, row.seen], ['', false, 0, null]);
  });

  test('Met in person: unknown after a link, then the first time counts, on my other device too, nobody else learns it', async () => {
    const [a, b, toB, fromA] = await pair(server), b2 = await user(server, 'Ben', { nsec: b.me.nsec }), day = nostr.now() - 9 * 86400; await until(() => b2.isContact(fromA), 'contact on the second device');
    assert.equal(b.meetings(fromA).inPerson, 0, 'a link is no encounter');
    await b.metInPerson(fromA); const { inPerson } = b.meetings(fromA); assert.ok(Math.abs(inPerson - nostr.now()) < 9); await until(() => b2.meetings(fromA).inPerson === inPerson, 'on the second device');
    b.rows.contacts.get(fromA).inPerson = day; await b.metInPerson(fromA); assert.equal(b.meetings(fromA).inPerson, day, 'the first time stays');
    assert.equal(a.meetings(toB).inPerson, 0); await b.metInPerson('ab'.repeat(32)); assert.equal(b.contact('ab'.repeat(32)), undefined, 'only for contacts');
    a.rows.contacts.get(toB).seen = { at: day, n: 1 }; assert.equal(a.meetings(toB).inPerson, day, 'known from before this was noted'); await a.metInPerson(toB); assert.equal(a.rows.contacts.get(toB).inPerson, day);
    await b.removeContact(fromA); assert.equal(b.rows.contacts.get(fromA).inPerson, 0);
  });

  test('Live typing: only with permission, the latest state wins, the message replaces the draft, nothing is left lying around', async () => {
    const [a, b, toB, fromA] = await pair(server), draft = () => b.draft(fromA); await until(() => !a.outbox.size && !b.outbox.size, 'quiet'); await pause(150); const before = server.events.size;
    a.typing(toB, true, { text: 'geheim' }); await until(() => b.conversation(fromA).typing.length, 'typing'); assert.equal(draft(), null, 'no text goes along without permission');
    await a.setLive(toB, true); await until(() => !a.outbox.size, 'quiet');
    const kept = server.events.size;
    for (const text of ['H', 'Ha', 'Hal', 'Hallo']) a.typing(toB, true, { text, style: { id: 'technik', size: 100, ink: 'gruen', paper: 'terminal' }, tag: 'see' });
    await until(() => draft()?.text === 'Hallo', 'the last state', 4000); assert.equal(draft().style.id, 'technik'); assert.equal(draft().tag, 'see');
    assert.ok(server.events.size - kept <= 1, 'no relay keeps drafts'); assert.ok(kept >= before);
    a.typing(toB, true, { text: 'Hallo Ben' }); const m = await a.send(toB, { text: 'Hallo Ben' }); await got(b, m.id); assert.equal(draft(), null);
    await pause(1600); assert.equal(draft(), null, 'the last draft does not come in afterwards'); assert.equal(b.draftAt.size, 1);
    a.typing(toB, true, { text: 'doch' }); await until(draft, 'back again', 4000); await a.setLive(toB, false); await until(() => !draft(), 'turning it off cleans up', 4000);
    assert.equal(a.draft(toB), null); assert.equal(b.livesTo(fromA), false, 'only applies in one direction');
  });

  test('Input from others: too long, wrong types, in groups', async () => {
    const [a, b, toB, fromA] = await pair(server), K = secretOf(a, toB); await until(() => !a.outbox.size && !b.outbox.size, 'quiet');
    const { Relay } = await import('../src/core/relay.js'), channel = await import('../src/core/channel.js'), relay = new Relay(server.relay), sk = nostr.decodeSecret(a.me.nsec);
    const live = (x, tags = [['p', toB]]) => relay.publish(channel.sealLive(nostr.signEvent({ kind: 1016, content: typeof x === 'string' ? x : JSON.stringify(x), tags }, sk), K));
    let n = Date.now();
    for (const bad of ['{', '{"n":"x","text":"a"}', { text: 'ohne n' }, { n: ++n, text: 7 }, { n: ++n, text: '   ' }, { n: ++n, text: ['a'] }]) await live(bad);
    await pause(300); assert.equal(b.draft(fromA), null);
    await live({ n: ++n, text: 'x'.repeat(9000), style: { id: 'böse' }, tag: '<b>' }); await until(() => b.draft(fromA), 'shortened'); assert.deepEqual(b.draft(fromA), { text: 'x'.repeat(1000), style: null, tag: null });
    await live({ n: n - 1, text: 'alt' }); await pause(200); assert.notEqual(b.draft(fromA).text, 'alt');
    for (let i = 0; i < 40; i++) await live({ n: ++n, text: `t${i}` }); await until(() => b.draft(fromA)?.text === 't39', 'flood'); await b.setSettings({ typing: false }); relay.close();
  });

  test('Over Bluetooth without a network: an encounter counts once, brief dropouts do not, and live typing arrives faster', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), air = new Air();
    const on = async () => { for (const m of [a, b]) await m.setSettings({ near: true }); }, together = () => until(() => a.conversation(toB).near && b.conversation(fromA).near, 'recognised', 9000);
    for (const m of [a, b]) await m.useRadio(air.radio()); await on(); await together(); await a.setLive(toB, true); await s.close();
    await until(() => b.meetings(fromA).n === 1, 'first encounter', 5000); const { at } = b.meetings(fromA); assert.ok(nostr.now() - at < 9); const first = b.meetings(fromA).inPerson; assert.ok(first && nostr.now() - first < 9, 'recognised nearby: met in person');
    const t = Date.now(); a.typing(toB, true, { text: 'a' }); a.typing(toB, true, { text: 'ab' }); await pause(20); a.typing(toB, true, { text: 'abc' }); await until(() => b.draft(fromA)?.text === 'abc', 'draft', 3000); assert.ok(Date.now() - t < 1100, `${Date.now() - t} ms`);
    await b.setSettings({ near: false }); await until(() => !a.conversation(toB).near, 'gone', 5000); await b.setSettings({ near: true }); await together(); await pause(2300);
    assert.equal(b.meetings(fromA).n, 1, 'dropout'); assert.equal(a.meetings(toB).n, 1);
    // Two hours later
    await a.setSettings({ near: false }); await until(() => !b.conversation(fromA).near, 'gone', 5000); await pause(200); a.rows.contacts.get(toB).seen = { at: nostr.now() - 7200, n: 1 }; const before = a.meetings(toB).inPerson;
    await a.setSettings({ near: true }); await together(); await until(() => a.meetings(toB).n === 2, 'second encounter', 5000); assert.equal(a.meetings(toB).inPerson, before); a.stop(); b.stop(); air.close();
  });
});
