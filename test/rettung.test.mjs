// The secret key back with the help of friends (src/core/rescue.js), end to end on a real local relay
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { bytesToHex, hexToBytes, randomBytes } from '../src/core/bytes.js';
import * as backup from '../src/core/backup.js';
import * as channel from '../src/core/channel.js';
import { Messenger } from '../src/core/messenger.js';
import * as nostr from '../src/core/nostr.js';
import { cleanPlan, cleanShare, readCode, RESCUE, suggest, WAIT, wordOf } from '../src/core/rescue.js';
import { SealedStore } from '../src/core/sealed.js';
import { join } from '../src/core/shamir.js';
import { connect, inject, pause, secretOf, until, user } from './helpers.mjs';
import { MemoryStore } from './memory-store.mjs';

const NAMES = ['Ben', 'Cleo', 'Dora', 'Emil', 'Finn'], id = m => m.me.pubkey, mate = (m, p) => m.contact(p)?.mate, parts = (f, m) => f.contact(id(m))?.parts ?? [];
const quiet = (...all) => until(() => all.every(m => !m.outbox.size), 'everything sent');
// Never compare keys with assert.equal: if it fails, it prints them.
const sameKey = (a, b) => assert.ok(a.me.nsec === b.me.nsec, 'the same key');
const have = m => m.rescue.state()?.have;
/** Anna with friends who all know her but not necessarily each other */
async function circle(server, n = 5, options = {}) {
  const [anna, ...friends] = await Promise.all(['Anna', ...NAMES.slice(0, n)].map(name => user(server, name, { devices: false, ...options })));
  for (const f of friends) await connect(anna, f);
  return [anna, friends];
}
async function setUp(anna, friends, k) {
  await anna.rescue.choose(friends.map(id), k);
  for (const f of friends) { await until(() => f.rescue.asked(id(anna)), 'asked'); await f.rescue.answer(id(anna), true); }
  await until(() => have(anna) === friends.length && friends.every(f => parts(f, anna).length === 1), 'everyone has a share');
}
async function fresh(server, store = new MemoryStore()) { const m = await new Messenger({ store, defaults: { relays: [server.relay], blossom: [server.http] } }).start(); after(() => m.stop()); return [m, await m.seek(), store]; }
/** Up to the word on both sides */
async function call(friend, owner, seeker) { const h = await friend.rescue.help(id(owner), seeker.code); await until(() => friend.rescue.helping(h).state === 'ready' && seeker.view().people.some(p => p.word === friend.rescue.helping(h).word), 'the same word'); return h; }

