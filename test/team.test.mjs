// Teams: invited into several groups at once, colleagues as contacts, the own file server, and leaving
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../dev/server.mjs';
import { startFiles } from '../server/dateien.mjs';
import * as channel from '../src/core/channel.js';
import { download, encryptFile, sha256Hex, upload } from '../src/core/blossom.js';
import { generateKey, now, signEvent } from '../src/core/nostr.js';
import { cleanTeam, teamDiff, teamWith } from '../src/core/team.js';
import { connect, pause, texts, until, user } from './helpers.mjs';

const g = n => String(n).repeat(64), invited = (m, id) => channel.decodeInvite(m.inviteCode(id));
test('Two changes to the list at the same moment both survive', () => {
  const old = cleanTeam({ groups: [g(1), g(2)], blossom: [] }), a = teamWith(old, { add: [g(3)] }), b = teamWith(old, { drop: [g(1)], blossom: ['https://a.example/'] });
  assert.deepEqual(teamWith(a, teamDiff(old, b)), { groups: [g(2), g(3)], blossom: ['https://a.example'] }); assert.equal(teamDiff(a, a), null);
  assert.equal(cleanTeam({ groups: 'x' }), null); assert.deepEqual(cleanTeam({ groups: [g(1), 'x', g(1)], blossom: ['http://a.example', 5, 'https://b.example'] }), { groups: [g(1)], blossom: ['https://b.example'] });
});

test('One link leads into the team, its groups and to all colleagues', async () => {
  const s = await startServer(0), [a, b, c] = await Promise.all(['Anna', 'Ben', 'Cem'].map(n => user(s, n)));
  try {
    const T = await a.createTeam('Nord'), dev = await a.addTeamGroup(T, [], 'Entwicklung'), sales = await a.addTeamGroup(T, [], 'Vertrieb');
    assert.deepEqual(a.teams.one(T).groups, [dev, sales]); await a.send(dev, { text: 'schon da' });
    for (const [m, groups] of [[b, [dev, sales]], [c, [dev]]]) await m.join(invited(a, await a.teams.invite(T, { groups })));
    await until(() => b.conversation(T)?.accepted && b.conversation(dev) && b.conversation(sales) && c.conversation(T) && c.conversation(dev), 'both in', 9000);
    await until(() => b.isContact(c.me.pubkey) && c.isContact(b.me.pubkey), 'colleagues know each other', 9000);
    assert.equal(c.conversation(sales), null); assert.equal(a.teamInvites(T).length, 0, 'every link counts once'); assert.equal(a.conversations().some(x => !x.accepted), false, 'nobody has to be confirmed');
    await b.send(c.me.pubkey, { text: 'Hallo Cem' }); await until(async () => (await texts(c, b.me.pubkey)).includes('Hallo Cem'), 'message between colleagues');
    await until(() => b.contact(c.me.pubkey).theirs === 'Cem' && !b.conversation(c.me.pubkey).waiting, 'name');
    await assert.rejects(b.addTeamGroup(T, [], 'x'), /admins/); assert.throws(() => b.teams.invite(T, {}), /admins/);
    await assert.rejects(b.dismiss(T, c.me.pubkey), /admins/);
    // Too late: an ordinary request, as with any other invite
    const d = await user(s, 'Dana'), old = await a.teams.invite(T, { groups: [dev], days: 0 }); await pause(1100); await d.join(invited(a, old)); await until(() => a.contact(d.me.pubkey)?.status === 'request', 'request'); await pause(300); assert.equal(d.conversation(T), null);
  } finally { await s.close(); }
});

