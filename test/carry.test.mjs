// Carrying for others (core/carry.js): several whole messengers over simulated radio, where it is fixed who can hear whom. Real phones are not part of this.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import * as channel from '../src/core/channel.js';
import { bytesToHex, hexToBytes, randomBytes } from '../src/core/bytes.js';
import { Carry, HOPS, INTAKE, SHARE, SPAN, STRIKES, TOTAL, inspect, label, listen } from '../src/core/carry.js';
import * as nostr from '../src/core/nostr.js';
import { Air } from './radio.mjs';
import { MemoryStore } from './memory-store.mjs';
import { connect, got, pause, texts, until, user } from './helpers.mjs';

/** names: who exists; pairs: who knows whom. All of them without internet, each with a radio; meet(…) says who is in range of whom. */
async function camp(names, pairs, { group, online = false, near = names } = {}) {
  const s = await startServer({ port: 0 }), people = Object.fromEntries(await Promise.all([...names].map(async n => [n, await user(s, n, { devices: false })])));
  for (const [x, y] of pairs) await connect(people[x], people[y]);
  const g = group && await people[group[0]].createGroup([...group.slice(1)].map(n => people[n].me.pubkey), 'G');
  if (g) await until(() => [...group].every(n => people[n].conversation(g)), 'group');
  await until(() => Object.values(people).every(m => !m.outbox.size), 'quiet'); await pause(100);
  const air = new Air({ every: 30 }), radios = new Map(); let hears = new Set();
  for (const n of near) { const r = air.radio(); radios.set(r, n); await people[n].setSettings({ near: true }); await people[n].useRadio(r); }
  air.near = (x, y) => hears.has([radios.get(x), radios.get(y)].sort().join(''));
  if (!online) { await s.close(); await until(() => Object.values(people).every(m => !m.relays()[0].connected), 'offline'); }
  const meet = (...list) => {
    hears = new Set(list.map(p => [...p].sort().join('')));
    for (const [r, n] of radios) for (const [l, { peer }] of [...r.ends]) if (!hears.has([n, radios.get(peer)].sort().join(''))) { r.close(l, false); r.onevent?.({ t: 'closed', link: l }); }
  };
  const id = n => people[n].me.pubkey, linked = (x, y) => until(() => people[x].near.has(id(y)) && people[y].near.has(id(x)), `${x}–${y}`);
  return { s, air, ...people, g, id, meet, linked, people: Object.values(people), end: async () => { Object.values(people).forEach(m => m.stop()); air.close(); if (online) await s.close(); } };
}
const carried = m => m.carry.weight.n;
const count = async (m, conv, text) => (await texts(m, conv)).filter(x => x === text).length;

