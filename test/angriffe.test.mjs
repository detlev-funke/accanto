// Findings of the independent review: malicious peers, moves, differing clocks, aborts
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { bytesToHex, hexToBytes, randomBytes } from '../src/core/bytes.js';
import * as channel from '../src/core/channel.js';
import * as nostr from '../src/core/nostr.js';
import { Relay } from '../src/core/relay.js';
import { connect, got, link, pair, pause, texts, until, user } from './helpers.mjs';
import { MemoryStore } from './memory-store.mjs';

const servers = n => Promise.all(Array.from({ length: n }, () => startServer({ port: 0 })));
const done = async (users, list) => { users.forEach(m => m.stop()); await Promise.all(list.map(s => s.close())); };
const move = async (m, s) => { await m.setSettings({ relays: [s.relay] }); await until(() => m.relays()[0].connected, 'moved'); };
const copy = m => Object.assign(new MemoryStore(), { tables: m.mem.tables });
async function put(s, wrap) { const r = new Relay(s.relay), res = await r.publish(wrap); r.close(); assert.ok(res.ok, res.reason); }
/** How many times is the same message on the relay? */
const copiesOf = (s, K, id) => [...s.events.values()].filter(e => { try { return e.kind === 1059 && channel.open(e, K).id === id; } catch { return false; } }).length;
/** A stranger with her own app who follows no rules */
async function stranger(s, a, card = { name: 'Eve' }) {
  const sk = nostr.generateKey(), guest = nostr.generateKey(), pubkey = nostr.getPublicKey(sk), A = a.me.pubkey, invite = await link(a), K = channel.joinKey(guest, invite), t = nostr.now();
  const ev = (kind, content, tags = [['p', A]], dt = 0) => nostr.signEvent({ kind, content, tags, created_at: t + dt }, sk);
  const hello = dt => put(s, channel.sealHello(ev(1011, JSON.stringify(card), undefined, dt), guest, invite)), tell = e => put(s, channel.seal(e, K));
  const nonce = channel.newSecret(), key = bytesToHex(randomBytes(32)), gid = channel.groupId(pubkey, nonce);
  const group = relays => tell(ev(1012, JSON.stringify({ nonce, key, name: 'Falle', members: [{ pubkey, relays }, { pubkey: A }] })));
  await hello(-5); await until(() => a.contact(pubkey), 'request'); return { sk, pubkey, ev, hello, tell, group, gid, key };
}