test('Whoever leaves is out of every group, and a profile made for the team is deleted', async () => {
  const s = await startServer(0), [a, b, c, d] = await Promise.all(['Anna', 'Ben', 'Cem', 'Dana'].map(n => user(s, n)));
  try {
    const T = await a.createTeam('Nord'), dev = await a.addTeamGroup(T, [], 'Entwicklung');
    for (const m of [b, c, d]) { await m.join(invited(a, await a.teams.invite(T, { groups: [dev] }))); if (m !== c) await m.setHome(a.me.pubkey); }
    for (const m of [b, c, d]) await until(() => m.conversation(T) && m.conversation(dev)?.peers.length === 3 && m.teams.one(T), 'all in', 9000);
    const B = b.me.pubkey, C = c.me.pubkey, said = []; b.addEventListener('change', e => { if (['closing', 'closed'].includes(e.detail.type)) said.push(e.detail); });
    assert.deepEqual(await a.dismiss(T, B, true), []);
    await until(() => !b.me, 'profile deleted', 9000); assert.deepEqual(said.map(x => [x.type, x.by, x.team]), [['closing', 'Anna', 'Nord'], ['closed', 'Anna', 'Nord']]); assert.equal((await b.mem.getAll('messages')).length, 0);
    const lines = async () => (await a.messages(T)).filter(m => m.crew?.what === 'closed').map(m => m.from); await until(async () => (await lines()).includes(B), 'told that it is done');
    // Cem brought a profile of their own: it stays, only the groups are gone
    await a.dismiss(T, C, true); await until(() => c.conversation(T).out && c.conversation(dev).out, 'out'); await pause(700); assert.ok(c.me); assert.deepEqual(await lines(), [B]); assert.equal(c.teams.all().length, 0);
    // Someone who does not run the team cannot delete anything
    assert.ok(d.home); await until(() => d.conversation(dev).peers.length === 1, 'only two left');
  } finally { await s.close(); }
});

test('Own file server: only the team can store, and whoever left no longer can', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'accanto-')), s = await startServer(0), [a, b] = await Promise.all(['Anna', 'Ben'].map(n => user(s, n))); let f = await startFiles({ port: 0, folder, team: a.me.pubkey, most: 5000 });
  try {
    const T = await a.createTeam('Nord'), dev = await a.addTeamGroup(T, [], 'Entwicklung'); await b.join(invited(a, await a.teams.invite(T, { groups: [dev] }))); await until(() => b.conversation(dev), 'in');
    await a.setTeamServers(T, [f.url]); await until(() => b.fileServers()[0] === f.url && f.state().key, 'server known', 9000); assert.deepEqual(a.fileServers(), [f.url]);
    const bytes = new Uint8Array(3000).fill(7), msg = await b.sendFile(dev, { bytes, mime: 'text/plain', name: 'a.txt' }); assert.ok(msg.file.url.startsWith(f.url)); assert.equal(f.used(), 3016); assert.equal(s.blobs.size, 0, 'nothing on public servers');
    await until(() => a.message(msg.id), 'arrived'); assert.deepEqual(await download(a.message(msg.id).file), bytes);
    const one = async (m, size = 100) => { const { data } = await encryptFile(new Uint8Array(size)), h = await sha256Hex(data), key = generateKey(), pass = m?.teams.pass(h) ?? []; return upload([f.url], data, () => e => signEvent({ ...e, tags: [...e.tags, ...pass] }, key)); };
    await assert.rejects(one(null), /Only for members/); await assert.rejects(one(a, 9000), /Too big/); await one(a);
    const was = b.teams, key = f.state().key; await a.dismiss(T, b.me.pubkey); await until(() => f.state().key !== key, 'new key', 9000);
    await assert.rejects(one({ teams: { pass: h => { const row = b.rows.groups.get(T); return row.out ? was.pass(h) : []; } } }), /Only for members/); await one(a);
    const put = async (who, x) => (await fetch(`${f.url}/team`, { method: 'PUT', headers: { authorization: `Nostr ${Buffer.from(JSON.stringify(signEvent({ kind: 24243, content: JSON.stringify(x), tags: [['server', new URL(f.url).host]], created_at: now() }, who))).toString('base64')}` } })).status;
    assert.equal(await put(generateKey(), { team: T, key: g(1), admins: [g(2)] }), 403);
    const state = f.state(), used = f.used(); await f.close(); f = await startFiles({ port: 0, folder, team: a.me.pubkey }); assert.deepEqual([f.state(), f.used()], [state, used], 'remembered after a restart');
    assert.equal((await fetch(`${f.url}/${msg.file.x}`, { method: 'DELETE' })).status, 401); assert.equal((await fetch(`${f.url}/${msg.file.x}`)).status, 200);
  } finally { await f.close(); await s.close(); await rm(folder, { recursive: true, force: true }); }
});
