// Entfernung zu Kontakten: grober Ort, je Kontakt eingeschaltet
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { distance, region } from '../src/core/geo.js';
import { connect, link, pause, until, user } from './helpers.mjs';

const BERLIN = { lat: 52.520008, lon: 13.404954, acc: 20 }, MUNICH = { lat: 48.137154, lon: 11.576124, acc: 20 };
describe('Entfernung', { concurrency: 4 }, () => {
  test('Der grobe Ort: überall höchstens 10 km daneben, kein Springen an der Grenze', () => {
    for (let i = 0; i < 3000; i++) { const p = { lat: Math.random() * 178 - 89, lon: Math.random() * 360 - 180 }, r = region(p); assert.ok(Math.abs(p.lat) > 84 || distance(p, r) < 8500, JSON.stringify([p, r, distance(p, r)])); assert.ok(Math.abs(r.lat) <= 90 && Math.abs(r.lon) <= 180); }
    const edge = { lat: 52.5499, lon: 13.4 }, a = region(edge); assert.deepEqual(region({ ...edge, lat: 52.5501 }, a), a); assert.notDeepEqual(region({ ...edge, lat: 52.70 }, a), a);
  });

  test('Nur wer eingeschaltet ist, erfährt die Gegend, nie den genauen Ort; Ausschalten nimmt sie zurück', async () => {
    const s = await startServer({ port: 0 }), [a, b, c] = await Promise.all(['Anna', 'Ben', 'Clara'].map(n => user(s, n))); await connect(a, b); await connect(a, c); const A = a.me.pubkey, B = b.me.pubkey, C = c.me.pubkey;
    assert.equal(a.sharesArea(B), false); assert.equal(a.wantsArea(), false); await a.setArea(BERLIN); assert.equal(a.area, null, 'ohne Grund kein Ort');
    await a.shareArea(B, true); assert.ok(a.wantsArea()); await a.setArea(BERLIN); await until(() => b.distanceTo(A), 'geteilt'); assert.equal(b.distanceTo(A).distance, null, 'eigener Ort fehlt'); assert.equal(b.wantsArea(), false);
    const got = b.contact(A)._region; assert.ok(distance(got, BERLIN) > 100 && distance(got, BERLIN) < 9000); assert.ok(!JSON.stringify([a.area, a.contact(B), got]).includes('52.52'));
    await b.setSettings({ distance: true }); assert.ok(b.wantsArea()); await b.setArea(MUNICH); assert.ok(Math.abs(b.distanceTo(A).distance - 504_000) < 15_000); await pause(300); assert.equal(a.distanceTo(B), null, 'Bens Ort bleibt bei ihm'); assert.equal(c.distanceTo(A), null);
    const n = [...s.events.values()].length; await a.setArea({ ...BERLIN, lat: 52.53 }); await pause(300); assert.equal([...s.events.values()].length, n, 'gleiche Gegend: nichts zu senden');
    await a.setArea(MUNICH); await until(() => b.distanceTo(A).distance < 10_000, 'umgezogen');
    await a.shareArea(B, false); await until(() => !b.distanceTo(A), 'zurückgenommen'); assert.equal(b.wantsArea(), false); assert.equal(a.wantsArea(), false); assert.equal(a.outbox.size, 0);
    await assert.rejects(a.shareArea('0'.repeat(64), true)); assert.equal(a.isContact(C), true); [a, b, c].forEach(m => m.stop()); await s.close();
  });

  test('Blockieren und Entfernen beenden das Teilen, nach dem Wiederverbinden bleibt es aus; Unsinn zählt nicht', async () => {
    const s = await startServer({ port: 0 }), [a, b] = await Promise.all(['Anna', 'Ben'].map(n => user(s, n))); await connect(a, b); const A = a.me.pubkey, B = b.me.pubkey;
    await a.shareArea(B, true); await b.shareArea(A, true); await a.setArea(BERLIN); await b.setArea(MUNICH); await until(() => a.distanceTo(B)?.distance > 1e5 && b.distanceTo(A)?.distance > 1e5, 'beide');
    await a.block(B); assert.equal(a.sharesArea(B), false); assert.equal(a.distanceTo(B), null); await a.unblock(B); assert.equal(a.sharesArea(B), false); assert.equal(a.wantsArea(), false);
    await a.shareArea(B, true); await a.removeContact(B); assert.equal(a.rows.contacts.get(B)._area, undefined); await a.join(await link(b)); await until(() => a.isContact(B), 'wieder da'); assert.equal(a.sharesArea(B), false);
    [a, b].forEach(m => m.stop()); await s.close();
  });
});
