// Calls through the whole messenger: invitation in the history, ephemeral signalling over real local relays. Only the connection itself is simulated.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import * as channel from '../src/core/channel.js';
import { hexToBytes } from '../src/core/bytes.js';
import * as nostr from '../src/core/nostr.js';
import { pack, unpack } from '../src/core/backup.js';
import { Relay } from '../src/core/relay.js';
import { SealedStore } from '../src/core/sealed.js';
import { MemoryStore } from './memory-store.mjs';
import { fakeTrack, LiveNet } from './phones.mjs';
import { connect, inject, pair, pause, secretOf, until, user, wrapsTo } from './helpers.mjs';

const CALL = 1023, SIGNAL = 1024, CALLED = 1025, media = () => ({ audio: fakeTrack('audio'), video: fakeTrack('video') });
const net = new LiveNet(), wire = (...all) => all.forEach(m => { m.rtc = net.rtc; }), at = m => m.phone.view()?.state, why = m => m.phone.view()?.why;
const last = (m, conv) => m.byConv.get(conv)?.at(-1), how = (m, conv) => last(m, conv)?.call?.how;
/** Ephemeral into the channel, as a modified app could do it */
async function whisper(server, m, K, ...events) { const relay = new Relay(server.relay); for (const e of events) await relay.publish(channel.sealLive(e.sig ? e : nostr.signEvent(e, nostr.decodeSecret(m.me.nsec)), K)); relay.close(); }