describe('Attacks and mishaps', { concurrency: 4 }, () => {
  test('Strangers cannot make themselves a contact', async () => {
    const [s] = await servers(1), a = await user(s, 'Anna'), e = await stranger(s, a), A = a.me.pubkey;
    await e.group(); await until(() => a.conversation(e.gid), 'group as a request');
    const code = channel.encodeInvite({ pubkey: e.pubkey, secret: channel.newSecret() });
    await put(s, channel.seal(e.ev(1014, nostr.encrypt44(code, nostr.conversationKey(e.sk, A)), [['g', e.gid]], -3), hexToBytes(e.key))); await until(() => a.contact(e.pubkey).offer, 'offer');
    await e.hello(-1); await pause(300);
    assert.equal(a.contact(e.pubkey).status, 'request'); assert.equal(a.conversation(e.gid).accepted, false); await done([a], [s]);
  });

  test('A group not accepted learns neither name nor IP, not even after blocking', async () => {
    const [s, evil] = await servers(2), a = await user(s, 'Anna'), e = await stranger(s, a); await e.group([evil.relay]); await until(() => a.conversation(e.gid), 'group');
    await a.setName('Anna Müller'); await pause(250); await a.block(e.pubkey); assert.equal(a.conversations().length, 0); await a.setName('Anna Meier'); await pause(250);
    assert.equal(evil.events.size, 0); assert.equal(evil.clients.size, 0); await done([a], [s, evil]);
  });

  test('Overlong relay addresses from a stranger do not disturb the vault', async () => {
    const [s, y] = await servers(2), a = await user(s, 'Anna'), long = 'wss://e.example/' + 'ü'.repeat(12000), e = await stranger(s, a, { name: 'Eve', relays: [long] });
    await e.group([long]); await until(() => a.conversation(e.gid), 'group'); assert.ok(JSON.stringify([...a.rows.contacts.values(), ...a.rows.groups.values()]).length < 5000);
    await a.newInvite('Verein'); await a.block(e.pubkey); await move(a, y); const count = Object.values(a.rows).reduce((n, t) => n + t.size, 0);
    await until(() => [...y.events.values()].filter(x => x.kind === 30078).length === count, 'whole vault on the new relay'); await done([a], [s, y]);
  });

  test('Own devices find each other again after a relay move, even if one was off', async () => {
    const [d, x, y] = await servers(3), [a, b, toB, fromA] = await pair(d); await move(a, x); await until(() => b.contact(fromA).relays[0] === x.relay, 'Ben knows x');
    const a2 = await user(d, '', { nsec: a.me.nsec }), a3 = await user(d, '', { nsec: a.me.nsec }); await until(() => a2.isContact(toB) && a3.isContact(toB), 'contact'); assert.equal(a2.settings.relays[0], x.relay); a3.stop();
    await pause(1100); await move(a, y); await until(() => b.contact(fromA).relays[0] === y.relay, 'Ben knows y'); const m = await b.send(fromA, { text: 'hallo' }); await got(a, m.id); await got(a2, m.id);
    const again = await user(d, '', { store: copy(a3) }); await until(() => again.settings.relays[0] === y.relay, 'caught up'); await got(again, m.id); await done([a, a2, again, b], [d, x, y]);
  });

  test('Reconnecting after a move: the relays from the link apply', async () => {
    const [s, y] = await servers(2), [a, b, toB, fromA] = await pair(s); await a.removeContact(toB); await move(a, y);
    await b.join(await link(a)); const m = await b.send(fromA, { text: 'wieder da' }); await until(() => a.contact(toB), 'request'); await got(a, m.id); await done([a, b], [s, y]);
  });

  test('A withdrawn link does not destroy an existing connection', async () => {
    const [s] = await servers(1), [a, b, toB, fromA] = await pair(s), first = await b.send(fromA, { text: 'vorher' }); await got(a, first.id);
    const dead = await link(a); await a.revokeInvite(dead.secret); await b.join(dead); const m = await b.send(fromA, { text: 'nachher' }); await got(a, m.id);
    const r = await a.send(toB, { text: 'zurück' }); await got(b, r.id); await done([a, b], [s]);
  });

  test('Move during a block: after unblocking, both find each other', async () => {
    for (const mover of ['b', 'a']) {
      const [s, y] = await servers(2), [a, b, toB, fromA] = await pair(s); await a.block(toB); await pause(100); await move(mover === 'b' ? b : a, y); await pause(1100); await a.unblock(toB);
      await until(() => (mover === 'b' ? a.contact(toB) : b.contact(fromA)).relays[0] === y.relay, `new address of ${mover}`);
      const m = await a.send(toB, { text: 'hin' }), r = await b.send(fromA, { text: 'her' }); await got(b, m.id); await got(a, r.id); await done([a, b], [s, y]);
    }
  });

  test('Deleted history stays gone: other device was off, new device, abort midway', async () => {
    const [s] = await servers(1), a = await user(s, 'Anna'), b = await user(s, 'Ben'), invite = await link(a), toB = b.me.pubkey, fromA = a.me.pubkey;
    await b.join(invite); await until(() => a.contact(toB), 'request'); await a.acceptConversation(toB); const old = await b.send(fromA, { text: 'gelöscht' }); await got(a, old.id); await a.send(toB, { text: 'auch weg' });
    const a2 = await user(s, '', { nsec: a.me.nsec }); await got(a2, old.id); a2.stop(); await until(() => !a.outbox.size, 'delivered');
    let n = 0; const del = a.mem.delete.bind(a.mem); a.mem.delete = (t, k) => t === 'messages' && ++n > 1 ? new Promise(() => {}) : del(t, k); a.removeContact(toB); await pause(200); a.stop();
    const again = await user(s, '', { store: copy(a) }); assert.ok(!again.contact(toB)); assert.equal((await again.search('weg')).messages.length + (await again.search('gelöscht')).messages.length, 0);
    await b.join(invite); await until(() => again.contact(toB), 'new request'); await again.acceptConversation(toB); const m = await b.send(fromA, { text: 'neu' }); await got(again, m.id);
    const back = await user(s, '', { store: copy(a2) }), fresh = await user(s, '', { nsec: a.me.nsec }); await got(back, m.id); await got(fresh, m.id); await pause(200);
    for (const x of [again, back, fresh]) assert.deepEqual(await texts(x, toB), ['neu']); await done([again, back, fresh, b], [s]);
  });

  test('Asking in several groups: one that the person is still in is enough', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const toC = c.me.pubkey, g1 = await a.createGroup([toB, toC], 'Eins'), g2 = await a.createGroup([toB, toC], 'Zwei');
    await until(() => [b, c].every(m => m.conversation(g1) && m.conversation(g2)), 'groups'); await c.deleteConversation(g1); await b.askMember(toC); await until(() => c.contact(toB), 'request'); await done([a, b, c], [s]);
  });

  test('Renamed at the same time: everyone sees the same group name', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const g = await a.createGroup([toB, c.me.pubkey], 'Alt'); await until(() => b.conversation(g) && c.conversation(g), 'group'); await pause(1100);
    await Promise.all([a.renameGroup(g, 'Alpha'), b.renameGroup(g, 'Beta')]); await until(() => !a.outbox.size && !b.outbox.size, 'delivered'); await pause(200); assert.equal(new Set([a, b, c].map(m => m.conversation(g).name)).size, 1); await done([a, b, c], [s]);
  });

  for (const final of ['contact', 'blocked']) test(`A second device with an old state does not overrule “${final}”`, async () => {
    const [r1, r2] = await servers(2), relays = [r1.relay, r2.relay], a = await user(r1, 'Anna', { relays }), b = await user(r1, 'Ben', { relays }); await connect(a, b); const toB = b.me.pubkey;
    const a2 = await user(r1, '', { nsec: a.me.nsec, relays }); await until(() => a2.isContact(toB), 'a2'); await a.removeContact(toB); await until(() => !a2.contact(toB), 'a2 gone'); await pause(200); a2.stop();
    await b.join(await link(a)); await until(() => a.contact(toB), 'request'); await a.acceptConversation(toB); if (final === 'blocked') await a.block(toB); await pause(300); a.stop();
    // r1 missed the contact row, r2 only answers later
    const vault = nostr.deriveKey(nostr.decodeSecret(a.me.nsec), 'accanto/ablage'), tag = bytesToHex(nostr.deriveKey(vault, `contacts:${toB}`)); for (const [id, e] of r1.events) if (e.tags[0][1] === tag) r1.events.delete(id);
    const { port } = r2, saved = [...r2.events.values()]; await r2.close(); const old = await user(r1, '', { store: copy(a2), relays }); await until(() => old.contact(toB), 'seen as a request'); await pause(1100);
    const back = await startServer({ port }); saved.forEach(e => back.events.set(e.id, e)); old.wake(); const first = await user(r1, '', { store: copy(a), relays });
    await until(() => old.contact(toB)?.status === final, 'second device'); await pause(300); assert.equal(first.contact(toB)?.status, final); assert.equal(old.contact(toB)?.status, final); await done([old, first, b], [r1, back]);
  });

  test('Link with a dead relay: status stays correct, nothing is stored twice', async () => {
    const [s] = await servers(1), [a, b, toB, fromA] = await pair(s); await until(() => !b.outbox.size, 'delivered'); const K = hexToBytes(b.contact(fromA).keys.find(k => k.seen).k);
    await b.join(channel.decodeInvite(channel.encodeInvite({ pubkey: fromA, secret: channel.newSecret(), relays: ['ws://localhost:9'] })));
    const m = await b.send(fromA, { text: 'hallo' }); await got(a, m.id); await got(b, m.id, x => x.status === 'sent'); const copies = () => copiesOf(s, K, m.id), before = copies(); assert.equal(before, 1);
    for (let i = 0; i < 4; i++) { b.retry(); await pause(120); } assert.equal(copies(), before); assert.equal(b.message(m.id).status, 'sent'); const r = await a.send(toB, { text: 'ja' }); await got(b, r.id); await done([a, b], [s]);
  });

  test('Personal request: all devices arrive at the same secret, even after asking again several times', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const toC = c.me.pubkey, g = await a.createGroup([toB, toC], 'G'); await until(() => b.conversation(g) && c.conversation(g), 'group');
    const c2 = await user(s, '', { nsec: c.me.nsec }); await until(() => c2.conversation(g), 'second device');
    await b.askMember(toC); await until(() => c.contact(toB), 'request'); await c.acceptConversation(toB); await until(() => b.isContact(toC) && c2.isContact(toB), 'connected'); await pause(150);
    await b.removeContact(toC); await b.askMember(toC); await until(() => b.isContact(toC), 'connected again'); await pause(300);
    const c3 = await user(s, '', { nsec: c.me.nsec }), c4 = await user(s, '', { nsec: c.me.nsec }); await until(() => c3.isContact(toB) && c4.isContact(toB), 'new devices'); await pause(300);
    const known = b.contact(toC).keys.map(k => k.id); assert.equal(known.length, 1); for (const m of [c, c2, c3, c4]) { assert.equal(m.contact(toB).keys.length, 2); assert.ok(m.contact(toB).keys.some(k => k.id === known[0])); }
    const m = await c4.send(toB, { text: 'da' }); await got(b, m.id); await done([a, b, c, c2, c3, c4], [s]);
  });

  test('Request accepted although a forgotten connection is still known', async () => {
    const [s] = await servers(1), d = await user(s, 'Dora'), a = await user(s, 'Anna'), b = await user(s, 'Ben'); await Promise.all([connect(d, a), connect(d, b)]); const fromA = a.me.pubkey, toB = b.me.pubkey;
    const g = await d.createGroup([fromA, toB], 'G'); await until(() => a.conversation(g) && b.conversation(g), 'group'); await b.join(await link(a)); await until(() => a.contact(toB), 'request'); await pause(100);
    await b.removeContact(fromA); await b.askMember(fromA); await until(() => a.contact(toB).offer, 'offer'); await a.acceptConversation(toB); const m = await a.send(toB, { text: 'gern!' }); await got(b, m.id); assert.ok(b.isContact(fromA)); await done([a, b, d], [s]);
  });

  test('Contact row arrives later than the new messages: only the old history disappears', async () => {
    const [r1, r2] = await servers(2), relays = [r1.relay, r2.relay], a = await user(r1, 'Anna', { relays }), b = await user(r1, 'Ben', { relays }), invite = await link(a), fromA = a.me.pubkey, toB = b.me.pubkey;
    await b.join(invite); await until(() => a.contact(toB), 'request'); await a.acceptConversation(toB); const old = await b.send(fromA, { text: 'alt' }), mine = await a.send(toB, { text: 'alt von mir' });
    const a2 = await user(r1, '', { nsec: a.me.nsec, relays }); await got(a2, old.id); await got(a2, mine.id); await pause(200); a2.stop();
    await a.removeContact(toB); await b.join(invite); await until(() => a.contact(toB), 'new'); await a.acceptConversation(toB); const m = await b.send(fromA, { text: 'neu' }); await got(a, m.id); await pause(300); a.stop();
    const vault = nostr.deriveKey(nostr.decodeSecret(a.me.nsec), 'accanto/ablage'), tag = bytesToHex(nostr.deriveKey(vault, `contacts:${toB}`)); for (const [id, e] of r1.events) if (e.tags[0][1] === tag) r1.events.delete(id);
    const { port } = r2, saved = [...r2.events.values()]; await r2.close(); const x = await user(r1, '', { store: copy(a2), relays }); await got(x, m.id);
    const back = await startServer({ port }); saved.forEach(e => back.events.set(e.id, e)); x.wake(); await until(() => !x.message(old.id) && !x.message(mine.id), 'old one gone'); await pause(150); assert.deepEqual(await texts(x, toB), ['neu']); await done([x, b], [r1, back]);
  });

  test('App aborted while sending: the message goes out and is in the history after the start', async () => {
    const [s] = await servers(1), [a, b, toB, fromA] = await pair(s); await until(() => !a.outbox.size, 'empty'); await pause(100);
    const save = a.mem.put.bind(a.mem); a.mem.put = (t, v) => t === 'messages' ? new Promise(() => {}) : save(t, v); a.send(toB, { text: 'wichtig' }); await pause(60); a.stop();
    const again = await user(s, '', { store: copy(a) }); assert.deepEqual(await texts(again, toB), ['wichtig']); await until(async () => (await texts(b, fromA)).join() === 'wichtig', 'with Ben'); await until(async () => (await again.messages(toB))[0].status === 'sent', 'sent'); await done([again, b], [s]);
  });

  test('Unblocking restores exactly the state before, even after blocking twice', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s); await a.block(toB); await a.block(toB); await a.unblock(toB); assert.equal(a.contact(toB).status, 'contact');
    const e = await stranger(s, a); await a.block(e.pubkey); await a.unblock(e.pubkey); assert.equal(a.contact(e.pubkey).status, 'request'); await done([a, b], [s]);
  });

  test('A group that is too large leaves nothing behind', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s); // 98 contacts without a real other side
    const many = Array.from({ length: 98 }, () => nostr.getPublicKey(nostr.generateKey())); for (const id of many) a.rows.contacts.set(id, { id, v: 1, at: {}, status: 'contact', relays: Array.from({ length: 3 }, (_, i) => `wss://${i}.example/${'a'.repeat(170)}`) });
    await assert.rejects(a.createGroup([toB, ...many], 'Alle'), /too big/); assert.equal(a.conversations().filter(c => c.group).length, 0); await done([a, b], [s]);
  });
});

