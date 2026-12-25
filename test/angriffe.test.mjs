// Funde der unabhängigen Prüfung: bösartige Gegenüber, Umzüge, abweichende Uhren, Abbrüche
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
const move = async (m, s) => { await m.setSettings({ relays: [s.relay] }); await until(() => m.relays()[0].connected, 'umgezogen'); };
const copy = m => Object.assign(new MemoryStore(), { tables: m.mem.tables });
async function put(s, wrap) { const r = new Relay(s.relay), res = await r.publish(wrap); r.close(); assert.ok(res.ok, res.reason); }
/** Eine Fremde mit eigener App, die sich an keine Regel hält */
async function stranger(s, a, card = { name: 'Eve' }) {
  const sk = nostr.generateKey(), guest = nostr.generateKey(), pubkey = nostr.getPublicKey(sk), A = a.me.pubkey, invite = await link(a), K = channel.joinKey(guest, invite), t = nostr.now();
  const ev = (kind, content, tags = [['p', A]], dt = 0) => nostr.signEvent({ kind, content, tags, created_at: t + dt }, sk);
  const hello = dt => put(s, channel.sealHello(ev(1011, JSON.stringify(card), undefined, dt), guest, invite)), tell = e => put(s, channel.seal(e, K));
  const nonce = channel.newSecret(), key = bytesToHex(randomBytes(32)), gid = channel.groupId(pubkey, nonce);
  const group = relays => tell(ev(1012, JSON.stringify({ nonce, key, name: 'Falle', members: [{ pubkey, relays }, { pubkey: A }] })));
  await hello(-5); await until(() => a.contact(pubkey), 'Anfrage'); return { sk, pubkey, ev, hello, tell, group, gid, key };
}