describe('Passing on without internet', { concurrency: 3 }, () => {
  test('From A over B to C, who never meet; B learns neither the text nor for whom it is', async () => {
    const { A, B, C, id, meet, linked, air, end } = await camp('ABC', ['AB', 'BC', 'AC']);
    meet('AB'); await linked('A', 'B');
    const m = await A.send(id('C'), { text: 'über die Brücke' });
    await until(() => carried(B) === 1, 'B carries'); await got(A, m.id, x => x.porters === 1 && x.status === 'pending');
    const [row] = await B.store.getAll('carry'), known = JSON.stringify(row); // everything B has
    for (const secret of ['Brücke', id('A'), id('C'), m.id, channel.address(hexToBytes(A.contact(id('C')).keys[0].k))]) assert.ok(!known.replace(row.from, '').includes(secret), secret);
    assert.equal(row.from, id('A')); assert.ok(!B.message(m.id)); assert.ok(!air.frames.some(f => Buffer.from(f).includes('Brücke')));
    meet('BC'); await linked('B', 'C'); const there = await got(C, m.id);
    assert.equal(there.text, 'über die Brücke'); assert.equal(there.air, 2); assert.equal(there.from, id('A')); assert.equal(carried(C), 0, 'it ends with whoever it is for');
    await C.react(m.id, '👍'); await C.send(id('A'), { text: 'zurück' }); await until(() => carried(B) === 3, 'B carries the answer');
    meet('AB'); await got(A, m.id, x => x.reactions[id('C')] === '👍'); await until(async () => await count(A, id('C'), 'zurück') === 1, 'answer');
    await end();
  });

  test('A chain of four phones, and C comes only later', async () => {
    const { A, B, C, D, id, meet, linked, end } = await camp('ABCD', ['AB', 'BC', 'CD', 'AD']);
    meet('AB', 'BC'); await linked('A', 'B'); await linked('B', 'C');
    const m = await A.send(id('D'), { text: 'weit weg' });
    await until(() => carried(C) === 1, 'at C while all are there'); meet();
    await pause(200); meet('CD'); await linked('C', 'D'); assert.equal((await got(D, m.id)).text, 'weit weg'); await pause(600); assert.equal(carried(D), 0);
    await A.edit(m.id, { text: 'sehr weit weg' }); meet('AB'); await linked('A', 'B'); await until(() => carried(B) === 2, 'edit'); meet('BD'); await pause(300); assert.equal(D.near.has(id('B')), false, 'strangers carry nothing');
    await end();
  });

  test('Later over the internet too: everything there once, nothing waits any more, and the carried copy is not asked for again', async () => {
    const { s, A, B, C, id, meet, linked, people, end } = await camp('ABC', ['AB', 'BC', 'AC']), { port } = s;
    meet('AB'); await linked('A', 'B'); const m = await A.send(id('C'), { text: 'doppelt?' }); await until(() => carried(B) === 1, 'B carries');
    meet('BC'); await linked('B', 'C'); await got(C, m.id); const ids = [...C.msgs.keys()].length;
    const again = await startServer({ port }); await Promise.all(people.map(x => x.wake())); await until(() => !A.outbox.size, 'sent', 20_000); await got(A, m.id, x => x.got?.[id('C')] && x.status === 'sent');
    await pause(500); assert.equal(await count(C, id('A'), 'doppelt?'), 1); assert.equal([...C.msgs.keys()].length, ids); assert.ok(!A.carry.has(m.id));
    meet('AB', 'BC', 'AC'); await pause(2200); assert.equal(carried(A) + carried(C), 0); await end(); await again.close();
  });

  test('B has internet: it hands the envelope in unchanged, C fetches it there; A reconnecting changes nothing', async () => {
    const { s, A, B, C, id, meet, linked, end } = await camp('ABC', ['AB', 'BC', 'AC'], { near: ['A', 'B'] }), { port } = s;
    meet('AB'); await linked('A', 'B'); const m = await A.send(id('C'), { text: 'aus der Stadt' }); await until(() => carried(B) === 1, 'B carries'); const [{ e }] = B.carry.waiting();
    meet(); A.stop(); const again = await startServer({ port }); await Promise.all([B, C].map(x => x.wake()));
    const there = await until(() => C.message(m.id), 'over the server', 15_000);
    assert.equal(there.air, 2); assert.deepEqual(again.events.get(e.id), e); await until(() => !B.carry.waiting().length, 'handed in');
    const A2 = await user(again, 'A', { store: A.mem, devices: false }); await until(() => !A2.outbox.size, 'sent', 20_000); A2.stop(); await pause(300); assert.equal(await count(C, id('A'), 'aus der Stadt'), 1); await end(); await again.close();
  });

  test('In a group: members who do not know each other get it directly, and it goes on to those who are missing', async () => {
    const { A, B, C, D, g, id, meet, linked, end } = await camp('ABCD', ['AB', 'AC', 'AD'], { group: 'ABCD' }); // B, C and D know only A
    meet('BC'); await linked('B', 'C'); const direct = await B.send(g, { text: 'ohne A' }); assert.equal((await got(C, direct.id)).air, 1);
    assert.equal(C.conversation(id('B')), null); assert.ok(!C.isContact(id('B')), 'still not a contact'); await until(() => carried(C) === 1, 'C carries');
    meet('CD'); await linked('C', 'D'); const late = await got(D, direct.id); assert.equal(late.air, 2); assert.equal(await count(D, g, 'ohne A'), 1);
    meet('AD'); await linked('A', 'D'); await got(A, direct.id); meet('AB', 'AC', 'AD', 'BC', 'CD', 'BD'); await pause(2000); for (const m of [A, B, C, D]) assert.equal(await count(m, g, 'ohne A'), 1);
    await end();
  });

  test('A picture in a group: whoever missed the sender gets it from another member', async () => {
    const { A, B, C, g, id, meet, linked, end } = await camp('ABC', ['AB', 'AC'], { group: 'ABC' }), bytes = new Uint8Array(150_000).map((_, i) => i * 7 + (i >> 8)), parts = [];
    meet('AB'); await linked('A', 'B'); const m = await A.sendFile(g, { bytes, mime: 'image/jpeg', w: 4, h: 3 }); await got(B, m.id);
    B.addEventListener('change', ({ detail }) => { if (detail.type === 'part') parts.push(detail.done); });
    assert.deepEqual(await B.fetchFile(B.message(m.id)), bytes); assert.deepEqual(parts.map(x => Math.round(x * 100)), [33, 67, 100]); await until(() => carried(B) === 1, 'B carries');
    meet('BC'); await linked('B', 'C'); const there = await got(C, m.id); assert.deepEqual(await C.fetchFile(there), bytes); assert.ok(!C.near.has(id('A')));
    await A.remove(m.id, { everyone: true }); meet('AB'); await got(B, m.id, x => x.deleted); await until(() => !B.blobs.length, 'B no longer has it'); await end();
  });

  test('Taken back after someone carries it: that travels too', async () => {
    const { A, B, C, id, meet, linked, end } = await camp('ABC', ['AB', 'BC', 'AC']);
    meet('AB'); await linked('A', 'B'); const m = await A.send(id('C'), { text: 'ups' }); await until(() => carried(B) === 1, 'B carries'); await A.remove(m.id, { everyone: true, trace: false }); await until(() => carried(B) === 2, 'the taking back');
    meet('BC'); await linked('B', 'C'); await pause(1200); await until(async () => !(await texts(C, id('A'))).length || !(await texts(C, id('A'))).includes('ups'), 'nothing of it'); await pause(600); assert.ok(!(await texts(C, id('A'))).includes('ups')); await end();
  });

  test('Switched off: nothing of others is kept or passed on, own things are not handed out, what is for me still arrives', async () => {
    const { A, B, C, id, meet, linked, end } = await camp('ABC', ['AB', 'BC', 'AC']);
    await B.setSettings({ carry: false }); meet('AB'); await linked('A', 'B'); const m = await A.send(id('C'), { text: 'geht nicht' }); await pause(3600); assert.equal(carried(B), 0); meet('BC'); await linked('B', 'C'); await pause(2000); assert.ok(!C.message(m.id));
    await B.setSettings({ carry: true }); await C.setSettings({ carry: false }); await C.send(id('A'), { text: 'auch nicht' }); meet('AB'); await linked('A', 'B'); const n = await A.send(id('C'), { text: 'geht' }); await until(() => carried(B) >= 1, 'B carries again');
    meet('BC'); await got(C, n.id); await pause(800); assert.equal((await B.store.getAll('carry')).filter(r => r.e && r.from === id('C')).length, 0);
    await B.setSettings({ carry: false }); assert.equal(carried(B), 0); await end();
  });

  test('Group members who are not contacts still find each other in the search and at the campfire, and learn nothing if one has blocked the other', async () => {
    const { B, C, id, meet, linked, end } = await camp('ABC', ['AB', 'AC'], { group: 'ABC' });
    meet('BC'); await linked('B', 'C'); for (const m of [B, C]) m.searchNearby(true); await until(() => B.nearby().length === 1 && C.nearby()[0]?.code === B.nearby()[0].code, 'search'); for (const m of [B, C]) m.searchNearby(false); await linked('B', 'C');
    for (const m of [B, C]) await m.lightFire(); await until(() => B.fire().people.some(p => !p.contact) && C.fire().people.some(p => !p.contact), 'sparks', 12_000); for (const m of [B, C]) await m.leaveFire(); await linked('B', 'C');
    await C.block(id('B')); await until(() => !B.near.has(id('C')), 'disconnected'); await pause(1500); assert.ok(!B.near.has(id('C'))); await end();
  });

  test('In the background, what has been lying here for a while makes nobody dial', async () => {
    const { A, B, id, meet, linked, air, end } = await camp('ABC', ['AB', 'BC', 'AC'], { near: ['A', 'B'] });
    meet('AB'); await linked('A', 'B'); await A.send(id('C'), { text: 'x' }); await until(() => carried(B) === 1, 'B carries'); assert.equal(B.near.wants(), true, 'just in'); meet(); A.stop(); await pause(200);
    for (const row of await B.store.getAll('carry')) if (row.e) await B.store.put('carry', { ...row, at: row.at - 200 }); await B.carry.load(); B.calm = true; assert.equal(B.near.wants(), false); assert.ok(!(await B.watch())?.near);
    const radio = [...air.radios].find(r => r.id === B.near.id), stranger = air.radio(), before = radio.dials; air.near = () => true; await stranger.start('ffffffffffff'); await pause(600); assert.equal(radio.dials, before); await end();
  });

  test('Acquaintances from the campfire, receipts and contact changes do not travel; removed people are not carried for', async () => {
    const { A, B, id, meet, linked, end } = await camp('ABC', ['AB', 'BC', 'AC']);
    meet('AB'); await linked('A', 'B'); await A.setName('Anna'); await pause(3600); assert.equal(carried(B), 0); await A.send(id('C'), { text: 'x' }); await until(() => carried(B) === 1, 'B carries');
    await B.removeContact(id('A')); await until(() => !carried(B), 'gone with the contact'); await end();
  });
});

