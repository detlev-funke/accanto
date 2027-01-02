// Members of groups that change: who may do what, that all devices agree, and that whoever is gone cannot read along
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { bytesToHex } from '../src/core/bytes.js';
import { changed, difference, follows, path, until } from '../src/core/crew.js';
import { Air } from './radio.mjs';
import { connect, inject, pause, secretOf, texts, until as when, user } from './helpers.mjs';

const m = p => ({ pubkey: p, name: p.toUpperCase() }), at = way => way.at(-1);
const root = { id: '0', v: 0, prev: '', by: 'a', ts: 0, key: 'k0', members: ['a', 'b', 'c', 'd'].map(m), admins: ['a', 'b', 'c'], past: 0 };
let n = 0;
const step = (prev, by, op, id = `s${++n}`) => { const next = changed(prev, by, op); return next && { ...next, id, v: prev.v + 1, prev: prev.id, by, ts: prev.ts + 10, key: `k${id}` }; };
const mix = list => { const a = [...list]; for (let i = a.length; --i > 0;) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

test('Only admins change something, and never those before them', () => {
  assert.equal(step(root, 'd', { remove: ['b'] }), null); assert.equal(step(root, 'b', { remove: ['a'] }), null); assert.equal(step(root, 'b', { lower: ['a'] }), null);
  const s = step(root, 'b', { remove: ['c', 'a'], add: [m('e')], raise: ['e', 'x'], past: 7 }); assert.deepEqual(s.members.map(x => x.pubkey), ['a', 'b', 'd', 'e']); assert.deepEqual(s.admins, ['a', 'b', 'e']); assert.equal(s.past, 7); assert.ok(follows(root, s));
  assert.deepEqual(difference(root, s), { add: [m('e')], remove: ['c'], raise: ['e'], lower: [], past: 7, left: [] });
  for (const bad of [{ by: 'd' }, { admins: ['b', 'e'] }, { admins: ['b', 'a', 'e'] }, { admins: ['a', 'b', 'x'] }, { admins: ['a', 'b', 'b'] }, { v: 5 }, { members: [] }, { members: [m('b')], admins: ['b'] }, { members: [...s.members, m('a')] }]) assert.equal(follows(root, { ...s, ...bad }), false, JSON.stringify(bad));
  assert.equal(step(root, 'a', { past: 99 }), null); assert.equal(step(root, 'a', { add: [m('b')] }), null, 'nothing changes');
});
test('Whoever was removed cannot undo it from an older step', () => {
  const s1 = step(root, 'c', { add: [m('e')] }), s2 = step(s1, 'a', { remove: ['b'] }), back = step(root, 'b', { remove: ['c'] }), more = step(back, 'b', { add: [m('x')] }), more2 = step(more, 'b', { add: [m('y')] });
  for (let i = 0; i < 20; i++) assert.equal(at(path(mix([root, s1, s2, back, more, more2]))).id, s2.id);
  assert.equal(follows(s2, step({ ...s2, admins: root.admins }, 'b', { add: [m('z')] })), false);
});
test('In whatever order the steps arrive: everyone ends up with the same', () => {
  for (let round = 0; round < 300; round++) {
    const all = [root];
    for (let i = 0; i < 9; i++) {
      const prev = all[Math.floor(Math.random() * all.length)], by = prev.admins[Math.floor(Math.random() * prev.admins.length)], who = 'abcdefgh'[Math.floor(Math.random() * 8)];
      const s = step(prev, by, [{ add: [m(who)] }, { remove: [who] }, { raise: [who] }, { lower: [who] }, { past: 7 }][Math.floor(Math.random() * 5)]); if (s) all.push(s);
    }
    const top = at(path(all)).id; for (let i = 0; i < 5; i++) assert.equal(at(path(mix(all))).id, top);
  }
});
test('What was written before the removal still counts, nothing after it', () => {
  const s1 = step(root, 'a', { remove: ['d'] }), s2 = step(s1, 'a', { add: [m('e')] }), way = path([root, s1, s2]);
  assert.equal(until(way, 'd'), s1.ts); assert.ok(until(way, 'a') > 1e11); assert.equal(until(way, 'x'), 0); assert.ok(until(way, 'e') > 1e11);
});

const trio = async (n = 3) => { const s = await startServer({ port: 0 }), all = await Promise.all(['Anna', 'Ben', 'Cem', 'Dana'].slice(0, n).map(x => user(s, x))), [a] = all; for (const x of all.slice(1)) await connect(a, x); return [s, ...all]; };
const names = (x, id) => x.conversation(id)?.peers.map(p => x.theirName(p)).sort().join(), news = async (x, id) => (await x.messages(id)).filter(y => y.type === 'crew').map(y => `${y.crew.what} ${y.crew.who.map(w => w.name)}`);
const end = (s, ...all) => { all.forEach(x => x.stop()); return s.close(); };

test('Add, make admin, remove: new keys each time, and whoever is gone reads nothing more', async () => {
  const [s, a, b, c, d] = await trio(4), id = await a.createGroup([b.me.pubkey, c.me.pubkey], 'Team'), B = b.me.pubkey, C = c.me.pubkey, D = d.me.pubkey; await when(() => b.conversation(id) && c.conversation(id), 'group');
  await a.send(id, { text: 'früher' }); await when(async () => (await texts(c, id)).includes('früher'), 'first'); const k0 = secretOf(a, id);
  await assert.rejects(b.removeMember(id, C), /Only admins/); assert.equal(b.crewOf(id).admin, false);
  assert.deepEqual(await a.addMembers(id, [D], 7), { history: true }); await when(() => d.conversation(id) && names(b, id) === 'Anna,Cem,Dana' && names(c, id) === 'Anna,Ben,Dana', 'Dana is in'); assert.notDeepEqual(secretOf(b, id), k0); assert.deepEqual(secretOf(b, id), secretOf(d, id));
  await when(async () => (await texts(d, id)).includes('früher'), 'history handed over'); const old = (await d.messages(id)).find(x => x.text === 'früher'); assert.equal(old.from, a.me.pubkey); assert.equal(old.mine, false); assert.equal(old.unread, false); assert.equal(old.handed, a.me.pubkey);
  await d.send(id, { text: 'hallo' }); await when(async () => (await texts(b, id)).includes('hallo') && (await texts(c, id)).includes('hallo'), 'Dana writes');
  await a.setAdmin(id, B, true); await when(() => b.crewOf(id).admin && c.crewOf(id).admins.length === 2, 'admin'); assert.equal(b.crewOf(id).over(a.me.pubkey), false); assert.equal(await b.removeMember(id, a.me.pubkey), null);
  const kc = secretOf(c, id); await b.removeMember(id, C); await when(() => c.conversation(id).out && names(a, id) === 'Ben,Dana' && names(d, id) === 'Anna,Ben', 'Cem is out'); const k = secretOf(a, id); await when(() => secretOf(d, id).join() === k.join(), 'same key');
  await a.send(id, { text: 'geheim' }); await when(async () => (await texts(d, id)).includes('geheim'), 'still works'); await pause(200); assert.ok(!(await texts(c, id)).includes('geheim')); assert.ok((await texts(c, id)).includes('hallo'), 'history stays'); assert.ok(c.crew.keys(c.rows.groups.get(id)).every(x => x !== bytesToHex(k)));
  await assert.rejects(c.send(id, { text: 'noch da' })); await inject(s, c, kc, { kind: 14, tags: [['g', id]], content: 'untergeschoben', created_at: Math.floor(Date.now() / 1000) + 5 }); await pause(300); for (const x of [a, b, d]) assert.ok(!(await texts(x, id)).includes('untergeschoben'));
  for (const x of [a, b]) assert.deepEqual(await news(x, id), ['add Dana', 'past ', 'raise Ben', 'remove Cem']); assert.deepEqual(await news(d, id), ['add Dana', 'raise Ben', 'remove Cem']); assert.deepEqual((await news(c, id)).at(-1), 'remove Cem');
  await a.addMembers(id, [C]); await when(() => !c.conversation(id).out && names(c, id) === 'Anna,Ben,Dana', 'back again'); await c.send(id, { text: 'wieder da' }); await when(async () => (await texts(d, id)).includes('wieder da'), 'speaks again');
  await end(s, a, b, c, d);
});
test('Leaving: the others get a new key; the only admin passes it on', async () => {
  const [s, a, b, c] = await trio(), id = await a.createGroup([b.me.pubkey, c.me.pubkey], 'Team'); await when(() => b.conversation(id) && c.conversation(id), 'group'); const k = secretOf(a, id); a.crew.dice = () => 0;
  await c.deleteConversation(id); await when(() => names(a, id) === 'Ben' && names(b, id) === 'Anna', 'Cem left'); assert.notDeepEqual(secretOf(a, id), k); assert.deepEqual(await news(a, id), ['leave Cem']); await when(async () => (await news(b, id)).length === 1, 'told'); assert.equal(c.conversation(id), null);
  assert.equal(a.heir(id), b.me.pubkey); await a.deleteConversation(id); await when(() => b.crewOf(id).admin && names(b, id) === '', 'Ben is admin'); assert.deepEqual(await news(b, id), ['leave Cem', 'raise Ben', 'leave Anna']);
  await end(s, a, b, c);
});
test('Two admins at the same moment: both changes hold in the end, on all devices', async () => {
  const [s, a, b, c, d] = await trio(4), id = await a.createGroup([b.me.pubkey, c.me.pubkey], 'Team'); await connect(b, d); await when(() => b.conversation(id) && c.conversation(id), 'group'); await a.setAdmin(id, b.me.pubkey, true); await when(() => b.crewOf(id).admin && c.crewOf(id).admins.length === 2, 'admin');
  await Promise.all([a.setPast(id, 30), b.addMembers(id, [d.me.pubkey])]);
  await when(() => [a, b, c, d].every(x => x.crewOf(id)?.past === 30 && x.conversation(id).peers.length === 3) && new Set([a, b, c, d].map(x => secretOf(x, id).join())).size === 1, 'agreed', 12_000);
  await d.send(id, { text: 'da' }); await when(async () => (await Promise.all([a, b, c].map(x => texts(x, id)))).every(t => t.includes('da')), 'all hear Dana'); assert.deepEqual((await news(c, id)).filter(x => x.startsWith('add')), ['add Dana'], 'said only once');
  await end(s, a, b, c, d);
});
test('Someone away meanwhile catches up, step by step, and my own second device too', async () => {
  const [s, a, b, c] = await trio(), id = await a.createGroup([b.me.pubkey, c.me.pubkey], 'Team'); await when(() => b.conversation(id) && c.conversation(id), 'group'); const nsec = c.me.nsec, store = c.mem, b2 = await user(s, 'Ben', { nsec: b.me.nsec }); await when(() => b2.conversation(id), 'second device');
  c.stop(); await a.setPast(id, 7); await a.setAdmin(id, b.me.pubkey, true); await a.setPast(id, 1); await a.send(id, { text: 'verpasst' });
  const c2 = await user(s, 'Cem', { store, nsec: undefined }); assert.equal(c2.me.nsec, nsec); await when(async () => (await texts(c2, id)).includes('verpasst') && c2.crewOf(id).past === 1, 'caught up'); await when(async () => b2.crewOf(id).admin && (await texts(b2, id)).includes('verpasst'), 'second device');
  await c2.send(id, { text: 'zurück' }); await when(async () => (await texts(b2, id)).includes('zurück') && (await texts(a, id)).includes('zurück'), 'answer');
  await end(s, a, b, b2, c2);
});
test('A new name holds for everyone: right after creating the group, and for whoever opens the invite only later', async () => {
  const [s, a, b, c] = await trio(), d = await user(s, 'Dora'), store = d.mem; await connect(a, d); const { put } = a.store;
  a.store.put = async function (table, row) { if (table === 'outbox' && row.event?.kind === 1012) await pause(600); return put.call(this, table, row); }; // the invites leave in different seconds
  const id = await a.createGroup([b.me.pubkey, c.me.pubkey], 'Wandern'); a.store.put = put; await when(() => b.conversation(id) && c.conversation(id), 'group'); assert.equal(new Set([a, b, c].map(x => x.rows.groups.get(id).at.name)).size, 1);
  d.stop(); await a.addMembers(id, [d.me.pubkey]); await when(() => b.conversation(id).peers.length === 3, 'added'); await b.renameGroup(id, 'Bergziegen'); await when(() => [a, c].every(x => x.conversation(id).name === 'Bergziegen'), 'renamed'); await pause(2100);
  const d2 = await user(s, 'Dora', { store, nsec: undefined }); await when(() => d2.conversation(id)?.name === 'Bergziegen', 'the new name');
  await d2.deleteConversation(id); await when(() => a.conversation(id).peers.length === 2, 'left'); await pause(1100); await a.addMembers(id, [d2.me.pubkey]); await when(() => d2.conversation(id)?.name === 'Bergziegen', 'back with the name');
  await end(s, a, b, c, d2);
});
test('Whoever joins gets nothing from before, neither sent again nor over Bluetooth', async () => {
  const [s, a, b, c, d] = await trio(4), id = await a.createGroup([b.me.pubkey, c.me.pubkey], 'Team'), D = d.me.pubkey, C = c.me.pubkey; await when(() => b.conversation(id) && c.conversation(id), 'group'); const air = new Air();
  try {
    for (const m of [a, d]) { await m.setSettings({ near: true }); await m.useRadio(air.radio()); }
    c.stop(); const old = await a.send(id, { text: 'nur unter uns' }); await when(async () => (await texts(b, id)).includes('nur unter uns') && !a.outbox.size && a.held.get(old.id)?.left.includes(C), 'Cem has not got it yet');
    await a.addMembers(id, [D]); await when(() => d.conversation(id) && b.conversation(id).peers.length === 3, 'Dana is in');
    // The server has forgotten the envelope, so it goes out again: for Cem, not for Dana
    a.held.get(old.id).at = 0; for (const r of a.relayMap.values()) r.close(); await a.setSettings({ relays: [...a.settings.relays] }); await when(() => a.held.get(old.id)?.at > 0, 'sent again', 9000);
    air.setDown(true); await pause(100); air.setDown(false); await when(() => d.near?.around(a.me.pubkey) || d.conversation(a.me.pubkey).near, 'nearby', 9000);
    await a.send(id, { text: 'für alle' }); await when(async () => (await texts(d, id)).includes('für alle'), 'the new one arrives'); await pause(500);
    assert.ok(!(await texts(d, id)).includes('nur unter uns'));
    const back = await user(s, 'Cem', { store: c.mem }); await when(async () => (await texts(back, id)).includes('nur unter uns') && (await texts(back, id)).includes('für alle'), 'Cem gets both', 9000);
  } finally { air.close(); await end(s, a, b, c, d); }
});
