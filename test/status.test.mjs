// Statusbilder: dieselbe Freigabe wie das Profilbild, verschlüsselte Dateien, nichts für Fremde
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { pack, unpack } from '../src/core/backup.js';
import { toBase64 } from '../src/core/bytes.js';
import { Messenger } from '../src/core/messenger.js';
import * as nostr from '../src/core/nostr.js';
import { cleanShots, MAX_CAPTION, MAX_SHOT, MAX_THUMB, MAX_TITLE, shotInfo, openShot, THUMB_SIZE } from '../src/core/picture.js';
import { DECOS } from '../src/core/styles.js';
import { jpeg, svg, webp } from './bilder.mjs';
import { connect, found, inject, link, pair, pause, secretOf, until, user } from './helpers.mjs';
import { MemoryStore } from './memory-store.mjs';

const SHOT = 1035, shot = (n, more) => ({ bytes: jpeg(n, { w: 1920, h: 1080, size: 5000 }), w: 1920, h: 1080, text: `Bild ${n}`, thumb: toBase64(jpeg(n, { w: 32, h: 18, size: 300 })), ...more });
const texts = (m, id) => m.shots(id).map(s => s.text), sees = (m, id, ...list) => until(() => JSON.stringify(texts(m, id)) === JSON.stringify(list), `sieht ${list}`);
const entry = (n, more = {}) => ({ x: String(n % 10).repeat(64), url: '', key: 'a'.repeat(64), nonce: 'b'.repeat(24), w: 10, h: 10, ts: 1000, text: '', thumb: '', ...more });
/** Ein Paar, das seine Bilder schon tauscht */
const friends = async () => { const s = await startServer({ port: 0 }), [a, b, ben, anna] = await pair(s); await a.showPicture(ben, true); return { s, a, b, ben, anna, end: async () => { a.stop(); b.stop(); await s.close(); } }; };

