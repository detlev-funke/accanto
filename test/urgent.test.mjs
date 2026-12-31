// Quiet times that contacts can see, urgent messages that get through, and “can’t right now”
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { restsOf, restUntil } from '../src/core/quiet.js';
import { connect, pause, until, user } from './helpers.mjs';

const two = async s => { const [a, b] = await Promise.all(['Anna', 'Ben'].map(n => user(s, n))); await connect(a, b); return [a, b, b.me.pubkey, a.me.pubkey]; };
const last = (m, conv) => m.byConv.get(conv)?.at(-1) ?? {}, vacation = { s: 'vacation', hold: true };

test('Urgent messages', { concurrency: 4 }, async t => {
  t.after(() => setTimeout(() => process.exit(), 500).unref());
  await t.test('Status with quiet: visible, an urgent one gets through, after “can’t right now” none for a day', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, toA] = await two(s);
    assert.equal(b.away(toA), null); await a.setState({ s: 'vacation' }); await until(() => b.state(toA)?.s === 'vacation', 'status'); assert.equal(b.away(toA), null, 'a status alone is not quiet');
    await a.setState(vacation); await until(() => b.away(toA), 'quiet'); assert.ok(!b.away(toA).why); assert.ok(a.hushed());
    await b.send(toA, { text: 'normal' }); await until(() => last(a, toB).text === 'normal', 'normal'); assert.ok(!last(a, toB).through); assert.equal(a.canRefuse(last(a, toB)), false);
    const one = await b.send(toA, { text: 'brennt', urgent: true }); await until(() => a.message(one.id), 'urgent'); assert.equal(a.message(one.id).through, true); assert.equal(b.away(toA).why, 'soon', 'not several in a row');
    assert.ok(a.canRefuse(a.message(one.id))); assert.equal(b.canRefuse(one), false); await a.refuse(one.id, 'Kann gerade nicht'); assert.equal(a.canRefuse(a.message(one.id)), false);
    await until(() => last(b, toA).text === 'Kann gerade nicht', 'refused'); assert.equal(last(b, toA).replyTo, one.id); assert.equal(b.away(toA).why, 'refused'); assert.ok(b.away(toA).again > Date.now() + 23 * 3600_000);
    a.stop(); b.stop(); await s.close();
  });
  await t.test('Whoever sends urgent ones all the same does not get through: too soon, refused or turned off', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, toA] = await two(s); await a.setState(vacation); await until(() => b.away(toA), 'quiet');
    const send = async text => { const x = await b.send(toA, { text, urgent: true }); await until(() => a.message(x.id), text); return a.message(x.id); };
    assert.ok((await send('eins')).through); assert.ok(!(await send('zwei')).through, 'right after the first');
    await a.setSettings({ urgent: false }); await until(() => b.away(toA)?.why === 'closed', 'turned off is visible'); assert.ok(!(await send('drei')).through);
    a.stop(); b.stop(); await s.close();
  });
});

test('Quiet times travel without a time zone', () => {
  // Wednesday 11 March 2026, 21:30 UTC; the times count in the zone of whoever set them
  const at = Date.UTC(2026, 2, 11, 21, 30), zone = minutes => ({ getTimezoneOffset: () => -minutes }), quiet = { on: true, times: [{ days: [3], from: 22 * 60, to: 7 * 60 }] };
  const berlin = restsOf(quiet, zone(60)), end = Date.UTC(2026, 2, 12, 6); assert.deepEqual(berlin, [[3 * 1440 + 21 * 60, 9 * 60]]);
  assert.equal(restUntil(berlin, at), end); assert.equal(restUntil(berlin, end), 0); assert.equal(restUntil(berlin, at - 31 * 60_000), 0); assert.equal(restUntil(berlin, at + 7 * 86400_000), end + 7 * 86400_000);
  assert.deepEqual(restsOf({ ...quiet, on: false }), []); assert.equal(restUntil([], at), 0);
  const sunday = restsOf({ on: true, times: [{ days: [0], from: 0, to: 60 }] }, zone(120)); assert.deepEqual(sunday, [[10080 - 120, 60]], 'may lie in the week before'); assert.equal(restUntil(sunday, Date.UTC(2026, 2, 14, 22, 30)), Date.UTC(2026, 2, 14, 23));
  assert.equal(restUntil([[0, 5040], [5040, 5040]], at), Infinity, 'always');
});