// --- The rules by themselves ---
const K = randomBytes(32), me = nostr.getPublicKey(nostr.generateKey()), T0 = 1_800_000_000;
const letter = (now = T0, k = randomBytes(32), text = 'x') => channel.sealCarried(nostr.signEvent({ kind: 14, content: text }, nostr.generateKey()), k, label(k, me, now));
/** One carrier on its own. got: what it sends, mine: addresses that are its own */
async function carrier({ on = true, trust = () => true, mine = () => undefined, store = new MemoryStore() } = {}) {
  const c = { now: T0, out: [], taken: [], links: [], on };
  c.carry = new Carry({ store, now: () => c.now, later: (fn, ms) => setTimeout(fn, ms).unref(), on: () => c.on, trusts: trust, links: () => c.links, send: async (link, head, body) => { c.out.push({ link, ...head, body }); return true; }, mine, take: async e => c.taken.push(e), leaving: async () => {}, given: async () => {}, news() {} });
  await c.carry.load(); c.store = store;
  const ids = list => Uint8Array.from(list.flatMap(e => [...hexToBytes(e.id.slice(0, 16))]));
  /** peer offers and hands over, as asked */
  c.give = async (peer, list, { h = 3, link = `v${peer}`, unasked } = {}) => { if (!unasked) await c.carry.heard(link, peer, { t: 'post' }, ids(list)); for (const e of list) await c.carry.heard(link, peer, { t: 'trag', h, e }, new Uint8Array()); };
  c.ids = ids; return c;
}