describe('Angriffe und Pannen', { concurrency: 6 }, () => {
  test('Fremde können sich nicht selbst zum Kontakt machen', async () => {
    const [s] = await servers(1), a = await user(s, 'Anna'), e = await stranger(s, a), A = a.me.pubkey;
    await e.group(); await until(() => a.conversation(e.gid), 'Gruppe als Anfrage');
    const code = channel.encodeInvite({ pubkey: e.pubkey, secret: channel.newSecret() });
    await put(s, channel.seal(e.ev(1014, nostr.encrypt44(code, nostr.conversationKey(e.sk, A)), [['g', e.gid]], -3), hexToBytes(e.key))); await until(() => a.contact(e.pubkey).offer, 'Angebot');
    await e.hello(-1); await pause(300);
    assert.equal(a.contact(e.pubkey).status, 'request'); assert.equal(a.conversation(e.gid).accepted, false); await done([a], [s]);
  });

  test('Nicht angenommene Gruppe erfährt weder Namen noch IP, auch nicht nach dem Blockieren', async () => {
    const [s, evil] = await servers(2), a = await user(s, 'Anna'), e = await stranger(s, a); await e.group([evil.relay]); await until(() => a.conversation(e.gid), 'Gruppe');
    await a.setName('Anna Müller'); await pause(250); await a.block(e.pubkey); assert.equal(a.conversations().length, 0); await a.setName('Anna Meier'); await pause(250);
    assert.equal(evil.events.size, 0); assert.equal(evil.clients.size, 0); await done([a], [s, evil]);
  });

  test('Überlange Relay-Adressen einer Fremden stören die Ablage nicht', async () => {
    const [s, y] = await servers(2), a = await user(s, 'Anna'), long = 'wss://e.example/' + 'ü'.repeat(12000), e = await stranger(s, a, { name: 'Eve', relays: [long] });
    await e.group([long]); await until(() => a.conversation(e.gid), 'Gruppe'); assert.ok(JSON.stringify([...a.rows.contacts.values(), ...a.rows.groups.values()]).length < 5000);
    await a.newInvite('Verein'); await a.block(e.pubkey); await move(a, y); const count = Object.values(a.rows).reduce((n, t) => n + t.size, 0);
    await until(() => [...y.events.values()].filter(x => x.kind === 30078).length === count, 'ganze Ablage auf dem neuen Relay'); await done([a], [s, y]);
  });

  test('Tausend Reaktionen legen die App nicht lahm', async () => {
    const [s] = await servers(1), [a, b, toB, fromA] = await pair(s), m = await b.send(fromA, { text: 'hi' }); await got(a, m.id);
    const K = hexToBytes(b.contact(fromA).keys[0].k), sk = nostr.decodeSecret(b.me.nsec), relay = new Relay(s.relay), start = Date.now();
    await Promise.all(Array.from({ length: 1000 }, (_, i) => relay.publish(channel.seal(nostr.signEvent({ kind: 7, content: i === 999 ? '🎉' : '👍' + 'x'.repeat(200), created_at: nostr.now() - 1000 + i, tags: [['p', fromA], ['e', m.id]] }, sk), K))));
    await got(a, m.id, x => x.reactions[toB] === '🎉' || JSON.stringify(x.reactions).includes('🎉')); assert.ok(a.ops.size <= 2, `${a.ops.size} gemerkt`); assert.ok(Date.now() - start < 15000); relay.close(); await done([a, b], [s]);
  });

  test('Eigene Geräte finden sich nach einem Relay-Umzug wieder, auch wenn eins aus war', async () => {
    const [d, x, y] = await servers(3), [a, b, toB, fromA] = await pair(d); await move(a, x); await until(() => b.contact(fromA).relays[0] === x.relay, 'Ben weiß x');
    const a2 = await user(d, '', { nsec: a.me.nsec }), a3 = await user(d, '', { nsec: a.me.nsec }); await until(() => a2.isContact(toB) && a3.isContact(toB), 'Kontakt'); assert.equal(a2.settings.relays[0], x.relay); a3.stop();
    await pause(1100); await move(a, y); await until(() => b.contact(fromA).relays[0] === y.relay, 'Ben weiß y'); const m = await b.send(fromA, { text: 'hallo' }); await got(a, m.id); await got(a2, m.id);
    const again = await user(d, '', { store: copy(a3) }); await until(() => again.settings.relays[0] === y.relay, 'nachgezogen'); await got(again, m.id); await done([a, a2, again, b], [d, x, y]);
  });

  test('Neu verbinden nach Umzug: Die Relays aus dem Link gelten', async () => {
    const [s, y] = await servers(2), [a, b, toB, fromA] = await pair(s); await a.removeContact(toB); await move(a, y);
    await b.join(await link(a)); const m = await b.send(fromA, { text: 'wieder da' }); await until(() => a.contact(toB), 'Anfrage'); await got(a, m.id); await done([a, b], [s, y]);
  });

  test('Zurückgezogener Link zerstört eine bestehende Verbindung nicht', async () => {
    const [s] = await servers(1), [a, b, toB, fromA] = await pair(s), first = await b.send(fromA, { text: 'vorher' }); await got(a, first.id);
    const dead = await link(a); await a.revokeInvite(dead.secret); await b.join(dead); const m = await b.send(fromA, { text: 'nachher' }); await got(a, m.id);
    const r = await a.send(toB, { text: 'zurück' }); await got(b, r.id); await done([a, b], [s]);
  });

  test('Umzug während einer Sperre: Nach dem Entsperren finden sich beide', async () => {
    for (const mover of ['b', 'a']) {
      const [s, y] = await servers(2), [a, b, toB, fromA] = await pair(s); await a.block(toB); await pause(100); await move(mover === 'b' ? b : a, y); await pause(1100); await a.unblock(toB);
      await until(() => (mover === 'b' ? a.contact(toB) : b.contact(fromA)).relays[0] === y.relay, `neue Adresse von ${mover}`);
      const m = await a.send(toB, { text: 'hin' }), r = await b.send(fromA, { text: 'her' }); await got(b, m.id); await got(a, r.id); await done([a, b], [s, y]);
    }
  });

  test('Gelöschter Verlauf bleibt weg: anderes Gerät war aus, neues Gerät, Abbruch mittendrin', async () => {
    const [s] = await servers(1), a = await user(s, 'Anna'), b = await user(s, 'Ben'), invite = await link(a), toB = b.me.pubkey, fromA = a.me.pubkey;
    await b.join(invite); await until(() => a.contact(toB), 'Anfrage'); await a.acceptConversation(toB); const old = await b.send(fromA, { text: 'gelöscht' }); await got(a, old.id); await a.send(toB, { text: 'auch weg' });
    const a2 = await user(s, '', { nsec: a.me.nsec }); await got(a2, old.id); a2.stop(); await until(() => !a.outbox.size, 'zugestellt');
    let n = 0; const del = a.mem.delete.bind(a.mem); a.mem.delete = (t, k) => t === 'messages' && ++n > 1 ? new Promise(() => {}) : del(t, k); a.removeContact(toB); await pause(200); a.stop();
    const again = await user(s, '', { store: copy(a) }); assert.ok(!again.contact(toB)); assert.equal((await again.search('weg')).messages.length + (await again.search('gelöscht')).messages.length, 0);
    await b.join(invite); await until(() => again.contact(toB), 'neue Anfrage'); await again.acceptConversation(toB); const m = await b.send(fromA, { text: 'neu' }); await got(again, m.id);
    const back = await user(s, '', { store: copy(a2) }), fresh = await user(s, '', { nsec: a.me.nsec }); await got(back, m.id); await got(fresh, m.id); await pause(200);
    for (const x of [again, back, fresh]) assert.deepEqual(await texts(x, toB), ['neu']); await done([again, back, fresh, b], [s]);
  });

  test('In mehreren Gruppen anfragen: Es reicht eine, in der die Person noch ist', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const toC = c.me.pubkey, g1 = await a.createGroup([toB, toC], 'Eins'), g2 = await a.createGroup([toB, toC], 'Zwei');
    await until(() => [b, c].every(m => m.conversation(g1) && m.conversation(g2)), 'Gruppen'); await c.deleteConversation(g1); await b.askMember(toC); await until(() => c.contact(toB), 'Anfrage'); await done([a, b, c], [s]);
  });

  test('Gleichzeitig umbenannt: Alle sehen denselben Gruppennamen', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const g = await a.createGroup([toB, c.me.pubkey], 'Alt'); await until(() => b.conversation(g) && c.conversation(g), 'Gruppe'); await pause(1100);
    await Promise.all([a.renameGroup(g, 'Alpha'), b.renameGroup(g, 'Beta')]); await until(() => !a.outbox.size && !b.outbox.size, 'zugestellt'); await pause(200); assert.equal(new Set([a, b, c].map(m => m.conversation(g).name)).size, 1); await done([a, b, c], [s]);
  });

  for (const final of ['contact', 'blocked']) test(`Zweitgerät mit altem Stand überstimmt „${final}“ nicht`, async () => {
    const [r1, r2] = await servers(2), relays = [r1.relay, r2.relay], a = await user(r1, 'Anna', { relays }), b = await user(r1, 'Ben', { relays }); await connect(a, b); const toB = b.me.pubkey;
    const a2 = await user(r1, '', { nsec: a.me.nsec, relays }); await until(() => a2.isContact(toB), 'a2'); await a.removeContact(toB); await until(() => !a2.contact(toB), 'a2 weg'); await pause(200); a2.stop();
    await b.join(await link(a)); await until(() => a.contact(toB), 'Anfrage'); await a.acceptConversation(toB); if (final === 'blocked') await a.block(toB); await pause(300); a.stop();
    // r1 hat die Kontaktzeile verpasst, r2 antwortet erst später
    const vault = nostr.deriveKey(nostr.decodeSecret(a.me.nsec), 'accanto/ablage'), tag = bytesToHex(nostr.deriveKey(vault, `contacts:${toB}`)); for (const [id, e] of r1.events) if (e.tags[0][1] === tag) r1.events.delete(id);
    const { port } = r2, saved = [...r2.events.values()]; await r2.close(); const old = await user(r1, '', { store: copy(a2), relays }); await until(() => old.contact(toB), 'als Anfrage gesehen'); await pause(1100);
    const back = await startServer({ port }); saved.forEach(e => back.events.set(e.id, e)); old.wake(); const first = await user(r1, '', { store: copy(a), relays });
    await until(() => old.contact(toB)?.status === final, 'zweites Gerät'); await pause(300); assert.equal(first.contact(toB)?.status, final); assert.equal(old.contact(toB)?.status, final); await done([old, first, b], [r1, back]);
  });
});

