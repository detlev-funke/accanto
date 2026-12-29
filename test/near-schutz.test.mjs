// Nearby Bluetooth under adverse conditions: several devices, dropped connections, curious strangers, malicious contacts
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { bytesToHex, concatBytes, hexToBytes, randomBytes } from '../src/core/bytes.js';
import { Near } from '../src/core/near.js';
import { Air } from './radio.mjs';
import { connect, got, pair, pause, secretOf, texts, until, user } from './helpers.mjs';

const server = () => startServer({ port: 0 });
const radioOn = async (air, ...users) => { for (const m of users) { await m.setSettings({ near: true }); await m.useRadio(air.radio()); } };
const together = (a, b) => until(() => a.conversation(b.me.pubkey)?.near && b.conversation(a.me.pubkey)?.near, 'recognised');
const offline = async (s, ...users) => { await s.close(); await until(() => users.every(m => !m.relays()[0].connected), 'offline'); };
const finish = (air, ...users) => { users.forEach(m => m.stop()); air.close(); };
const id = () => bytesToHex(randomBytes(6));
/** Malicious contact: speaks the radio protocol by hand */
const rogue = (air, me, conv, K, extra = {}) => { const count = {}, n = new Near({ radio: air.radio(), me, contacts: () => K ? [{ conv, keys: [K] }] : [], onpeer() {}, onmessage: async (c, head) => { count[head.t] = (count[head.t] ?? 0) + 1; }, onpair() {}, ...extra }); n.count = count; return n; };

describe('Several devices', { concurrency: 4 }, () => {
  test('Two devices of one account do not take each other for the contact; a contact with two devices stays calmly connected', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), a2 = await user(s, 'Anna', { nsec: a.me.nsec }); await until(() => a2.isContact(toB), 'synced');
    const air = new Air(); await radioOn(air, a, a2); await pause(600); assert.equal(a.conversation(toB).near || a2.conversation(toB).near, false);
    await radioOn(air, b); await until(() => b.near.peers().length === 2, 'both'); await pause(4500); const before = air.links; await pause(2000); assert.equal(air.links, before); await offline(s, a, a2, b);
    const m = await b.send(fromA, { text: 'an beide' }); await got(a, m.id); await got(a2, m.id); const x = await a2.send(toB, { text: 'vom Tablet' }); await got(b, x.id); finish(air, a, a2, b);
  });

  test('Whoever connects my phone to itself does not learn that it has contacts', async () => {
    const s = await server(), [a, b, toB] = await pair(s), air = new Air(), m = air.radio(), to = new Map(), early = []; b.stop(); let seen = false; a.addEventListener('change', () => { seen ||= !!a.near?.has(toB); }); await radioOn(air, a); await m.start('ffffffffffff');
    m.onevent = async e => { if (e.t === 'link') { const out = await m.connect(a.near.id); to.set(e.link, out).set(out, e.link); for (const d of early.splice(0)) m.send(out, d).catch(() => {}); } if (e.t === 'data') to.has(e.link) ? m.send(to.get(e.link), e.data).catch(() => {}) : early.push(e.data); };
    await pause(1200); assert.ok(to.size); assert.equal(seen, false); await s.close(); finish(air, a);
  });
});

