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
async function user(server, name, { store = new MemoryStore(), nsec, settle = true, ...defaults } = {}) {
  const m = await new Messenger({ store, defaults: { relays: [server.relay], blossom: [server.http], lookup: [], ...defaults } }).start();
  if (nsec) await m.importAccount(nsec); else if (!m.me) await m.createAccount(name);
  m.mem = store; all.push(m);
  await until(() => m.relays()[0].connected, `${name} verbunden`);
  if (settle) await until(async () => { const a = (await store.get('kv', 'announce'))?.v; return !a?.inbox && !a?.profile; }, 'Profil veröffentlicht');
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

  test('Nur wer den Einladungscode hat oder Kontakt ist, kommt durch', async () => {
    const [a, b, bot] = await Promise.all([user(s, 'Anna'), user(s, 'Ben'), user(s, 'Bot')]), to = b.me.pubkey;
    await a.addContact(b.me.npub, 'Ben', b.me.code); await bot.addContact(b.me.npub, '', '0123456789abcdef');
    const spam = await bot.send(to, { text: 'Schau mal https://spam.example' }); await got(bot, spam.id, x => x.status === 'sent'); await until(() => b.held.size, 'Spam angekommen');
    const hi = await a.send(to, { text: 'Hallo' }); await got(b, hi.id);
    assert.deepEqual(b.conversations().map(c => [c.id, c.accepted]), [[a.me.pubkey, false]]);
    assert.equal(b.message(spam.id), null); assert.ok(!JSON.stringify(Object.values(b.mem.tables).map(t => [...t.values()])).includes('spam.example'), 'nichts gespeichert');
    // Der Code steht nie offen auf dem Relay
    assert.ok(!JSON.stringify([...s.events.values()]).includes(b.me.code));
    // Wer später Kontakt wird, dessen wartende Nachricht kommt noch
    await b.addContact(bot.me.npub); await got(b, spam.id);
  });

  test('Bei früheren Fassungen gespeicherte Fremde verschwinden beim Start, Bekannte bleiben', async () => {
    const [a, b, toB] = await pair(s); const m = await b.send(a.me.pubkey, { text: 'bleibt' }); await got(a, m.id); a.stop();
    const spammer = 'ab'.repeat(32), old = { ...a.mem.tables.messages.get(m.id), id: 'cd'.repeat(32), conv: spammer, from: spammer, text: 'Schmuddelkram' };
    await a.mem.put('messages', old); await a.mem.put('convs', { id: spammer, peers: [spammer] });
    const a2 = await user(s, '', { store: a.mem });
    assert.deepEqual(a2.conversations().map(c => c.id), [toB]); assert.deepEqual(await texts(a2, toB), ['bleibt']);
    assert.ok(!JSON.stringify([...a.mem.tables.messages.values()]).includes('Schmuddelkram'));
  });

  test('Neues Gerät ohne Kontakte: Verlauf mit Leuten, denen ich geschrieben habe, bleibt vollständig', async () => {
    const [a, b, toB, fromA] = await pair(s);
    const first = await b.send(fromA, { text: 'eins' }); await got(a, first.id); const reply = await a.send(toB, { text: 'zwei' }); await got(b, reply.id);
    await until(() => !a.outbox.size && !b.outbox.size, 'zugestellt');
    const a2 = await user(s, '', { nsec: a.me.nsec }); await got(a2, first.id); await got(a2, reply.id);
    assert.deepEqual(await texts(a2, toB), ['eins', 'zwei']);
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
    await a.addContact(c.me.npub, '', c.me.code); // Cem kennt Anna noch nicht
    const g = await a.openConversation([toB, c.me.pubkey], 'Wandern');
    const m1 = await a.send(g, { text: 'Hallo zusammen' }); await got(b, m1.id); await got(c, m1.id);
    assert.equal(b.conversation(g).name, 'Wandern'); assert.equal(b.conversation(g).peers.length, 2);
    const m2 = await c.send(g, { text: 'Hi' }); await got(a, m2.id); await got(b, m2.id);
    assert.deepEqual(await texts(b, g), ['Hallo zusammen', 'Hi']); assert.deepEqual(await texts(b, fromA), []);
  });

  test('Anfragen und Blockieren', async () => {
    const [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Fremd')]);
    await b.addContact(a.me.npub, '', a.me.code);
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

// Fälle aus der Codeprüfung
describe('Robustheit', { concurrency: true }, () => {
  const servers = async n => Promise.all(Array.from({ length: n }, () => startServer({ port: 0 })));
  const done = async (users, list) => { users.forEach(m => m.stop()); await Promise.all(list.map(x => x.close())); };
  const own = (s, pubkey, kind) => [...s.events.values()].filter(e => e.pubkey === pubkey && e.kind === kind);
  const lists = (s, pubkey) => own(s, pubkey, 10050).flatMap(e => e.tags.map(t => t[1]));

  test('Posteingang nicht abrufbar: Nachricht wartet, statt ins Leere zu gehen', async () => {
    const [s1, s2, look] = await servers(3), lookup = [look.relay];
    const a = await user(s1, 'Anna', { lookup }), b = await user(s2, 'Ben', { lookup });
    await a.addContact(b.me.npub, '', b.me.code).catch(() => {}); a.stop();
    const a2 = await user(s1, '', { store: a.mem, lookup });
    await a2.store.delete('profiles', b.me.pubkey); a2.profiles.clear(); look.reject = true;
    look.clients.forEach(c => c.kill()); const { port } = look; await look.close();
    const m = await a2.send(b.me.pubkey, { text: 'wichtig' }); await got(a2, m.id, x => x.status === 'failed');
    const back = await startServer({ port }); await b.setName('Ben'); await until(() => own(back, b.me.pubkey, 0).length, 'Lookup wieder da');
    await b.setSettings({ relays: [s2.relay] }); await until(() => lists(back, b.me.pubkey).length, 'Liste wieder da');
    a2.retry(); await got(b, m.id); await done([a2, b], [s1, s2, back]);
  });

  test('Unmögliche Zeitstempel werden verworfen', async () => {
    const [s] = await servers(1), [a, b, , fromA] = await pair(s), relay = new Relay(s.relay);
    for (const created_at of [-9e15, -1, 9e15, 1.5]) {
      const wrap = nostr.wrapRumor(nostr.createRumor({ kind: 14, content: 'kaputt', tags: [['p', b.me.pubkey]], created_at }, fromA), nostr.decodeSecret(a.me.nsec), b.me.pubkey);
      assert.ok((await relay.publish(wrap)).ok);
    }
    const m = await a.send(b.me.pubkey, { text: 'gut' }); await got(b, m.id);
    assert.deepEqual(await texts(b, fromA), ['gut']); relay.close(); await done([a, b], [s]);
  });

  test('Import überschreibt keine Posteingangsliste, die gerade nicht abrufbar ist', async () => {
    const [s1, s2, look] = await servers(3);
    const old = await user(s2, 'Alt', { lookup: [look.relay] }); const { nsec, pubkey } = old.me; old.stop();
    const saved = [...look.events.values()], { port } = look; await look.close();
    const neu = await user(s1, '', { nsec, lookup: [look.relay], settle: false });
    await new Promise(r => setTimeout(r, 300)); assert.deepEqual(lists(s1, pubkey), []);
    const back = await startServer({ port }); saved.forEach(e => back.events.set(e.id, e));
    s1.clients.forEach(c => c.kill());
    await until(() => neu.settings.relays.includes(s2.relay), 'Liste übernommen'); assert.deepEqual(lists(back, pubkey), [s2.relay]);
    await done([neu], [s1, s2, back]);
  });

  test('Änderungen während des Veröffentlichens gehen nicht unter', async () => {
    const [s1, s2, s3] = await servers(3), a = await user(s1, 'Anna');
    a.setSettings({ relays: [s1.relay, s2.relay] }); await a.setName('Anne'); await a.setSettings({ relays: [s2.relay, s3.relay] }); await a.setName('Annika');
    await until(() => lists(s3, a.me.pubkey).join() === [s2.relay, s3.relay].join() && own(s3, a.me.pubkey, 0).some(e => JSON.parse(e.content).name === 'Annika'), 'letzter Stand veröffentlicht');
    await done([a], [s1, s2, s3]);
  });

  test('Beendetes Abo wird erneuert', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s);
    b.relayMap.get(s.relay).resubscribe = 50;
    for (const c of s.clients) for (const id of [...c.subs.keys()]) { c.subs.delete(id); c.send(JSON.stringify(['CLOSED', id, 'error: Leerlauf'])); }
    const m = await a.send(toB, { text: 'noch da?' }); await got(b, m.id); await done([a, b], [s]);
  });

  test('Relay mit vertauschtem Inhalt kann echte Nachricht nicht unterdrücken', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s); b.stop();
    const m = await a.send(toB, { text: 'echt' }); await got(a, m.id, x => x.status === 'sent');
    const b2 = await user(s, '', { store: b.mem, settle: false, relays: [s.relay] }); b2.stop();
    const [evil] = await servers(1);
    for (const e of s.events.values()) if (e.kind === 1059 && e.tags[0][1] === toB) evil.events.set(e.id, { ...e, content: 'x' });
    await b.mem.clear.call({ tables: { a: b.mem.tables.seen, b: b.mem.tables.messages } });
    const kv = b.mem.tables.kv; for (const k of [...kv.keys()]) if (k.startsWith('sync:')) kv.delete(k);
    const b3 = await user(evil, '', { store: b.mem, settle: false }); await new Promise(r => setTimeout(r, 200));
    await b3.setSettings({ relays: [evil.relay, s.relay] }); await got(b3, m.id); await done([a, b3], [s, evil]);
  });

  test('Löschen für alle erreicht auch eigene Geräte und nimmt wartende Bearbeitungen mit', async () => {
    const [s1, s2] = await servers(2), a = await user(s1, 'Anna'), b = await user(s2, 'Ben');
    const toB = b.me.pubkey; await a.addContact(b.me.npub);
    await a.store.put('profiles', { pubkey: toB }); a.profiles.set(toB, { pubkey: toB, relays: [s2.relay], fetched: nostr.now() });
    const phone = await user(s1, '', { nsec: a.me.nsec }); s2.reject = true;
    const m = await a.send(toB, { text: 'peinlich' }); await got(phone, m.id); await a.edit(m.id, { text: 'noch peinlicher' });
    await got(a, m.id, x => x.status === 'failed'); await a.remove(m.id, { everyone: true }); s2.reject = false; a.retry();
    await got(phone, m.id, x => x.deleted); await until(() => !a.outbox.size, 'zugestellt');
    await new Promise(r => setTimeout(r, 100)); assert.ok(![...b.ops.values()].some(o => o.content?.includes('peinlich')) && !b.message(m.id));
    await done([a, b, phone], [s1, s2]);
  });

  test('Reaktion vor der ersten Nachricht eines Gesprächs bleibt erhalten', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s);
    const m = await a.send(toB, { text: 'hi' }); await got(b, m.id); await b.react(m.id, '❤️'); await got(a, m.id, x => x.reactions[toB]);
    await until(() => !a.outbox.size && !b.outbox.size, 'zugestellt');
    // Reaktion so datieren, dass sie beim Nachladen zuerst kommt
    const sk = nostr.decodeSecret(a.me.nsec), mine = [...s.events.values()].filter(e => e.kind === 1059 && e.tags[0][1] === a.me.pubkey);
    const order = mine.map(e => [nostr.unwrapRumor(e, sk).kind, e]).sort(([x], [y]) => (y === 7) - (x === 7));
    const [fresh] = await servers(1); order.forEach(([, e], i) => fresh.events.set(e.id, { ...e, created_at: e.created_at }) && i);
    const kinds = []; const a2 = new Messenger({ store: new MemoryStore(), defaults: { relays: [], blossom: [], lookup: [] } }); await a2.start(); await a2.createAccount('x'); a2.stop(); kinds.push(a2);
    const again = await user(fresh, '', { nsec: a.me.nsec, settle: false }); const x = await got(again, m.id, y => Object.keys(y.reactions).length);
    assert.equal(x.reactions[toB], '❤️'); await done([a, b, again], [s, fresh]);
  });

  test('Datei-Server erfährt das Konto nicht', async () => {
    const [s] = await servers(1), [a, b, toB, fromA] = await pair(s), real = globalThis.fetch, headers = [];
    globalThis.fetch = (url, init) => { if (String(url).startsWith(s.http) && init?.headers?.Authorization) headers.push(Buffer.from(init.headers.Authorization.slice(6), 'base64').toString()); return real(url, init); };
    try { const f = await a.sendFile(toB, { bytes: new Uint8Array(10), mime: 'image/png' }); await got(b, f.id); await a.remove(f.id, { everyone: true }); await until(() => !s.blobs.size, 'gelöscht'); } finally { globalThis.fetch = real; }
    assert.ok(headers.length === 2 && headers.every(x => !x.includes(fromA))); await done([a, b], [s]);
  });
});