describe('Statusbilder', { concurrency: 4 }, () => {
  test('Die Liste ist streng geprüft', () => {
    const good = entry(1, { url: 'https://a.example/x', text: 'Am See', thumb: toBase64(jpeg(0, { w: 32, h: 18, size: 300 })) }); assert.deepEqual(cleanShots([good]), [good]); assert.deepEqual(cleanShots([]), []);
    for (const bad of [{ x: 'zz' }, { url: 'http://a.example/x' }, { url: 'javascript:alert(1)' }, { url: null }, { url: `https://a.example/${'x'.repeat(300)}` }, { key: 'a' }, { nonce: 'b'.repeat(23) }, { w: 5000 }, { h: 0 }, { ts: 'x' }, { text: 'x'.repeat(MAX_CAPTION + 1) }, { text: 5 }, { thumb: toBase64(svg) }, { thumb: toBase64(jpeg(0, { size: MAX_THUMB + 5 })) }, { thumb: undefined }, { title: 5 }, { title: 'x'.repeat(MAX_TITLE + 1) }, { until: -1 }, { until: 'x' }, { until: 1.5 }]) assert.equal(cleanShots([{ ...good, ...bad }]), null, JSON.stringify(bad));
    for (const bad of [null, {}, 'x', [null], [good, good], Array.from({ length: 16 }, (_, i) => entry(0, { x: i.toString(16).repeat(64) }))]) assert.equal(cleanShots(bad), null);
    assert.equal(cleanShots([{ ...good, text: 'a\u202Eb\r\n\n\n\nc' }])[0].text, 'ab\n\nc'); assert.deepEqual(cleanShots([{ ...good, title: 'Ab\nend', until: 5, style: { id: 'mittelerde', size: 900, böse: 1 }, off: 'x', fremd: 1 }])[0], { ...good, title: 'Abend', until: 5, style: { id: 'mittelerde', size: 160, ink: 'sepia', paper: 'pergament' } }); assert.deepEqual(shotInfo({ style: { id: 'gibtsnicht' }, title: ' ', until: 0, off: false }), { text: '' });
    assert.ok(openShot(jpeg(0, { w: 1920, h: 1920 }))); assert.ok(openShot(webp({ w: 1000, h: 90 }))); for (const x of [svg, jpeg(0, { w: 1921 }), jpeg(0, { size: MAX_SHOT + 1 }), undefined]) assert.equal(openShot(x), null);
  });

  test('Ohne Freigabe nur der Hinweis und nichts auf dem Datei-Server; danach kommt die ganze Liste, einmal hochgeladen', async () => {
    const s = await startServer({ port: 0 }), [a, b, ben, anna] = await pair(s); await a.setDevices(false); await a.addShot(shot(1)); await until(() => b.pictures(anna).has, 'Hinweis'); await pause(300);
    assert.deepEqual(b.shots(anna), []); assert.equal(s.blobs.size, 0, 'niemand soll es sehen, also liegt es auf keinem Server'); assert.equal(a.shots(a.me.pubkey)[0].waiting, false); assert.deepEqual((await a.fetchShot(a.me.pubkey, a.shots(a.me.pubkey)[0].x)).bytes, shot(1).bytes);
    await b.askPicture(anna); await until(() => a.pictures(ben).wants, 'gefragt'); assert.deepEqual(b.shots(anna), []); await a.showPicture(ben, true); await sees(b, anna, 'Bild 1'); await until(() => !b.pictures(anna).has && !b.pictures(anna).asked, 'getauscht');
    await a.addShot(shot(2, { text: '' })); await sees(b, anna, 'Bild 1', ''); assert.equal(s.blobs.size, 2);
    const [one] = b.shots(anna); assert.ok(one.fresh); assert.equal(one.thumb, shot(1).thumb); const got = await b.fetchShot(anna, one.x); assert.deepEqual(got.bytes, shot(1).bytes); assert.equal(got.mime, 'image/jpeg');
    assert.equal(a.blobs.length, 0, 'nach dem Hochladen liegt es hier nicht mehr'); assert.ok(![...s.blobs.values()].some(x => Buffer.from(x).includes(Buffer.from(shot(1).bytes.slice(0, 200)))), 'dort nur verschlüsselt');
    assert.equal(a.conversation(ben).unread + b.conversation(anna).unread, 0, 'zählt nicht als ungelesen'); assert.deepEqual([a.byConv.get(ben)?.length ?? 0, b.byConv.get(anna)?.length ?? 0], [0, 0]); [a, b].forEach(m => m.stop()); await s.close();
  });

  test('Ansehen merkt sich nur mein Gerät; Untertitel ändern, entfernen, zurücknehmen', async () => {
    const { s, a, b, ben, anna, end } = await friends(); await a.addShot(shot(1)); await a.addShot(shot(2)); await sees(b, anna, 'Bild 1', 'Bild 2'); const [one, two] = b.shots(anna); await b.setDevices(false); await until(() => !b.leftovers.length, 'Ablage geräumt'); await pause(300); const n = s.events.size;
    await b.seeShot(anna, one.x); assert.deepEqual(b.shots(anna).map(x => x.fresh), [false, true]); await pause(200); assert.equal(s.events.size, n, 'niemand erfährt es');
    await a.changeShot(one.x, { text: '  Am\nSee  ' }); await sees(b, anna, 'Am\nSee', 'Bild 2'); assert.equal(b.shots(anna)[0].fresh, false, 'ein neuer Untertitel ist kein neues Bild'); assert.equal(s.blobs.size, 2);
    await a.removeShot(one.x); await sees(b, anna, 'Bild 2'); await until(() => s.blobs.size === 1, 'Datei gelöscht'); assert.ok(b.shots(anna)[0].fresh); await until(() => b.rows.pics.get(`${anna}:status`).seen.length === 0, 'nichts Altes gemerkt'); await assert.rejects(b.fetchShot(anna, one.x), /no longer/);
    await a.showPicture(ben, false); await sees(b, anna); assert.ok(!JSON.stringify([...b.rows.pics.values()]).includes(two.key), 'auch der Schlüssel ist weg'); await a.addShot(shot(3)); await pause(300); assert.deepEqual(b.shots(anna), []); await a.showPicture(ben, true); await sees(b, anna, 'Bild 2', 'Bild 3'); await end();
  });

  test('Höchstens 15, höchstens so groß; mit den längsten Angaben passt die Liste in eine Nachricht', async () => {
    const { s, a, b, anna, end } = await friends(); for (const bytes of [svg, jpeg(0, { w: 4000 }), jpeg(0, { size: MAX_SHOT + 1 })]) await assert.rejects(a.addShot(shot(0, { bytes }))); await assert.rejects(a.addShot(shot(0, { thumb: toBase64(svg) }))); assert.equal(a.blobs.length, 0);
    const text = '"\u4e2d'.repeat(150), title = '"\u4e2d'.repeat(30), style = { id: 'ringlesbar', size: 150, ink: 'gruen', paper: 'schulheft', deco: DECOS.slice(0, 5).map(d => d.id) }, thumb = toBase64(jpeg(0, { w: 60, h: 40, size: THUMB_SIZE })); for (let i = 0; i < 15; i++) await a.addShot(shot(i, { text, title, until: nostr.now() + 9e5, style, thumb })); await sees(b, anna, ...Array(15).fill(text)); await assert.rejects(a.addShot(shot(16)), /15 status photos/); assert.equal(a.shots(a.me.pubkey).length, 15); const most = Math.max(...[...s.events.values()].map(e => JSON.stringify(e).length)); assert.ok(most < 65_000, `${most} Zeichen`); await end();
  });

  test('Datei-Server weg: Das Bild steht schon bei mir, die anderen erfahren es nach dem Hochladen', async () => {
    const { s, a, b, anna, end } = await friends(); const put = a.settings.blossom; a.settings.blossom = ['http://127.0.0.1:9']; await a.addShot(shot(1)); await until(() => !a.uploading, 'Versuch'); assert.ok(a.shots(a.me.pubkey)[0].waiting); await pause(200); assert.deepEqual(b.shots(anna), []);
    a.settings.blossom = put; a.retry(); await sees(b, anna, 'Bild 1'); assert.equal(a.shots(a.me.pubkey)[0].waiting, false); const [{ x }] = b.shots(anna); s.blobs.clear(); await assert.rejects(b.fetchShot(anna, x), /no longer on the server/); await end();
  });

  test('Fremde, Unsinn, Altes und untergeschobene Dateien', async () => {
    const { s, a, b, ben, anna, end } = await friends(), K = secretOf(a, ben), now = nostr.now(), say = (x, at = now, tags = [['p', anna]]) => ({ kind: SHOT, content: JSON.stringify(x), tags, created_at: at });
    await inject(s, b, K, say({ list: [entry(1, { url: 'http://böse.example' })] }), say({ list: Array(16).fill(entry(1)) }, now + 1), say([], now + 2), say({ list: [entry(1), 5] }, now + 3)); await b.send(anna, { text: 'eins' }); await until(() => a.byConv.get(ben)?.length, 'Text'); assert.deepEqual(a.shots(ben), []);
    await inject(s, b, K, say({ list: [entry(1, { text: 'neu', ts: now + 9e6 })] }, now + 20)); await sees(a, ben, 'neu'); assert.ok(a.shots(ben)[0].ts <= now + 60, 'nicht aus der Zukunft'); await inject(s, b, K, say({ list: [] }, now + 10)); await b.send(anna, { text: 'zwei' }); await until(() => a.byConv.get(ben).length === 2, 'Text'); assert.deepEqual(texts(a, ben), ['neu']);
    // Der Verweis führt zu etwas anderem als einem Bild, oder zu etwas viel Größerem
    for (const bytes of [svg, jpeg(0, { size: MAX_SHOT + 5000 })]) { const { encryptFile, sha256Hex, upload } = await import('../src/core/blossom.js'), enc = await encryptFile(bytes), x = await sha256Hex(enc.data), sk = nostr.generateKey(), { url } = await upload([s.http], enc.data, () => e => nostr.signEvent(e, sk)); await inject(s, b, K, say({ list: [entry(1, { x, url, key: enc.key, nonce: enc.nonce, text: String(bytes.length) })] }, nostr.now() + 40 + (bytes === svg ? 0 : 5))); await sees(a, ben, String(bytes.length)); await assert.rejects(a.fetchShot(ben, x)); }
    const c = await user(s, 'Clara'); await connect(b, c); const g = await b.createGroup([anna, c.me.pubkey], 'Runde'); await until(() => a.conversation(g) && c.conversation(g), 'Gruppe'); await a.acceptConversation(g); await inject(s, c, secretOf(c, g), say({ list: [entry(1)] }, now, [['g', g]])); await c.join(await link(a)); await until(() => a.contact(c.me.pubkey)?.status === 'request', 'Anfrage'); await inject(s, c, secretOf(c, anna), say({ list: [entry(1)] })); await c.send(anna, { text: 'hallo' }); await until(() => a.byConv.get(c.me.pubkey)?.length, 'Text');
    assert.ok(![...a.rows.pics.keys()].some(k => k.startsWith(c.me.pubkey) || k.startsWith(g))); await a.addShot(shot(1)); await sees(b, anna, 'Bild 1'); await pause(200); assert.deepEqual(c.shots(anna), []); c.stop(); await end();
  });

  test('Zweites eigenes Gerät: Liste, Ansehen und Entfernen gleichen sich ab; Entfernen des Kontakts nimmt alles mit', async () => {
    const { s, a, b, ben, anna, end } = await friends(); await a.addShot(shot(1)); await sees(b, anna, 'Bild 1'); const b2 = await user(s, '', { nsec: b.me.nsec }), a2 = await user(s, '', { nsec: a.me.nsec }); await sees(b2, anna, 'Bild 1'); await sees(a2, anna, 'Bild 1');
    const [{ x }] = b.shots(anna); assert.deepEqual((await b2.fetchShot(anna, x)).bytes, shot(1).bytes); await b2.seeShot(anna, x); await until(() => !b.shots(anna)[0].fresh, 'auch hier angesehen'); await a2.addShot(shot(2)); await sees(b, anna, 'Bild 1', 'Bild 2'); await sees(a, anna, 'Bild 1', 'Bild 2'); await until(() => !a.shots(anna)[1].waiting, 'hochgeladen'); await a.removeShot(x); await sees(b2, anna, 'Bild 2'); await until(() => s.blobs.size === 1, 'gelöscht'); await until(() => a2.blobs.length === 0, 'auch dort nichts mehr');
    await b.removeContact(anna); assert.ok(!JSON.stringify([...b.rows.pics.values()]).includes('Bild 2')); await until(() => !b2.isContact(anna), 'entfernt'); await until(() => !JSON.stringify([...b2.rows.pics.values()]).includes('Bild 2'), 'auch dort'); await b.join(await link(a)); await until(() => b.shots(anna).length, 'wieder da'); assert.equal(a.pictures(ben).shown, true); a2.stop(); b2.stop(); await end();
  });

  test('Reihenfolge: Umordnen kommt bei Kontakten an, Angesehenes bleibt angesehen', async () => {
    const { a, b, anna, end } = await friends(); for (const n of [1, 2, 3]) await a.addShot(shot(n)); await sees(b, anna, 'Bild 1', 'Bild 2', 'Bild 3'); const [one, two, three] = b.shots(anna).map(s => s.x); await b.seeShot(anna, one);
    await a.moveShot(one, 2); await sees(b, anna, 'Bild 2', 'Bild 3', 'Bild 1'); assert.deepEqual(b.shots(anna).map(s => s.fresh), [true, true, false]); await a.moveShot(three, 0); await sees(b, anna, 'Bild 3', 'Bild 2', 'Bild 1');
    await a.moveShot('f'.repeat(64), 0); await a.moveShot(two, 1); await pause(100); assert.deepEqual(a.shots(a.me.pubkey).map(s => s.text), ['Bild 3', 'Bild 2', 'Bild 1']); await end();
  });

  test('Ausblenden, Ablaufen, wieder zeigen, austauschen: Kontakte sehen nur, was gilt, und behalten keinen Schlüssel', async () => {
    const { s, a, b, anna, end } = await friends(), has = key => JSON.stringify([...b.rows.pics.values()]).includes(key); await a.addShot(shot(1, { title: 'See' })); await a.addShot(shot(2)); await sees(b, anna, 'Bild 1', 'Bild 2'); assert.equal(b.shots(anna)[0].title, 'See');
    const [one, two] = b.shots(anna); await a.changeShot(one.x, { off: true }); await sees(b, anna, 'Bild 2'); assert.ok(!has(one.key)); assert.deepEqual(a.shots(a.me.pubkey).map(x => !!x.hidden), [true, false]); assert.equal(s.blobs.size, 2, 'die Datei bleibt, damit es zurückkommen kann');
    await a.changeShot(one.x, { off: false }); await sees(b, anna, 'Bild 1', 'Bild 2'); assert.equal(b.shots(anna)[0].title, 'See'); await b.seeShot(anna, two.x);
    await a.changeShot(two.x, { until: nostr.now() + 2 }); await until(() => b.shots(anna)[1]?.until, 'befristet'); await sees(b, anna, 'Bild 1'); await until(() => !has(two.key), 'Schlüssel weg'); assert.deepEqual(a.shots(a.me.pubkey).map(x => !!x.over), [false, true]); await pause(300);
    await a.changeShot(two.x, { until: 0 }); await sees(b, anna, 'Bild 1', 'Bild 2'); assert.ok(a.shots(a.me.pubkey).every(x => !x.over));
    const fresh = await a.replaceShot(one.x, shot(7)); await until(() => b.shots(anna)[0]?.x === fresh, 'ausgetauscht'); assert.deepEqual([b.shots(anna)[0].title, b.shots(anna)[0].fresh], ['See', true]); assert.deepEqual((await b.fetchShot(anna, fresh)).bytes, shot(7).bytes); await until(() => s.blobs.size === 2, 'alte Datei gelöscht'); await assert.rejects(a.replaceShot(one.x, shot(8)), /no longer/); await end();
  });

  test('Abgelaufen, während die App des Kontakts zu war; meine eigene war auch zu', async () => {
    const { a, b, anna, end } = await friends(); await a.addShot(shot(1, { until: nostr.now() + 2 })); await sees(b, anna, 'Bild 1'); const [{ key }] = b.shots(anna); b.stop(); await pause(2300);
    const c = await new Messenger({ store: b.mem, defaults: b.defaults }).start(); assert.deepEqual(c.shots(anna), []); await until(() => !JSON.stringify([...c.rows.pics.values()]).includes(key), 'aufgeräumt'); c.stop(); await end();
  });

  test('Sicherung: Liste und Angesehenes kommen mit', async () => {
    const { a, b, anna, end } = await friends(); await a.addShot(shot(1)); await a.addShot(shot(2)); await sees(b, anna, 'Bild 1', 'Bild 2'); await b.seeShot(anna, b.shots(anna)[0].x); await b.addShot(shot(5)); await until(() => !b.uploading && !b.shots(b.me.pubkey)[0].waiting, 'hochgeladen'); b.stop();
    const store = new MemoryStore(); await unpack(store, await pack(b.mem, 'Drei grüne Äpfel'), 'Drei grüne Äpfel'); const d = await new Messenger({ store, defaults: b.defaults }).start(); assert.deepEqual(d.shots(anna).map(x => [x.text, x.fresh]), [['Bild 1', false], ['Bild 2', true]]); assert.deepEqual((await d.fetchShot(d.me.pubkey, d.shots(d.me.pubkey)[0].x)).bytes, shot(5).bytes); d.stop(); await end();
  });

  test('Bluetooth-Bekanntschaft: Die Datei kommt über Funk, nichts geht auf einen Server; beim Wechsel bleibt alles und kommt danach auch ohne Nähe', async () => {
    const { s, air, a, b, ben, anna, end } = await found({ devices: false }); await a.addShot(shot(1)); await until(() => b.pictures(anna).has, 'Hinweis'); await a.showPicture(ben, true); await sees(b, anna, 'Bild 1'); const [{ x, url }] = b.shots(anna); assert.equal(url, ''); assert.equal(a.shots(a.me.pubkey)[0].waiting, false); assert.deepEqual((await b.fetchShot(anna, x)).bytes, shot(1).bytes); await b.seeShot(anna, x); assert.equal(s.blobs.size, 0); assert.equal(a.blobs.length, 1);
    await a.offerSwap(ben); await b.offerSwap(anna); const A = a.me.pubkey, B = b.me.pubkey; await until(() => a.isContact(B) && b.isContact(A) && !a.contact(ben) && !b.contact(anna), 'ausgetauscht'); await until(() => b.shots(A)[0]?.url, 'jetzt mit Adresse'); assert.equal(s.blobs.size, 1); assert.equal(b.shots(A)[0].fresh, false, 'schon angesehen'); assert.deepEqual([...b.rows.pics.keys()].filter(k => k.startsWith(anna)), []); air.close(); assert.deepEqual((await b.fetchShot(A, x)).bytes, shot(1).bytes); await end();
  });
});
