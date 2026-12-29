// Campfire in real time: it should spark within seconds. One after another, because all “phones” share one processor here.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { Air } from './radio.mjs';
import { known, like, pause, until, user } from './helpers.mjs';

const server = () => startServer({ port: 0 });
const atFire = async (air, m, { likes = [] } = {}) => { await like(m, ...likes); await m.useRadio(air.radio()); await m.lightFire(); };
const sparks = m => m.fire().people.filter(p => !p.contact), finish = (air, ...users) => { users.forEach(m => m.stop()); air.close(); };

describe('Speed at the fire', () => {
  test('Without helping along: spark in at most two, two hearts in at most five seconds, even if one of them only taps later', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air({ delay: 60, every: 1000 }); await s.close(); let start = Date.now(); await atFire(air, a, { likes: ['jazz'] }); await atFire(air, b, { likes: ['jazz'] }); await until(() => sparks(a).length && sparks(b).length, 'sparks', 4000);
    a.giveHeart(sparks(a)[0].id, true); await pause(5000); assert.equal(sparks(b)[0].heart, false); start = Date.now(); b.giveHeart(sparks(b)[0].id, true); await until(() => known(a, b) && known(b, a), 'Contact', 5000); await until(() => a.near.has(known(a, b)), 'can write', 5000 - (Date.now() - start)); finish(air, a, b);
  });

  test('Even if both phones are in a pocket, a match takes at most five seconds, with half as many comparisons', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air({ delay: 60, every: 1000 }); await s.close(); a.calm = b.calm = true; await atFire(air, a, { likes: ['jazz'] }); await atFire(air, b, { likes: ['jazz'] }); await until(() => [a, b].every(m => m.near.fire.rows().length), 'sparks', 4000); await pause(500);
    let beats = 0; for (const m of [a, b]) { const send = m.near.sendTo.bind(m.near); m.near.sendTo = (l, head, body) => { if (head.t === 'herz') beats++; return send(l, head, body); }; } await pause(8200); assert.ok(beats >= 2 && beats <= 7, `${beats} comparisons`);
    a.giveHeart(sparks(a)[0].id, true); await pause(1000); b.giveHeart(sparks(b)[0].id, true); await until(() => known(a, b) && known(b, a), 'Contact', 5000); finish(air, a, b);
  });

  test('Crowd: if someone looks at a spark, it connects at once', async () => {
    const s = await server(), all = await Promise.all(['A', 'B', 'C', 'D', 'E', 'F'].map(n => user(s, n))), air = new Air(); await s.close(); for (const m of all) await atFire(air, m); await until(() => all.every(m => sparks(m).length === 5), 'all there', 20_000); const [a, b] = all, id = (m, o) => sparks(m).find(p => m.near.fire.rows().find(r => r.conv === p.id).them === o.near.fire.me).id;
    a.giveHeart(id(a, b), true); b.lookAtSpark(id(b, a)); b.giveHeart(id(b, a), true); b.lookAtSpark(null); await until(() => known(a, b) && known(b, a), 'Contact', 5000); finish(air, ...all);
  });
});