test('Only exactly that form counts, and no longer than it says', () => {
  const e = letter(), { to, until: end } = label(K, me, T0); assert.ok(inspect(e, T0)); assert.ok(end - T0 > 2 * 86400 - 1 && end - T0 <= 4 * 86400); assert.equal(inspect(e, e.tags[1][1]), null); assert.ok(listen(K, me, T0).includes(to)); assert.ok(listen(K, me, end - 1).includes(to)); assert.ok(!listen(K, me, end + SPAN).includes(to));
  assert.notEqual(label(K, me, T0).to, label(K, 'a'.repeat(64), T0).to); assert.notEqual(label(K, me, T0).to, label(K, me, T0 + SPAN).to); assert.ok(!/accanto/.test(JSON.stringify(e)));
  const sk = nostr.generateKey(), made = (tags, more = {}) => ({ ...nostr.signEvent({ kind: 1059, tags, content: e.content, created_at: T0 }, sk), ...more }), p = ['p', to], x = ['expiration', String(end)];
  assert.ok(inspect(made([p, x]), T0)); for (const bad of [null, 'x', {}, made([p]), made([x, p]), made([p, x, ['e', to]]), made([p, ['expiration', String(end + 2 * SPAN)]]), made([p, ['expiration', String(end - 1)]]), made([p, x], { more: 1 }), made([p, x], { kind: 1 }), made([p, x], { content: 'a b' }), made([p, x], { content: 'A'.repeat(20_000) }), made([p, x], { created_at: T0 + 86400 }), made([p, x], { sig: '' })]) assert.equal(inspect(bad, T0), null);
});

