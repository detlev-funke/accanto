// End to end over a real WebSocket relay and a real Blossom server (dev/server.mjs).
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import * as channel from '../src/core/channel.js';
import { hexToBytes } from '../src/core/bytes.js';
import { Messenger } from '../src/core/messenger.js';
import * as nostr from '../src/core/nostr.js';
import { Relay } from '../src/core/relay.js';
import { MemoryStore } from './memory-store.mjs';
import { caughtUp, connect, got, inject, link, pair, pause, secretOf, texts, until, user, wrapsTo } from './helpers.mjs';

describe('Messenger', { concurrency: true }, () => {
  let s;
  before(async () => { s = await startServer({ port: 0 }); });
  after(() => s.close());

  test('Text with style, thread and link arrives; the relay holds nothing about the people', async () => {
    const own = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(own);
    const sent = await a.send(toB, { text: 'Hallo #Urlaub bahn.de', style: { id: 'mittelerde', size: 120 }, thread: 'planung' });
    const m = await got(b, sent.id);
    assert.deepEqual([m.text, m.tags, m.links, m.mine, m.from, m.conv], ['Hallo #Urlaub bahn.de', ['urlaub', 'planung'], ['https://bahn.de/'], false, fromA, fromA]);
    assert.equal(m.style.id, 'mittelerde'); assert.equal(m.style.size, 120);
    await got(a, sent.id, x => x.status === 'sent');
    assert.equal(b.displayName(fromA), 'Anna'); assert.equal(a.displayName(toB), 'Ben');
    assert.equal(b.conversation(fromA).unread, 1); await b.markRead(fromA); assert.equal(b.conversation(fromA).unread, 0);
    const events = [...own.events.values()], visible = JSON.stringify(events);
    for (const secret of [fromA, toB, 'Anna', 'Ben', 'Hallo', ...a.rows.invites.keys()]) assert.doesNotMatch(visible, new RegExp(`(?<![\\w+/])${secret}(?![\\w+/])`), `${secret} is readable on the relay`); // whole words: three letters like “Ben” also turn up by themselves in random base64
    assert.deepEqual([...new Set(events.map(e => e.kind))].sort(), [1059, 30078]);
    // Every envelope has its own sender, every vault belongs to exactly one account
    const wraps = events.filter(e => e.kind === 1059); assert.equal(new Set(wraps.map(e => e.pubkey)).size, wraps.length);
    assert.equal(new Set(events.filter(e => e.kind === 30078).map(e => e.pubkey)).size, 2);
    a.stop(); b.stop(); await own.close();
  });

  test('Invite: writing works at once, arrives as a request and is accepted', async () => {
    const [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), invite = await link(a, 'Stammtisch'), toA = a.me.pubkey, toB = b.me.pubkey;
    a.stop(); await b.join(invite, 'Meine Anna'); const hi = await b.send(toA, { text: 'Hallo' }); await got(b, hi.id, x => x.status === 'sent');
    assert.equal(b.displayName(toA), 'Meine Anna'); assert.ok(b.conversation(toA).waiting);
    const a2 = await user(s, '', { store: a.mem }); await got(a2, hi.id);
    assert.deepEqual(a2.conversations().map(c => [c.id, c.name, c.accepted]), [[toB, 'Ben', false]]); assert.equal(a2.isContact(toB), false);
    assert.deepEqual(a2.invites().map(i => [i.label, i.joined]), [['Stammtisch', 1]]);
    await a2.acceptConversation(toB); await until(() => !b.conversation(toA).waiting, 'accepted'); assert.equal(b.theirName(toA), 'Anna');
    await assert.rejects(a2.join(invite), /your own/);
  });

  test('Nothing gets through without a valid invite', async () => {
    const [a, b, c] = await Promise.all([user(s, 'Anna'), user(s, 'Bot'), user(s, 'Cem')]), old = await link(a), open = await link(a);
    await a.revokeInvite(old.secret); await b.join(old); await b.join({ ...open, secret: channel.newSecret() });
    const spam = await b.send(a.me.pubkey, { text: 'Schau mal https://spam.example' }); await got(b, spam.id, x => x.status === 'sent');
    await c.join(open); await until(() => a.contact(c.me.pubkey), 'real request');
    assert.deepEqual(a.conversations().map(x => x.name), ['Cem']); assert.ok(!JSON.stringify(Object.values(a.mem.tables).map(t => [...t.values()])).includes('spam'));
  });

  test('Revoked invite: connected people stay, new ones do not', async () => {
    const [a, b, c] = await Promise.all([user(s, 'Anna'), user(s, 'Ben'), user(s, 'Cem')]), invite = await link(a);
    await b.join(invite); await until(() => a.contact(b.me.pubkey), 'Ben'); await a.revokeInvite(invite.secret); await pause(80);
    await c.join(invite); const m = await b.send(a.me.pubkey, { text: 'noch da' }); await got(a, m.id); await pause(100); assert.equal(a.contact(c.me.pubkey), undefined);
  });

  test('Removing: the person no longer gets through, only with a new invite', async () => {
    const [a, b, toB, fromA] = await pair(s); const m = await a.send(toB, { text: 'alt' }); await got(b, m.id);
    await a.removeContact(toB); assert.equal(a.conversation(toB), null); assert.equal(a.mem.tables.messages.size, 0);
    assert.ok(!JSON.stringify([...a.mem.tables.contacts.values()]).includes('Ben')); await pause(80);
    const lost = await b.send(fromA, { text: 'Hallo?' }); await got(b, lost.id, x => x.status === 'sent'); await pause(150); assert.equal(a.message(lost.id), null);
    await pause(1000); await b.join(await link(a)); const back = await b.send(fromA, { text: 'wieder da' }); await got(a, back.id);
    assert.equal(a.conversation(toB).accepted, false); assert.deepEqual(await texts(a, toB), ['wieder da']);
  });

  test('Both invite each other', async () => {
    const [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), [ia, ib] = [await link(a), await link(b)];
    await Promise.all([a.join(ib), b.join(ia)]); await until(() => a.contact(b.me.pubkey)?.keys.length === 2 && b.contact(a.me.pubkey)?.keys.length === 2, 'both secrets');
    assert.ok(a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey));
    const x = await a.send(b.me.pubkey, { text: 'x' }), y = await b.send(a.me.pubkey, { text: 'y' }); await got(b, x.id); await got(a, y.id);
  });

  test('Reply, edit, react, delete for everyone', async () => {
    const [a, b, toB, fromA] = await pair(s);
    const m1 = await a.send(toB, { text: 'Erste #eins', thread: 'fest' }); await got(b, m1.id);
    const r = await b.send(fromA, { text: 'Antwort', replyTo: m1.id });
    assert.equal((await got(a, r.id)).replyTo, m1.id);
    await a.edit(m1.id, { text: 'Zweite #zwei' }); await a.edit(m1.id, { text: 'Dritte #drei' });
    const e = await got(b, m1.id, x => x.text.startsWith('Dritte'));
    assert.deepEqual(e.tags, ['drei', 'fest']); assert.ok(e.editedAt);
    await b.react(m1.id, '❤️'); await b.react(m1.id, '😂');
    await got(a, m1.id, x => x.reactions[toB] === '😂');
    await b.react(m1.id, null); await got(a, m1.id, x => !x.reactions[toB]);
    await assert.rejects(b.edit(m1.id, { text: 'fremd' })); await assert.rejects(b.remove(m1.id, { everyone: true }));
    await a.remove(m1.id, { everyone: true });
    const d = await got(b, m1.id, x => x.deleted);
    assert.equal(d.text, ''); assert.deepEqual((await b.search('dritte')).messages, []);
    // Someone else editing/deleting (B forges for A) has no effect
    const m2 = await a.send(toB, { text: 'Bleibt' }); await got(b, m2.id);
    await inject(s, b, secretOf(b, fromA), ...[5, 1010].map(kind => ({ kind, content: 'gefälscht', tags: [['p', fromA], ['e', m2.id]] })));
    const last = await b.send(fromA, { text: 'Marke' }); await got(a, last.id);
    assert.equal(a.message(m2.id).text, 'Bleibt'); assert.equal(a.message(m2.id).deleted, false);
  });

  test('Chat in a game: marked with the game, everything else stays outside, junk is ignored', async () => {
    const [a, b, toB, toA] = await pair(s), g = await a.invitePlay(toB, 'chess'); await got(b, g.id);
    const said = await a.send(toB, { text: 'Dein Zug! #abend', play: g.id }), other = await a.send(toB, { text: 'Und sonst?' }), pic = await a.sendFile(toB, { bytes: new Uint8Array(20), mime: 'image/png', play: g.id });
    for (const x of [said, other, pic]) await got(b, x.id);
    assert.deepEqual([said, other, pic].map(x => b.message(x.id).play), [g.id, undefined, g.id]); assert.deepEqual(b.message(said.id).tags, ['abend'], 'the game is not a hashtag');
    await b.markRead(toA, undefined, g.id); assert.deepEqual([said, other, pic].map(x => b.message(x.id).unread), [false, true, false], 'in the game only its own counts as read');
    await a.edit(said.id, { text: 'Dein Zug!' }); await until(() => b.message(said.id).editedAt, 'edited'); assert.equal(b.message(said.id).play, g.id);
    const bad = await a.send(toB, { text: 'x', play: 'schach' }); assert.equal((await got(b, bad.id)).play, undefined);
  });

  test('Files: encrypted on the server, verified, metadata, deleting cleans up', async () => {
    const [a, b, toB] = await pair(s);
    const bytes = crypto.getRandomValues(new Uint8Array(50_000));
    const img = await a.sendFile(toB, { bytes, mime: 'image/jpeg', name: 'See.jpg', w: 800, h: 600, thread: 'urlaub' });
    const m = structuredClone(await got(b, img.id));
    assert.deepEqual([m.type, m.file.w, m.file.h, m.file.name, m.file.size, m.tags], ['image', 800, 600, 'See.jpg', 50_000, ['urlaub']]);
    const more = await a.sendFile(toB, { bytes: bytes.slice(0, 9), mime: 'text/plain', name: 'a.txt', thread: 'urlaub', hashtags: ['Meer', 'urlaub'] });
    assert.deepEqual((await got(b, more.id)).tags, ['urlaub', 'meer'], 'thread and hashtags of the text, each only once');
    assert.deepEqual(await b.fetchFile(m), bytes);
    const blob = s.blobs.get(m.file.x); assert.ok(!blob.equals(Buffer.from(bytes)));
    const voice = await a.sendFile(toB, { bytes, mime: 'audio/mp4', duration: 4.2, waveform: [0, 50, 100] });
    const v = await got(b, voice.id); assert.deepEqual([v.type, v.file.duration, v.file.waveform], ['audio', 4.2, [0, 50, 100]]);
    assert.equal((await b.media({ type: 'image' })).length, 1); assert.equal((await b.media({ type: 'audio' })).length, 1);
    s.blobs.set(m.file.x, Buffer.from(blob).fill(1, 0, 4)); await assert.rejects(b.fetchFile(m), /damaged/);
    await a.remove(img.id, { everyone: true }); await got(b, img.id, x => x.deleted && !x.file);
    await until(() => !s.blobs.has(m.file.x), 'file deleted');
  });

  test('Planted content: wrong sender, wrong recipient, impossible time', async () => {
    const [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'), K = secretOf(b, fromA), sk = nostr.decodeSecret(c.me.nsec);
    const hi = await a.send(toB, { text: 'echt' }); await got(b, hi.id);
    const original = channel.open(wrapsTo(s, K).find(w => channel.open(w, K).id === hi.id), K);
    await inject(s, b, K, nostr.signEvent({ kind: 14, content: 'von Cem', tags: [['p', fromA]] }, sk), { kind: 14, content: 'an jemand anderen', tags: [['p', c.me.pubkey]] },
      { ...original, content: 'verändert' }, { kind: 14, content: 'uralt', tags: [['p', fromA]], created_at: 1.5 }, { kind: 14, content: 'minus', tags: [['p', fromA]], created_at: -1 });
    const last = await b.send(fromA, { text: 'gut' }); await got(a, last.id); assert.deepEqual(await texts(a, toB), ['echt', 'gut']);
  });

  test('Group: everyone reads everything, even without being contacts; renaming reaches everyone', async () => {
    const [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const toC = c.me.pubkey;
    await a.renameContact(toC, 'Der Nervige');
    const g = await a.createGroup([toB, toC], 'Wandern'); await until(() => b.conversation(g) && c.conversation(g), 'group arrived');
    const m1 = await a.send(g, { text: 'Hallo zusammen' }); await got(b, m1.id); await got(c, m1.id);
    assert.deepEqual([b.conversation(g).name, b.conversation(g).peers.length, b.conversation(g).accepted], ['Wandern', 2, true]);
    assert.equal(b.displayName(toC), 'Cem', 'Anna\'s own name for Cem stays with her');
    const m2 = await c.send(g, { text: 'Hi' }); await got(a, m2.id); await got(b, m2.id); await got(c, m2.id, x => x.status === 'sent');
    assert.deepEqual(await texts(b, g), ['Hallo zusammen', 'Hi']); assert.deepEqual(await texts(b, fromA), []);
    assert.equal(wrapsTo(s, secretOf(a, g)).length, 2, 'one envelope per message, no matter how many read along');
    await b.renameGroup(g, 'Bergziegen'); await until(() => a.conversation(g).name === 'Bergziegen' && c.conversation(g).name === 'Bergziegen', 'renamed');
    await c.setName('Cemal'); await until(() => b.displayName(toC) === 'Cemal' && a.theirName(toC) === 'Cemal', 'new name'); assert.equal(a.displayName(toC), 'Der Nervige');
    // Whoever leaves gets nothing more, and the group does not come back
    await c.deleteConversation(g); const m3 = await a.send(g, { text: 'Tschüss' }); await got(b, m3.id); await pause(100); assert.equal(c.message(m3.id), null); assert.equal(c.conversation(g), null);
    // Someone else's hand in the group channel: a member cannot write in the name of another
    const forged = channel.open(wrapsTo(s, secretOf(a, g))[0], secretOf(a, g)); await inject(s, b, secretOf(a, g), { ...forged, content: 'gefälscht' });
  });

  test('Group: everyone sees how far the others have read, only mutually', async () => {
    const [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const toC = c.me.pubkey;
    const g = await a.createGroup([toB, toC], 'Lesekreis'); await until(() => b.conversation(g) && c.conversation(g), 'group');
    const one = await a.send(g, { text: 'eins' }); await got(b, one.id); await got(c, one.id); assert.deepEqual(c.readers(g), {});
    await b.markRead(g); await until(() => c.readers(g)[toB] === one.ts, 'Cem sees that Ben has read what Anna wrote'); await until(() => a.readers(g)[toB] === one.ts, 'so does Anna');
    await pause(1000); const two = await a.send(g, { text: 'zwei' }); await got(b, two.id); await got(c, two.id); assert.equal(c.readers(g)[toB], one.ts, 'arrived is not read');
    await b.setSettings({ receipts: false }); await b.markRead(g); await pause(300); assert.equal(a.readers(g)[toB], one.ts, 'read quietly'); assert.deepEqual(b.readers(g), {}, 'whoever says nothing sees nothing');
    await c.markRead(g); await until(() => a.readers(g)[toC] === two.ts, 'Cem has read both');
    a.stop(); const again = await user(s, '', { store: a.mem }); assert.deepEqual(again.readers(g), { [toB]: one.ts, [toC]: two.ts }, 'still known after a restart');
    assert.deepEqual(b.readers(fromA), {}, 'only in groups');
  });

  test('A message from one group cannot be transplanted into another', async () => {
    const [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'); await connect(a, c);
    const [g, h] = [await a.createGroup([toB, c.me.pubkey], 'Eins'), await a.createGroup([toB, c.me.pubkey], 'Zwei')]; await until(() => b.conversation(g) && b.conversation(h) && c.conversation(h), 'groups');
    const m = await a.send(g, { text: 'nur für Eins' }); await got(c, m.id); const K = secretOf(b, g), event = wrapsTo(s, K).map(w => channel.open(w, K)).find(e => e.id === m.id);
    const c2 = c; await c2.remove(m.id, { everyone: false }); await inject(s, b, secretOf(b, h), event); await inject(s, b, secretOf(b, fromA), event);
    const mark = await b.send(h, { text: 'Marke' }); await got(c, mark.id); assert.deepEqual(await texts(c, h), ['Marke']); assert.deepEqual(await texts(a, toB), []);
  });

  test('Sending a request from within the group: only that person can read it', async () => {
    const [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const toC = c.me.pubkey;
    const g = await a.createGroup([toB, toC], 'Wandern'); await until(() => b.conversation(g) && c.conversation(g), 'group');
    await b.askMember(toC); assert.ok(b.asked(toC)); await until(() => c.contact(toB), 'request at Cem');
    assert.equal(c.conversation(toB).accepted, false); assert.equal(c.displayName(toB), 'Ben'); assert.equal(a.contact(toC).keys.length, 1);
    await c.acceptConversation(toB); await until(() => b.isContact(toC) && !b.conversation(toC).waiting, 'connected'); assert.equal(b.asked(toC), undefined);
    const m = await c.send(toB, { text: 'direkt' }); await got(b, m.id); assert.deepEqual(await texts(b, toC), ['direkt']); assert.equal(a.message(m.id), null); assert.ok(fromA);
  });

  test('Blocking: nothing arrives; unblocking reconnects and catches up', async () => {
    const [a, b, toB, fromA] = await pair(s); const m1 = await b.send(fromA, { text: 'vorher' }); await got(a, m1.id);
    await a.block(toB); assert.equal(a.conversations().length, 0); await pause(1100); const bad = await b.send(fromA, { text: 'Hallo?' }); await got(b, bad.id, x => x.status === 'sent');
    await b.join(await link(a)); await pause(400); assert.equal(a.message(bad.id), null); assert.deepEqual(a.conversations(), []);
    await a.unblock(toB); const ok = await b.send(fromA, { text: 'nachher' }); await got(a, ok.id); await got(a, bad.id); assert.deepEqual(await texts(a, toB), ['vorher', 'Hallo?', 'nachher']);
  });

  test('New device: name, contacts, groups, invites and history come by themselves', async () => {
    const [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); await a.renameContact(toB, 'Benni'); await a.newInvite('Verein');
    const g = await a.createGroup([toB, c.me.pubkey], 'Wandern'); await until(() => b.conversation(g), 'group');
    const m1 = await a.send(toB, { text: 'eins' }), m2 = await a.send(toB, { text: 'zwei' }), m3 = await a.send(toB, { text: 'drei' }); await got(b, m3.id);
    const r = await b.send(fromA, { text: 'vier' }); await got(a, r.id); const inGroup = await b.send(g, { text: 'Gruppe!' }); await got(a, inGroup.id);
    await a.edit(m1.id, { text: 'EINS' }); await a.remove(m2.id, { everyone: true }); await a.react(r.id, '👍'); await got(b, r.id, x => x.reactions[fromA]);
    await until(() => !a.outbox.size, 'everything delivered');
    const a2 = await user(s, '', { nsec: a.me.nsec }); assert.equal(a2.me.name, 'Anna');
    await until(async () => (await texts(a2, toB)).join() === 'EINS,†,drei,vier' && a2.message(r.id).reactions[fromA] && a2.message(inGroup.id), 'history on the new device');
    assert.deepEqual([a2.displayName(toB), a2.conversation(g).name, a2.contacts().length], ['Benni', 'Wandern', 2]); assert.ok(a2.invites().some(i => i.label === 'Verein'));
    assert.deepEqual([a2.message(m1.id).mine, a2.message(r.id).mine], [true, false]);
    // From now on both devices run side by side
    const live = await a2.send(toB, { text: 'vom Zweitgerät' }); await got(a, live.id); await got(b, live.id); await a.renameGroup(g, 'Klettern'); await until(() => a2.conversation(g).name === 'Klettern', 'renamed');
    await a2.removeContact(c.me.pubkey); await until(() => !a.contact(c.me.pubkey), 'removed everywhere');
    a.stop(); const again = await user(s, '', { store: a.mem }); assert.deepEqual(await texts(again, toB), ['EINS', '†', 'drei', 'vier', 'vom Zweitgerät']);
  });

  test('Both own devices see a new request; accepted on one counts on both', async () => {
    const [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), a2 = await user(s, '', { nsec: a.me.nsec }), invite = await link(a2); await until(() => a.invites().length, 'invite synced');
    await b.join(invite); const toB = b.me.pubkey; await until(() => a.contact(toB) && a2.contact(toB), 'on both'); await a.acceptConversation(toB); await until(() => a2.isContact(toB), 'accepted');
    assert.deepEqual(a.contact(toB).keys, a2.contact(toB).keys); const m = await b.send(a.me.pubkey, { text: 'hi' }); await got(a, m.id); await got(a2, m.id);
    const wrong = await a.send(toB, { text: 'von Gerät 1' }); assert.equal((await got(a2, wrong.id)).mine, true);
  });

  test('Notes to myself reach the other device', async () => {
    const a = await user(s, 'Anna'), a2 = await user(s, '', { nsec: a.me.nsec }), m = await a.send(a.me.pubkey, { text: 'Milch' }); await got(a, m.id, x => x.status === 'sent'); await got(a2, m.id); assert.equal(a2.conversations()[0].name, 'Notes to self');
  });

  test('Deleting only for me survives another reload', async () => {
    const [a, b, toB, fromA] = await pair(s);
    const m1 = await a.send(toB, { text: 'weg damit' }); await got(b, m1.id);
    await b.remove(m1.id, { everyone: false }); b.stop();
    await b.mem.clear.call({ tables: { seen: b.mem.tables.seen, x: { clear() {} } } }); // Relay delivers everything once more
    const b2 = await user(s, '', { store: b.mem });
    const m2 = await a.send(toB, { text: 'neu' }); await got(b2, m2.id);
    assert.deepEqual(await texts(b2, fromA), ['neu']); assert.equal(a.message(m1.id).text, 'weg damit');
  });

  test('Subtopics arrive, count as read in the thread above and are in the overview of all tags', async () => {
    const [a, b, toB, toA] = await pair(s);
    const m = await a.send(toB, { text: 'Neues #Politik/China' }), n = await a.send(toB, { text: 'ohne Zeichen', thread: 'politik/usa' }); await got(b, m.id); await got(b, n.id);
    assert.deepEqual([m, n].map(x => b.message(x.id).tags), [['politik/china'], ['politik/usa']]);
    const [top, ...rest] = await b.allTags(); assert.deepEqual([top.tag, top.n, [...top.convs], top.sub.map(x => x.tag), rest.length], ['politik', 2, [[toA, 2]], ['politik/china', 'politik/usa'], 0]);
    await until(() => b.conversation(toA).unread === 2, 'both unread'); await b.markRead(toA, 'politik'); assert.equal(b.conversation(toA).unread, 0);
  });

  test('Formatted messages: marked as such, code holds no hashtags or links, editing keeps or drops it', async () => {
    const [a, b, toB] = await pair(s), text = '**Neu** #release\n```c\n#include <x>\n// https://code.example/a\n```', one = await a.send(toB, { text, md: true }), two = await a.send(toB, { text: '*lach* #spass' });
    const x = await got(b, one.id); assert.deepEqual([x.md, x.tags, x.links, x.text], [true, ['release'], [], text]); assert.equal((await got(b, two.id)).md, undefined);
    await a.edit(one.id, { text: 'schlicht' }); await got(b, one.id, y => y.text === 'schlicht' && !y.md && !y.tags.length);
    await a.edit(two.id, { text: '`#kein` _ja_', md: true }); await got(b, two.id, y => y.md && !y.tags.length);
    b.stop(); assert.equal((await user(s, '', { store: b.mem }).then(async m => (await m.messages(a.me.pubkey)).find(y => y.id === two.id))).md, true);
  });
  test('Large groups: one receipt for everything read, the next one later', async () => {
    const [a, b, toB] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); for (const x of [a, b, c]) { x.small = 2; x.wideEvery = 2500; }
    const g = await a.createGroup([toB, c.me.pubkey], 'Alle'), sent = []; await until(() => b.conversation(g) && c.conversation(g), 'group');
    for (const text of ['eins', 'zwei', 'drei']) sent.push(await a.send(g, { text })); await got(b, sent[2].id); await got(c, sent[2].id);
    const K = secretOf(a, g), receipts = () => wrapsTo(s, K).map(w => channel.open(w, K)).filter(e => e?.kind === 1015), before = receipts().length; assert.equal(before, 0, 'nobody says delivered');
    await b.markRead(g); await until(() => c.readers(g)[toB] === sent[2].ts && a.readers(g)[toB] === sent[2].ts, 'all three at once'); assert.equal(receipts().length, 1);
    assert.ok(sent.every(m => a.readUpTo(a.message(m.id), toB)) && !a.readUpTo(a.message(sent[0].id), c.me.pubkey));
    const four = await a.send(g, { text: 'vier' }), five = await a.send(g, { text: 'fünf' }); await got(b, four.id); await b.markRead(g); await got(b, five.id); await b.markRead(g); await pause(900); assert.equal(receipts().length, 1, 'not yet');
    await until(() => a.readers(g)[toB] === five.ts, 'then together', 6000); assert.equal(receipts().length, 2);
    await c.setSettings({ receipts: false }); await c.markRead(g); await pause(2300); assert.equal(receipts().length, 2, 'read quietly');
  });
  test('Tagging afterwards: also messages from others, the newest list counts, tags in the text stay', async () => {
    const [a, b, toB] = await pair(s), one = await a.send(toB, { text: 'Zelt #urlaub' }), two = await a.send(toB, { text: 'Kocher', thread: 'alt' }); await got(b, one.id); await got(b, two.id);
    await b.tag([one.id, two.id], { add: ['#Packliste'], remove: ['alt', 'urlaub'] });
    await got(a, one.id, x => x.tags.join() === 'urlaub,packliste'); await got(a, two.id, x => x.tags.join() === 'packliste');
    assert.deepEqual((await a.usedTags(toB)).sort(), ['packliste', 'urlaub']);
    await a.tag([two.id], { add: ['küche', 'nicht gültig!'], remove: [] }); await got(b, two.id, x => x.tags.join() === 'packliste,küche');
    await b.tag([two.id], { remove: ['packliste'] }); await got(a, two.id, x => x.tags.join() === 'küche');
    await a.edit(two.id, { text: 'Gaskocher #feuer' }); await got(b, two.id, x => x.text.startsWith('Gas') && x.tags.toSorted().join() === 'feuer,küche');
    a.stop(); const again = await user(s, '', { store: a.mem }); assert.deepEqual((await again.messages(toB)).at(-1).tags.toSorted(), ['feuer', 'küche']);
  });
  test('Read per thread', async () => {
    const [a, b, toB, fromA] = await pair(s);
    await a.send(toB, { text: 'im Chat' }); const m = await a.send(toB, { text: 'im Thread', thread: 'fest' }); await got(b, m.id);
    await until(() => b.conversation(fromA).unread === 2, 'both unread');
    await b.markRead(fromA, 'fest'); assert.equal(b.conversation(fromA).unread, 1);
  });

  test('Search: partial words, several words, contacts', async () => {
    const [a, , toB] = await pair(s);
    await a.renameContact(toB, 'Jürgen Groß');
    for (const text of ['Wir treffen uns am Hauptbahnhof', 'Die Straßenbahn fährt um 8', 'Nichts']) await a.send(toB, { text });
    const find = async q => (await a.search(q)).messages.map(m => m.text);
    assert.equal((await find('bahn')).length, 2); assert.deepEqual(await find('BAHN strass'), ['Die Straßenbahn fährt um 8']); assert.deepEqual(await find(' '), []);
    assert.equal((await a.search('jurg gros')).conversations.length, 1);
  });
});

describe('Connection', { concurrency: true }, () => {
  test('Connection lost: message waits and arrives after reconnecting', async () => {
    const s = await startServer({ port: 0 }); const [a, b, toB] = await pair(s);
    const { port } = s; a.stopped = false; await s.close();
    await until(() => !a.relays()[0].connected, 'disconnected');
    const m = await a.send(toB, { text: 'offline geschrieben' });
    assert.equal(a.message(m.id).status, 'pending');
    const s2 = await startServer({ port }); await Promise.all([a.wake(), b.wake()]);
    await got(b, m.id, () => true); await got(a, m.id, x => x.status === 'sent');
    a.stop(); b.stop(); await s2.close();
  });
  test('Rejected: status “failed”, sending again delivers', async () => {
    const s = await startServer({ port: 0 }); const [a, b, toB] = await pair(s);
    s.reject = true;
    const m = await a.send(toB, { text: 'zweiter Versuch' }); await got(a, m.id, x => x.status === 'failed');
    s.reject = false; a.retry();
    await got(b, m.id); await got(a, m.id, x => x.status === 'sent');
    a.stop(); b.stop(); await s.close();
  });
  test('Relay with required authentication (NIP-42): authenticates with a throwaway key, never with the account', async () => {
    const s = await startServer({ port: 0, requireAuth: true }); const [a, b, toB, fromA] = await pair(s);
    const names = [...s.clients].map(c => c.authed); assert.ok(names.length && names.every(n => n && ![toB, fromA].includes(n))); assert.equal(new Set(names).size, names.length);
    const m = await a.send(toB, { text: 'angemeldet' }); await got(b, m.id);
    a.stop(); b.stop(); await s.close();
  });
});

// Cases from the code review and around syncing
describe('Robustness', { concurrency: true }, () => {
  const servers = async n => Promise.all(Array.from({ length: n }, () => startServer({ port: 0 })));
  const done = async (users, list) => { users.forEach(m => m.stop()); await Promise.all(list.map(x => x.close())); };
  const vault = s => [...s.events.values()].filter(e => e.kind === 30078);

  test('Different relays: the link names mine, and a move gets around', async () => {
    const [s1, s2, s3] = await servers(3), a = await user(s1, 'Anna'), b = await user(s2, 'Ben'); await a.setSettings({ relays: [s3.relay] }); await until(() => a.relays()[0].connected, 's3');
    const invite = await link(a), toB = b.me.pubkey, toA = a.me.pubkey; assert.deepEqual(invite.relays, [s3.relay]); await b.join(invite);
    await until(() => a.contact(toB), 'request'); await a.acceptConversation(toB); const m = await a.send(toB, { text: 'hin' }); await got(b, m.id); const r = await b.send(toA, { text: 'zurück' }); await got(a, r.id);
    await a.setSettings({ relays: [s1.relay] }); await until(() => b.contact(toA).relays.join() === s1.relay, 'move known'); const n = await b.send(toA, { text: 'neu' }); await got(a, n.id);
    await pause(1100); await a.setSettings({ relays: [s3.relay] }); await until(() => b.contact(toA).relays.join() === s3.relay && vault(s3).length >= 3, 'vault on s3');
    // A new device only knows the usual relays (here s1) and still finds the way
    const a2 = await user(s1, '', { nsec: a.me.nsec }); assert.deepEqual(a2.settings.relays, [s3.relay]); await until(() => a2.isContact(toB), 'contact'); await got(a2, r.id);
    await done([a, a2, b], [s1, s2, s3]);
  });

  test('Changed offline on both devices: both changes are kept', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s), a2 = await user(s, '', { nsec: a.me.nsec }); await until(() => a2.isContact(toB), 'synced'); b.stop(); const { port } = s, saved = [...s.events.values()]; await s.close();
    await until(() => !a.relays()[0].connected && !a2.relays()[0].connected, 'disconnected'); await a.renameContact(toB, 'Benni'); await a.newInvite('von 1'); await a2.block(toB); await a2.newInvite('von 2');
    const back = await startServer({ port }); saved.forEach(e => back.events.set(e.id, e)); await Promise.all([a.wake(), a2.wake()]);
    for (const m of [a, a2]) await until(() => m.contact(toB).status === 'blocked' && m.contact(toB).name === 'Benni' && ['von 1', 'von 2'].every(l => m.invites().some(i => i.label === l)), 'merged');
    await caughtUp(a2, a); await pause(200); const ids = [...back.events.keys()].join(); await pause(400); assert.equal([...back.events.keys()].join(), ids, 'no back and forth'); await done([a, a2], [back]);
  });

  test('Relay has forgotten everything: the vault is filled up there', async () => {
    const [s] = await servers(1), [a, b] = await pair(s); await pause(150); const before = vault(s).length, { port } = s; await s.close(); const back = await startServer({ port }); await Promise.all([a.wake(), b.wake()]);
    await until(() => vault(back).length === before, 'vault back again'); await done([a, b], [back]);
  });

  test('Signing in without a reachable server fails instead of creating an empty account', async () => {
    const [s] = await servers(1), a = await user(s, 'Anna'), { nsec } = a.me; a.stop(); await s.close();
    const m = await new Messenger({ store: new MemoryStore(), defaults: { relays: [s.relay], blossom: [] } }).start(); await assert.rejects(m.importAccount(nsec), /reach any server/); assert.equal(m.me, null); m.stop();
  });

  test('New device processes the old request before the contact: they stay accepted', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s); await pause(150); a.stop(); b.stop();
    // One relay only knows profile and invite, the other one with the contact is only reachable later
    const [slow, full] = await servers(2), { port } = full; await full.close();
    const inbox = new Set([...a.rows.invites.keys()].map(id => channel.address(hexToBytes(id)))), contact = Buffer.from(nostr.deriveKey(nostr.deriveKey(nostr.decodeSecret(a.me.nsec), 'accanto/ablage'), `contacts:${toB}`)).toString('hex');
    for (const e of s.events.values()) if (e.kind === 1059 ? inbox.has(e.tags[0][1]) : e.tags[0][1] !== contact) slow.events.set(e.id, e);
    const a2 = await user(slow, '', { nsec: a.me.nsec, relays: [slow.relay, full.relay] }); await until(() => a2.contact(toB)?.status === 'request', 'seen as a request');
    const back = await startServer({ port }); for (const e of s.events.values()) back.events.set(e.id, e); a2.wake();
    await until(() => a2.isContact(toB), 'contact counts'); await pause(150); assert.ok(a2.isContact(toB));
    const rows = x => [...x.events.values()].find(e => e.tags[0][1] === contact)?.created_at; await until(() => rows(slow) && rows(slow) === rows(back), 'both relays in the same state'); await done([a2], [s, slow, back]);
  });

  test('A closed subscription is renewed', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s);
    b.relayMap.get(s.relay).resubscribe = 50;
    for (const c of s.clients) for (const id of [...c.subs.keys()]) { c.subs.delete(id); c.send(JSON.stringify(['CLOSED', id, 'error: Leerlauf'])); }
    const m = await a.send(toB, { text: 'noch da?' }); await got(b, m.id); await done([a, b], [s]);
  });

  test('Relay with swapped content cannot suppress a real message', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s); b.stop();
    const m = await a.send(toB, { text: 'echt' }); await got(a, m.id, x => x.status === 'sent');
    const [evil] = await servers(1);
    for (const e of s.events.values()) if (e.kind === 1059) evil.events.set(e.id, { ...e, content: 'x' });
    await b.mem.clear.call({ tables: { a: b.mem.tables.seen, b: b.mem.tables.messages } });
    const kv = b.mem.tables.kv; for (const k of [...kv.keys()]) if (k.startsWith('sync:')) kv.delete(k);
    const b3 = await user(evil, '', { store: b.mem }); await pause(200);
    await b3.setSettings({ relays: [evil.relay, s.relay] }); await got(b3, m.id); await done([a, b3], [s, evil]);
  });

  test('Times of all edits: kept in any order, without the earlier texts, gone after deleting', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), m1 = await a.send(toB, { text: 'eins' }); await got(b, m1.id); assert.deepEqual(a.editTimes(m1.id), []);
    for (const text of ['zwei', 'drei', 'vier']) await a.edit(m1.id, { text });
    await got(b, m1.id, x => x.text === 'vier'); await until(() => b.editTimes(m1.id).length === 3, 'all times');
    const times = a.editTimes(m1.id); assert.equal(times.length, 3); assert.deepEqual(times, [...times].sort((x, y) => x - y)); assert.deepEqual(b.editTimes(m1.id), times); assert.equal(times.at(-1), b.message(m1.id).editedAt);
    const edits = async m => (await m.mem.getAll('ops')).filter(o => o.targets.includes(m1.id) && o.kind === 1010);
    for (const m of [a, b]) { const kept = await edits(m); assert.equal(kept.length, 1); assert.deepEqual([kept[0].content, kept[0].was], ['vier', times.slice(0, 2)]); }
    b.stop(); const back = await user(s, '', { store: b.mem }); await pause(300); assert.deepEqual(back.editTimes(m1.id), times, 'after a restart, nothing twice');
    const a2 = await user(s, '', { nsec: a.me.nsec }); await got(a2, m1.id, x => x.text === 'vier'); await until(() => a2.editTimes(m1.id).length === 3, 'second device, newest first'); assert.deepEqual(a2.editTimes(m1.id), times);
    await a.remove(m1.id, { everyone: true }); await got(back, m1.id, x => x.deleted); assert.deepEqual(back.editTimes(m1.id), []); assert.ok((await edits(back)).every(o => !o.content && !o.was?.length));
    await s.close();
  });

  test('Deleting for everyone also reaches own devices and takes waiting edits with it', async () => {
    const [s1, s2] = await servers(2), a = await user(s1, 'Anna'), b = await user(s2, 'Ben'), toB = b.me.pubkey;
    await a.join(channel.decodeInvite(channel.encodeInvite({ pubkey: toB, secret: await b.newInvite(''), relays: [s2.relay] }))); await until(() => b.contact(a.me.pubkey), 'request'); await b.acceptConversation(a.me.pubkey); await pause(150);
    const phone = await user(s1, '', { nsec: a.me.nsec }); await until(() => phone.isContact(toB), 'contact'); s2.reject = true;
    const m = await a.send(toB, { text: 'peinlich' }); await got(phone, m.id); await a.edit(m.id, { text: 'noch peinlicher' });
    await got(a, m.id, x => x.status === 'failed'); await a.remove(m.id, { everyone: true }); s2.reject = false; a.retry();
    await got(phone, m.id, x => x.deleted); await until(() => !a.outbox.size, 'delivered');
    await pause(100); assert.ok(![...b.ops.values()].some(o => o.content?.includes('peinlich')) && !b.message(m.id));
    await done([a, b, phone], [s1, s2]);
  });

  test('A reaction before the first message of a conversation is kept', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s);
    const m = await a.send(toB, { text: 'hi' }); await got(b, m.id); await b.react(m.id, '❤️'); await got(a, m.id, x => x.reactions[toB]);
    await until(() => !a.outbox.size && !b.outbox.size, 'delivered');
    // Date the reaction so that it comes first when reloading
    const K = secretOf(a, toB), order = [...s.events.values()].map(e => [e.tags[0][1] === channel.address(K) && channel.open(e, K).kind === 7, e]).sort(([x], [y]) => y - x);
    const [fresh] = await servers(1); order.forEach(([, e]) => fresh.events.set(e.id, e));
    const again = await user(fresh, '', { nsec: a.me.nsec }); const x = await got(again, m.id, y => Object.keys(y.reactions).length);
    assert.equal(x.reactions[toB], '❤️'); await done([a, b, again], [s, fresh]);
  });

  test('File server does not learn the account', async () => {
    const [s] = await servers(1), [a, b, toB, fromA] = await pair(s), real = globalThis.fetch, headers = [];
    globalThis.fetch = (url, init) => { if (String(url).startsWith(s.http) && init?.headers?.Authorization) headers.push(Buffer.from(init.headers.Authorization.slice(6), 'base64').toString()); return real(url, init); };
    try { const f = await a.sendFile(toB, { bytes: new Uint8Array(10), mime: 'image/png' }); await got(b, f.id); await a.remove(f.id, { everyone: true }); await until(() => !s.blobs.size, 'deleted'); } finally { globalThis.fetch = real; }
    assert.ok(headers.length === 2 && headers.every(x => !x.includes(fromA))); await done([a, b], [s]);
  });
});
