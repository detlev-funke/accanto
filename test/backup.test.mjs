// Backup file: everything back, nothing unknown in, only with the right password and only into an empty app
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { startServer } from '../dev/server.mjs';
import { pack, unpack } from '../src/core/backup.js';
import { bytesToHex, concatBytes, randomBytes, utf8ToBytes } from '../src/core/bytes.js';
import { Messenger } from '../src/core/messenger.js';
import * as nostr from '../src/core/nostr.js';
import { marksOf, wayOf } from '../src/core/rows.js';
import { fileUrl } from '../src/ui/files.js';
import { MemoryStore } from './memory-store.mjs';
import { Air } from './radio.mjs';
import { connect, known, like, pair, pause, until, user } from './helpers.mjs';

const PASS = 'Drei grüne Äpfel', id = n => n.toString(16).padStart(64, '0');
/** Aborts if a field gets dropped during backup: then it is missing in backup.js. */
const packed = async store => { const warn = console.warn, said = []; console.warn = (...a) => said.push(a.join(' ')); try { const bytes = await pack(store, PASS); assert.deepEqual(said.filter(x => /Missing from the backup/.test(x)), []); return bytes; } finally { console.warn = warn; } };
const empty = store => Object.values(store.tables).every(t => !t.size);
const restored = async (s, bytes) => { const store = new MemoryStore(), m = await new Messenger({ store, defaults: { relays: [s.relay], blossom: [s.http] } }).start(); await m.restore(bytes, PASS); m.mem = store; return m; };
/** A file with arbitrary content, as someone could build it by hand. Also describes the format. */
async function forge(lines, { rounds = 600_000, version = 1, gzip = 1 } = {}) {
  const salt = randomBytes(16), nonce = randomBytes(12), n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, rounds);
  const base = await crypto.subtle.importKey('raw', utf8ToBytes(PASS), 'PBKDF2', false, ['deriveBits']), master = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, 256));
  const head = concatBytes(utf8ToBytes('accanto-sicherung'), Uint8Array.of(version, gzip), n, salt, nostr.deriveKey(master, 'accanto/probe').slice(0, 8), nonce);
  const key = await crypto.subtle.importKey('raw', nostr.deriveKey(master, 'accanto/sicherung'), 'AES-GCM', false, ['encrypt']), text = utf8ToBytes(lines.map(l => `${typeof l === 'string' ? l : JSON.stringify(l)}\n`).join(''));
  return concatBytes(head, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: head }, key, gzip ? gzipSync(text) : text)));
}
const sk = nostr.generateKey(), account = ['account', { sk: bytesToHex(sk), since: 1 }], me = nostr.getPublicKey(sk);
const msg = (more = {}) => ({ id: id(1), conv: me, from: me, mine: true, ts: 5, kind: 'text', type: 'text', text: 'Hallo', ...more });