test('A malicious carrier: changed, repeated, unasked, forged hops, and the real one still gets through', async () => {
  const c = await carrier(), e = letter(), forged = { ...e, content: letter().content }, longer = { ...e, tags: [e.tags[0], ['expiration', String(Number(e.tags[1][1]) + SPAN)]] };
  await c.give('böse', [forged]); await c.give('böse', [longer], { link: 'v2' }); assert.equal(c.carry.weight.n, 0); await c.give('gut', [e], { h: 999 }); assert.equal(c.carry.weight.n, 1);
  const [row] = (await c.store.getAll('carry')).filter(r => r.e); assert.equal(row.hops, HOPS - 1, 'not more than the longest way'); assert.equal(row.from, 'gut');
  await c.give('gut', [e]); await c.give('böse', [e], { unasked: true }); assert.equal(c.carry.weight.n, 1, 'repeating does nothing'); await c.give('böse', Array.from({ length: STRIKES }, () => letter()), { unasked: true });
  await c.give('böse', [letter()]); assert.equal(c.carry.weight.n, 1, 'nothing more from there today'); c.now += 86400; await c.give('böse', [letter(c.now)]); assert.equal(c.carry.weight.n, 2, 'tomorrow again');
  const last = letter(c.now); await c.give('gut', [last], { h: 0 }); c.out.length = 0; await c.carry.offer('v9', 'Neu'); assert.equal(c.out[0].body.length, 2 * 8, 'at the end of its way it is not offered any more');
  c.now += 5 * 86400; await c.carry.tidy(); assert.equal((await c.store.getAll('carry')).length, 0);
});

test('Flooding: one person fills only their own share, also across a restart, and what is for me still arrives', async () => {
  const k = randomBytes(32), c = await carrier({ mine: to => to === label(k, me, T0).to ? 'pair' : undefined }), friend = [letter(), letter()];
  await c.give('gut', friend); await c.give('flut', Array.from({ length: SHARE + 20 }, () => letter())); assert.equal(c.carry.weight.n, SHARE + 2);
  const mail = letter(T0, k); await c.give('flut', [mail]); assert.deepEqual(c.taken, [mail], 'full, but for me'); assert.equal(c.carry.weight.n, SHARE + 2);
  const d = await carrier({ store: c.store }); await d.give('flut', Array.from({ length: INTAKE }, () => letter())); assert.equal(d.out.find(x => x.t === 'her').body.length / 8, INTAKE - SHARE - 21, 'the day’s limit counts on'); assert.equal(d.carry.weight.n, SHARE + 2);
});

test('Everything full: the one with the most gives way, nobody else’s things are pushed out', async () => {
  const c = await carrier(), many = Math.floor(TOTAL / SHARE);
  for (let p = 0; p < many; p++) await c.give(`p${p}`, Array.from({ length: p ? SHARE - 1 : SHARE }, () => letter())); await c.give('klein', Array.from({ length: many - 1 }, () => letter())); assert.equal(c.carry.weight.n, TOTAL);
  const mine = letter(); await c.give('klein', [mine]); const rows = (await c.store.getAll('carry')).filter(r => r.e), of = p => rows.filter(r => r.from === p).length;
  assert.equal(rows.length, TOTAL); assert.ok(rows.some(r => r.id === mine.id)); assert.equal(of('klein'), many); assert.equal(of('p0'), SHARE - 1); assert.equal(of('p1'), SHARE - 1);
});

test('Everyone asks for everything they do not know, whether it is for them or not and whether they carry or not', async () => {
  const k = randomBytes(32), list = [letter(T0, k), letter(), letter()], asked = [];
  for (const on of [true, false]) for (const mine of [() => undefined, to => to === label(k, me, T0).to ? 'pair' : undefined]) { const c = await carrier({ on, mine }); await c.carry.heard('v', 'B', { t: 'post' }, c.ids(list)); asked.push(bytesToHex(c.out[0].body)); }
  assert.equal(new Set(asked).size, 1);
});

test('Nobody gets anything without trust, nobody is asked twice, and nothing goes back to where it came from', async () => {
  const c = await carrier({ trust: p => p !== 'fremd' }), e = letter(); await c.give('fremd', [e]); assert.equal(c.out.length + c.carry.weight.n, 0); await c.give('A', [e]); c.out.length = 0;
  await c.carry.offer('v1', 'A'); await c.carry.offer('v2', 'fremd'); assert.equal(c.out.length, 0); await c.carry.offer('v3', 'C'); await c.carry.offer('v3', 'C'); assert.equal(c.out.length, 1);
  for (let i = 0; i < 5; i++) await c.carry.heard('v3', 'C', { t: 'her' }, c.ids([e])); assert.equal(c.out.filter(x => x.t === 'trag').length, 2, 'handed out twice at most'); assert.equal(c.out.at(-1).h, 2);
  await c.carry.heard('v4', 'D', { t: 'her' }, c.ids([e])); assert.equal(c.out.filter(x => x.t === 'trag').length, 2, 'only what was offered');
});