describe('Calls through the messenger', { concurrency: 4 }, () => {
  test('Call, accept, hang up: history on both sides, nothing of the connection setup stays on the relay', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s); wire(a, b); assert.ok(a.canCall(toB)); assert.ok(!a.canCall(a.me.pubkey));
    await a.startCall(toB, media()); await until(() => at(b) === 'ring' && a.phone.view().there, 'ringing'); assert.equal(b.waking(), 'call'); assert.equal(last(b, fromA).unread, true);
    const from = Date.now(); await b.acceptCall(media()); await until(() => at(a) === 'on' && at(b) === 'on', 'connected'); const took = Date.now() - from; assert.ok(took < 3000, `${took} ms`); assert.equal(last(b, fromA).unread, false);
    await until(() => how(a, toB) === 'on', 'history says accepted'); await pause(1100); a.phone.hangup(); await until(() => at(b) === 'over' && how(a, toB) === 'end' && how(b, fromA) === 'end', 'ended'); assert.equal(last(b, fromA).call.secs, last(a, toB).call.secs); assert.ok(last(a, toB).call.secs >= 1); assert.equal(a.waking() === 'Anruf', false);
    const stored = wrapsTo(s, secretOf(a, toB)).map(w => channel.open(w, secretOf(a, toB))); assert.ok(stored.every(e => e.kind !== SIGNAL && !/candidate|fingerprint/.test(e.content))); assert.deepEqual(stored.map(e => e.kind).filter(k => k >= CALL && k <= CALLED).sort(), [CALL, CALLED, CALLED]);
    assert.ok([...s.events.values()].every(e => !/fingerprint|candidate/.test(JSON.stringify(e))));
    // Restarted: the history is still there and nothing rings.
    b.stop(); const again = await user(s, '', { store: b.mem }); wire(again); await until(() => how(again, fromA) === 'end', 'history'); await pause(300); assert.equal(again.phone.view(), null); [a, again].forEach(m => m.stop()); await s.close();
  });

  test('Decline, missed, cancelled, busy', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'); await connect(b, c); wire(a, b, c); const toBc = b.me.pubkey;
    await a.startCall(toB, media()); await until(() => at(b) === 'ring', '1'); b.phone.hangup(); await until(() => why(a) === 'no' && how(a, toB) === 'no' && how(b, fromA) === 'no', 'declined');
    await a.startCall(toB, media(), false); await until(() => at(b) === 'ring', '2'); a.phone.hangup(); await until(() => why(b) === 'missed' && how(b, fromA) === 'none', 'missed'); assert.equal(last(b, fromA).unread, true); assert.equal(last(b, fromA).call.video, false);
    await a.startCall(toB, media()); await until(() => at(b) === 'ring', '3'); await b.acceptCall(media()); await until(() => at(b) === 'on', 'talking'); await c.startCall(toBc, media()); await until(() => why(c) === 'busy' && how(c, toBc) === 'busy' && how(b, c.me.pubkey) === 'busy', 'busy'); assert.equal(at(b), 'on');
    [a, b, c].forEach(m => m.stop()); await s.close();
  });

  test('Both call at the same time', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s); wire(a, b); await Promise.all([a.startCall(toB, media()), b.startCall(fromA, media())]); await until(() => at(a) === 'on' && at(b) === 'on', 'one call'); assert.equal(a.phone.view().id, b.phone.view().id);
    await until(() => [[a, toB], [b, fromA]].every(([m, c]) => m.byConv.get(c).filter(x => x.call?.how === 'same').length === 1), 'the other one has been merged'); [a, b].forEach(m => m.stop()); await s.close();
  });

  test('My second device rings too and stops as soon as the first accepts or declines; that of the caller does not ring', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), [b2, a2] = await Promise.all([b, a].map(m => user(s, '', { nsec: m.me.nsec }))); wire(a, b, a2, b2); await until(() => b2.isContact(a.me.pubkey) && a2.isContact(toB), 'sync');
    await a.startCall(toB, media()); await until(() => at(b) === 'ring' && at(b2) === 'ring', 'both ringing'); assert.equal(at(a2), undefined); await b2.acceptCall(media()); await until(() => at(a) === 'on' && why(b) === 'other', 'only one'); a.phone.hangup(); await until(() => at(b2) === 'over', 'end');
    await a.startCall(toB, media()); await until(() => at(b) === 'ring' && at(b2) === 'ring', 'both again'); b.phone.hangup(); await until(() => why(a) === 'no' && why(b2) === 'other', 'both silent'); [a, b, a2, b2].forEach(m => m.stop()); await s.close();
  });

  test('Old and repeated invitations, strangers, blocked people and requests do not ring', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s); wire(a, b); const K = secretOf(a, toB), now = nostr.now(), invite = (more = {}) => ({ kind: CALL, content: JSON.stringify({ video: true, s: 'f000000000000001' }), tags: [['p', toB]], created_at: now, ...more }); let rang = 0;
    b.addEventListener('change', e => { if (e.detail.type === 'call' && at(b) === 'ring') rang++; });
    await inject(s, a, K, invite({ created_at: now - 50 })); await until(() => last(b, fromA)?.type === 'call', 'is in the history'); assert.equal(rang, 0); assert.equal(how(b, fromA), '');
    const x = await user(s, 'Xaver'), old = b.msgs.size; await inject(s, x, K, invite()); await inject(s, a, K, invite({ tags: [['p', x.me.pubkey]] })); await pause(400); assert.equal(rang, 0); assert.equal(b.msgs.size, old, 'wrong sender, wrong recipient'); // Xaver even knows the secret
    const ring = nostr.signEvent(invite(), nostr.decodeSecret(a.me.nsec)); await inject(s, a, K, ring); await until(() => at(b) === 'ring', 'a real one rings'); b.phone.hangup(); await until(() => why(b) === 'no', 'over'); rang = 0; await inject(s, a, K, ring); await pause(400); assert.equal(rang, 0, 'the same one again, newly wrapped');
    // Not accepted yet: no ringing, and calling does not work either
    const c = await user(s, 'Cem'); wire(c); await c.join(channel.decodeInvite(b.inviteCode(await b.newInvite('')))); await until(() => b.contact(c.me.pubkey), 'request'); assert.ok(!c.canCall(toB)); await assert.rejects(c.startCall(toB, media()), /accepted you/);
    await inject(s, c, secretOf(c, toB), invite({ tags: [['p', toB]] })); await until(() => last(b, c.me.pubkey)?.type === 'call', 'is in the request'); assert.equal(rang, 0);
    await b.block(fromA); await inject(s, a, K, invite({ created_at: nostr.now() })); await pause(400); assert.equal(rang, 0); assert.ok(!b.canCall(fromA)); [a, b, c, x].forEach(m => m.stop()); await s.close();
  });

  test('Planted connection data: wrong sender, wrong recipient, too old, repeated', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), x = await user(s, 'Xaver'); wire(a, b); const K = secretOf(a, toB), heard = []; await a.startCall(toB, media()); await until(() => at(b) === 'ring' && a.phone.view().there, 'ringing');
    const hearing = a.phone.heard.bind(a.phone); a.phone.heard = (conv, from, m) => { heard.push(m); hearing(conv, from, m); };
    const id = a.phone.view().id, sdp = 'v=0\r\na=fingerprint:sha-256 EE:EE\r\n', msg = { c: id, s: '0000000000000001', t: a.phone.call.s, n: 1, y: 'desc', g: 1, d: { type: 'offer', sdp }, k: [], a: true, v: true };
    const sig = more => ({ kind: SIGNAL, content: JSON.stringify(msg), tags: [['p', fromA]], created_at: nostr.now(), ...more });
    await whisper(s, x, K, sig()); await whisper(s, b, K, sig({ tags: [['p', x.me.pubkey]] })); await whisper(s, b, K, sig({ created_at: nostr.now() - 3600 })); await whisper(s, a, K, sig({ tags: [['p', toB]] }));
    const broken = nostr.signEvent(sig(), nostr.decodeSecret(b.me.nsec)); await whisper(s, b, K, { ...broken, content: broken.content.replace('EE:EE', 'FF:FF') });
    await pause(400); assert.equal(heard.length, 0); assert.equal(at(a), 'call'); assert.equal(net.pcs.some(p => /EE:EE|FF:FF/.test(p.remoteDescription?.sdp)), false);
    await b.acceptCall(media()); await until(() => at(a) === 'on', 'the real one gets through'); [a, b, x].forEach(m => m.stop()); await s.close();
  });

  test('STUN and TURN: they sync, are in the backup, the password is never in the open', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'); assert.equal(a.settings.stun, 'stun:stun.cloudflare.com:3478'); assert.equal(a.settings.turn, null);
    await a.setSettings({ stun: 'stun.example.org', turn: { url: 'turn.example.org:3478', name: 'anna', pass: 'geheimes Wort' } }); await assert.rejects(a.setSettings({ stun: 'https://x' }), /STUN/); await assert.rejects(a.setSettings({ turn: { url: 'stun:x' } }), /TURN/);
    const a2 = await user(s, '', { nsec: a.me.nsec }); await until(() => a2.settings.turn?.pass === 'geheimes Wort', 'sync'); assert.equal(a2.settings.stun, 'stun:stun.example.org'); assert.ok(![...s.events.values()].some(e => JSON.stringify(e).includes('geheimes')));
    const store = new MemoryStore(); await unpack(store, await pack(a.mem, 'Drei gelbe Pflaumen'), 'Drei gelbe Pflaumen'); assert.deepEqual((await store.getAll('self')).find(r => r.id === 'ich').turn, { url: 'turn:turn.example.org:3478', name: 'anna', pass: 'geheimes Wort' });
    let held = ''; const sealed = new SealedStore(store, { failed: false, seal: async t => { held = t; return 'zu'; }, open: async () => held, forget: async () => {} }); await sealed.unlock(); assert.equal((await sealed.getAll('self')).find(r => r.id === 'ich').turn.pass, 'geheimes Wort'); assert.ok(!JSON.stringify(await store.getAll('self')).includes('geheimes'));
    await a.setSettings({ stun: '', turn: null }); await until(() => a2.settings.stun === '' && a2.settings.turn === null, 'off'); [a, a2].forEach(m => m.stop()); await s.close();
  });

  // --- Groups ---
  const crew = async (s, ...names) => {
    const all = await Promise.all(names.map(n => user(s, n))), [a, ...rest] = all; wire(...all); for (const m of rest) await connect(a, m);
    const g = await a.createGroup(rest.map(m => m.me.pubkey), 'Garten'); await until(() => rest.every(m => m.conversation(g)), 'group'); return [g, ...all];
  };
  const mates = m => m.phone.view()?.people.filter(p => p.up).length ?? 0;

  test('Group: ring, accept, join later, leave; the history says who was there', async () => {
    const s = await startServer({ port: 0 }), [g, a, b, c] = await crew(s, 'Anna', 'Ben', 'Cem'); assert.ok(b.canCall(g));
    await a.startCall(g, media()); await until(() => at(b) === 'ring' && at(c) === 'ring', 'ringing for everyone'); const { id } = a.phone.view(); await b.acceptCall(media()); await until(() => mates(a) === 1 && mates(b) === 1, 'two of them'); c.phone.hangup(); await until(() => how(c, g) === 'no', 'declined');
    await until(() => c.phone.inside(id).length === 2, 'Cem sees who is in it'); assert.equal(c.phone.running(g), id); await c.joinCall(id, media()); await until(() => [a, b, c].every(m => mates(m) === 2), 'all three'); await pause(1100);
    a.phone.hangup(); await until(() => mates(b) === 1 && mates(c) === 1, 'without Anna'); b.phone.hangup(); await until(() => why(c) === 'end', 'alone it ends');
    await until(() => [a, b, c].every(m => { const { call } = last(m, g); return call.how === 'end' && call.secs >= 1 && call.people.length === 3; }), 'history');
    assert.ok([...s.events.values()].every(e => !/fingerprint|candidate/.test(JSON.stringify(e)))); [a, b, c].forEach(m => m.stop()); await s.close();
  });

  test('Group: connection data can only be read by those it is for; forgeries by other members do not count', async () => {
    const s = await startServer({ port: 0 }), [g, a, b, c] = await crew(s, 'Anna', 'Ben', 'Cem'), K = secretOf(a, g), seen = []; const spy = new Relay(s.relay); await spy.connect(); spy.subscribe([{ kinds: [21059], '#p': [channel.address(K)] }], { onevent: w => { try { seen.push(channel.open(w, K)); } catch { /* foreign */ } } });
    await pause(200); await a.startCall(g, media()); await until(() => at(b) === 'ring' && at(c) === 'ring', 'ringing'); await b.acceptCall(media()); await until(() => mates(a) === 1, 'two of them'); await pause(200); const signals = seen.filter(e => e.kind === SIGNAL), sealed = signals.filter(e => JSON.parse(e.content).to), { id } = a.phone.view();
    assert.ok(sealed.length >= 3); assert.ok(signals.every(e => !/fingerprint|candidate|"sdp/.test(e.content)), 'not readable for the group either'); assert.ok(sealed.every(e => ['c', 's', 't', 'n', 'y', 'to', 'z'].every(k => k in JSON.parse(e.content))));
    const keyC = nostr.decodeSecret(c.me.nsec); for (const e of sealed) assert.throws(() => nostr.decrypt44(JSON.parse(e.content).z, nostr.conversationKey(keyC, e.pubkey)));
    // Cem poses with Ben's session, sends things in the open, things readdressed and Ben's real event under his own name
    const link = a.phone.call.links.get(b.me.pubkey), before = link.pc, evil = { g: link.g + 1, d: { type: link.first ? 'answer' : 'offer', sdp: 'v=0\r\na=fingerprint:sha-256 EE:EE\r\na=pc:1\r\n' }, k: [], a: true, v: true }, shell = { c: id, s: link.s, t: a.phone.call.s, y: 'desc' }, tags = [['g', g]], created_at = nostr.now();
    const z = (x, to) => nostr.encrypt44(JSON.stringify(x), nostr.conversationKey(keyC, to)), sent = sealed.find(e => e.pubkey === b.me.pubkey), body = x => ({ kind: SIGNAL, content: JSON.stringify(x), tags, created_at });
    await whisper(s, c, K, body({ ...shell, n: 900, to: a.me.pubkey, z: z(evil, a.me.pubkey) }), body({ ...shell, n: 901, ...evil }), body({ ...shell, n: 902, to: b.me.pubkey, z: z(evil, b.me.pubkey) }), body(JSON.parse(sent.content)), body({ c: id, s: link.s, n: 903, y: 'bye', why: 'end' }), nostr.signEvent({ ...body({ ...shell, n: 904, to: a.me.pubkey, z: 'x' }) }, keyC));
    await pause(700); assert.ok(mates(a) === 1 && mates(b) === 1); assert.equal(a.phone.call.links.get(b.me.pubkey).pc, before); assert.doesNotMatch(before.remoteDescription.sdp, /EE:EE/); spy.close(); [a, b, c].forEach(m => m.stop()); await s.close();
  });

  test('Group: strangers, blocked people and groups not joined yet', async () => {
    const s = await startServer({ port: 0 }), [g, a, b, c] = await crew(s, 'Anna', 'Ben', 'Cem'), x = await user(s, 'Xaver'), K = secretOf(a, g); wire(x);
    await a.startCall(g, media()); await until(() => at(b) === 'ring', 'ringing'); await b.acceptCall(media()); await until(() => mates(a) === 1, 'two of them'); const { id } = a.phone.view(), hello = { c: id, s: '0123456789abcdef', n: 1, y: 'in', j: Date.now(), e: 0, a: true, v: true };
    await whisper(s, x, K, { kind: SIGNAL, content: JSON.stringify(hello), tags: [['g', g]], created_at: nostr.now() }); await pause(500); assert.equal(a.phone.view().people.length, 1, 'not a member');
    await c.acceptCall(media()); await until(() => [a, b, c].every(m => mates(m) === 2), 'three of them'); await a.block(c.me.pubkey); await until(() => mates(a) === 1, 'closed at once'); await pause(6000); assert.equal(a.phone.view().people.length, 1); assert.equal(mates(b), 2, 'Ben keeps talking to both');
    a.phone.hangup(); await pause(100); const rang = []; a.addEventListener('change', e => { if (e.detail.type === 'call' && at(a) === 'ring') rang.push(1); }); b.phone.hangup(); c.phone.hangup(); await pause(400); await c.startCall(g, media()); await until(() => at(b) === 'ring', 'Ben hears it'); await pause(400); assert.equal(rang.length, 0, 'it does not ring for Anna'); c.phone.hangup();
    // From someone I have not accepted: the group is still a request, nothing rings there.
    const toB = b.me.pubkey, toX = x.me.pubkey, nonce = channel.newSecret(), key = `${channel.newSecret()}${channel.newSecret()}`, h = channel.groupId(toX, nonce), ring = { kind: CALL, content: JSON.stringify({ video: true, s: 'f000000000000001' }), tags: [['g', h]] };
    await x.join(channel.decodeInvite(b.inviteCode(await b.newInvite('')))); await until(() => b.contact(toX), 'request'); await inject(s, x, secretOf(x, toB), { kind: 1012, content: JSON.stringify({ nonce, key, name: 'Neu', members: [{ pubkey: toX }, { pubkey: toB }] }), tags: [['p', toB]] }); await until(() => b.conversation(h), 'group as a request');
    assert.ok(!b.canCall(h)); b.phone.clear(); await inject(s, x, hexToBytes(key), { ...ring, created_at: nostr.now() }); await until(() => last(b, h)?.type === 'call', 'is there'); await pause(300); assert.notEqual(b.phone.view()?.conv, h);
    [a, b, c, x].forEach(m => m.stop()); await s.close();
  });
});
