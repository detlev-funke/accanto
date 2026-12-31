// Online and last seen: one message for all contacts, on by default, only mutual
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { connect, link, pause, until, user } from './helpers.mjs';

const now = () => Math.floor(Date.now() / 1000), trio = async (...names) => { const s = await startServer({ port: 0 }); return [s, ...await Promise.all(names.map(n => user(s, n)))]; };
const calm = async s => { for (let n = -1; n !== s.events.size;) { n = s.events.size; await pause(400); } };
const keyed = (a, b) => until(() => a.contact(b.me.pubkey)?._seen?.k && b.contact(a.me.pubkey)?._seen?.k, 'keys exchanged');
const listens = () => pause(250); // routes and subscriptions follow a moment later
describe('Online and last seen', { concurrency: 4 }, () => {
  test('On from the start: the key goes along once when connecting, then one single envelope reaches everyone', async () => {
    const [s, a, b, c] = await trio('Anna', 'Ben', 'Clara'); await connect(a, b); await connect(a, c); await keyed(a, b); await keyed(a, c); const A = a.me.pubkey; await listens(); await calm(s);
    assert.equal(b.online(A), false); assert.equal(b.lastSeen(A), 0); const n = s.events.size;
    await a.present(); await until(() => b.online(A) && c.online(A), 'both see it'); await pause(200); assert.equal(s.events.size, n + 1, 'stored once for all, not once per contact');
    assert.ok(now() - b.lastSeen(A) < 5); await a.present(); await a.present(); await pause(200); assert.equal(s.events.size, n + 1, 'what is only live is not stored');
    await a.present(false); await until(() => !b.online(A) && !c.online(A), 'gone at once'); assert.ok(now() - b.lastSeen(A) < 5, 'and still there as the last time');
    assert.equal(a.online(b.me.pubkey), false); [a, b, c].forEach(x => x.stop()); await s.close();
  });

  test('Whoever was not there reads it afterwards; asleep nobody listens for it', async () => {
    const [s, a, b] = await trio('Anna', 'Ben'); await connect(a, b); await keyed(a, b); await listens(); const A = a.me.pubkey, store = b.store; b.stop();
    await a.present(); await a.present(false); await calm(s);
    const b2 = await user(s, '', { store }); await until(() => b2.lastSeen(A), 'read afterwards'); assert.equal(b2.online(A), false, 'an old one does not count as here');
    await until(() => !b2.waking(), 'idle', 8000); const { filters } = await b2.watch(), key = b2.contact(A)._seen.k; assert.ok([...b2.routes].some(([, r]) => r.beacon === key));
    for (const [at, r] of b2.routes) assert.equal(filters.some(f => f.includes(at)), !r.beacon);
    b2.calm = true; await pause(150); await a.present(); await pause(300); assert.equal(b2.online(A), false, 'in the background the live ones stay away'); b2.calm = false; await pause(150); await a.present(); await until(() => b2.online(A), 'there again'); [a, b2].forEach(x => x.stop()); await s.close();
  });

  test('Off for one person or for everyone: they see nothing any more, the others get a new key, and it is mutual', async () => {
    const [s, a, b, c] = await trio('Anna', 'Ben', 'Clara'); await connect(a, b); await connect(a, c); await keyed(a, b); await keyed(a, c); const A = a.me.pubkey, B = b.me.pubkey; await listens();
    await a.present(); await b.present(); await until(() => b.online(A) && c.online(A) && a.online(B), 'all here'); const before = c.contact(A)._seen.k;
    await a.shareSeen(B, false); await until(() => !b.offersSeen(A) && c.contact(A)._seen.k !== before, 'new key for Clara'); assert.equal(b.contact(A)._seen.k, undefined); assert.equal(b.lastSeen(A), 0); assert.equal(a.lastSeen(B), 0, 'mutual'); await listens();
    await a.present(); await until(() => c.online(A), 'Clara still sees it'); assert.equal(b.online(A), false);
    await a.setSettings({ online: false }); await until(() => !c.offersSeen(A), 'off for everyone'); await calm(s); const n = s.events.size; await a.present(); await pause(200); assert.equal(s.events.size, n); assert.equal(a.sharesSeen(c.me.pubkey), false);
    await a.shareSeen(B, true); await until(() => b.offersSeen(A), 'only for Ben'); await listens(); await a.present(); await until(() => b.online(A), 'Ben sees it'); assert.equal(c.online(A), false); await assert.rejects(a.shareSeen('0'.repeat(64), true));
    [a, b, c].forEach(x => x.stop()); await s.close();
  });

  test('Blocked or removed: the old key no longer opens anything', async () => {
    const [s, a, b, c] = await trio('Anna', 'Ben', 'Clara'); await connect(a, b); await connect(a, c); await keyed(a, b); await keyed(a, c); const A = a.me.pubkey, B = b.me.pubkey; await listens(); const old = b.contact(A)._seen.k, was = b.lastSeen(A);
    await a.block(B); await until(() => c.contact(A)._seen.k !== old, 'new key'); await listens(); await a.present(); await until(() => c.online(A), 'the others go on'); assert.equal(b.online(A), false); assert.equal(b.lastSeen(A), was);
    await a.unblock(B); assert.equal(a.sharesSeen(B), false, 'does not start by itself'); const second = c.contact(A)._seen.k; await a.removeContact(c.me.pubkey); await a.join(await link(c)); await until(() => a.isContact(c.me.pubkey), 'contact again'); await a.present(); await until(() => c.contact(A)._seen.k !== second, 'back again, like someone new'); assert.equal(a.sharesSeen(c.me.pubkey), true);
    [a, b, c].forEach(x => x.stop()); await s.close();
  });

  test('A second device and one that has forgotten everything find their way in; nobody can speak for someone else', async () => {
    const [s, a, b, c] = await trio('Anna', 'Ben', 'Clara'); await connect(a, b); await connect(b, c); await keyed(a, b); await keyed(b, c); const A = a.me.pubkey, B = b.me.pubkey, C = c.me.pubkey;
    const a2 = await user(s, '', { nsec: a.me.nsec }); await until(() => a2.contact(B)?._seen?.k, 'second device reads it from the servers'); await listens(); await b.present(); await until(() => a2.online(B) && a.online(B), 'both devices see it');
    delete b.contact(A)._seen; await b.present(); await until(() => b.contact(A)._seen?.k, 'asks again');
    // Clara names Ben's key as her own: that must not take Ben's place
    const mine = b.contact(C)._seen.k; assert.notEqual(mine, b.contact(A)._seen.k); b.contact(C)._seen.k = b.contact(A)._seen.k; b.contact(C)._seen.ts = 0; await listens(); await a.present(); await until(() => b.online(A), 'Anna is here'); assert.equal(b.online(C), false);
    [a, a2, b, c].forEach(x => x.stop()); await s.close();
  });
});