describe('The secret key back with the help of friends', () => {
  let server; before(async () => { server = await startServer({ port: 0 }); }); after(() => server.close());

  test('Ask, share, lose the phone, and back in with three of five', async () => {
    const [anna, friends] = await circle(server); let asked = 0; friends[0].addEventListener('change', e => { if (e.detail.type === 'rescue' && e.detail.what === 'ask') asked++; });
    assert.equal(suggest(5), 3); await anna.rescue.choose(friends.map(id), 3);
    await until(() => friends.every(f => f.rescue.asked(id(anna))), 'asked'); assert.equal(asked, 1); assert.ok(friends.every(f => !parts(f, anna).length), 'nobody gets anything before they agree');
    for (const f of friends) await f.rescue.answer(id(anna), true);
    await until(() => have(anna) === 5, 'confirmed'); const state = anna.rescue.state(); assert.deepEqual([state.k, state.all, state.ready, state.missing], [3, 5, true, false]); assert.ok(anna.rescue.plan.ok);
    const shares = friends.map(f => parts(f, anna)[0]); assert.equal(new Set(shares.map(s => s.i)).size, 5); assert.equal(new Set(shares.map(s => s.y)).size, 5);
    const sk = nostr.decodeSecret(anna.me.nsec), hit = ids => join(ids.map(n => ({ x: shares[n].i, y: hexToBytes(shares[n].y) }))).every((b, i) => b === sk[i]);
    assert.ok(hit([0, 2, 4])); assert.ok(!hit([0, 2]));
    for (const f of friends) for (const g of friends) if (f !== g) assert.ok(!JSON.stringify([...f.rows.contacts.values()]).includes(id(g)), 'nobody learns who else helps');

    anna.stop(); const [phone, seeker, store] = await fresh(server);
    assert.equal(seeker.view().k, 0); await assert.rejects(phone.recovered(), /key/);
    for (const f of friends.slice(1, 4)) { const h = await call(f, anna, seeker); await f.rescue.give(h, true); await until(() => f.rescue.helping(h).state === 'given', 'passed on'); }
    await until(() => seeker.view().found, 'found'); const view = seeker.view(); assert.deepEqual([view.n, view.k], [3, 3]); assert.deepEqual(view.people.map(p => p.name).sort(), ['Cleo', 'Dora', 'Emil']);
    assert.ok(!JSON.stringify([...store.tables.kv.values()]).includes(bytesToHex(sk)), 'the key is not stored before logging in');
    await phone.recovered(); sameKey(phone, anna); assert.equal(store.tables.kv.has('rettung'), false);
    await until(() => friends.slice(1, 4).every(f => phone.isContact(id(f))), 'connected with the helpers again even without a vault');
    await phone.send(id(friends[1]), { text: 'Da bin ich wieder' }); await until(async () => (await friends[1].messages(id(anna))).some(m => m.text === 'Da bin ich wieder'), 'writing works');
    assert.equal(phone.rescue.tries().length, 0, 'the way in is not an alarm');
    // The new device starts over with friends who already agreed: no second question, a new share
    await phone.rescue.choose([1, 2, 3].map(n => id(friends[n])), 2); await until(() => have(phone) === 3, 'agreed at once'); assert.equal(friends[1].rescue.asked(id(anna)), false);
  });

  test('With several own devices, everything else comes back too, and the remaining shares still fit', async () => {
    const [anna, friends] = await circle(server, 3, { devices: true }); await setUp(anna, friends, 2); await anna.send(id(friends[0]), { text: 'Vorher' }); await quiet(anna);
    await until(() => [...server.events.values()].filter(e => e.kind === 30078 || e.kind >= 30000).length > 5, 'vault'); await pause(300); anna.stop();
    const [phone, seeker] = await fresh(server); for (const f of friends.slice(0, 2)) await f.rescue.give(await call(f, anna, seeker), true);
    await until(() => seeker.view().found, 'found'); await phone.recovered(); sameKey(phone, anna);
    await until(() => friends.every(f => phone.isContact(id(f))) && phone.rescue.plan, 'contacts and plan from the vault'); assert.equal(phone.me.name, 'Anna'); assert.equal(have(phone), 3);
  });

  test('Rather not, later no longer, and someone else instead', async () => {
    const [anna, friends] = await circle(server, 4), [ben, cleo, dora, emil] = friends, other = id(anna);
    await assert.rejects(anna.rescue.choose([id(ben), id(cleo)], 2)); await assert.rejects(anna.rescue.choose([id(ben), id(cleo), id(dora)], 3)); await assert.rejects(anna.rescue.choose([id(ben), id(cleo), 'ab'.repeat(32)], 2));
    await anna.rescue.choose([ben, cleo, dora].map(id), 2); for (const f of [ben, cleo, dora]) { await until(() => f.rescue.asked(other), 'asked'); await f.rescue.answer(other, f !== dora); }
    await until(() => mate(anna, id(dora)) === 'no' && have(anna) === 2, 'answers'); assert.ok(anna.rescue.state().missing); assert.ok(anna.rescue.state().ready); assert.equal(dora.rescue.keeps(other), false);
    const before = anna.rescue.plan.set; await anna.rescue.choose([ben, cleo, emil].map(id), 2); assert.notEqual(anna.rescue.plan.set, before);
    await until(() => emil.rescue.asked(other), 'Emil asked'); assert.equal(ben.rescue.asked(other), false); await emil.rescue.answer(other, true); await until(() => have(anna) === 3, 'all three'); assert.equal(anna.rescue.state().missing, false);
    await until(() => [ben, cleo].every(f => parts(f, anna).length === 1 && parts(f, anna)[0].set === anna.rescue.plan.set), 'earlier shares deleted once the new ones are enough');
    await ben.rescue.answer(other, false); assert.equal(parts(ben, anna).length, 0); await until(() => anna.rescue.state().people.find(p => p.id === id(ben)).state === 'no', 'Ben no longer'); assert.ok(anna.rescue.state().ready, 'two are left, two are enough');
    await anna.rescue.end(); assert.equal(anna.rescue.state(), null); await until(() => [cleo, emil].every(f => !f.contact(other).aid && !parts(f, anna).length), 'all shares deleted');
  });

  test('A new choice: shares of the two rounds do not fit, those who are out lose theirs', async () => {
    const [anna, friends] = await circle(server, 4), [ben, cleo, dora, emil] = friends; await setUp(anna, [ben, cleo, dora], 2);
    const old = friends.slice(0, 3).map(f => parts(f, anna)[0]), sk = nostr.decodeSecret(anna.me.nsec), hit = (...list) => join(list.map(s => ({ x: s.i, y: hexToBytes(s.y) }))).every((b, i) => b === sk[i]);
    await anna.rescue.choose([cleo, dora, emil].map(id), 2); await until(() => !parts(ben, anna).length && !ben.contact(id(anna)).aid, 'Ben’s share deleted');
    await until(() => emil.rescue.asked(id(anna)), 'asked'); await emil.rescue.answer(id(anna), true); await until(() => have(anna) === 3 && parts(dora, anna).length === 1, 'new round');
    assert.ok(hit(parts(cleo, anna)[0], parts(emil, anna)[0])); assert.ok(!hit(old[0], parts(emil, anna)[0]), 'an old one and a new one'); assert.ok(hit(old[0], old[2]), 'kept old ones still fit each other: this is what Shamir cannot prevent');
  });

  test('Over the phone: only after the wait, and the real person can stop it with the old device', async () => {
    const [anna, friends] = await circle(server, 3); await setUp(anna, friends, 2); const [ben, cleo] = friends, heard = []; anna.addEventListener('change', e => { if (e.detail.type === 'rescue' && e.detail.what === 'try') heard.push(e.detail); });
    const [, thief] = await fresh(server), h = await call(ben, anna, thief); await until(() => anna.rescue.tries().length === 1, 'Anna hears about it at once'); assert.equal(heard.filter(x => x.isNew).length, 1);
    await ben.rescue.give(h, false); await until(() => thief.view().people[0]?.state === 'soon' && anna.rescue.tries()[0].due, 'promised'); assert.ok(ben.rescue.helping(h).due >= nostr.now() + WAIT - 5); assert.equal(WAIT, 86400); assert.ok(ben.rescue.minutes() <= 1440);
    assert.equal(thief.view().n, 0); const before = anna.rescue.plan.set, result = await anna.rescue.stop(); assert.deepEqual(result, { given: [], enough: false }); assert.equal(anna.rescue.tries().length, 0);
    await until(() => thief.view().people[0].state === 'stopped' && ben.rescue.helping(h).state === 'stopped', 'stopped'); assert.equal(ben.rescue.promised(id(anna)), undefined);
    assert.notEqual(anna.rescue.plan.set, before); await until(() => have(anna) === 3 && friends.every(f => parts(f, anna).length === 1 && parts(f, anna)[0].set === anna.rescue.plan.set), 'new shares for everyone');
    const again = await call(cleo, anna, thief); assert.ok(cleo.rescue.halted(id(anna))); await assert.rejects(cleo.rescue.give(again, false)); await cleo.rescue.give(again, true); // together still works: a thief with the old device must not lock the person out
    await until(() => anna.rescue.tries().some(x => x.given), 'passed on'); await anna.rescue.itsMe(); assert.equal(anna.rescue.tries().length, 0);
  });

  test('The promised share goes out by itself, even after a restart in between', async () => {
    const [anna, friends] = await circle(server, 3); await setUp(anna, friends, 2); const [ben, cleo] = friends; anna.stop();
    const [phone, seeker, store] = await fresh(server); for (const f of [ben, cleo]) { f.rescue.wait = f === ben ? 2 : 1; f.rescue.listen = 50; await f.rescue.give(await call(f, anna, seeker), false); }
    await until(() => seeker.view().people.filter(p => p.state !== 'here').length === 2, 'announced'); const { code } = seeker; seeker.close(); phone.stop(); ben.stop();
    const ben2 = await user(server, 'Ben', { store: ben.mem }); ben2.rescue.listen = 50; assert.ok(ben2.rescue.promised(id(anna))); assert.ok(!JSON.stringify(ben.mem.tables.kv.get('hilfe')).includes(parts(ben2, anna)[0].y), 'the share itself is not stored twice');
    const [phone2, seeker2] = await fresh(server, store); assert.ok(seeker2.code === code, 'the same code after a restart');
    await until(() => seeker2.view().found, 'both arrived', 9000); await phone2.recovered(); sameKey(phone2, anna); assert.equal(ben2.mem.tables.kv.get('hilfe').v.length, 0);
  });

  test('Whoever has their key again needs no more help: open promises end', async () => {
    const [anna, friends] = await circle(server, 3); await setUp(anna, friends, 2); const [ben, cleo, dora] = friends; anna.stop(); const [phone, seeker] = await fresh(server);
    dora.rescue.wait = 2; dora.rescue.listen = 600; const late = await call(dora, anna, seeker); await dora.rescue.give(late, false); for (const f of [ben, cleo]) await f.rescue.give(await call(f, anna, seeker), true);
    await until(() => seeker.view().found, 'found'); await phone.recovered(); await until(() => dora.rescue.helping(late).state === 'done', 'nothing goes out any more', 6000);
  });

  test('Requests from strangers and forged ones change nothing', async () => {
    const [anna, friends] = await circle(server, 3), [ben, cleo] = friends, eve = await user(server, 'Eva', { devices: false }); await connect(ben, eve); await connect(anna, eve); await setUp(anna, friends, 2);
    const say = (from, to, x, more = {}) => inject(server, from, secretOf(from, id(to)), { kind: RESCUE, tags: [['p', id(to)]], content: JSON.stringify(x), created_at: nostr.now(), ...more }), set = anna.rescue.plan.set, share = parts(ben, anna)[0].y;
    // Eva is a contact of both, but not the one whose key it is: she can neither change nor fetch Anna’s share
    for (const x of [{ t: 'drop' }, { t: 'keep', set }, { t: 'stop' }, { t: 'part', set: 'ab'.repeat(8), k: 2, i: 1, y: 'cd'.repeat(32) }, { t: 'have', set, h: '0'.repeat(16) }, { t: 'yes' }, { t: 'try', id: 'ab'.repeat(8), at: nostr.now() }, { t: 'part' }, [], null, 'x', { t: '__proto__' }]) { await say(eve, ben, x); await say(eve, anna, x); }
    await inject(server, eve, secretOf(eve, id(ben)), nostr.signEvent({ kind: RESCUE, tags: [['p', id(ben)]], content: JSON.stringify({ t: 'drop' }), created_at: nostr.now() }, nostr.decodeSecret(anna.me.nsec))); // signed by Anna, but in Eva’s channel
    await eve.send(id(ben), { text: 'Ende' }); await eve.send(id(anna), { text: 'Ende' }); await until(async () => (await ben.messages(id(eve))).length && (await anna.messages(id(eve))).length, 'all arrived');
    assert.ok(parts(ben, anna)[0].y === share); assert.ok(!ben.contact(id(eve)).parts?.length); assert.equal(anna.rescue.tries().length, 0); assert.ok(!anna.contact(id(eve)).mate); assert.equal(have(anna), 3); assert.equal(anna.rescue.plan.set, set);
    await assert.rejects(ben.rescue.help(id(eve), 'x'), /share/); await assert.rejects(ben.rescue.help(id(anna), 'https://example.org/#/rescue/abc'), /new device/); await assert.rejects(ben.rescue.help(id(anna), ''), /new device/);
    // A friend’s app that lies about having its share is not believed
    await say(cleo, anna, { t: 'have', set, h: 'f'.repeat(16), n: nostr.now() + 50 }); await cleo.send(id(anna), { text: 'Hm' }); await until(async () => (await anna.messages(id(cleo))).length, 'arrived'); assert.equal(anna.contact(id(cleo)).has.set, set);
    // Messages that were sent before do not take effect again
    const old = nostr.now() - 1000; await say(anna, ben, { t: 'drop', n: old }, { created_at: old }); await anna.send(id(ben), { text: 'Na' }); await until(async () => (await ben.messages(id(anna))).length, 'arrived'); assert.ok(ben.rescue.keeps(id(anna)));
  });

  test('At the new device: shares without a word, for someone else’s key and altered ones', async () => {
    const [anna, friends] = await circle(server, 4); await setUp(anna, friends, 3); const [phone, seeker] = await fresh(server), invite = readCode(seeker.code), { Relay } = await import('../src/core/relay.js'), relay = new Relay(server.relay); after(() => relay.close());
    const wrap = async (x, sk, K) => relay.publish(channel.seal(nostr.signEvent({ kind: RESCUE, tags: [['p', invite.pubkey]], content: JSON.stringify(x) }, sk), K)), part = (f, y = parts(f, anna)[0].y) => ({ t: 'part', pub: id(anna), name: 'X', code: '', parts: [{ ...parts(f, anna)[0], y }] });
    const forged = async (r, c, x) => { // somebody writes their own app
      const sk = nostr.generateKey(), K = channel.joinKey(sk, invite); await relay.publish(channel.sealHello(nostr.signEvent({ kind: RESCUE, tags: [['p', invite.pubkey]], content: JSON.stringify({ t: 'hello', c }) }, sk), sk, invite, 1)); await wrap(x, sk, K); if (r) await wrap({ t: 'open', r }, sk, K);
    };
    const { sha256 } = await import('../vendor/noble/hashes/sha2.js'), r = randomBytes(32), fits = bytesToHex(sha256(r));
    await forged('', fits, part(friends[3])); await forged(bytesToHex(r), 'ab'.repeat(32), part(friends[3])); await pause(200); assert.deepEqual([seeker.view().people.length, seeker.view().n], [0, 0], 'neither without a word nor with one that was not committed to');
    await forged(bytesToHex(r), fits, part(friends[3], 'ab'.repeat(32))); await until(() => seeker.view().n === 1, 'an altered share counts at first');
    for (const f of friends.slice(0, 2)) await f.rescue.give(await call(f, anna, seeker), true);
    await until(() => seeker.view().odd, 'three are there, one does not fit'); assert.equal(seeker.view().found, false); assert.equal(seeker.found, null);
    await friends[2].rescue.give(await call(friends[2], anna, seeker), true); await until(() => seeker.view().found, 'with one more it works out'); await phone.recovered(); sameKey(phone, anna);
  });

  test('Several profiles: each has its own friends and shares', async () => {
    const [anna, friends] = await circle(server, 3), work = await user(server, 'Anna im Büro', { devices: false }), [ben, cleo, dora] = friends; for (const f of friends) await connect(work, f); await setUp(anna, friends, 2); await setUp(work, friends, 2);
    assert.deepEqual(ben.rescue.owners().sort(), [id(anna), id(work)].sort()); assert.ok(parts(ben, anna)[0].y !== parts(ben, work)[0].y); anna.stop(); work.stop();
    const [phone, seeker] = await fresh(server); await ben.rescue.give(await call(ben, anna, seeker), true); await cleo.rescue.give(await call(cleo, work, seeker), true); await until(() => seeker.view().people.filter(p => p.state === 'given').length === 2, 'two shares'); await pause(100);
    assert.equal(seeker.view().found, false, 'shares for two different keys do not add up'); assert.equal(seeker.view().n, 1);
    await dora.rescue.give(await call(dora, work, seeker), true); await until(() => seeker.view().found, 'found'); assert.deepEqual(seeker.found.friends.map(f => f.name).sort(), ['Cleo', 'Dora']);
    phone.elsewhere = { has: pub => pub === id(work) }; await assert.rejects(phone.recovered(), /already have a profile/); phone.elsewhere = { has: () => false }; await phone.recovered(); sameKey(phone, work);
  });

  test('Two own devices of a friend: both have the share, either can help, stopping applies to both', async () => {
    const [anna, friends] = await circle(server, 3, { devices: true }), [ben] = friends; await setUp(anna, friends, 2); const tablet = await user(server, 'Ben', { nsec: ben.me.nsec });
    await until(() => tablet.rescue.keeps(id(anna)), 'share on the tablet'); assert.ok(parts(tablet, anna)[0].y === parts(ben, anna)[0].y);
    const second = await user(server, 'Anna', { nsec: anna.me.nsec }); await until(() => second.rescue.state()?.have === 3, 'the second device of Anna knows the same');
    const [, seeker] = await fresh(server); await call(tablet, anna, seeker); await until(() => anna.rescue.tries().length && second.rescue.tries().length, 'both of Anna’s devices hear about it');
    await second.rescue.stop(); await until(() => !anna.rescue.tries().length, 'answered on one, gone on the other'); await until(() => tablet.rescue.halted(id(anna)) && ben.rescue.halted(id(anna)), 'both know');
    await ben.rescue.answer(id(anna), false); await until(() => !tablet.rescue.keeps(id(anna)), 'no longer on either'); await tablet.rescue.tend(); assert.ok(!parts(tablet, anna).length);
  });

  test('Removing a friend: a new round without them. Removing the person: their share is gone', async () => {
    const [anna, friends] = await circle(server, 4), [ben, cleo] = friends; await setUp(anna, friends, 3); const { set } = anna.rescue.plan;
    await anna.removeContact(id(ben)); const { plan } = anna.rescue; assert.notEqual(plan.set, set); assert.equal(plan.people.length, 3); assert.equal(plan.k, 2); assert.ok(!anna.rows.contacts.get(id(ben)).mate); await until(() => have(anna) === 3, 'new shares'); await until(() => !parts(ben, anna).length, 'Ben’s app was still told');
    await cleo.block(id(anna)); assert.ok(!parts(cleo, anna).length); assert.ok(!cleo.contact(id(anna)).aid);
  });

  test('Once a month a friend’s app says that the share is there; after a long silence there is a hint', async () => {
    const [anna, friends] = await circle(server, 3), [ben] = friends; await setUp(anna, friends, 2); const at = anna.contact(id(ben)).has.at, beat = ben.contact(id(anna)).beat;
    await ben.rescue.tend(); assert.equal(ben.contact(id(anna)).beat, beat, 'not again so soon');
    await anna.store.put('contacts', anna.contact(id(ben))); anna.contact(id(ben)).has = { set: anna.rescue.plan.set, at: at - 80 * 86400 }; assert.equal(anna.rescue.state().people[0].state, 'quiet'); assert.ok(anna.rescue.state().missing); assert.ok(anna.rescue.state().ready);
    ben.contact(id(anna)).beat = beat - 31 * 86400; await ben.rescue.tend(); await until(() => anna.rescue.state().people[0].state === 'has', 'here again');
  });

  test('Pages can ask about it at any time: before signing in, while that is still going on, and after leaving', async () => {
    const m = await new Messenger({ store: new MemoryStore(), defaults: { relays: [server.relay], blossom: [server.http] } }).start(); after(() => m.stop()); let asked = 0;
    const look = () => { asked++; assert.equal(m.rescue.state(), null); assert.deepEqual([m.rescue.tries(), m.rescue.owners(), m.rescue.candidates()], [[], [], []]); };
    look(); m.addEventListener('change', look); await m.createAccount('Anna'); await m.logout(); look(); assert.ok(asked > 3);
  });

  test('Backup and keychain: everything comes along, and nothing is readable on the phone', async () => {
    const [anna, friends] = await circle(server, 3); await setUp(anna, friends, 2); const [ben] = friends, file = await ben.backup('ein langes Kennwort'), copy = new MemoryStore(), { plan } = anna.rescue;
    await backup.unpack(copy, file, 'ein langes Kennwort'); assert.deepEqual(copy.tables.contacts.get(id(anna)).parts, parts(ben, anna)); assert.equal(copy.tables.contacts.get(id(anna)).aid, 'yes');
    const mine = new MemoryStore(); await backup.unpack(mine, await anna.backup('ein langes Kennwort'), 'ein langes Kennwort'); assert.deepEqual(mine.tables.self.get('ich').rescue, plan); assert.equal(mine.tables.contacts.get(id(ben)).mate, 'yes');
    assert.equal(mine.tables.kv.has('hilfe'), false); assert.equal(mine.tables.kv.has('rettung'), false);
    const inner = new MemoryStore(), sealed = new SealedStore(inner, {}); sealed.use({ sk: nostr.decodeSecret(ben.me.nsec), since: 1 }); await sealed.put('contacts', ben.contact(id(anna))); await sealed.put('self', { ...anna.rows.self.get('ich') });
    const raw = JSON.stringify([...inner.tables.contacts.values(), ...inner.tables.self.values()]); assert.ok(!raw.includes(parts(ben, anna)[0].y) && !raw.includes(plan.mix.slice(0, 40))); assert.ok((await sealed.get('contacts', id(anna))).parts[0].y === parts(ben, anna)[0].y);
  });
});