test('The person removed me and reconnected with a slow clock: my messages arrive', async () => {
  const real = Date.now, [s] = await servers(1), [a, b, toB, fromA] = await pair(s); await b.removeContact(fromA); const invite = await link(a);
  Date.now = () => real() - 180_000; try { await b.join(invite); } finally { Date.now = real; }
  await until(() => a.contact(toB).keys.length === 2, 'new secret'); const m = await a.send(toB, { text: 'hörst du mich?' }); await got(b, m.id); await done([a, b], [s]);
});

// On its own, because the clock is changed for the whole process
test('The clock of the other side is slow: invite and messages still arrive', async () => {
  const real = Date.now, slow = async f => { Date.now = () => real() - 180_000; try { return await f(); } finally { Date.now = real; } };
  const [s] = await servers(1), [a, b, toB, fromA] = await pair(s); await a.removeContact(toB); const invite = await link(a); await slow(() => b.join(invite)); const m = await b.send(fromA, { text: 'wieder da' });
  await until(() => a.contact(toB), 'request'); await a.acceptConversation(toB); await got(a, m.id); await a.block(toB); await a.unblock(toB); const n = await slow(() => b.send(fromA, { text: 'nach der Sperre' })); await got(a, n.id); await done([a, b], [s]);
});

// Measures how long it takes, so nothing else runs beside it
describe('Under load', () => {
  test('A thousand reactions do not paralyse the app', async () => {
    const [s] = await servers(1), [a, b, toB, fromA] = await pair(s), m = await b.send(fromA, { text: 'hi' }); await got(a, m.id);
    const K = hexToBytes(b.contact(fromA).keys[0].k), sk = nostr.decodeSecret(b.me.nsec), relay = new Relay(s.relay);
    const flood = Array.from({ length: 1000 }, (_, i) => channel.seal(nostr.signEvent({ kind: 7, content: i === 999 ? '🎉' : '👍' + 'x'.repeat(200), created_at: nostr.now() - 1000 + i, tags: [['p', fromA], ['e', m.id]] }, sk), K)), start = Date.now(); // the encrypting is the attacker's work
    await Promise.all(flood.map(x => relay.publish(x)));
    await until(() => a.message(m.id).reactions[toB] === '🎉', 'last reaction', 14000); assert.ok(a.ops.size <= 2, `${a.ops.size} remembered`); assert.ok(Date.now() - start < 15000); relay.close(); await done([a, b], [s]);
  });
});
