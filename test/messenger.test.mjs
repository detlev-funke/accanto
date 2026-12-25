// Ende-zu-Ende über echtes WebSocket-Relay und echten Blossom-Server (dev/server.mjs).
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import * as channel from '../src/core/channel.js';
import { hexToBytes } from '../src/core/bytes.js';
import { Messenger } from '../src/core/messenger.js';
import * as nostr from '../src/core/nostr.js';
import { Relay } from '../src/core/relay.js';
import { MemoryStore } from './memory-store.mjs';

const until = async (check, what, ms = 6000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await check(); if (v) return v; if (Date.now() > end) assert.fail(`Zeitüberschreitung: ${what}`); await new Promise(r => setTimeout(r, 15)); }
};
const pause = ms => new Promise(r => setTimeout(r, ms));
const all = [];
after(() => all.forEach(m => m.stop())); // auch nach Fehlschlägen: offene Verbindungen hielten den Testlauf am Leben
async function user(server, name, { store = new MemoryStore(), nsec, relays = [server.relay], ...defaults } = {}) {
  const m = await new Messenger({ store, defaults: { relays, blossom: [server.http], ...defaults } }).start();
  if (nsec) await m.importAccount(nsec); else if (!m.me) await m.createAccount(name);
  m.mem = store; all.push(m);
  await until(() => m.relays()[0].connected, `${name} verbunden`);
  return m;
}
const link = async (m, label = '') => channel.decodeInvite(m.inviteCode(await m.newInvite(label)));
/** b nimmt eine Einladung von a an, a bestätigt */
async function connect(a, b) {
  await b.join(await link(a)); const toB = b.me.pubkey, toA = a.me.pubkey;
  await until(() => a.contact(toB), 'Anfrage'); await a.acceptConversation(toB);
  await until(() => !b.conversation(toA).waiting, 'angenommen');
}
async function pair(server) {
  const [a, b] = await Promise.all([user(server, 'Anna'), user(server, 'Ben')]);
  await connect(a, b);
  return [a, b, b.me.pubkey, a.me.pubkey]; // a schreibt an toB, b sieht das Gespräch fromA
}
const texts = async (m, conv) => (await m.messages(conv)).map(x => x.deleted ? '†' : x.text);
const got = (m, id, cond = () => true) => until(() => { const x = m.message(id); return x && cond(x) && x; }, `Nachricht ${id.slice(0, 6)}`);
const secretOf = (m, conv) => hexToBytes(m.contact(conv)?.keys[0].k ?? m.rows.groups.get(conv).key);
const wrapsTo = (s, K) => [...s.events.values()].filter(e => e.kind === 1059 && e.tags[0][1] === channel.address(K));
/** Am Messenger vorbei in einen Kanal schreiben, wie es eine bösartige App könnte */
async function inject(server, m, K, ...events) {
  const relay = new Relay(server.relay), sk = nostr.decodeSecret(m.me.nsec);
  for (const e of events) assert.ok((await relay.publish(channel.seal(e.sig ? e : nostr.signEvent(e, sk), K))).ok);
  relay.close();
}

