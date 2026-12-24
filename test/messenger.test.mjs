// Ende-zu-Ende über echtes WebSocket-Relay und echten Blossom-Server (dev/server.mjs).
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { Messenger } from '../src/core/messenger.js';
import * as nostr from '../src/core/nostr.js';
import { Relay } from '../src/core/relay.js';
import { MemoryStore } from './memory-store.mjs';

const until = async (check, what, ms = 6000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await check(); if (v) return v; if (Date.now() > end) assert.fail(`Zeitüberschreitung: ${what}`); await new Promise(r => setTimeout(r, 15)); }
};
const all = [];
async function user(server, name, { store = new MemoryStore(), nsec } = {}) {
  const m = await new Messenger({ store, defaults: { relays: [server.relay], blossom: [server.http], lookup: [] } }).start();
  if (nsec) await m.importAccount(nsec); else if (!m.me) await m.createAccount(name);
  m.mem = store; all.push(m);
  await until(() => m.relays()[0].connected, `${name} verbunden`);
  await until(async () => { const a = (await store.get('kv', 'announce'))?.v; return !a?.inbox && !a?.profile; }, 'Profil veröffentlicht');
  return m;
}
async function pair(server) {
  const [a, b] = await Promise.all([user(server, 'Anna'), user(server, 'Ben')]);
  await a.addContact(b.me.npub); await b.addContact(a.me.npub);
  return [a, b, b.me.pubkey, a.me.pubkey]; // a schreibt an toB, b sieht das Gespräch fromA
}
const texts = async (m, conv) => (await m.messages(conv)).map(x => x.deleted ? '†' : x.text);
const got = (m, id, cond = () => true) => until(() => { const x = m.message(id); return x && cond(x) && x; }, `Nachricht ${id.slice(0, 6)}`);

