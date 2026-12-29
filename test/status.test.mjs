// Status pictures: the same approval as the profile picture, encrypted files, nothing for strangers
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
const texts = (m, id) => m.shots(id).map(s => s.text), sees = (m, id, ...list) => until(() => JSON.stringify(texts(m, id)) === JSON.stringify(list), `sees ${list}`);
const entry = (n, more = {}) => ({ x: String(n % 10).repeat(64), url: '', key: 'a'.repeat(64), nonce: 'b'.repeat(24), w: 10, h: 10, ts: 1000, text: '', thumb: '', ...more });
/** A pair that already exchanges its pictures */
const friends = async () => { const s = await startServer({ port: 0 }), [a, b, ben, anna] = await pair(s); await a.showPicture(ben, true); return { s, a, b, ben, anna, end: async () => { a.stop(); b.stop(); await s.close(); } }; };

describe('Status pictures', { concurrency: 4 }, () => {
  test('The list is strictly validated', () => {
    const good = entry(1, { url: 'https://a.example/x', text: 'Am See', thumb: toBase64(jpeg(0, { w: 32, h: 18, size: 300 })) }); assert.deepEqual(cleanShots([good]), [good]); assert.deepEqual(cleanShots([]), []);
    for (const bad of [{ x: 'zz' }, { url: 'http://a.example/x' }, { url: 'javascript:alert(1)' }, { url: null }, { url: `https://a.example/${'x'.repeat(300)}` }, { key: 'a' }, { nonce: 'b'.repeat(23) }, { w: 5000 }, { h: 0 }, { ts: 'x' }, { text: 'x'.repeat(MAX_CAPTION + 1) }, { text: 5 }, { thumb: toBase64(svg) }, { thumb: toBase64(jpeg(0, { size: MAX_THUMB + 5 })) }, { thumb: undefined }, { title: 5 }, { title: 'x'.repeat(MAX_TITLE + 1) }, { until: -1 }, { until: 'x' }, { until: 1.5 }]) assert.equal(cleanShots([{ ...good, ...bad }]), null, JSON.stringify(bad));
    for (const bad of [null, {}, 'x', [null], [good, good], Array.from({ length: 16 }, (_, i) => entry(0, { x: i.toString(16).repeat(64) }))]) assert.equal(cleanShots(bad), null);
    assert.equal(cleanShots([{ ...good, text: 'a\u202Eb\r\n\n\n\nc' }])[0].text, 'ab\n\nc'); assert.deepEqual(cleanShots([{ ...good, title: 'Ab\nend', until: 5, style: { id: 'mittelerde', size: 900, böse: 1 }, off: 'x', fremd: 1 }])[0], { ...good, title: 'Abend', until: 5, style: { id: 'mittelerde', size: 160, ink: 'sepia', paper: 'pergament' } }); assert.deepEqual(shotInfo({ style: { id: 'gibtsnicht' }, title: ' ', until: 0, off: false }), { text: '' });
    assert.ok(openShot(jpeg(0, { w: 1920, h: 1920 }))); assert.ok(openShot(webp({ w: 1000, h: 90 }))); for (const x of [svg, jpeg(0, { w: 1921 }), jpeg(0, { size: MAX_SHOT + 1 }), undefined]) assert.equal(openShot(x), null);
  });

  test('Without approval only the hint and nothing on the file server; after that the whole list comes, uploaded once', async () => {
    const s = await startServer({ port: 0 }), [a, b, ben, anna] = await pair(s); await a.setDevices(false); await a.addShot(shot(1)); await until(() => b.pictures(anna).has, 'hint'); await pause(300);
    assert.deepEqual(b.shots(anna), []); assert.equal(s.blobs.size, 0, 'nobody is meant to see it, so it is not on any server'); assert.equal(a.shots(a.me.pubkey)[0].waiting, false); assert.deepEqual((await a.fetchShot(a.me.pubkey, a.shots(a.me.pubkey)[0].x)).bytes, shot(1).bytes);
    await b.askPicture(anna); await until(() => a.pictures(ben).wants, 'asked'); assert.deepEqual(b.shots(anna), []); await a.showPicture(ben, true); await sees(b, anna, 'Bild 1'); await until(() => !b.pictures(anna).has && !b.pictures(anna).asked, 'exchanged');
    await a.addShot(shot(2, { text: '' })); await sees(b, anna, 'Bild 1', ''); assert.equal(s.blobs.size, 2);
    const [one] = b.shots(anna); assert.ok(one.fresh); assert.equal(one.thumb, shot(1).thumb); const got = await b.fetchShot(anna, one.x); assert.deepEqual(got.bytes, shot(1).bytes); assert.equal(got.mime, 'image/jpeg');
    assert.equal(a.blobs.length, 0, 'after the upload it is no longer here'); assert.ok(![...s.blobs.values()].some(x => Buffer.from(x).includes(Buffer.from(shot(1).bytes.slice(0, 200)))), 'only encrypted there');
    assert.equal(a.conversation(ben).unread + b.conversation(anna).unread, 0, 'does not count as unread'); assert.deepEqual([a.byConv.get(ben)?.length ?? 0, b.byConv.get(anna)?.length ?? 0], [0, 0]); [a, b].forEach(m => m.stop()); await s.close();
  });

  test('Only my device remembers viewing; change a caption, remove, take back', async () => {
    const { s, a, b, ben, anna, end } = await friends(); await a.addShot(shot(1)); await a.addShot(shot(2)); await sees(b, anna, 'Bild 1', 'Bild 2'); const [one, two] = b.shots(anna); await b.setDevices(false); await until(() => !b.leftovers.length, 'vault cleared'); await pause(300); const n = s.events.size;
    await b.seeShot(anna, one.x); assert.deepEqual(b.shots(anna).map(x => x.fresh), [false, true]); await pause(200); assert.equal(s.events.size, n, 'nobody learns of it');
    await a.changeShot(one.x, { text: '  Am\nSee  ' }); await sees(b, anna, 'Am\nSee', 'Bild 2'); assert.equal(b.shots(anna)[0].fresh, false, 'a new caption is not a new picture'); assert.equal(s.blobs.size, 2);
    await a.removeShot(one.x); await sees(b, anna, 'Bild 2'); await until(() => s.blobs.size === 1, 'file deleted'); assert.ok(b.shots(anna)[0].fresh); await until(() => b.rows.pics.get(`${anna}:status`).seen.length === 0, 'nothing old remembered'); await assert.rejects(b.fetchShot(anna, one.x), /no longer/);
    await a.showPicture(ben, false); await sees(b, anna); assert.ok(!JSON.stringify([...b.rows.pics.values()]).includes(two.key), 'the key is gone too'); await a.addShot(shot(3)); await pause(300); assert.deepEqual(b.shots(anna), []); await a.showPicture(ben, true); await sees(b, anna, 'Bild 2', 'Bild 3'); await end();
  });

  test('At most 15, at most this big; with the longest details the list fits into one message', async () => {
    const { s, a, b, anna, end } = await friends(); for (const bytes of [svg, jpeg(0, { w: 4000 }), jpeg(0, { size: MAX_SHOT + 1 })]) await assert.rejects(a.addShot(shot(0, { bytes }))); await assert.rejects(a.addShot(shot(0, { thumb: toBase64(svg) }))); assert.equal(a.blobs.length, 0);
    const text = '"\u4e2d'.repeat(150), title = '"\u4e2d'.repeat(30), style = { id: 'ringlesbar', size: 150, ink: 'gruen', paper: 'schulheft', deco: DECOS.slice(0, 5).map(d => d.id) }, thumb = toBase64(jpeg(0, { w: 60, h: 40, size: THUMB_SIZE })); for (let i = 0; i < 15; i++) await a.addShot(shot(i, { text, title, until: nostr.now() + 9e5, style, thumb })); await sees(b, anna, ...Array(15).fill(text)); await assert.rejects(a.addShot(shot(16)), /15 status photos/); assert.equal(a.shots(a.me.pubkey).length, 15); const most = Math.max(...[...s.events.values()].map(e => JSON.stringify(e).length)); assert.ok(most < 65_000, `${most} characters`); await end();
  });

  test('File server gone: the picture is already shown to me, the others learn of it after the upload', async () => {
    const { s, a, b, anna, end } = await friends(); const put = a.settings.blossom; a.settings.blossom = ['http://127.0.0.1:9']; await a.addShot(shot(1)); await until(() => !a.uploading, 'attempt'); assert.ok(a.shots(a.me.pubkey)[0].waiting); await pause(200); assert.deepEqual(b.shots(anna), []);
    a.settings.blossom = put; a.retry(); await sees(b, anna, 'Bild 1'); assert.equal(a.shots(a.me.pubkey)[0].waiting, false); const [{ x }] = b.shots(anna); s.blobs.clear(); await assert.rejects(b.fetchShot(anna, x), /no longer on the server/); await end();
  });

  test('Strangers, nonsense, old things and planted files', async () => {
    const { s, a, b, ben, anna, end } = await friends(), K = secretOf(a, ben), now = nostr.now(), say = (x, at = now, tags = [['p', anna]]) => ({ kind: SHOT, content: JSON.stringify(x), tags, created_at: at });
    await inject(s, b, K, say({ list: [entry(1, { url: 'http://böse.example' })] }), say({ list: Array(16).fill(entry(1)) }, now + 1), say([], now + 2), say({ list: [entry(1), 5] }, now + 3)); await b.send(anna, { text: 'eins' }); await until(() => a.byConv.get(ben)?.length, 'text'); assert.deepEqual(a.shots(ben), []);
    await inject(s, b, K, say({ list: [entry(1, { text: 'neu', ts: now + 9e6 })] }, now + 20)); await sees(a, ben, 'neu'); assert.ok(a.shots(ben)[0].ts <= now + 60, 'not from the future'); await inject(s, b, K, say({ list: [] }, now + 10)); await b.send(anna, { text: 'zwei' }); await until(() => a.byConv.get(ben).length === 2, 'text'); assert.deepEqual(texts(a, ben), ['neu']);
    // The reference leads to something other than a picture, or to something much bigger
    for (const bytes of [svg, jpeg(0, { size: MAX_SHOT + 5000 })]) { const { encryptFile, sha256Hex, upload } = await import('../src/core/blossom.js'), enc = await encryptFile(bytes), x = await sha256Hex(enc.data), sk = nostr.generateKey(), { url } = await upload([s.http], enc.data, () => e => nostr.signEvent(e, sk)); await inject(s, b, K, say({ list: [entry(1, { x, url, key: enc.key, nonce: enc.nonce, text: String(bytes.length) })] }, nostr.now() + 40 + (bytes === svg ? 0 : 5))); await sees(a, ben, String(bytes.length)); await assert.rejects(a.fetchShot(ben, x)); }
    const c = await user(s, 'Clara'); await connect(b, c); const g = await b.createGroup([anna, c.me.pubkey], 'Runde'); await until(() => a.conversation(g) && c.conversation(g), 'group'); await a.acceptConversation(g); await inject(s, c, secretOf(c, g), say({ list: [entry(1)] }, now, [['g', g]])); await c.join(await link(a)); await until(() => a.contact(c.me.pubkey)?.status === 'request', 'request'); await inject(s, c, secretOf(c, anna), say({ list: [entry(1)] })); await c.send(anna, { text: 'hallo' }); await until(() => a.byConv.get(c.me.pubkey)?.length, 'text');
    assert.ok(![...a.rows.pics.keys()].some(k => k.startsWith(c.me.pubkey) || k.startsWith(g))); await a.addShot(shot(1)); await sees(b, anna, 'Bild 1'); await pause(200); assert.deepEqual(c.shots(anna), []); c.stop(); await end();
  });

  test('Second own device: list, viewing and removing are synced; removing the contact takes everything with it', async () => {
    const { s, a, b, ben, anna, end } = await friends(); await a.addShot(shot(1)); await sees(b, anna, 'Bild 1'); const b2 = await user(s, '', { nsec: b.me.nsec }), a2 = await user(s, '', { nsec: a.me.nsec }); await sees(b2, anna, 'Bild 1'); await sees(a2, anna, 'Bild 1');
    const [{ x }] = b.shots(anna); assert.deepEqual((await b2.fetchShot(anna, x)).bytes, shot(1).bytes); await b2.seeShot(anna, x); await until(() => !b.shots(anna)[0].fresh, 'viewed here too'); await a2.addShot(shot(2)); await sees(b, anna, 'Bild 1', 'Bild 2'); await sees(a, anna, 'Bild 1', 'Bild 2'); await until(() => !a.shots(anna)[1].waiting, 'uploaded'); await a.removeShot(x); await sees(b2, anna, 'Bild 2'); await until(() => s.blobs.size === 1, 'deleted'); await until(() => a2.blobs.length === 0, 'nothing left there either');
    await b.removeContact(anna); assert.ok(!JSON.stringify([...b.rows.pics.values()]).includes('Bild 2')); await until(() => !b2.isContact(anna), 'removed'); await until(() => !JSON.stringify([...b2.rows.pics.values()]).includes('Bild 2'), 'there too'); await b.join(await link(a)); await until(() => b.shots(anna).length, 'back again'); assert.equal(a.pictures(ben).shown, true); a2.stop(); b2.stop(); await end();
  });

  test('Contact removed on a device that knew less than my other one: no pictures stay behind on either, not even from before this was cleaned up', async () => {
    const { s, a, b, ben, anna, end } = await friends(); await a.addShot(shot(1)); await sees(b, anna, 'Bild 1'); const b2 = await user(s, '', { nsec: b.me.nsec }); await sees(b2, anna, 'Bild 1');
    b.stop(); await pause(1100); await a.addShot(shot(2)); await sees(b2, anna, 'Bild 1', 'Bild 2'); await pause(200); const left = m => JSON.stringify([...m.rows.pics.values()]).includes('Bild');
    await b.removeContact(anna); const c = await new Messenger({ store: b.mem, defaults: b.defaults }).start(); assert.ok(!c.isContact(anna)); await until(() => !b2.isContact(anna), 'removed'); await until(() => !left(c) && !left(b2), 'gone from both'); await pause(2000); assert.ok(!left(c) && !left(b2), 'and it stays that way');
    await c.join(await link(a)); await until(() => c.shots(anna).length === 2 && b2.shots(anna).length === 2, 'back after reconnecting'); await pause(2000); assert.equal(b2.shots(anna).length, 2); assert.ok(a.isContact(ben)); b2.stop(); c.stop(); await end();
  });

  test('Order: rearranging reaches contacts, viewed ones stay viewed', async () => {
    const { a, b, anna, end } = await friends(); for (const n of [1, 2, 3]) await a.addShot(shot(n)); await sees(b, anna, 'Bild 1', 'Bild 2', 'Bild 3'); const [one, two, three] = b.shots(anna).map(s => s.x); await b.seeShot(anna, one);
    await a.moveShot(one, 2); await sees(b, anna, 'Bild 2', 'Bild 3', 'Bild 1'); assert.deepEqual(b.shots(anna).map(s => s.fresh), [true, true, false]); await a.moveShot(three, 0); await sees(b, anna, 'Bild 3', 'Bild 2', 'Bild 1');
    await a.moveShot('f'.repeat(64), 0); await a.moveShot(two, 1); await pause(100); assert.deepEqual(a.shots(a.me.pubkey).map(s => s.text), ['Bild 3', 'Bild 2', 'Bild 1']); await end();
  });

  test('Hide, expire, show again, replace: contacts only see what is current and keep no key', async () => {
    const { s, a, b, anna, end } = await friends(), has = key => JSON.stringify([...b.rows.pics.values()]).includes(key); await a.addShot(shot(1, { title: 'See' })); await a.addShot(shot(2)); await sees(b, anna, 'Bild 1', 'Bild 2'); assert.equal(b.shots(anna)[0].title, 'See');
    const [one, two] = b.shots(anna); await a.changeShot(one.x, { off: true }); await sees(b, anna, 'Bild 2'); assert.ok(!has(one.key)); assert.deepEqual(a.shots(a.me.pubkey).map(x => !!x.hidden), [true, false]); assert.equal(s.blobs.size, 2, 'the file stays so that it can come back');
    await a.changeShot(one.x, { off: false }); await sees(b, anna, 'Bild 1', 'Bild 2'); assert.equal(b.shots(anna)[0].title, 'See'); await b.seeShot(anna, two.x);
    await a.changeShot(two.x, { until: nostr.now() + 2 }); await until(() => b.shots(anna)[1]?.until, 'time-limited'); await sees(b, anna, 'Bild 1'); await until(() => !has(two.key), 'key gone'); assert.deepEqual(a.shots(a.me.pubkey).map(x => !!x.over), [false, true]); await pause(300);
    await a.changeShot(two.x, { until: 0 }); await sees(b, anna, 'Bild 1', 'Bild 2'); assert.ok(a.shots(a.me.pubkey).every(x => !x.over));
    const fresh = await a.replaceShot(one.x, shot(7)); await until(() => b.shots(anna)[0]?.x === fresh, 'replaced'); assert.deepEqual([b.shots(anna)[0].title, b.shots(anna)[0].fresh], ['See', true]); assert.deepEqual((await b.fetchShot(anna, fresh)).bytes, shot(7).bytes); await until(() => s.blobs.size === 2, 'old file deleted'); await assert.rejects(a.replaceShot(one.x, shot(8)), /no longer/); await end();
  });

  test('Expired while the contact\'s app was closed; my own was closed too', async () => {
    const { a, b, anna, end } = await friends(); await a.addShot(shot(1, { until: nostr.now() + 2 })); await sees(b, anna, 'Bild 1'); const [{ key }] = b.shots(anna); b.stop(); await pause(2300);
    const c = await new Messenger({ store: b.mem, defaults: b.defaults }).start(); assert.deepEqual(c.shots(anna), []); await until(() => !JSON.stringify([...c.rows.pics.values()]).includes(key), 'cleaned up'); c.stop(); await end();
  });

  test('Backup: list and viewed ones come along', async () => {
    const { a, b, anna, end } = await friends(); await a.addShot(shot(1)); await a.addShot(shot(2)); await sees(b, anna, 'Bild 1', 'Bild 2'); await b.seeShot(anna, b.shots(anna)[0].x); await b.addShot(shot(5)); await until(() => !b.uploading && !b.shots(b.me.pubkey)[0].waiting, 'uploaded'); b.stop();
    const store = new MemoryStore(); await unpack(store, await pack(b.mem, 'Drei grüne Äpfel'), 'Drei grüne Äpfel'); const d = await new Messenger({ store, defaults: b.defaults }).start(); assert.deepEqual(d.shots(anna).map(x => [x.text, x.fresh]), [['Bild 1', false], ['Bild 2', true]]); assert.deepEqual((await d.fetchShot(d.me.pubkey, d.shots(d.me.pubkey)[0].x)).bytes, shot(5).bytes); d.stop(); await end();
  });

  test('Bluetooth acquaintance: the file comes over Bluetooth, nothing goes to a server; when switching, everything stays and then also comes without being nearby', async () => {
    const { s, air, a, b, ben, anna, end } = await found({ devices: false }); await a.addShot(shot(1)); await until(() => b.pictures(anna).has, 'hint'); await a.showPicture(ben, true); await sees(b, anna, 'Bild 1'); const [{ x, url }] = b.shots(anna); assert.equal(url, ''); assert.equal(a.shots(a.me.pubkey)[0].waiting, false); assert.deepEqual((await b.fetchShot(anna, x)).bytes, shot(1).bytes); await b.seeShot(anna, x); assert.equal(s.blobs.size, 0); assert.equal(a.blobs.length, 1);
    await a.offerSwap(ben); await b.offerSwap(anna); const A = a.me.pubkey, B = b.me.pubkey; await until(() => a.isContact(B) && b.isContact(A) && !a.contact(ben) && !b.contact(anna), 'replaced'); await until(() => b.shots(A)[0]?.url, 'now with an address'); assert.equal(s.blobs.size, 1); assert.equal(b.shots(A)[0].fresh, false, 'already viewed'); assert.deepEqual([...b.rows.pics.keys()].filter(k => k.startsWith(anna)), []); air.close(); assert.deepEqual((await b.fetchShot(A, x)).bytes, shot(1).bytes); await end();
  });
});