test('Die Person hat mich entfernt und mit nachgehender Uhr neu verbunden: Meine Nachrichten kommen an', async () => {
  const real = Date.now, [s] = await servers(1), [a, b, toB, fromA] = await pair(s); await b.removeContact(fromA); const invite = await link(a);
  Date.now = () => real() - 180_000; try { await b.join(invite); } finally { Date.now = real; }
  await until(() => a.contact(toB).keys.length === 2, 'neues Geheimnis'); const m = await a.send(toB, { text: 'hörst du mich?' }); await got(b, m.id); await done([a, b], [s]);
});

// Allein, weil die Uhr für den ganzen Prozess verstellt wird
test('Uhr der Gegenseite geht nach: Einladung und Nachrichten kommen trotzdem an', async () => {
  const real = Date.now, slow = async f => { Date.now = () => real() - 180_000; try { return await f(); } finally { Date.now = real; } };
  const [s] = await servers(1), [a, b, toB, fromA] = await pair(s); await a.removeContact(toB); const invite = await link(a); await slow(() => b.join(invite)); const m = await b.send(fromA, { text: 'wieder da' });
  await until(() => a.contact(toB), 'Anfrage'); await a.acceptConversation(toB); await got(a, m.id); await a.block(toB); await a.unblock(toB); const n = await slow(() => b.send(fromA, { text: 'nach der Sperre' })); await got(a, n.id); await done([a, b], [s]);
});
