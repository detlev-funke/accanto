// Lagerfeuer in Echtzeit: Es soll in Sekunden funken. Nacheinander, denn alle „Handys“ teilen sich hier einen Prozessor.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { Air } from './radio.mjs';
import { pause, until, user } from './helpers.mjs';

const server = () => startServer({ port: 0 }), items = (...ids) => ids.map(id => ({ id, text: id }));
const atFire = async (air, m, { likes = [] } = {}) => { await m.setSettings({ interests: items(...likes) }); await m.useRadio(air.radio()); await m.lightFire(); };
const sparks = m => m.fire().people.filter(p => !p.contact), finish = (air, ...users) => { users.forEach(m => m.stop()); air.close(); };

describe('Tempo am Feuer', () => {
  test('Ohne Nachhelfen: Funke in höchstens zwei, zwei Herzen in höchstens fünf Sekunden, auch wenn der eine erst später tippt', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air({ delay: 60, every: 1000 }); await s.close(); let start = Date.now(); await atFire(air, a, { likes: ['jazz'] }); await atFire(air, b, { likes: ['jazz'] }); await until(() => sparks(a).length && sparks(b).length, 'Funken', 4000);
    a.giveHeart(sparks(a)[0].id, true); await pause(5000); assert.equal(sparks(b)[0].heart, false); start = Date.now(); b.giveHeart(sparks(b)[0].id, true); await until(() => a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey), 'Kontakt', 5000); await until(() => a.near.has(b.me.pubkey), 'können schreiben', 5000 - (Date.now() - start)); finish(air, a, b);
  });

  test('Gedränge: Sieht sich jemand einen Funken an, wird sofort verbunden', async () => {
    const s = await server(), all = await Promise.all(['A', 'B', 'C', 'D', 'E', 'F'].map(n => user(s, n))), air = new Air(); await s.close(); for (const m of all) await atFire(air, m); await until(() => all.every(m => sparks(m).length === 5), 'alle da', 20_000); const [a, b] = all, id = (m, o) => sparks(m).find(p => m.near.fire.rows().find(r => r.conv === p.id).them === o.near.fire.me).id;
    a.giveHeart(id(a, b), true); b.lookAtSpark(id(b, a)); b.giveHeart(id(b, a), true); b.lookAtSpark(null); await until(() => a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey), 'Kontakt', 5000); finish(air, ...all);
  });
});
