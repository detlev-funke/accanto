// Akku: Kontakte in Bluetooth-Reichweite halten einander nicht wach
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { Air } from './radio.mjs';
import { got, pair, pause, until, user } from './helpers.mjs';

const radioOn = async (air, ...users) => { for (const m of users) { const r = air.radio(); m.funk = r; await m.useRadio(r); await m.setSettings({ near: true }); } };
const idle = m => until(async () => m.waking() === '' && await m.watch(), `ruhig (${m.waking()})`, 5000);
/** Die Zeit springt vor, damit niemand eine Minute wartet */
const later = async (ms, fn) => { const { now } = Date; Date.now = () => now() + ms; try { return await fn(); } finally { Date.now = now; } };

describe('Ruhe im Hintergrund', () => {
  test('Eine ungenutzte Verbindung hält nicht wach; wer schläft, wird nur geweckt, wenn es etwas gibt', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), air = new Air(); await radioOn(air, a, b);
    await until(() => a.near.has(toB) && b.near.has(fromA), 'verbunden'); await pause(300);
    assert.equal(a.waking(), 'Bluetooth-Verbindung'); const w = await later(61_000, () => idle(a)); assert.equal(w.near, false, 'nichts wartet: im Schlaf nicht suchen');
    // a geht schlafen: b weiß es, zeigt a weiter als nah und wählt nicht neu
    a.calm = true; const radio = a.funk, id = radio.id; await a.doze(); await until(() => !b.near.has(fromA), 'aufgelegt');
    const calls = b.funk.dials + a.funk.dials; await pause(1500); assert.equal(b.funk.dials + a.funk.dials, calls, 'niemand wählt'); assert.equal(b.conversation(fromA).near, true); assert.equal(radio.id, id);
    // Jetzt gibt es etwas: b ruft an
    await b.send(fromA, { text: 'wach auf' }); await until(() => b.near.has(fromA), 'angerufen');
    a.stop(); b.stop(); air.close(); await s.close();
  });

  test('Ohne Internet: Was wartet, geht raus, sobald jemand auftaucht, auch wenn beide im Hintergrund sind; danach ist Ruhe', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), air = new Air(); a.calm = b.calm = true; await radioOn(air, a, b);
    await pause(1200); assert.equal(a.funk.dials + b.funk.dials, 0, 'im Hintergrund ohne Anlass keine Anwahl');
    await s.close(); await until(() => ![...a.relayMap.values(), ...b.relayMap.values()].some(r => r.connected), 'offline');
    const m = await a.send(toB, { text: 'nur Funk' }); a.near.hurry(); await got(b, m.id);
    await b.doze(); await until(() => !a.near.has(toB), 'b schläft'); const n = a.funk.dials; await pause(1500); assert.equal(a.funk.dials, n, 'schon übergeben: nicht noch einmal wecken'); assert.ok(a.outbox.size, 'wartet weiter auf ein Relay');
    a.stop(); b.stop(); air.close();
  });

  test('Verschwindet, wer schläft, steht er nicht mehr als nah da', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), air = new Air(); await radioOn(air, a, b); await until(() => a.near.has(toB) && b.near.has(fromA), 'verbunden');
    a.calm = true; await a.doze(); await until(() => !b.near.has(fromA), 'aufgelegt'); assert.equal(b.conversation(fromA).near, true); a.stop(); await pause(200);
    await later(31_000, async () => assert.equal(b.conversation(fromA).near, false)); const back = await user(s, '', { store: a.mem }); await radioOn(air, back); await until(() => b.near.has(fromA), 'wieder verbunden');
    back.stop(); b.stop(); air.close(); await s.close();
  });
});