test('What comes from others is checked', () => {
  const share = { set: 'ab'.repeat(8), k: 3, i: 2, y: 'cd'.repeat(32) }; assert.deepEqual(cleanShare({ ...share, more: 1 }), share);
  for (const bad of [null, {}, { ...share, k: 1 }, { ...share, k: 7 }, { ...share, i: 0 }, { ...share, i: 8 }, { ...share, y: 'x' }, { ...share, set: 'AB'.repeat(8) }, { ...share, k: '3' }]) assert.equal(cleanShare(bad), null);
  const plan = { set: 'ab'.repeat(8), k: 2, people: ['a', 'b', 'c'].map(x => x.repeat(64)), mix: 'ef'.repeat(32), at: 5, ok: false }; assert.deepEqual(cleanPlan({ ...plan, x: 1 }), plan);
  for (const bad of [undefined, { ...plan, k: 3 }, { ...plan, people: plan.people.slice(1) }, { ...plan, people: [plan.people[0], ...plan.people.slice(0, 2)] }, { ...plan, mix: 'ef' }, { ...plan, at: -1 }]) assert.equal(cleanPlan(bad), null);
});

test('The word: the same on both sides, different for everyone, easy to read out', () => {
  const words = Array.from({ length: 3000 }, () => wordOf(randomBytes(32), randomBytes(32), 'a'.repeat(64), 'b'.repeat(64))); for (const w of words) assert.match(w, /^[BDKLMNRST][aeiou]([bdklmnrst][aeiou]){2}$/);
  assert.ok(new Set(words).size > 2800); const r = randomBytes(32), q = randomBytes(32); assert.equal(wordOf(r, q, 'a', 'b'), wordOf(r, q, 'a', 'b')); assert.notEqual(wordOf(r, q, 'a', 'b'), wordOf(r, q, 'a', 'c'));
});