describe('Backup', { concurrency: 4 }, () => {
  test('There and back: contacts, group, history, games, favourites, waiting items; afterwards the new device carries on writing', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'); await connect(a, c);
    await like(a, 'jazz'); await like(b, 'jazz'); await a.setSettings({ styleTweaks: { ring: { size: 150, ink: 'rot', paper: 'nacht' } }, imageQuality: 'full', callLines: 2160, callSqueeze: 'low', near: true, noteText: false, languages: ['de'], doubts: [{ id: 'golf', text: 'Golf' }] }); await a.mute(toB, nostr.now() + 9999); await a.renameContact(toB, 'Benni'); await a.newInvite('Oma');
    const one = await a.send(toB, { text: 'Hallo https://a.example #see', style: { id: 'ring' } }), gone = await a.send(toB, { text: 'weg' }), off = await a.send(toB, { text: 'falsch' }), pic = await a.sendFile(toB, { bytes: new Uint8Array(900), mime: 'image/png', name: 'x.png', album: '0123456789abcdef' });
    await until(() => b.message(pic.id), 'arrived'); await b.react(one.id, '❤️'); const back = await b.send(fromA, { text: 'zurück', replyTo: one.id }); await until(() => a.message(back.id) && a.message(one.id).reactions[toB], 'reply'); await a.react(back.id, '👍'); await a.edit(one.id, { text: 'Hallo #see und https://b.example' }); await a.remove(gone.id, { everyone: false }); await a.remove(off.id, { everyone: true }); await a.setSaved(pic.id, 'content://1'); await a.markRead(toB);
    const g = await a.createGroup([toB, c.me.pubkey], 'Runde'); await until(() => b.conversation(g), 'group'); await a.send(g, { text: 'an alle' }); await a.send(a.me.pubkey, { text: 'Notiz' }); const play = await a.invitePlay(toB, 'ttt'); await until(() => b.game(play.id)?.turn, 'game'); await b.playMove(play.id, b.game(play.id).engine.moves(b.game(play.id).state, 0)[0]); await until(() => a.game(play.id).turn, 'move');
    const todo = await a.addTodo({ text: one.text, from: { conv: toB, id: one.id } }); await a.tickTodo(todo, true); await a.addTodo({ text: 'offen' }); await a.removeTodo(await a.addTodo({ text: 'weg' }));
    const page = await a.saveDiary({ day: '2026-03-09', text: 'Ein Tag', style: { id: 'ring', size: 120 } }); await a.saveDiary({ ...page, text: 'Ein guter Tag' }); await a.removeDiary((await a.saveDiary({ text: 'weg' })).id);
    await until(() => !a.outbox.size, 'everything sent'); await pause(2500); s.reject = true; const wait = await a.send(toB, { text: 'wartet noch' }); await until(() => a.message(wait.id).status === 'failed', 'stuck'); a.stop();
    const bytes = await packed(a.mem), raw = new MemoryStore(); await unpack(raw, bytes, PASS);
    for (const t of ['contacts', 'groups', 'invites', 'self', 'favorites', 'likes', 'todos', 'diary', 'ops', 'outbox']) { const [x, y] = await Promise.all([a.mem.getAll(t), raw.getAll(t)]), sorted = list => list.map(({ _seen, ...r }) => JSON.parse(JSON.stringify(r))).sort((p, q) => p.id < q.id ? -1 : 1); assert.ok(x.length, t); assert.deepEqual(sorted(y), sorted(x), t); }
    const before = await a.mem.getAll('messages'), after = new Map((await raw.getAll('messages')).map(m => [m.id, m])); assert.equal(after.size, before.length);
    for (const x of before) { const { moved, ...y } = after.get(x.id); assert.deepEqual(JSON.parse(JSON.stringify(y)), JSON.parse(JSON.stringify(x)), x.text); assert.equal(!!moved, !!x.saved); }
    for (const t of ['seen', 'near', 'blobs']) assert.equal((await raw.getAll(t)).length, 0); assert.deepEqual((await raw.getAll('kv')).map(x => x.k).sort(), ['account', 'settings']);

    s.reject = false; const d = await restored(s, bytes); assert.equal(d.me.pubkey, a.me.pubkey); assert.equal(d.me.name, 'Anna'); assert.equal(d.displayName(toB), 'Benni'); assert.deepEqual([d.settings.imageQuality, d.settings.callLines, d.settings.callSqueeze], ['full', 2160, 'low']); assert.deepEqual(d.todos(), a.todos()); assert.deepEqual(d.diary(), a.diary()); assert.equal(d.diary()[0].text, 'Ein guter Tag'); assert.ok(d.isMuted(toB)); assert.equal(d.settings.noteText, false); assert.equal(d.settings.near, false, 'Bluetooth needs a permission here first'); assert.deepEqual(d.settings.languages, ['de']);
    await until(() => b.message(wait.id), 'waiting items go out from the new device'); await until(() => d.relays()[0].connected && [...d.relayMap.values()][0].synced, 'synced'); await pause(300);
    const list = await d.messages(toB), old = before.filter(m => m.conv === toB && !m.gone); assert.equal(list.length, old.length, 'nothing twice, removed items stay gone'); assert.ok(!d.message(gone.id)); assert.ok(d.message(off.id).deleted); assert.equal(d.game(play.id).moves.length, 1);
    await d.setSaved(pic.id, 'content://2'); assert.equal(d.message(pic.id).moved, undefined); await d.send(toB, { text: 'vom neuen' }); await until(() => b.byConv.get(fromA).at(-1).text === 'vom neuen', 'carries on writing');
    // The old device keeps running: two own devices
    const e = await user(s, '', { store: a.mem }); await until(() => e.byConv.get(toB)?.at(-1).text === 'vom neuen', 'old device'); await b.send(fromA, { text: 'an beide' }); await until(() => [d, e].every(m => m.byConv.get(toB).at(-1).text === 'an beide'), 'both'); [b, c, d, e].forEach(m => m.stop()); await s.close();
  });

  test('Calls in the history, their data volume and the servers for them', async () => {
    const call = msg({ kind: 'call', type: 'call', text: '', call: { video: true, how: 'end', secs: 65 }, data: { up: 2_000_000, down: 5_000_000 } }), turn = { url: 'turn:turn.example.org:3478', name: 'anna', pass: 'geheim' }, store = new MemoryStore();
    await unpack(store, await forge([account, ['self', { id: 'ich', v: 1, at: {}, stun: '', turn }], ['messages', call], ['messages', msg({ id: id(2), data: { up: 1, down: 1 } })], ['messages', { ...call, id: id(3), data: { up: -1, down: 0 } }]]), PASS);
    const all = new Map((await store.getAll('messages')).map(m => [m.id, m])), [self] = await store.getAll('self'); assert.deepEqual([all.get(id(1)).call, all.get(id(1)).data], [call.call, call.data]);
    assert.equal(all.get(id(2)).data, undefined, 'belongs to calls only'); assert.equal(all.get(id(3))?.data, undefined); assert.deepEqual([self.stun, self.turn], ['', turn]);
  });

  test('Bluetooth-only acquaintances come along; both devices carry on writing', async () => {
    const s = await startServer({ port: 0 }), air = new Air(), [a, b] = await Promise.all(['Anna', 'Ben'].map(n => user(s, n))); await s.close();
    for (const m of [a, b]) { await like(m, 'jazz'); await m.useRadio(air.radio()); await m.lightFire(); } const sparks = m => m.fire().people.filter(p => !p.contact); await until(() => [a, b].every(m => sparks(m).length), 'sparks');
    for (const m of [a, b]) m.giveHeart(sparks(m)[0].id, true); await until(() => a.near.has(known(a, b)) && b.near.has(known(b, a)), 'found'); const ben = known(a, b), anna = known(b, a); await a.send(ben, { text: 'eins' }); await until(() => b.byConv.get(anna)?.length, 'one');
    const d = await restored(s, await packed(a.mem)); assert.ok(d.nearOnly(ben)); assert.equal(d.displayName(ben), 'Ben'); await d.setSettings({ near: true }); await d.useRadio(air.radio()); await until(() => d.near.has(ben), 'new device nearby');
    await d.send(ben, { text: 'zwei' }); await until(() => b.byConv.get(anna).at(-1).text === 'zwei', 'two'); assert.equal(b.byConv.get(anna).at(-1).from, anna); await b.send(anna, { text: 'drei' }); await until(() => [a, d].every(m => m.byConv.get(ben).some(x => x.text === 'drei')), 'both'); [a, b, d].forEach(m => m.stop()); air.close();
  });

  test('Wrong password, foreign, damaged, truncated and newer file', async () => {
    const good = await forge([account]), store = new MemoryStore(), fails = (bytes, re, pass = PASS) => assert.rejects(unpack(store, bytes, pass), re);
    await fails(good, /password is wrong/, 'Drei grüne Birnen'); await fails(utf8ToBytes('hallo'), /isn’t an Accanto backup/); await fails(new Uint8Array(500), /isn’t an Accanto backup/); await fails(new Uint8Array(0), /isn’t an Accanto backup/); await fails(good.slice(0, 40), /damaged/); await fails(good.slice(0, -5), /damaged/);
    const bent = good.slice(); bent[bent.length - 3] ^= 1; await fails(bent, /damaged/); const head = good.slice(); head[52] ^= 1; await fails(head, /damaged/); await fails(await forge([account], { version: 2 }), /newer version/); for (const rounds of [1000, 4_000_000_000]) { const x = good.slice(); new DataView(x.buffer).setUint32(19, rounds); await fails(x, /damaged/); }
    await fails(await forge([['contacts', { id: id(1), v: 1 }]]), /damaged/); await fails(await forge([account, 'kein json']), /damaged/); await fails(await forge([account, `["messages","${'x'.repeat(1_100_000)}`]), /damaged/); await fails(await forge([['account', { sk: '0'.repeat(64), since: 1 }]]), /damaged/);
    assert.ok(empty(store), 'nothing is left behind after errors'); await unpack(store, await forge([account], { gzip: 0 }), PASS); assert.equal((await store.get('kv', 'account')).v.since, 1); await unpack(new MemoryStore(), good, PASS.normalize('NFD')); await assert.rejects(pack(store, 'zu kurz'), /10 characters/);
  });

  test('Restored data is foreign input: unknown and broken things stay out', async () => {
    const store = new MemoryStore(), c = { id: id(7), v: 3, at: { status: 2, name: 2, böse: 3, evil: 9 }, status: 'contact', name: 'x'.repeat(5000), evil: 1, _area: { at: 0 }, keys: [] };
    await unpack(store, await forge([account, ['kv', { k: 'x', v: 1 }], ['__proto__', { id: id(1) }], ['constructor', {}], ['seen', { id: id(1), ts: 1 }], ['blobs', { id: id(1), data: 'x' }], null, 7, ['messages'], ['messages', null],
      ['contacts', c], ['contacts', { id: 'nein', v: 1 }], ['contacts', { id: id(8), v: 1, _funk: { me: 'x', sk: 'y' }, theirs: 'Da' }], ['settings', { near: true, plainStyles: 'ja', fireMinutes: 60, relays: ['x'], styleTweaks: { ring: { size: 9999, ink: 'url(x)' } } }],
      ['messages', msg({ links: ['javascript:alert(1)'], text: 'Hallo https://a.example', tags: ['<b>'], file: { url: 'javascript:alert(1)' }, way: 'falsch', marks: ['wach', 'böse'], evil: 1, reactions: { __proto__: 'x', a: 'b' } })],
      ['messages', msg({ id: id(2), text: 5 })], ['messages', msg({ id: id(3), ts: -1 })], ['messages', msg({ id: 'kurz' })], ['messages', msg({ id: id(4), kind: 'file', type: 'image', text: '', mine: false, file: { url: 'https://a.example/x', mime: 'text/html', key: id(1), nonce: 'ab' } })], ['messages', { id: id(5), conv: me, ts: 1, gone: true, text: 'Rest' }],
      ['ops', { id: id(6), conv: me, kind: 99, from: me, ts: 1, targets: [], content: '' }], ['outbox', { id: id(6), conv: me, event: { id: id(6), kind: 14, content: 'gefälscht', tags: [], pubkey: me, created_at: 1, sig: id(1) + id(1) } }]]), PASS);
    const m = await store.get('messages', id(1)); assert.deepEqual(m.links, ['https://a.example/']); assert.deepEqual([m.tags, m.file, m.reactions, m.evil], [[], null, {}, undefined]); assert.equal(m.way, wayOf(m)); assert.deepEqual(m.marks, marksOf(m, true));
    assert.equal((await store.get('messages', id(4))).type, 'file', 'the type follows the file'); assert.deepEqual((await store.getAll('messages')).map(x => x.id).sort(), [id(1), id(4), id(5)]); assert.equal((await store.get('messages', id(5))).text, undefined);
    assert.deepEqual(await store.get('contacts', id(7)), { id: id(7), v: 3, at: { status: 2 }, status: 'contact', keys: [] }); assert.deepEqual(await store.get('contacts', id(8)), { id: id(8), v: 1, at: {}, theirs: 'Da' });
    for (const t of ['ops', 'outbox', 'seen', 'blobs']) assert.equal((await store.getAll(t)).length, 0, t); const { v } = await store.get('kv', 'settings'); assert.deepEqual(Object.keys(v).sort(), ['fireMinutes', 'styleTweaks']); assert.ok(v.styleTweaks.ring.size < 1000); assert.equal((await store.getAll('kv')).length, 2);
  });

  test('Only into an empty app; an aborted restore leaves nothing behind', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), bytes = await forge([account]); await assert.rejects(a.restore(bytes, PASS), /already set up/); assert.equal(a.me.name, 'Anna'); assert.ok(await a.mem.get('kv', 'account'));
    const store = new MemoryStore(), m = await new Messenger({ store, defaults: { relays: [s.relay], blossom: [] } }).start(), job = m.restore(bytes, PASS); await assert.rejects(m.createAccount('Neu'), /being restored/); await assert.rejects(m.restore(bytes, PASS), /being restored/); await job; assert.equal(m.me.pubkey, me);
    const half = new MemoryStore(); await half.put('kv', { k: 'halb', v: true }); await half.put('contacts', { id: id(1), v: 1, at: {}, status: 'contact' }); const n = await new Messenger({ store: half, defaults: { relays: [s.relay], blossom: [] } }).start(); assert.equal(n.me, null); assert.ok(empty(half)); assert.equal(n.contacts().length, 0);
    const bad = new MemoryStore(), o = await new Messenger({ store: bad, defaults: { relays: [s.relay], blossom: [] } }).start(); await assert.rejects(o.restore(bytes, 'falsches Kennwort')); await o.createAccount('Doch neu'); assert.equal(o.me.name, 'Doch neu'); [a, m, n, o].forEach(x => x.stop()); await s.close();
  });

  test('Reference into the gallery: if it hits a different picture here or none, it comes from the server', async () => {
    const right = new Uint8Array(900).fill(1), show = async (found, moved) => { const x = { id: `${Math.random()}`, type: 'image', saved: 'content://1', file: { mime: 'image/png', size: 900 }, moved }, ctx = { platform: { gallery: { read: async () => { if (found instanceof Error) throw found; return found; } } }, m: { fetchFile: async () => right } }; return (await (await fetch(await fileUrl(ctx, x))).arrayBuffer()).byteLength + ''; };
    assert.equal(await show(new Blob([new Uint8Array(5)]), true), '900'); assert.equal(await show(new Error('nicht deins'), true), '900'); assert.equal(await show(null, true), '900'); assert.equal(await show(new Blob([new Uint8Array(5)])), '5', 'what you edited yourself on the same device stays');
  });

  test('20,000 messages: swift and without a long pause for the UI', async () => {
    const store = new MemoryStore(); await store.put('kv', { k: 'account', v: { sk, since: 1 } }); const base = msg({ file: null, style: null, tags: [], replyTo: null, links: [], reactions: {}, editedAt: null, deleted: false, saved: null, status: 'sent', unread: false });
    for (let i = 1; i <= 20_000; i++) { const m = { ...base, id: bytesToHex(randomBytes(32)), ts: i, text: `Satz ${i} `.repeat(8) }; store.tables.messages.set(m.id, { ...m, way: wayOf(m), marks: [] }); }
    const fast = Object.assign(Object.create(store), { rows: [...store.tables.messages.values()].sort((x, y) => x.id < y.id ? -1 : 1), at: 0, async part(t, after, n) { if (t !== 'messages') return store.part(t, after, n); await pause(0); return this.rows.slice(this.at, this.at += n); } });
    let last = performance.now(), longest = 0; const watch = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; }, 5), t = Date.now(); const bytes = await pack(fast, PASS), out = new MemoryStore(); await unpack(out, bytes, PASS); clearInterval(watch);
    assert.equal((await out.ids(me)).length, 20_000); assert.ok(bytes.length < 4_000_000, `${bytes.length} bytes`); assert.ok(Date.now() - t < 20_000); assert.ok(longest < 1000, `${Math.round(longest)} ms pause`); console.log(`# ${bytes.length} bytes, ${Date.now() - t} ms, longest pause ${Math.round(longest)} ms`);
  });
});