describe('Nothing gets lost', { concurrency: 4 }, () => {
  test('New group along with its messages on meeting again', async () => {
    const s = await server(), [a, b, toB] = await pair(s), c = await user(s, 'Cem'), air = new Air(); await connect(a, c); await radioOn(air, a, b); await together(a, b); await offline(s, a, b); air.setDown(true); const g = await a.createGroup([toB, c.me.pubkey], 'Zelt'); for (const t of ['1', '2', '3']) await a.send(g, { text: t }); air.setDown(false);
    await until(async () => b.conversation(g) && ['1', '2', '3'].every(async t => (await texts(b, g)).includes(t)) && (await texts(b, g)).length >= 3, 'group with content'); assert.deepEqual((await texts(b, g)).filter(t => /^\d$/.test(t)).sort(), ['1', '2', '3']); finish(air, a, b);
  });

  test('What was written before turning it on goes out too', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), air = new Air(); await offline(s, a, b); const m = await a.send(toB, { text: 'vorher' }); await radioOn(air, a, b); await got(b, m.id); await until(async () => (await texts(b, fromA)).includes('vorher'), 'there'); await got(a, m.id, x => x.status === 'sent'); finish(air, a, b);
  });

  test('Forty pictures at once, with messages in between', async () => {
    const s = await server(), [a, b, toB] = await pair(s), air = new Air(); await radioOn(air, a, b); await together(a, b); await offline(s, a, b); const pics = []; for (let i = 0; i < 40; i++) pics.push(await a.sendFile(toB, { bytes: Uint8Array.of(i, 1, 2, 3), mime: 'image/png' })); await got(b, pics.at(-1).id);
    const all = Promise.all(pics.map(async p => (await b.fetchFile(await got(b, p.id)))[0])), m = await a.send(toB, { text: 'zwischendurch' }); await got(b, m.id); assert.deepEqual(await all, pics.map((_, i) => i)); const more = pics.slice(0, 3).map(p => b.fetchFile(b.message(p.id))); air.setDown(true); const t = Date.now(); assert.ok((await Promise.allSettled(more)).every(r => r.status === 'rejected')); assert.ok(Date.now() - t < 5000); finish(air, a, b);
  });

  test('Deleted for everyone while it is still on its way', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), air = new Air(); await radioOn(air, a, b); await together(a, b); await offline(s, a, b); air.delay = 500; const m = await a.send(toB, { text: 'ups' }); await pause(100); await a.remove(m.id, { everyone: true });
    await got(b, m.id, x => x.deleted); assert.deepEqual((await texts(b, fromA)).filter(t => t === 'ups'), []); finish(air, a, b);
  });

  test('A deleted file is not uploaded afterwards', async () => {
    const s = await server(), port = s.port, [a, b, toB] = await pair(s), air = new Air(); await radioOn(air, a, b); await together(a, b); await offline(s, a, b); const pic = await a.sendFile(toB, { bytes: randomBytes(4000), mime: 'image/png' }); const { x } = (await got(b, pic.id)).file; assert.equal(a.blobs.length, 1); await a.remove(pic.id, { everyone: true }); await until(() => !a.blobs.length && !a.mem.tables.blobs.size, 'gone');
    const again = await startServer({ port }); await a.wake(); await until(() => a.relays()[0].connected, 'online'); a.retry(); await pause(400); assert.equal((await fetch(`${again.http}/${x}`)).status, 404); finish(air, a, b); await again.close();
  });

  test('Signing out during the upload leaves nothing behind', async () => {
    const s = await server(), [a, b, toB] = await pair(s), air = new Air(); await radioOn(air, a, b); await together(a, b); const upload = a.sendFile(toB, { bytes: randomBytes(9000), mime: 'image/png' }).then(() => 'gesendet', () => 'abgebrochen'); await a.logout(); assert.equal(await upload, 'abgebrochen'); await pause(100);
    assert.deepEqual(Object.values(a.mem.tables).map(t => t.size).filter(Boolean), []); assert.equal(a.near, null); await s.close(); finish(air, b);
  });
});