describe('Messenger', { concurrency: true }, () => {
  let s;
  before(async () => { s = await startServer({ port: 0 }); });
  after(async () => { all.forEach(m => m.stop()); await s.close(); });

  test('Text mit Stil, Thread und Link kommt an; auf dem Relay steht nichts über die Personen', async () => {
    const own = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(own);
    const sent = await a.send(toB, { text: 'Hallo #Urlaub bahn.de', style: { id: 'mittelerde', size: 120 }, thread: 'planung' });
    const m = await got(b, sent.id);
    assert.deepEqual([m.text, m.tags, m.links, m.mine, m.from, m.conv], ['Hallo #Urlaub bahn.de', ['urlaub', 'planung'], ['https://bahn.de/'], false, fromA, fromA]);
    assert.equal(m.style.id, 'mittelerde'); assert.equal(m.style.size, 120);
    await got(a, sent.id, x => x.status === 'sent');
    assert.equal(b.displayName(fromA), 'Anna'); assert.equal(a.displayName(toB), 'Ben');
    assert.equal(b.conversation(fromA).unread, 1); await b.markRead(fromA); assert.equal(b.conversation(fromA).unread, 0);
    const events = [...own.events.values()], visible = JSON.stringify(events);
    for (const secret of [fromA, toB, 'Anna', 'Ben', 'Hallo', ...a.rows.invites.keys()]) assert.ok(!visible.includes(secret), `${secret} steht offen auf dem Relay`);
    assert.deepEqual([...new Set(events.map(e => e.kind))].sort(), [1059, 30078]);
    // Jeder Umschlag hat einen eigenen Absender, jede Ablage gehört genau einem Konto
    const wraps = events.filter(e => e.kind === 1059); assert.equal(new Set(wraps.map(e => e.pubkey)).size, wraps.length);
    assert.equal(new Set(events.filter(e => e.kind === 30078).map(e => e.pubkey)).size, 2);
    a.stop(); b.stop(); await own.close();
  });

  test('Einladung: Schreiben geht sofort, kommt als Anfrage an und wird angenommen', async () => {
    const [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), invite = await link(a, 'Stammtisch'), toA = a.me.pubkey, toB = b.me.pubkey;
    a.stop(); await b.join(invite, 'Meine Anna'); const hi = await b.send(toA, { text: 'Hallo' }); await got(b, hi.id, x => x.status === 'sent');
    assert.equal(b.displayName(toA), 'Meine Anna'); assert.ok(b.conversation(toA).waiting);
    const a2 = await user(s, '', { store: a.mem }); await got(a2, hi.id);
    assert.deepEqual(a2.conversations().map(c => [c.id, c.name, c.accepted]), [[toB, 'Ben', false]]); assert.equal(a2.isContact(toB), false);
    assert.deepEqual(a2.invites().map(i => [i.label, i.joined]), [['Stammtisch', 1]]);
    await a2.acceptConversation(toB); await until(() => !b.conversation(toA).waiting, 'angenommen'); assert.equal(b.theirName(toA), 'Anna');
    await assert.rejects(a2.join(invite), /eigene/);
  });

  test('Ohne gültige Einladung kommt nichts durch', async () => {
    const [a, b, c] = await Promise.all([user(s, 'Anna'), user(s, 'Bot'), user(s, 'Cem')]), old = await link(a), open = await link(a);
    await a.revokeInvite(old.secret); await b.join(old); await b.join({ ...open, secret: channel.newSecret() });
    const spam = await b.send(a.me.pubkey, { text: 'Schau mal https://spam.example' }); await got(b, spam.id, x => x.status === 'sent');
    await c.join(open); await until(() => a.contact(c.me.pubkey), 'echte Anfrage');
    assert.deepEqual(a.conversations().map(x => x.name), ['Cem']); assert.ok(!JSON.stringify(Object.values(a.mem.tables).map(t => [...t.values()])).includes('spam'));
  });

  test('Zurückgezogene Einladung: Verbundene bleiben, Neue nicht', async () => {
    const [a, b, c] = await Promise.all([user(s, 'Anna'), user(s, 'Ben'), user(s, 'Cem')]), invite = await link(a);
    await b.join(invite); await until(() => a.contact(b.me.pubkey), 'Ben'); await a.revokeInvite(invite.secret); await pause(80);
    await c.join(invite); const m = await b.send(a.me.pubkey, { text: 'noch da' }); await got(a, m.id); await pause(100); assert.equal(a.contact(c.me.pubkey), undefined);
  });

  test('Entfernen: Person kommt nicht mehr durch, erst mit neuer Einladung wieder', async () => {
    const [a, b, toB, fromA] = await pair(s); const m = await a.send(toB, { text: 'alt' }); await got(b, m.id);
    await a.removeContact(toB); assert.equal(a.conversation(toB), null); assert.equal(a.mem.tables.messages.size, 0);
    assert.ok(!JSON.stringify([...a.mem.tables.contacts.values()]).includes('Ben')); await pause(80);
    const lost = await b.send(fromA, { text: 'Hallo?' }); await got(b, lost.id, x => x.status === 'sent'); await pause(150); assert.equal(a.message(lost.id), null);
    await pause(1000); await b.join(await link(a)); const back = await b.send(fromA, { text: 'wieder da' }); await got(a, back.id);
    assert.equal(a.conversation(toB).accepted, false); assert.deepEqual(await texts(a, toB), ['wieder da']);
  });

  test('Beide laden sich gegenseitig ein', async () => {
    const [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), [ia, ib] = [await link(a), await link(b)];
    await Promise.all([a.join(ib), b.join(ia)]); await until(() => a.contact(b.me.pubkey)?.keys.length === 2 && b.contact(a.me.pubkey)?.keys.length === 2, 'beide Geheimnisse');
    assert.ok(a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey));
    const x = await a.send(b.me.pubkey, { text: 'x' }), y = await b.send(a.me.pubkey, { text: 'y' }); await got(b, x.id); await got(a, y.id);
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
    await inject(s, b, secretOf(b, fromA), ...[5, 1010].map(kind => ({ kind, content: 'gefälscht', tags: [['p', fromA], ['e', m2.id]] })));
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

  test('Untergeschobenes: falscher Absender, falscher Empfänger, unmögliche Zeit', async () => {
    const [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'), K = secretOf(b, fromA), sk = nostr.decodeSecret(c.me.nsec);
    const hi = await a.send(toB, { text: 'echt' }); await got(b, hi.id);
    const original = channel.open(wrapsTo(s, K).find(w => channel.open(w, K).id === hi.id), K);
    await inject(s, b, K, nostr.signEvent({ kind: 14, content: 'von Cem', tags: [['p', fromA]] }, sk), { kind: 14, content: 'an jemand anderen', tags: [['p', c.me.pubkey]] },
      { ...original, content: 'verändert' }, { kind: 14, content: 'uralt', tags: [['p', fromA]], created_at: 1.5 }, { kind: 14, content: 'minus', tags: [['p', fromA]], created_at: -1 });
    const last = await b.send(fromA, { text: 'gut' }); await got(a, last.id); assert.deepEqual(await texts(a, toB), ['echt', 'gut']);
  });

  test('Gruppe: alle lesen alles, auch ohne Kontakt untereinander; Umbenennen erreicht alle', async () => {
    const [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const toC = c.me.pubkey;
    await a.renameContact(toC, 'Der Nervige');
    const g = await a.createGroup([toB, toC], 'Wandern'); await until(() => b.conversation(g) && c.conversation(g), 'Gruppe angekommen');
    const m1 = await a.send(g, { text: 'Hallo zusammen' }); await got(b, m1.id); await got(c, m1.id);
    assert.deepEqual([b.conversation(g).name, b.conversation(g).peers.length, b.conversation(g).accepted], ['Wandern', 2, true]);
    assert.equal(b.displayName(toC), 'Cem', 'Annas eigener Name für Cem bleibt bei ihr');
    const m2 = await c.send(g, { text: 'Hi' }); await got(a, m2.id); await got(b, m2.id); await got(c, m2.id, x => x.status === 'sent');
    assert.deepEqual(await texts(b, g), ['Hallo zusammen', 'Hi']); assert.deepEqual(await texts(b, fromA), []);
    assert.equal(wrapsTo(s, secretOf(a, g)).length, 2, 'ein Umschlag je Nachricht, egal wie viele mitlesen');
    await b.renameGroup(g, 'Bergziegen'); await until(() => a.conversation(g).name === 'Bergziegen' && c.conversation(g).name === 'Bergziegen', 'umbenannt');
    await c.setName('Cemal'); await until(() => b.displayName(toC) === 'Cemal' && a.theirName(toC) === 'Cemal', 'neuer Name'); assert.equal(a.displayName(toC), 'Der Nervige');
    // Wer geht, bekommt nichts mehr, und die Gruppe kommt nicht zurück
    await c.deleteConversation(g); const m3 = await a.send(g, { text: 'Tschüss' }); await got(b, m3.id); await pause(100); assert.equal(c.message(m3.id), null); assert.equal(c.conversation(g), null);
    // Fremde Hand im Gruppenkanal: Ein Mitglied kann nicht im Namen eines anderen schreiben
    const forged = channel.open(wrapsTo(s, secretOf(a, g))[0], secretOf(a, g)); await inject(s, b, secretOf(a, g), { ...forged, content: 'gefälscht' });
  });

  test('Nachricht aus einer Gruppe lässt sich nicht in eine andere verpflanzen', async () => {
    const [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'); await connect(a, c);
    const [g, h] = [await a.createGroup([toB, c.me.pubkey], 'Eins'), await a.createGroup([toB, c.me.pubkey], 'Zwei')]; await until(() => b.conversation(g) && b.conversation(h) && c.conversation(h), 'Gruppen');
    const m = await a.send(g, { text: 'nur für Eins' }); await got(c, m.id); const K = secretOf(b, g), event = wrapsTo(s, K).map(w => channel.open(w, K)).find(e => e.id === m.id);
    const c2 = c; await c2.remove(m.id, { everyone: false }); await inject(s, b, secretOf(b, h), event); await inject(s, b, secretOf(b, fromA), event);
    const mark = await b.send(h, { text: 'Marke' }); await got(c, mark.id); assert.deepEqual(await texts(c, h), ['Marke']); assert.deepEqual(await texts(a, toB), []);
  });

  test('Aus der Gruppe heraus anfragen: nur die Person selbst kann es lesen', async () => {
    const [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const toC = c.me.pubkey;
    const g = await a.createGroup([toB, toC], 'Wandern'); await until(() => b.conversation(g) && c.conversation(g), 'Gruppe');
    await b.askMember(toC); assert.ok(b.asked(toC)); await until(() => c.contact(toB), 'Anfrage bei Cem');
    assert.equal(c.conversation(toB).accepted, false); assert.equal(c.displayName(toB), 'Ben'); assert.equal(a.contact(toC).keys.length, 1);
    await c.acceptConversation(toB); await until(() => b.isContact(toC) && !b.conversation(toC).waiting, 'verbunden'); assert.equal(b.asked(toC), undefined);
    const m = await c.send(toB, { text: 'direkt' }); await got(b, m.id); assert.deepEqual(await texts(b, toC), ['direkt']); assert.equal(a.message(m.id), null); assert.ok(fromA);
  });

  test('Blockieren: nichts kommt an, auch nicht nachträglich; Entsperren verbindet wieder', async () => {
    const [a, b, toB, fromA] = await pair(s); const m1 = await b.send(fromA, { text: 'vorher' }); await got(a, m1.id);
    await a.block(toB); assert.equal(a.conversations().length, 0); await pause(1100); const bad = await b.send(fromA, { text: 'Hallo?' }); await got(b, bad.id, x => x.status === 'sent');
    await b.join(await link(a)); await pause(1100); await a.unblock(toB); const ok = await b.send(fromA, { text: 'nachher' }); await got(a, ok.id);
    assert.deepEqual(await texts(a, toB), ['vorher', 'nachher']);
  });

  test('Neues Gerät: Name, Kontakte, Gruppen, Einladungen und Verlauf kommen von selbst', async () => {
    const [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); await a.renameContact(toB, 'Benni'); await a.newInvite('Verein');
    const g = await a.createGroup([toB, c.me.pubkey], 'Wandern'); await until(() => b.conversation(g), 'Gruppe');
    const m1 = await a.send(toB, { text: 'eins' }), m2 = await a.send(toB, { text: 'zwei' }), m3 = await a.send(toB, { text: 'drei' }); await got(b, m3.id);
    const r = await b.send(fromA, { text: 'vier' }); await got(a, r.id); const inGroup = await b.send(g, { text: 'Gruppe!' }); await got(a, inGroup.id);
    await a.edit(m1.id, { text: 'EINS' }); await a.remove(m2.id, { everyone: true }); await a.react(r.id, '👍'); await got(b, r.id, x => x.reactions[fromA]);
    await until(() => !a.outbox.size, 'alles zugestellt');
    const a2 = await user(s, '', { nsec: a.me.nsec }); assert.equal(a2.me.name, 'Anna');
    await until(async () => (await texts(a2, toB)).join() === 'EINS,†,drei,vier' && a2.message(r.id).reactions[fromA] && a2.message(inGroup.id), 'Verlauf auf neuem Gerät');
    assert.deepEqual([a2.displayName(toB), a2.conversation(g).name, a2.contacts().length], ['Benni', 'Wandern', 2]); assert.ok(a2.invites().some(i => i.label === 'Verein'));
    assert.deepEqual([a2.message(m1.id).mine, a2.message(r.id).mine], [true, false]);
    // Ab jetzt laufen beide Geräte nebeneinander
    const live = await a2.send(toB, { text: 'vom Zweitgerät' }); await got(a, live.id); await got(b, live.id); await a.renameGroup(g, 'Klettern'); await until(() => a2.conversation(g).name === 'Klettern', 'umbenannt');
    await a2.removeContact(c.me.pubkey); await until(() => !a.contact(c.me.pubkey), 'überall entfernt');
    a.stop(); const again = await user(s, '', { store: a.mem }); assert.deepEqual(await texts(again, toB), ['EINS', '†', 'drei', 'vier', 'vom Zweitgerät']);
  });

  test('Beide eigenen Geräte sehen eine neue Anfrage; angenommen auf einem gilt auf beiden', async () => {
    const [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), a2 = await user(s, '', { nsec: a.me.nsec }), invite = await link(a2); await until(() => a.invites().length, 'Einladung abgeglichen');
    await b.join(invite); const toB = b.me.pubkey; await until(() => a.contact(toB) && a2.contact(toB), 'auf beiden'); await a.acceptConversation(toB); await until(() => a2.isContact(toB), 'angenommen');
    assert.deepEqual(a.contact(toB).keys, a2.contact(toB).keys); const m = await b.send(a.me.pubkey, { text: 'hi' }); await got(a, m.id); await got(a2, m.id);
    const wrong = await a.send(toB, { text: 'von Gerät 1' }); assert.equal((await got(a2, wrong.id)).mine, true);
  });

  test('Notizen an mich erreichen das andere Gerät', async () => {
    const a = await user(s, 'Anna'), a2 = await user(s, '', { nsec: a.me.nsec }), m = await a.send(a.me.pubkey, { text: 'Milch' }); await got(a, m.id, x => x.status === 'sent'); await got(a2, m.id); assert.equal(a2.conversations()[0].name, 'Notizen an mich');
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
  test('Relay mit Anmeldepflicht (NIP-42): Anmeldung mit Wegwerfschlüssel, nie mit dem Konto', async () => {
    const s = await startServer({ port: 0, requireAuth: true }); const [a, b, toB, fromA] = await pair(s);
    const names = [...s.clients].map(c => c.authed); assert.ok(names.length && names.every(n => n && ![toB, fromA].includes(n))); assert.equal(new Set(names).size, names.length);
    const m = await a.send(toB, { text: 'angemeldet' }); await got(b, m.id);
    a.stop(); b.stop(); await s.close();
  });
});

// Fälle aus der Codeprüfung und rund um den Abgleich
describe('Robustheit', { concurrency: true }, () => {
  const servers = async n => Promise.all(Array.from({ length: n }, () => startServer({ port: 0 })));
  const done = async (users, list) => { users.forEach(m => m.stop()); await Promise.all(list.map(x => x.close())); };
  const vault = s => [...s.events.values()].filter(e => e.kind === 30078);

  test('Verschiedene Relays: Der Link nennt meine, und ein Umzug spricht sich herum', async () => {
    const [s1, s2, s3] = await servers(3), a = await user(s1, 'Anna'), b = await user(s2, 'Ben'); await a.setSettings({ relays: [s3.relay] }); await until(() => a.relays()[0].connected, 's3');
    const invite = await link(a), toB = b.me.pubkey, toA = a.me.pubkey; assert.deepEqual(invite.relays, [s3.relay]); await b.join(invite);
    await until(() => a.contact(toB), 'Anfrage'); await a.acceptConversation(toB); const m = await a.send(toB, { text: 'hin' }); await got(b, m.id); const r = await b.send(toA, { text: 'zurück' }); await got(a, r.id);
    await a.setSettings({ relays: [s1.relay] }); await until(() => b.contact(toA).relays.join() === s1.relay, 'Umzug bekannt'); const n = await b.send(toA, { text: 'neu' }); await got(a, n.id);
    await pause(1100); await a.setSettings({ relays: [s3.relay] }); await until(() => b.contact(toA).relays.join() === s3.relay && vault(s3).length >= 3, 'Ablage auf s3');
    // Ein neues Gerät kennt nur die üblichen Relays (hier s1) und findet trotzdem den Weg
    const a2 = await user(s1, '', { nsec: a.me.nsec }); assert.deepEqual(a2.settings.relays, [s3.relay]); await until(() => a2.isContact(toB), 'Kontakt'); await got(a2, r.id);
    await done([a, a2, b], [s1, s2, s3]);
  });

  test('Offline auf beiden Geräten geändert: Beides bleibt erhalten', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s), a2 = await user(s, '', { nsec: a.me.nsec }); await until(() => a2.isContact(toB), 'abgeglichen'); b.stop(); const { port } = s, saved = [...s.events.values()]; await s.close();
    await until(() => !a.relays()[0].connected && !a2.relays()[0].connected, 'getrennt'); await a.renameContact(toB, 'Benni'); await a.newInvite('von 1'); await a2.block(toB); await a2.newInvite('von 2');
    const back = await startServer({ port }); saved.forEach(e => back.events.set(e.id, e)); await Promise.all([a.wake(), a2.wake()]);
    for (const m of [a, a2]) await until(() => m.contact(toB).status === 'blocked' && m.contact(toB).name === 'Benni' && ['von 1', 'von 2'].every(l => m.invites().some(i => i.label === l)), 'zusammengeführt');
    await pause(200); const ids = [...back.events.keys()].join(); await pause(400); assert.equal([...back.events.keys()].join(), ids, 'kein Hin und Her'); await done([a, a2], [back]);
  });

  test('Relay hat alles vergessen: Ablage wird dort ergänzt', async () => {
    const [s] = await servers(1), [a, b] = await pair(s); await pause(150); const before = vault(s).length, { port } = s; await s.close(); const back = await startServer({ port }); await Promise.all([a.wake(), b.wake()]);
    await until(() => vault(back).length === before, 'Ablage wieder da'); await done([a, b], [back]);
  });

  test('Anmelden ohne erreichbaren Server scheitert, statt ein leeres Konto anzulegen', async () => {
    const [s] = await servers(1), a = await user(s, 'Anna'), { nsec } = a.me; a.stop(); await s.close();
    const m = await new Messenger({ store: new MemoryStore(), defaults: { relays: [s.relay], blossom: [] } }).start(); await assert.rejects(m.importAccount(nsec), /erreichbar/); assert.equal(m.me, null); m.stop();
  });

  test('Neues Gerät verarbeitet die alte Anfrage vor dem Kontakt: Er bleibt angenommen', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s); await pause(150); a.stop(); b.stop();
    // Das eine Relay kennt nur Profil und Einladung, das andere mit dem Kontakt ist erst später erreichbar
    const [slow, full] = await servers(2), { port } = full; await full.close();
    const inbox = new Set([...a.rows.invites.keys()].map(id => channel.address(hexToBytes(id)))), contact = Buffer.from(nostr.deriveKey(nostr.deriveKey(nostr.decodeSecret(a.me.nsec), 'accanto/ablage'), `contacts:${toB}`)).toString('hex');
    for (const e of s.events.values()) if (e.kind === 1059 ? inbox.has(e.tags[0][1]) : e.tags[0][1] !== contact) slow.events.set(e.id, e);
    const a2 = await user(slow, '', { nsec: a.me.nsec, relays: [slow.relay, full.relay] }); await until(() => a2.contact(toB)?.status === 'request', 'als Anfrage gesehen');
    const back = await startServer({ port }); for (const e of s.events.values()) back.events.set(e.id, e); a2.wake();
    await until(() => a2.isContact(toB), 'Kontakt gilt'); await pause(150); assert.ok(a2.isContact(toB));
    const rows = x => [...x.events.values()].find(e => e.tags[0][1] === contact)?.created_at; await until(() => rows(slow) && rows(slow) === rows(back), 'beide Relays auf demselben Stand'); await done([a2], [s, slow, back]);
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
    const [evil] = await servers(1);
    for (const e of s.events.values()) if (e.kind === 1059) evil.events.set(e.id, { ...e, content: 'x' });
    await b.mem.clear.call({ tables: { a: b.mem.tables.seen, b: b.mem.tables.messages } });
    const kv = b.mem.tables.kv; for (const k of [...kv.keys()]) if (k.startsWith('sync:')) kv.delete(k);
    const b3 = await user(evil, '', { store: b.mem }); await pause(200);
    await b3.setSettings({ relays: [evil.relay, s.relay] }); await got(b3, m.id); await done([a, b3], [s, evil]);
  });

  test('Löschen für alle erreicht auch eigene Geräte und nimmt wartende Bearbeitungen mit', async () => {
    const [s1, s2] = await servers(2), a = await user(s1, 'Anna'), b = await user(s2, 'Ben'), toB = b.me.pubkey;
    await a.join(channel.decodeInvite(channel.encodeInvite({ pubkey: toB, secret: await b.newInvite(''), relays: [s2.relay] }))); await until(() => b.contact(a.me.pubkey), 'Anfrage'); await b.acceptConversation(a.me.pubkey); await pause(150);
    const phone = await user(s1, '', { nsec: a.me.nsec }); await until(() => phone.isContact(toB), 'Kontakt'); s2.reject = true;
    const m = await a.send(toB, { text: 'peinlich' }); await got(phone, m.id); await a.edit(m.id, { text: 'noch peinlicher' });
    await got(a, m.id, x => x.status === 'failed'); await a.remove(m.id, { everyone: true }); s2.reject = false; a.retry();
    await got(phone, m.id, x => x.deleted); await until(() => !a.outbox.size, 'zugestellt');
    await pause(100); assert.ok(![...b.ops.values()].some(o => o.content?.includes('peinlich')) && !b.message(m.id));
    await done([a, b, phone], [s1, s2]);
  });

  test('Reaktion vor der ersten Nachricht eines Gesprächs bleibt erhalten', async () => {
    const [s] = await servers(1), [a, b, toB] = await pair(s);
    const m = await a.send(toB, { text: 'hi' }); await got(b, m.id); await b.react(m.id, '❤️'); await got(a, m.id, x => x.reactions[toB]);
    await until(() => !a.outbox.size && !b.outbox.size, 'zugestellt');
    // Reaktion so datieren, dass sie beim Nachladen zuerst kommt
    const K = secretOf(a, toB), order = [...s.events.values()].map(e => [e.tags[0][1] === channel.address(K) && channel.open(e, K).kind === 7, e]).sort(([x], [y]) => y - x);
    const [fresh] = await servers(1); order.forEach(([, e]) => fresh.events.set(e.id, e));
    const again = await user(fresh, '', { nsec: a.me.nsec }); const x = await got(again, m.id, y => Object.keys(y.reactions).length);
    assert.equal(x.reactions[toB], '❤️'); await done([a, b, again], [s, fresh]);
  });

  test('Datei-Server erfährt das Konto nicht', async () => {
    const [s] = await servers(1), [a, b, toB, fromA] = await pair(s), real = globalThis.fetch, headers = [];
    globalThis.fetch = (url, init) => { if (String(url).startsWith(s.http) && init?.headers?.Authorization) headers.push(Buffer.from(init.headers.Authorization.slice(6), 'base64').toString()); return real(url, init); };
    try { const f = await a.sendFile(toB, { bytes: new Uint8Array(10), mime: 'image/png' }); await got(b, f.id); await a.remove(f.id, { everyone: true }); await until(() => !s.blobs.size, 'gelöscht'); } finally { globalThis.fetch = real; }
    assert.ok(headers.length === 2 && headers.every(x => !x.includes(fromA))); await done([a, b], [s]);
  });
});
