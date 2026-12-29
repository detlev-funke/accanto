// Battery: contacts in Bluetooth range do not keep each other awake
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { Air } from './radio.mjs';
import { got, pair, pause, until, user } from './helpers.mjs';

const radioOn = async (air, ...users) => { for (const m of users) { const r = air.radio(); m.funk = r; await m.useRadio(r); await m.setSettings({ near: true }); } };
const idle = m => until(async () => m.waking() === '' && await m.watch(), `quiet (${m.waking()})`, 5000);
/** Time jumps ahead so that nobody waits a minute */
const later = async (ms, fn) => { const { now } = Date; Date.now = () => now() + ms; try { return await fn(); } finally { Date.now = now; } };

describe('Quiet in the background', () => {
  test('An unused connection does not keep anyone awake; whoever sleeps is only woken when there is something', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), air = new Air(); await radioOn(air, a, b);
    await until(() => a.near.has(toB) && b.near.has(fromA), 'connected'); await pause(300);
    assert.equal(a.waking(), 'Bluetooth connection'); const w = await later(61_000, () => idle(a)); assert.equal(w.near, false, 'nothing waiting: do not scan while asleep');
    // a goes to sleep: b knows, still shows a as nearby and does not redial
    a.calm = true; const radio = a.funk, id = radio.id; await a.doze(); await until(() => !b.near.has(fromA), 'hung up');
    const calls = b.funk.dials + a.funk.dials; await pause(1500); assert.equal(b.funk.dials + a.funk.dials, calls, 'nobody dials'); assert.equal(b.conversation(fromA).near, true); assert.equal(radio.id, id);
    // Now there is something: b calls
    await b.send(fromA, { text: 'wach auf' }); await until(() => b.near.has(fromA), 'called');
    a.stop(); b.stop(); air.close(); await s.close();
  });

  test('Without internet: what is waiting goes out as soon as someone turns up, even if both are in the background; quiet afterwards', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), air = new Air(); a.calm = b.calm = true; await radioOn(air, a, b);
    await pause(1200); assert.equal(a.funk.dials + b.funk.dials, 0, 'no dialling in the background without a reason');
    await s.close(); await until(() => ![...a.relayMap.values(), ...b.relayMap.values()].some(r => r.connected), 'offline');
    const m = await a.send(toB, { text: 'nur Funk' }); a.near.hurry(); await got(b, m.id);
    await b.doze(); await until(() => !a.near.has(toB), 'b is asleep'); const n = a.funk.dials; await pause(1500); assert.equal(a.funk.dials, n, 'already handed over: do not wake again'); assert.ok(a.outbox.size, 'still waiting for a relay');
    a.stop(); b.stop(); air.close();
  });

  test('If someone who is asleep disappears, they are no longer shown as nearby', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), air = new Air(); await radioOn(air, a, b); await until(() => a.near.has(toB) && b.near.has(fromA), 'connected');
    a.calm = true; await a.doze(); await until(() => !b.near.has(fromA), 'hung up'); assert.equal(b.conversation(fromA).near, true); a.stop(); await pause(200);
    await later(31_000, async () => assert.equal(b.conversation(fromA).near, false)); const back = await user(s, '', { store: a.mem }); await radioOn(air, back); await until(() => b.near.has(fromA), 'connected again');
    back.stop(); b.stop(); air.close(); await s.close();
  });
});
