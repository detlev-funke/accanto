// Funk in der Nähe: zwei echte Messenger über simulierten Funk, mit und ohne Relay
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { Near } from '../src/core/near.js';
import { bytesToHex, randomBytes } from '../src/core/bytes.js';
import { Air } from './radio.mjs';
import { connect, got, pair, pause, texts, until, user } from './helpers.mjs';

const server = () => startServer({ port: 0 });
const contain = (big, small) => { outer: for (let i = 0; i <= big.length - small.length; i++) { for (let j = 0; j < small.length; j++) if (big[i + j] !== small[j]) continue outer; return true; } return false; };
const radioOn = async (air, ...users) => { for (const m of users) { await m.setSettings({ near: true }); await m.useRadio(air.radio()); } };
const together = (a, b) => until(() => a.conversation(b.me.pubkey)?.near && b.conversation(a.me.pubkey)?.near, 'erkannt');
/** Netz weg: Relay und Dateiserver sind aus, der Funk bleibt. */
const offline = async (s, ...users) => { await s.close(); await until(() => users.every(m => !m.relays()[0].connected), 'offline'); };
const finish = (air, ...users) => { users.forEach(m => m.stop()); air.close(); };

describe('Chat ganz ohne Netz', { concurrency: 4 }, () => {
  test('Aus und wieder an: schnell wieder da, auch wenn eine Seite nie durchkommt und tote Kennungen beim Anwählen Zeit kosten', async () => {
    const s = await server(), [a, b] = await pair(s), air = new Air({ delay: 40, every: 500 }); await radioOn(air, a, b); await together(a, b);
    for (const r of air.radios) { const { connect } = r; r.connect = async id => { if (r.id === b.near.id) { await pause(2500); throw new Error('-2'); } if (![...air.radios].some(x => x.id === id)) await pause(2500); return connect(id); }; }
    const took = [];
    for (let n = 0; n < 5; n++) { await b.setSettings({ near: false }); await pause(700); const start = Date.now(); await b.setSettings({ near: true }); await together(a, b); took.push(Date.now() - start); }
    assert.ok(Math.max(...took) < 4500, took.join(' ')); finish(air, a, b);
  });

  test('Bricht die Verbindung mit dem Bild weg, während schon eine zweite steht, geht es dort sofort weiter', async () => {
    const s = await server(), [a, b, toB] = await pair(s), air = new Air({ delay: 8 }), bytes = new Uint8Array(3_000_000).fill(7);
    await radioOn(air, a, b); await together(a, b); await offline(s, a, b);
    await pause(3100); // älter als TWINS: Kommt dann eine zweite Verbindung, gibt near.js die erste auf
    const m = await a.sendFile(toB, { bytes, mime: 'image/jpeg' }), there = await got(b, m.id), radio = [...air.radios].find(r => r.id === b.near.id), [first] = radio.ends.keys();
    const fetching = b.fetchFile(there); fetching.catch(() => {}); await pause(60);
    const link = await radio.connect(a.near.id); radio.onevent({ t: 'link', link, id: a.near.id, out: true });
    await until(() => !radio.ends.has(first), 'erste zu', 5000); const cut = Date.now();
    const got2 = await fetching; assert.equal(Buffer.compare(got2, bytes), 0); assert.ok(Date.now() - cut < 5000, `${Date.now() - cut} ms`);
    finish(air, a, b);
  });

  test('Gesendete Bilder liegen nur in der Galerie des Handys, die App merkt sich den Verweis', async () => {
    const s = await server(), port = s.port, [a, b, toB] = await pair(s), air = new Air(), album = new Map(), bytes = randomBytes(9000);
    a.album = { save: async x => { album.set(`bild:${album.size}`, x); return `bild:${album.size - 1}`; }, read: async ref => album.get(ref) ?? null };
    await radioOn(air, a, b); await together(a, b); await offline(s, a, b);
    const m = await a.sendFile(toB, { bytes, mime: 'image/jpeg' }), there = await got(b, m.id);
    assert.deepEqual(await b.fetchFile(there), bytes); assert.deepEqual(await a.fetchFile(a.message(m.id)), bytes);
    assert.equal(a.message(m.id).saved, 'bild:0'); assert.equal((await a.store.getAll('blobs')).length, 0, 'nichts in der Datenbank');
    for (const table of ['kv', 'messages', 'outbox', 'near']) assert.ok(JSON.stringify(await a.store.getAll(table)).length < 20_000, table);
    const again = await startServer({ port }); await a.wake(); await until(() => { a.retry(); return !a.blobs.some(x => x.late); }, 'hochgeladen', 15_000); assert.ok(again.blobs.has(m.file.x));
    album.clear(); assert.deepEqual(await a.fetchFile(a.message(m.id)), bytes, 'aus der Galerie gelöscht: vom Server');
    finish(air, a, b); await again.close();
  });

  test('Text, Häkchen, Tippen, Bearbeiten, Löschen, Spiel und Bild', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), air = new Air(); await radioOn(air, a, b); await together(a, b); await offline(s, a, b);
    a.typing(toB); await until(() => b.conversation(fromA).typing.length, 'tippt'); const m = await a.send(toB, { text: 'nur Funk' }); await got(b, m.id); await got(a, m.id, x => x.got?.[toB] === 1 && x.status === 'sent');
    await b.markRead(fromA); await got(a, m.id, x => x.got?.[toB] === 2); await a.edit(m.id, { text: 'nur per Funk' }); await got(b, m.id, x => x.text === 'nur per Funk'); await b.react(m.id, '👍'); await got(a, m.id, x => x.reactions[toB] === '👍');
    const g = await a.invitePlay(toB, 'ttt'); await got(b, g.id); await b.playMove(g.id, '4'); await until(() => a.game(g.id).turn, 'Zug');
    const bytes = new Uint8Array(200_000).map((_, i) => i * 7 + (i >> 8)), pic = await a.sendFile(toB, { bytes, mime: 'image/png', w: 10, h: 10 }), there = await got(b, pic.id); assert.deepEqual(await b.fetchFile(there), bytes); assert.deepEqual(await a.fetchFile(pic), bytes);
    await a.remove(m.id, { everyone: true }); await got(b, m.id, x => x.deleted); finish(air, a, b);
  });

  test('Verpasstes kommt beim Wiedersehen, auch in Gruppen, und nur einmal; später erreicht es die Relays', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const g = await a.createGroup([toB, c.me.pubkey], 'G'); await until(() => b.conversation(g) && c.conversation(g), 'Gruppe'); const air = new Air(); await radioOn(air, a, b); await together(a, b); await until(() => !a.outbox.size && !b.outbox.size, 'ruhig');
    const port = s.port; await offline(s, a, b, c); air.setDown(true); await until(() => !a.conversation(toB).near, 'außer Reichweite'); await a.send(toB, { text: 'eins' }); await a.send(g, { text: 'an alle' }); await b.send(fromA, { text: 'zwei' }); await pause(100); assert.ok(!(await texts(b, fromA)).includes('eins'));
    air.setDown(false); await until(async () => (await texts(b, fromA)).includes('eins') && (await texts(b, g)).includes('an alle') && (await texts(a, toB)).includes('zwei'), 'abgeglichen'); air.setDown(true); await pause(50); air.setDown(false); await together(a, b); await pause(200);
    assert.equal((await texts(b, fromA)).filter(t => t === 'eins').length, 1); const again = await startServer({ port }); await Promise.all([a, b, c].map(m => m.wake())); await until(async () => (await texts(c, g)).includes('an alle'), 'über das Relay', 20_000); finish(air, a, b, c); await again.close();
  });

  test('Verstummte Verbindung, nur eine Seite merkt es: Sie wählt sofort neu, die neue gilt auf beiden Seiten', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), air = new Air(), radios = [air.radio(), air.radio()]; await Promise.all([a.useRadio(radios[0]), b.useRadio(radios[1])]); await Promise.all([a, b].map(m => m.setSettings({ near: true }))); await together(a, b); await offline(s, a, b);
    for (const [i, m, to, other] of [[0, a, toB, b], [1, b, fromA, a]]) {
      await pause(3200); radios[i].fade(8000); const start = Date.now(), sent = await m.send(to, { text: `nach dem Verstummen ${i}` }), back = await other.send(i ? toB : fromA, { text: `zurück ${i}` });
      await Promise.all([got(other, sent.id), got(m, back.id)]); assert.ok(Date.now() - start < 1500, `dauerte ${Date.now() - start} ms`); await until(() => [a, b].every(x => x.near.peers().length === 1), 'eine Verbindung');
    }
    finish(air, a, b);
  });

  test('Reißt der Funk mitten in einem Bild ab, geht es danach dort weiter; auch wenn das Relay noch da ist, wird erneut versucht', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), air = new Air(); await radioOn(air, a, b); await together(a, b); await offline(s, a, b); const bytes = new Uint8Array(900_000).map((_, i) => i * 7 + (i >> 8)), pic = await a.sendFile(toB, { bytes, mime: 'image/png' }), there = await got(b, pic.id);
    const send = a.near.sendTo.bind(a.near), parts = []; a.near.sendTo = (link, head, body) => { if (head.t === 'part') { parts.push(head.i); if (parts.length === 9) { air.setDown(true); return Promise.resolve(false); } } return send(link, head, body); };
    const e = await b.fetchFile(there).then(() => null, e => e); assert.ok(e?.passing, 'darf es wieder versuchen'); air.setDown(false); await until(() => b.near.has(fromA), 'wieder da'); parts.length = 9; const n = parts.length; assert.deepEqual(await b.fetchFile(there), bytes); assert.ok(parts[n] >= 7, `weiter bei Teil ${parts[n]}`); assert.equal(parts.at(-1), 13); finish(air, a, b);
  });

  test('Bild ohne Netz verschickt: landet später auf dem Server', async () => {
    const s = await server(), [a, b, toB] = await pair(s), air = new Air(), port = s.port; await radioOn(air, a, b); await together(a, b); await offline(s, a, b); const bytes = randomBytes(5000), pic = await a.sendFile(toB, { bytes, mime: 'image/png' }), there = await got(b, pic.id); air.setDown(true); await until(() => !b.near.has(a.me.pubkey), 'weg');
    await assert.rejects(b.fetchFile(there)); const again = await startServer({ port }); await a.wake(); await until(async () => { a.retry(); return !a.blobs.some(x => x.late); }, 'hochgeladen', 15_000); assert.deepEqual(await b.fetchFile(there), bytes); finish(air, a, b); await again.close();
  });

  test('Kontakt in der Nähe hinzufügen, ohne Netz: Code gleich, beide bestätigen, dann gleich schreiben', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); await radioOn(air, a, b); await offline(s, a, b); await pause(300); assert.equal(a.nearby().length, 0);
    a.searchNearby(true); await pause(200); assert.equal(b.nearby().length, 0); b.searchNearby(true); await until(() => a.nearby().length === 1 && b.nearby().length === 1 && a.nearby()[0].code === b.nearby()[0].code, 'gefunden'); const [x] = a.nearby(), [y] = b.nearby(); assert.equal(x.name, 'Ben'); assert.equal(x.code, y.code); assert.match(x.code, /^\d{6}$/);
    await a.confirmNearby(x.link); await pause(150); assert.equal(a.contacts().length + b.contacts().length, 0); await b.confirmNearby(y.link); await together(a, b); await until(() => !a.conversation(b.me.pubkey).waiting && !b.conversation(a.me.pubkey).waiting, 'beide angenommen');
    a.searchNearby(false); b.searchNearby(false); const m = await a.send(b.me.pubkey, { text: 'hi' }); await got(b, m.id); assert.equal(b.displayName(a.me.pubkey), 'Anna'); assert.equal(a.displayName(b.me.pubkey), 'Ben'); assert.equal(a.invites().length, 0); finish(air, a, b);
  });
});

