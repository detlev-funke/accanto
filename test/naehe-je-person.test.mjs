// Je Kontakt: Kennengelernt und Begegnungen, Chatfarbe, Live mittippen
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import * as nostr from '../src/core/nostr.js';
import { Air } from './radio.mjs';
import { got, pair, pause, secretOf, until, user } from './helpers.mjs';

describe('Je Kontakt', () => {
  let server; before(async () => { server = await startServer({ port: 0 }); }); after(() => server.close());

  test('Kennengelernt steht fest, die Farbe wandert auf mein zweites Gerät, Entfernen räumt beides weg', async () => {
    const [a, b, toB, fromA] = await pair(server), b2 = await user(server, 'Ben', { nsec: b.me.nsec }), { since, n } = b.meetings(fromA);
    assert.ok(Math.abs(since - nostr.now()) < 30); assert.equal(n, 0, 'über Funk noch nie gesehen');
    await b.setColor(fromA, 'petrol'); await until(() => b2.color(fromA) === 'petrol', 'Farbe auf dem zweiten Gerät'); assert.equal(a.color(toB), '');
    await b.setColor(fromA, 'url(x)'); assert.equal(b.color(fromA), '');
    await b.block(fromA); await b.unblock(fromA); assert.equal(b.meetings(fromA).since, since, 'Blockieren ändert das Datum nicht');
    await b.setColor(fromA, 'rot'); await b.setLive(fromA, true); await b.removeContact(fromA);
    const row = b.rows.contacts.get(fromA); assert.deepEqual([row.color, row.live, row.since, row.seen], ['', false, 0, null]);
  });

  test('Live mittippen: nur mit Erlaubnis, der neueste Stand gewinnt, die Nachricht ersetzt den Entwurf, nichts bleibt liegen', async () => {
    const [a, b, toB, fromA] = await pair(server), draft = () => b.draft(fromA); await until(() => !a.outbox.size && !b.outbox.size, 'ruhig'); await pause(150); const before = server.events.size;
    a.typing(toB, true, { text: 'geheim' }); await until(() => b.conversation(fromA).typing.length, 'tippt'); assert.equal(draft(), null, 'ohne Erlaubnis geht kein Text mit');
    await a.setLive(toB, true); await until(() => !a.outbox.size, 'ruhig');
    const kept = server.events.size;
    for (const text of ['H', 'Ha', 'Hal', 'Hallo']) a.typing(toB, true, { text, style: { id: 'technik', size: 100, ink: 'gruen', paper: 'terminal' }, tag: 'see' });
    await until(() => draft()?.text === 'Hallo', 'der letzte Stand', 4000); assert.equal(draft().style.id, 'technik'); assert.equal(draft().tag, 'see');
    assert.ok(server.events.size - kept <= 1, 'Entwürfe hebt kein Relay auf'); assert.ok(kept >= before);
    a.typing(toB, true, { text: 'Hallo Ben' }); const m = await a.send(toB, { text: 'Hallo Ben' }); await got(b, m.id); assert.equal(draft(), null);
    await pause(1600); assert.equal(draft(), null, 'der letzte Entwurf kommt nicht nach'); assert.equal(b.draftAt.size, 1);
    a.typing(toB, true, { text: 'doch' }); await until(draft, 'wieder da', 4000); await a.setLive(toB, false); await until(() => !draft(), 'ausgeschaltet räumt auf', 4000);
    assert.equal(a.draft(toB), null); assert.equal(b.livesTo(fromA), false, 'gilt nur in eine Richtung');
  });

  test('Fremde Eingaben: zu lang, falsche Typen, in Gruppen', async () => {
    const [a, b, toB, fromA] = await pair(server), K = secretOf(a, toB); await until(() => !a.outbox.size && !b.outbox.size, 'ruhig');
    const { Relay } = await import('../src/core/relay.js'), channel = await import('../src/core/channel.js'), relay = new Relay(server.relay), sk = nostr.decodeSecret(a.me.nsec);
    const live = (x, tags = [['p', toB]]) => relay.publish(channel.sealLive(nostr.signEvent({ kind: 1016, content: typeof x === 'string' ? x : JSON.stringify(x), tags }, sk), K));
    let n = Date.now();
    for (const bad of ['{', '{"n":"x","text":"a"}', { text: 'ohne n' }, { n: ++n, text: 7 }, { n: ++n, text: '   ' }, { n: ++n, text: ['a'] }]) await live(bad);
    await pause(300); assert.equal(b.draft(fromA), null);
    await live({ n: ++n, text: 'x'.repeat(9000), style: { id: 'böse' }, tag: '<b>' }); await until(() => b.draft(fromA), 'gekürzt'); assert.deepEqual(b.draft(fromA), { text: 'x'.repeat(1000), style: null, tag: null });
    await live({ n: n - 1, text: 'alt' }); await pause(200); assert.notEqual(b.draft(fromA).text, 'alt');
    for (let i = 0; i < 40; i++) await live({ n: ++n, text: `t${i}` }); await until(() => b.draft(fromA)?.text === 't39', 'Flut'); await b.setSettings({ typing: false }); relay.close();
  });

  test('Über Funk ohne Netz: Begegnung zählt einmal, kurze Aussetzer nicht, und Mittippen kommt schneller', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), air = new Air();
    const on = async () => { for (const m of [a, b]) await m.setSettings({ near: true }); }, together = () => until(() => a.conversation(toB).near && b.conversation(fromA).near, 'erkannt', 9000);
    for (const m of [a, b]) await m.useRadio(air.radio()); await on(); await together(); await a.setLive(toB, true); await s.close();
    await until(() => b.meetings(fromA).n === 1, 'erste Begegnung', 5000); const { at } = b.meetings(fromA); assert.ok(nostr.now() - at < 9);
    const t = Date.now(); a.typing(toB, true, { text: 'a' }); a.typing(toB, true, { text: 'ab' }); await pause(20); a.typing(toB, true, { text: 'abc' }); await until(() => b.draft(fromA)?.text === 'abc', 'Entwurf', 3000); assert.ok(Date.now() - t < 1100, `${Date.now() - t} ms`);
    await b.setSettings({ near: false }); await until(() => !a.conversation(toB).near, 'weg', 5000); await b.setSettings({ near: true }); await together(); await pause(2300);
    assert.equal(b.meetings(fromA).n, 1, 'Aussetzer'); assert.equal(a.meetings(toB).n, 1);
    // Zwei Stunden später
    await a.setSettings({ near: false }); await until(() => !b.conversation(fromA).near, 'weg', 5000); await pause(200); a.rows.contacts.get(toB).seen = { at: nostr.now() - 7200, n: 1 };
    await a.setSettings({ near: true }); await together(); await until(() => a.meetings(toB).n === 2, 'zweite Begegnung', 5000); a.stop(); b.stop(); air.close();
  });
});
