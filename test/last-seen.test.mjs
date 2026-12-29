// Zuletzt gesehen: je Kontakt, nur gegenseitig
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { connect, link, pause, until, user } from './helpers.mjs';

const now = () => Math.floor(Date.now() / 1000), trio = async (...names) => { const s = await startServer({ port: 0 }); return [s, ...await Promise.all(names.map(n => user(s, n)))]; };
/** Warten, bis eine Weile nichts mehr auf dem Relay ankommt */
const calm = async s => { for (let n = -1; n !== s.events.size;) { n = s.events.size; await pause(400); } };
const both = async (a, b) => { await a.shareSeen(b.me.pubkey, true); await b.shareSeen(a.me.pubkey, true); await until(() => a.lastSeen(b.me.pubkey) && b.lastSeen(a.me.pubkey), 'gegenseitig'); };
describe('Zuletzt gesehen', { concurrency: 4 }, () => {
  test('Ab Werk aus; die Zeit geht erst raus, wenn beide wollen; Ausschalten löscht sie drüben', async () => {
    const [s, a, b, c] = await trio('Anna', 'Ben', 'Clara'); await connect(a, b); await connect(a, c); const A = a.me.pubkey, B = b.me.pubkey, C = c.me.pubkey;
    assert.equal(a.sharesSeen(B), false); await calm(s); const n = s.events.size; await a.present(); await pause(200); assert.equal(s.events.size, n, 'ohne Schalter nichts');
    await a.shareSeen(B, true); await until(() => b.offersSeen(A), 'Angebot'); await a.present(); await pause(200); assert.equal(b.contact(A)._seen.ts, 0, 'keine Zeit, solange Ben nicht mitmacht'); assert.equal(b.lastSeen(A), 0); assert.equal(a.lastSeen(B), 0);
    await b.shareSeen(A, true); await until(() => a.lastSeen(B) && b.lastSeen(A), 'beide'); assert.ok(Math.abs(b.lastSeen(A) - now()) < 5); assert.equal(c.offersSeen(A), false);
    await calm(s); const m = s.events.size; await a.present(); await pause(200); assert.equal(s.events.size, m, 'höchstens alle paar Minuten');
    await a.shareSeen(B, false); await until(() => !b.offersSeen(A), 'vergessen'); assert.equal(b.contact(A)._seen.ts, 0); assert.equal(a.contact(B)._seen.ts, 0); assert.equal(b.lastSeen(A), 0); assert.equal(a.lastSeen(B), 0);
    await calm(s); const k = s.events.size; b.contact(A)._seen.told = 1; await b.present(); await pause(200); assert.equal(s.events.size, k, 'Ben schickt auch keine mehr');
    await a.shareSeen(B, true); await until(() => a.lastSeen(B) && b.lastSeen(A), 'wieder da'); await assert.rejects(a.shareSeen('0'.repeat(64), true)); assert.equal(a.isContact(C), true); [a, b, c].forEach(x => x.stop()); await s.close();
  });

  test('Neue Zeit nach der Pause; ein zweites Gerät macht mit und findet von selbst hinein', async () => {
    const [s, a, b] = await trio('Anna', 'Ben'); await connect(a, b); const A = a.me.pubkey, B = b.me.pubkey; await both(a, b);
    a.contact(B)._seen.told -= 1000; b.contact(A)._seen.ts -= 1000; const old = b.lastSeen(A); await pause(1100); await a.present(); await until(() => b.lastSeen(A) > old, 'neuer');
    const a2 = await user(s, '', { nsec: a.me.nsec }); await until(() => a2.sharesSeen(B), 'Schalter abgeglichen'); b.contact(A)._seen.told -= 1000; await b.present(); await until(() => a2.lastSeen(B), 'zweites Gerät sieht es');
    [a, a2, b].forEach(x => x.stop()); await s.close();
  });

  test('Haben beide Geräte alles vergessen, finden sie beim Öffnen wieder zusammen', async () => {
    const [s, a, b] = await trio('Anna', 'Ben'); await connect(a, b); const A = a.me.pubkey, B = b.me.pubkey; await both(a, b);
    delete a.contact(B)._seen; delete b.contact(A)._seen; await pause(1100); await a.present(); await b.present(); await until(() => a.lastSeen(B) && b.lastSeen(A), 'wieder beide'); [a, b].forEach(x => x.stop()); await s.close();
  });

  test('Blockieren und Entfernen beenden es, danach beginnt es nicht von selbst', async () => {
    const [s, a, b] = await trio('Anna', 'Ben'); await connect(a, b); const B = b.me.pubkey; await both(a, b);
    await a.block(B); assert.equal(a.lastSeen(B), 0); await a.unblock(B); assert.equal(a.sharesSeen(B), false); assert.equal(a.contact(B)._seen, undefined);
    await a.shareSeen(B, true); await a.removeContact(B); await a.join(await link(b)); await until(() => a.isContact(B), 'wieder da'); assert.equal(a.sharesSeen(B), false); [a, b].forEach(x => x.stop()); await s.close();
  });
});