describe('Strangers and malicious people', { concurrency: 4 }, () => {
  test('Constantly new IDs do not cause constant dialling', async () => {
    const air = new Air({ every: 1e6 }), a = rogue(air, 'a'); await a.start(); for (let i = 0; i < 100; i++) { a.radio.onevent({ t: 'seen', id: `f${id().slice(1)}` }); await pause(5); } assert.ok(a.radio.dials <= 22, `${a.radio.dials}`);
    const t = performance.now(); for (let i = 0; i < 20_000; i++) a.radio.onevent({ t: 'seen', id: id() }); assert.ok(performance.now() - t < 1500); a.stop(); air.close();
  });

  test('If a contact keeps disconnecting, the pauses get longer', async () => {
    const air = new Air(), K = randomBytes(32), a = rogue(air, 'a', 'b', K), b = rogue(air, 'b', 'a', K, { onpeer(c, on) { if (on) setTimeout(() => { for (const l of b.peers()) b.renew(l.link); }, 5); } }); b.radio.connect = async () => { throw new Error('wählt nie selbst'); }; await a.start(); a.id = a.radio.id = '000000000001'; await b.start(); await pause(6000); assert.ok(a.radio.dials >= 1 && a.radio.dials <= 5, `${a.radio.dials}`); a.stop(); b.stop(); air.close();
  });

  test('A troublemaker who calls constantly does not lock contacts out', async () => {
    const air = new Air(), K = randomBytes(32), a = rogue(air, 'a', 'b', K), b = rogue(air, 'b', 'a', K), m = air.radio(); m.onevent = e => { if (e.t === 'link' && !e.out) m.close(e.link); }; await m.start(id()); await a.start(); const t = setInterval(() => { m.id = id(); m.connect(a.id).then(l => m.close(l), () => {}); }, 40);
    await pause(4000); await b.start(); await until(() => a.has('b') && b.has('a'), 'found anyway', 45_000); clearInterval(t); for (const n of [a, b, m]) n.stop(); air.close();
  });

  test('The number of tags does not reveal how many contacts there are', async () => {
    const sizes = await Promise.all([0, 3, 65, 128].map(async n => { const air = new Air(), a = rogue(air, 'a', 'b', null, { contacts: () => Array.from({ length: n }, () => ({ conv: 'b', keys: [randomBytes(32)] })) }), b = rogue(air, 'c'); await a.start(); await b.start(); const f = await until(() => { const big = air.frames.filter(x => x.length > 1000); return big.length === 2 && big; }, 'tags'); a.stop(); b.stop(); air.close(); return f.map(x => x.length); }));
    assert.equal(new Set(sizes.flat()).size, 1);
  });

  test('Pairing: trying out codes is ended and reported after a few attempts', async () => {
    const air = new Air(), a = rogue(air, 'a'), many = Array.from({ length: 24 }, (_, i) => rogue(air, `m${i}`)); let most = 0; a.onpair = () => { most = Math.max(most, a.found().length); }; await a.start(); a.pair({ name: 'Anna' }); assert.equal(a.crowded, false);
    for (const m of many) { await m.start(); m.pair({ name: 'M' }); } await until(() => a.crowded, 'reported', 8000); assert.ok(most <= 20, `${most}`); for (const n of [a, ...many]) n.stop(); air.close();
  });

  test('Pairing: if both call each other at once, each side still shows only one code from the start, both the same one', async () => {
    await Promise.all(Array.from({ length: 24 }, async (_, i) => {
      const air = new Air({ every: 60_000 }), [a, b] = [rogue(air, 'a'), rogue(air, 'b')], shown = [new Set(), new Set()]; await a.start(); await b.start();
      [a, b].forEach((n, k) => { // each connection is slow in its own way in each direction, the order within it stays
        n.onpair = () => n.found().forEach(f => shown[k].add(f.code)); const { send } = n.radio, slow = new Map(); let turn = Promise.resolve();
        n.radio.send = (link, data) => { if (!slow.has(link)) slow.set(link, { ms: (i * 7 + slow.size * 13 + k * 29) % 60, last: turn }); const x = slow.get(link); return x.last = x.last.catch(() => {}).then(() => pause(x.ms)).then(() => send(link, data)); };
      });
      a.pair({ name: 'Anna' }); b.pair({ name: 'Ben' });
      await Promise.all([[a, b], [b, a]].map(async ([from, to], k) => { await pause(k * (i % 4) * 25); from.radio.onevent({ t: 'link', link: await from.radio.connect(to.id), id: to.id, out: true }); }));
      await until(() => a.found().length && b.found().length, 'found'); await pause(900);
      assert.equal(shown[0].size, 1, `Anna saw ${[...shown[0]]}`); assert.deepEqual([...shown[0]], [...shown[1]]); assert.equal(a.found().length, 1); assert.equal(b.found()[0]?.code, a.found()[0].code); a.stop(); b.stop(); air.close();
    }));
  });

  test('Pairing: a second connection to the same person does not take back the confirmation', async () => {
    for (let i = 0; i < 10; i++) {
      const air = new Air(), a = rogue(air, 'a'), b = rogue(air, 'b'); await a.start(); await b.start(); a.pair({ name: 'Anna' }); b.pair({ name: 'Ben' }); const [x] = await until(() => a.found().length && b.found().length && a.found(), 'found'); await a.confirm(x.link, { pubkey: 'a', name: 'Anna' });
      const [from, to] = i % 2 ? [a, b] : [b, a]; from.radio.onevent({ t: 'link', link: await from.radio.connect(to.id), id: to.id, out: true }); await pause(200); assert.deepEqual(a.found().map(f => [f.link, f.mine]), [[x.link, true]]); assert.equal(b.found()[0].code, x.code); assert.ok(b.found()[0].theirs); a.stop(); b.stop(); air.close();
    }
  });

  test('Pairing: a stranger with a borrowed ID and introduction displaces nobody', async () => {
    for (let i = 0; i < 5; i++) {
      const air = new Air(), [a, b, m] = ['a', 'b', 'm'].map(x => rogue(air, x)); await a.start(); await b.start(); a.pair({ name: 'Anna' }); b.pair({ name: 'Ben' }); const [real] = await until(() => a.found().length && b.found().length && a.found(), 'found'); await a.confirm(real.link, { pubkey: 'a', name: 'Anna' });
      await m.start(); const own = m.id; m.pair({ name: 'Ben' }); Object.defineProperty(m, 'id', { value: b.id }); m.radio.id = own; m.radio.onevent({ t: 'link', link: await m.radio.connect(a.id), id: 'x', out: true }); await pause(200); assert.ok(a.found().some(f => f.link === real.link && f.mine)); for (const n of [a, b, m]) n.stop(); air.close();
    }
  });

  test('A contact cannot eat up memory or computing time with requests', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), K = secretOf(a, toB), air = new Air(); await radioOn(air, a); b.stop(); const pic = await a.sendFile(toB, { bytes: new Uint8Array(1_000_000), mime: 'image/png' }); for (let i = 0; i < 20; i++) await a.send(toB, { text: `${i}` });
    const e = rogue(air, toB, fromA, K); await e.start(); await until(() => e.has(fromA), 'recognised'); const { link } = e.peers()[0]; let reading = 0, most = 0; const read = a.store.get.bind(a.store); a.store.get = async (t, k) => { if (t !== 'blobs') return read(t, k); most = Math.max(most, ++reading); try { return await read(t, k); } finally { reading--; } };
    for (let i = 0; i < 100; i++) e.sendTo(link, { t: 'get', x: pic.file.x }); await until(() => e.count.none >= 60, 'rejected'); assert.equal(most, 1); await until(() => (e.count.part ?? 0) >= 16 * 20, 'one after another', 15_000);
    const list = concatBytes(...[...a.recent.values()].map(r => hexToBytes(r.id.slice(0, 16)))); await pause(300); e.count.w = 0; for (let i = 0; i < 100; i++) e.sendTo(link, { t: 'want' }, list); await pause(1500); assert.ok(e.count.w <= a.recent.size * 3, `${e.count.w}`); await s.close(); e.stop(); finish(air, a);
  });
});