describe('Messenger', { concurrency: true }, () => {
  let s;
  before(async () => { s = await startServer({ port: 0 }); });
  after(async () => { all.forEach(m => m.stop()); await s.close(); });

  test('Text mit Stil, Thread, Link; Name kommt aus dem Profil; Relay sieht nur Umschläge', async () => {
    const [a, b, toB, fromA] = await pair(s);
    const sent = await a.send(toB, { text: 'Hallo #Urlaub bahn.de', style: { id: 'mittelerde', size: 120 }, thread: 'Planung' });
    const m = await got(b, sent.id);
    assert.deepEqual([m.text, m.tags, m.links, m.mine, m.from, m.conv], ['Hallo #Urlaub bahn.de', ['urlaub', 'planung'], ['https://bahn.de/'], false, fromA, fromA]);
    assert.equal(m.style.id, 'mittelerde'); assert.equal(m.style.size, 120);
    await got(a, sent.id, x => x.status === 'sent');
    await until(() => b.displayName(fromA) === 'Anna', 'Profilname');
    assert.equal(b.conversation(fromA).unread, 1);
    await b.markRead(fromA); assert.equal(b.conversation(fromA).unread, 0);
    const visible = JSON.stringify([...s.events.values()].filter(e => e.kind === 1059 && e.tags[0][1] === toB));
    assert.ok(!visible.includes(fromA) && !visible.includes('Hallo'), 'Absender und Inhalt bleiben verborgen');
  });

  test('Antworten, Bearbeiten, Reagieren, Löschen für alle', async () => {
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
    // Fremde Bearbeitung/Löschung (B fälscht für A) bleibt wirkungslos
    const m2 = await a.send(toB, { text: 'Bleibt' }); await got(b, m2.id);
    const forge = kind => nostr.wrapRumor(nostr.createRumor({ kind, content: 'gefälscht', tags: [['p', fromA], ['e', m2.id]] }, toB), nostr.decodeSecret(b.me.nsec), fromA);
    const relay = new Relay(s.relay); for (const k of [5, 1010]) assert.ok((await relay.publish(forge(k))).ok); relay.close();
    const last = await b.send(fromA, { text: 'Marke' }); await got(a, last.id);
    assert.equal(a.message(m2.id).text, 'Bleibt'); assert.equal(a.message(m2.id).deleted, false);
  });

  test('Dateien: verschlüsselt auf dem Server, geprüft, Metadaten, Löschen räumt auf', async () => {
    const [a, b, toB] = await pair(s);
    const bytes = crypto.getRandomValues(new Uint8Array(50_000));
    const img = await a.sendFile(toB, { bytes, mime: 'image/jpeg', name: 'See.jpg', w: 800, h: 600, thread: 'urlaub' });
    const m = structuredClone(await got(b, img.id));
    assert.deepEqual([m.type, m.file.w, m.file.h, m.file.name, m.file.size, m.tags], ['image', 800, 600, 'See.jpg', 50_000, ['urlaub']]);
    assert.deepEqual(await b.fetchFile(m), bytes);
    const blob = s.blobs.get(m.file.x); assert.ok(!blob.equals(Buffer.from(bytes)));
    const voice = await a.sendFile(toB, { bytes, mime: 'audio/mp4', duration: 4.2, waveform: [0, 50, 100] });
    const v = await got(b, voice.id); assert.deepEqual([v.type, v.file.duration, v.file.waveform], ['audio', 4.2, [0, 50, 100]]);
    assert.equal((await b.media({ type: 'image' })).length, 1); assert.equal((await b.media({ type: 'audio' })).length, 1);
    s.blobs.set(m.file.x, Buffer.from(blob).fill(1, 0, 4)); await assert.rejects(b.fetchFile(m), /beschädigt/);
    await a.remove(img.id, { everyone: true }); await got(b, img.id, x => x.deleted && !x.file);
    await until(() => !s.blobs.has(m.file.x), 'Datei gelöscht');
  });

  test('Gruppe: alle lesen alles, Name reist mit, getrennt vom 1:1-Chat', async () => {
    const [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem');
    await a.addContact(c.me.npub);
    const g = await a.openConversation([toB, c.me.pubkey], 'Wandern');
    const m1 = await a.send(g, { text: 'Hallo zusammen' }); await got(b, m1.id); await got(c, m1.id);
    assert.equal(b.conversation(g).name, 'Wandern'); assert.equal(b.conversation(g).peers.length, 2);
    const m2 = await c.send(g, { text: 'Hi' }); await got(a, m2.id); await got(b, m2.id);
    assert.deepEqual(await texts(b, g), ['Hallo zusammen', 'Hi']); assert.deepEqual(await texts(b, fromA), []);
  });

  test('Anfragen und Blockieren', async () => {
    const [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Fremd')]);
    await b.addContact(a.me.npub);
    const m1 = await b.send(a.me.pubkey, { text: 'Kennst du mich?' }); await got(a, m1.id);
    assert.equal(a.conversation(b.me.pubkey).accepted, false);
    await a.block(b.me.pubkey); assert.equal(a.conversations().length, 0);
    await b.send(a.me.pubkey, { text: 'Hallo?' });
    const mark = await b.addContact((await user(s, 'Dritte')).me.npub); assert.ok(mark);
    await new Promise(r => setTimeout(r, 200)); assert.deepEqual(await texts(a, b.me.pubkey), ['Kennst du mich?']);
  });

  test('Neues Gerät holt den ganzen Verlauf samt Bearbeitungen; Neustart lädt aus dem Speicher', async () => {
    const [a, b, toB, fromA] = await pair(s);
    const m1 = await a.send(toB, { text: 'eins' }), m2 = await a.send(toB, { text: 'zwei' }), m3 = await a.send(toB, { text: 'drei' });
    await got(b, m3.id); const r = await b.send(fromA, { text: 'vier' }); await got(a, r.id);
    await a.edit(m1.id, { text: 'EINS' }); await a.remove(m2.id, { everyone: true }); await a.react(r.id, '👍'); await got(b, r.id, x => x.reactions[fromA]);
    await until(() => !a.outbox.size, 'alles zugestellt');
    const a2 = await user(s, '', { nsec: a.me.nsec });
    assert.equal(a2.me.name, 'Anna');
    await until(async () => (await texts(a2, toB)).join() === 'EINS,†,drei,vier' && a2.message(r.id).reactions[fromA], 'Verlauf auf neuem Gerät');
    a.stop(); const again = await user(s, '', { store: a.mem });
    assert.deepEqual(await texts(again, toB), ['EINS', '†', 'drei', 'vier']);
  });

  test('Nur bei mir löschen übersteht erneutes Nachladen', async () => {
    const [a, b, toB, fromA] = await pair(s);
    const m1 = await a.send(toB, { text: 'weg damit' }); await got(b, m1.id);
    await b.remove(m1.id, { everyone: false }); b.stop();
    await b.mem.clear.call({ tables: { seen: b.mem.tables.seen, x: { clear() {} } } }); // Relay liefert alles noch einmal
    const b2 = await user(s, '', { store: b.mem });
    const m2 = await a.send(toB, { text: 'neu' }); await got(b2, m2.id);
    assert.deepEqual(await texts(b2, fromA), ['neu']); assert.equal(a.message(m1.id).text, 'weg damit');
  });

  test('Gelesen je Thread', async () => {
    const [a, b, toB, fromA] = await pair(s);
    await a.send(toB, { text: 'im Chat' }); const m = await a.send(toB, { text: 'im Thread', thread: 'fest' }); await got(b, m.id);
    await until(() => b.conversation(fromA).unread === 2, 'beide ungelesen');
    await b.markRead(fromA, 'fest'); assert.equal(b.conversation(fromA).unread, 1);
  });

  test('Suche: Teilwörter, mehrere Wörter, Kontakte', async () => {
    const [a, , toB] = await pair(s);
    await a.renameContact(toB, 'Jürgen Groß');
    for (const text of ['Wir treffen uns am Hauptbahnhof', 'Die Straßenbahn fährt um 8', 'Nichts']) await a.send(toB, { text });
    const find = async q => (await a.search(q)).messages.map(m => m.text);
    assert.equal((await find('bahn')).length, 2); assert.deepEqual(await find('BAHN strass'), ['Die Straßenbahn fährt um 8']); assert.deepEqual(await find(' '), []);
    assert.equal((await a.search('jurg gros')).conversations.length, 1);
  });
});

describe('Verbindung', { concurrency: true }, () => {
  test('Abriss: Nachricht wartet und kommt nach dem Wiederverbinden an', async () => {
    const s = await startServer({ port: 0 }); const [a, b, toB] = await pair(s);
    const { port } = s; a.stopped = false; await s.close();
    await until(() => !a.relays()[0].connected, 'getrennt');
    const m = await a.send(toB, { text: 'offline geschrieben' });
    assert.equal(a.message(m.id).status, 'pending');
    const s2 = await startServer({ port }); await Promise.all([a.wake(), b.wake()]);
    await got(b, m.id, () => true); await got(a, m.id, x => x.status === 'sent');
    a.stop(); b.stop(); await s2.close();
  });
  test('Abgelehnt: Status „failed“, erneutes Senden stellt zu', async () => {
    const s = await startServer({ port: 0 }); const [a, b, toB] = await pair(s);
    s.reject = true;
    const m = await a.send(toB, { text: 'zweiter Versuch' }); await got(a, m.id, x => x.status === 'failed');
    s.reject = false; a.retry();
    await got(b, m.id); await got(a, m.id, x => x.status === 'sent');
    a.stop(); b.stop(); await s.close();
  });
  test('Relay mit Anmeldepflicht (NIP-42)', async () => {
    const s = await startServer({ port: 0, requireAuth: true }); const [a, b, toB] = await pair(s);
    const m = await a.send(toB, { text: 'angemeldet' }); await got(b, m.id);
    a.stop(); b.stop(); await s.close();
  });
});