describe('Wer erfährt was', { concurrency: 4 }, () => {
  test('Fremde und Blockierte werden nicht erkannt, Entfernte auch nicht; Entsperrte wieder', async () => {
    const s = await server(), [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'), air = new Air(); await radioOn(air, a, b, c); await together(a, b); await pause(200); assert.deepEqual(c.near.peers(), []); assert.deepEqual(a.near.peers().map(l => l.conv), [toB]);
    await b.block(fromA); await until(() => !a.conversation(toB).near, 'getrennt'); await pause(1500); assert.equal(a.conversation(toB).near, false); await b.unblock(fromA); await together(a, b);
    await a.removeContact(toB); await until(() => !b.near.has(fromA), 'entfernt'); await s.close(); finish(air, a, b, c);
  });

  test('In der Luft steht nichts Lesbares: weder Schlüssel noch Adresse oder Text', async () => {
    const s = await server(), [a, b, toB] = await pair(s), air = new Air(); await radioOn(air, a, b); await together(a, b); const m = await a.send(toB, { text: 'Geheimnisvoll' }); await got(b, m.id); const enc = new TextEncoder();
    for (const needle of [enc.encode('Geheimnisvoll'), enc.encode(toB), enc.encode('pubkey'), Uint8Array.from(Buffer.from(toB, 'hex')), Uint8Array.from(Buffer.from(a.contact(toB).keys[0].k, 'hex'))]) assert.ok(!air.frames.some(f => contain(f, needle))); await s.close(); finish(air, a, b);
  });
});

describe('Verbindung', { concurrency: 4 }, () => {
  const K = randomBytes(32), wait = () => pause(20);
  const node = (air, keys = [K], conv = 'x', extra = {}) => { const seen = [], n = new Near({ radio: air.radio(), me: 'x', contacts: () => keys.map(k => ({ conv, keys: [k] })), onpeer: (c, on) => seen.push(on), onmessage: async (c, head, body) => seen.push({ c, head, body }), onpair() {}, ...extra }); n.log = seen; return n; };
  test('Gleichzeitiges Anwählen: am Ende steht genau eine Verbindung, nichts geht verloren', async () => {
    const air = new Air(), a = node(air), b = node(air); await Promise.all([a.start(), b.start()]); await Promise.all([a.radio.connect(b.id), b.radio.connect(a.id)].map(p => p.then(() => {}))); await until(() => a.has('x') && b.has('x'), 'erkannt'); await pause(300); assert.equal(a.peers().length, 1); assert.equal(b.peers().length, 1);
    assert.ok(await a.sendTo(a.peers()[0].link, { t: 'hallo' }, Uint8Array.of(1, 2, 3))); await until(() => b.log.some(e => e.head?.t === 'hallo' && e.body.length === 3), 'da'); a.stop(); b.stop(); air.close();
  });

  test('Ein Dazwischenstehender lernt nichts und wird nicht erkannt; verfälschte Rahmen beenden die Verbindung', async () => {
    const air = new Air(), a = node(air), m = node(air, [randomBytes(32)]); await a.start(); await m.start(); await pause(300); assert.equal(a.peers().length + m.peers().length, 0);
    const b = node(air); await b.start(); await until(() => a.has('x') && b.has('x'), 'erkannt'); const [link, end] = [...a.radio.ends].find(([, e]) => e.peer === b.radio); void link; b.radio.onevent({ t: 'data', link: end.other, data: randomBytes(80) }); await wait(); assert.equal(b.has('x'), false); await until(() => a.has('x') && b.has('x'), 'wieder da'); for (const n of [a, b, m]) n.stop(); air.close();
  });

  test('Müll beim Handschlag bringt nichts aus dem Tritt', async () => {
    const air = new Air(), a = node(air), bad = air.radio(); await a.start(); await bad.start('000000000000'); for (const data of [new Uint8Array(0), randomBytes(32), new Uint8Array(32), randomBytes(5000)]) { const l = await bad.connect(a.id); await bad.send(l, data).catch(() => {}); await bad.send(l, data).catch(() => {}); }
    const b = node(air); await b.start(); await until(() => a.has('x') && b.has('x'), 'erkannt'); a.stop(); b.stop(); air.close();
  });

  test('Fremde wählen einander je Kennung nur einmal an; Marken sind immer gleich viele', async () => {
    const air = new Air(), a = node(air, []), b = node(air, Array.from({ length: 30 }, () => randomBytes(32))); await a.start(); await b.start(); await pause(2600); assert.equal(a.radio.dials + b.radio.dials, 1); const probes = air.frames.filter(f => f.length > 1000); assert.equal(probes.length, 2); assert.equal(probes[0].length, probes[1].length); assert.ok(bytesToHex(probes[0]) !== bytesToHex(probes[1])); a.stop(); b.stop(); air.close();
  });
});
