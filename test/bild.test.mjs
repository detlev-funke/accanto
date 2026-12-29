// Profile pictures: only after permission per contact, only real small pictures, nothing for strangers
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { pack, unpack } from '../src/core/backup.js';
import { toBase64 } from '../src/core/bytes.js';
import { Messenger } from '../src/core/messenger.js';
import * as nostr from '../src/core/nostr.js';
import { MAX_PIC, openPicture } from '../src/core/picture.js';
import { PROJECT } from '../src/core/project.js';
import { jpeg, png, svg, webp } from './bilder.mjs';
import { connect, found, inject, link, pair, pause, secretOf, until, user } from './helpers.mjs';
import { MemoryStore } from './memory-store.mjs';

const PIC = 1034, b64 = toBase64, A1 = jpeg(1), A2 = jpeg(2), B1 = jpeg(3);
const shows = (m, id, bytes, what = 'Bild') => until(() => m.picture(id) === (bytes ? b64(bytes) : ''), what);
const holds = (m, bytes) => JSON.stringify([...m.rows.pics.values(), ...m.rows.contacts.values()]).includes(b64(bytes));

describe('Profile pictures', { concurrency: 4 }, () => {
  test('Only real, small, still pictures count', () => {
    for (const x of [jpeg(), jpeg(0, { size: MAX_PIC }), png(), webp(), webp({ kind: 'VP8X' })]) assert.ok(openPicture(b64(x)));
    assert.deepEqual((({ mime, w, h }) => ({ mime, w, h }))(openPicture(b64(jpeg(0, { w: 200, h: 100 })))), { mime: 'image/jpeg', w: 200, h: 100 }); assert.equal(openPicture(b64(webp({ kind: 'VP8X', w: 300, h: 40 }))).w, 300); assert.equal(openPicture(b64(webp({ w: 90, h: 40 }))).h, 40);
    for (const x of [svg, jpeg(0, { size: MAX_PIC + 1 }), jpeg(0, { w: 9000 }), jpeg(0, { w: 0 }), png({ w: 100_000 }), png({ more: 'acTL' }), webp({ kind: 'VP8X', flags: 2 }), webp({ kind: 'XXXX' }), new Uint8Array(100), new TextEncoder().encode(`GIF89a${' '.repeat(50)}`)]) assert.equal(openPicture(b64(x)), null);
    for (const x of ['', null, 5, {}, 'data:image/png;base64,AAAA', '<svg>', 'A'.repeat(30_000)]) assert.equal(openPicture(x), null);
  });

  test('Without permission a contact only learns that there is one; after the request it takes a yes, then both see them', async () => {
    const s = await startServer({ port: 0 }), [a, b, ben, anna] = await pair(s); await a.setPicture(A1); await b.setPicture(B1);
    await until(() => b.pictures(anna).has && a.pictures(ben).has, 'hint'); await pause(300); assert.equal(b.picture(anna), ''); assert.ok(!holds(b, A1) && !holds(a, B1)); assert.equal(a.picture(a.me.pubkey), b64(A1), 'I see mine');
    const wishes = []; a.addEventListener('change', e => { if (e.detail.type === 'picwish') wishes.push(e.detail.conv); });
    await b.askPicture(anna); assert.ok(b.pictures(anna).asked); await until(() => a.pictures(ben).wants, 'asked'); assert.deepEqual(wishes, [ben]); await pause(400); assert.ok(!holds(b, A1), 'a request alone gives nothing away'); assert.ok(!holds(a, B1), 'the other one waits for the yes too');
    await a.hushPicture(ben); assert.equal(a.pictures(ben).hushed, 2); assert.ok(a.pictures(ben).wants, 'it continues on the contact page');
    await a.showPicture(ben, true); await shows(b, anna, A1); await shows(a, ben, B1); assert.deepEqual([a.pictures(ben), b.pictures(anna)].map(({ shown, got, wants, asked, has }) => ({ shown, got, wants, asked, has })), Array(2).fill({ shown: true, got: true, wants: false, asked: false, has: false }));
    await a.setPicture(A2); await shows(b, anna, A2, 'neue Fassung'); await a.setName('Anna B.'); await until(() => b.displayName(anna) === 'Anna B.', 'name'); assert.equal(b.picture(anna), b64(A2)); [a, b].forEach(m => m.stop()); await s.close();
  });

  test('If only one side has a picture, the other follows as soon as there is one; withdraw and remove', async () => {
    const s = await startServer({ port: 0 }), [a, b, ben, anna] = await pair(s); await a.setPicture(A1); await until(() => b.pictures(anna).has, 'hint'); await b.askPicture(anna); await until(() => a.pictures(ben).wants, 'asked'); await a.showPicture(ben, true); await shows(b, anna, A1); assert.equal(a.picture(ben), ''); assert.ok(!a.pictures(ben).has);
    await until(() => b.pictures(anna).shown, 'yes remembered'); await b.setPicture(B1); await shows(a, ben, B1, 'später festgelegt');
    await a.showPicture(ben, false); await shows(b, anna, null, 'zurückgenommen'); assert.equal(b.pictures(anna).has, false, 'no hint any more after that either'); assert.equal(a.picture(ben), b64(B1), 'he has not taken his back'); await a.setPicture(A2); await pause(400); assert.ok(!holds(b, A2) && !b.pictures(anna).has);
    await b.setPicture(null); await shows(a, ben, null, 'entfernt'); await b.setPicture(B1); await shows(a, ben, B1, 'wieder da, ohne neue Frage'); [a, b].forEach(m => m.stop()); await s.close();
  });

  test('Request taken back before the yes arrives: my picture stays with me', async () => {
    const s = await startServer({ port: 0 }), [a, b, ben, anna] = await pair(s); await a.setPicture(A1); await b.setPicture(B1); await until(() => b.pictures(anna).has, 'hint'); await b.askPicture(anna); await until(() => a.pictures(ben).wants, 'asked'); await b.askPicture(anna, false); await until(() => !a.pictures(ben).wants, 'taken back');
    await a.showPicture(ben, true); await shows(b, anna, A1); await pause(300); assert.ok(!holds(a, B1)); assert.equal(b.pictures(anna).shown, false); [a, b].forEach(m => m.stop()); await s.close();
  });

  test('Default “New contacts see my pictures”: applies to new ones, not to existing ones, not to the project', async () => {
    const s = await startServer({ port: 0 }), [a, b, ben, anna] = await pair(s), c = await user(s, 'Clara'), d = await user(s, 'Dora'); await a.setPicture(A1); await a.setSettings({ showPic: true }); assert.equal(a.settings.showPic, true);
    await connect(a, c); await shows(c, a.me.pubkey, A1, 'eingeladen'); assert.ok(!holds(b, A1)); await connect(d, a); await shows(d, a.me.pubkey, A1, 'selbst angenommen'); assert.equal(a.picture(c.me.pubkey), ''); assert.ok(!c.pictures(a.me.pubkey).shown, 'the other way round Clara decides');
    await a.join({ pubkey: PROJECT.pubkey, secret: '0'.repeat(32), relays: [], name: 'Projekt' }); assert.equal(a.pictures(PROJECT.pubkey).shown, false); assert.ok(![...a.outbox.values()].some(e => e.conv === PROJECT.pubkey && (e.event.kind === PIC || e.event.content.includes('"pic"')))); [a, b, c, d].forEach(m => m.stop()); await s.close();
  });

  test('Strangers, groups and nonsense: none of it gets through', async () => {
    const s = await startServer({ port: 0 }), [a, b, ben, anna] = await pair(s), c = await user(s, 'Clara'); await a.setPicture(A1); const K = secretOf(a, ben), now = nostr.now();
    const say = (x, at = now, tags = [['p', anna]]) => ({ kind: PIC, content: typeof x === 'string' ? x : JSON.stringify(x), tags, created_at: at });
    await inject(s, b, K, ...[{ yes: true, pic: b64(svg) }, { yes: true, pic: b64(jpeg(0, { size: MAX_PIC + 1 })) }, { yes: true, pic: 'https://böse.example/x.png' }, { yes: true, pic: { a: 1 } }].map((x, i) => say(x, now + i)), say('kein json', now + 5), say('[]', now + 6)); await b.send(anna, { text: 'fertig' }); await until(() => a.byConv.get(ben)?.length, 'text'); assert.equal(a.picture(ben), ''); assert.ok(!a.pictures(ben).has);
    await inject(s, b, K, say({ yes: true, pic: b64(B1) }, now + 20)); await shows(a, ben, B1); await inject(s, b, K, say({ yes: true, pic: b64(A2) }, now + 10), say({ yes: false }, now + 19)); await b.send(anna, { text: 'zwei' }); await until(() => a.byConv.get(ben).length === 2, 'text'); assert.equal(a.picture(ben), b64(B1), 'older data overwrites nothing');
    // Clara knows Anna only from the group; then as a request that Anna has not accepted
    await connect(b, c); const g = await b.createGroup([anna, c.me.pubkey], 'Runde'); await until(() => a.conversation(g) && c.conversation(g), 'group'); await a.acceptConversation(g); await inject(s, c, secretOf(c, g), say({ yes: true, ask: true, has: true, pic: b64(A2) }, now, [['g', g]])); await c.setPicture(A2);
    await c.join(await link(a)); await until(() => a.contact(c.me.pubkey)?.status === 'request', 'request'); await inject(s, c, secretOf(c, anna), say({ yes: true, ask: true, has: true, pic: b64(A2) })); await c.send(anna, { text: 'hallo' }); await until(() => a.byConv.get(c.me.pubkey)?.length, 'text');
    assert.ok(!holds(a, A2)); assert.equal(a.picture(c.me.pubkey), ''); assert.ok(!a.pictures(c.me.pubkey).wants); await a.showPicture(c.me.pubkey, true); await a.askPicture(c.me.pubkey); assert.ok(!a.contact(c.me.pubkey).show); await pause(300); assert.ok(!holds(c, A1) && !holds(b, A1)); await assert.rejects(a.setPicture(svg)); [a, b, c].forEach(m => m.stop()); await s.close();
  });

  test('Block, remove, reconnect: pictures go with the contact, the permission starts from scratch', async () => {
    const s = await startServer({ port: 0 }), [a, b, ben, anna] = await pair(s); await a.setPicture(A1); await b.setPicture(B1); await a.showPicture(ben, true); await b.showPicture(anna, true); await shows(a, ben, B1); await shows(b, anna, A1); await a.setPictureFor(ben, A2); assert.equal(a.picture(ben), b64(A2), 'mine takes precedence');
    await a.block(ben); await a.setPicture(jpeg(9)); await pause(300); assert.ok(!holds(b, jpeg(9))); await a.unblock(ben); await shows(b, anna, jpeg(9), 'nachgeholt'); await a.setPictureFor(ben, null); assert.equal(a.picture(ben), b64(B1));
    await a.setPictureFor(ben, A2); await a.removeContact(ben); assert.equal(a.picture(ben), ''); assert.ok(!holds(a, B1) && !holds(a, A2)); await a.join(await link(b)); await until(() => a.isContact(ben) && !a.conversation(ben).waiting, 'back again'); assert.equal(a.pictures(ben).shown, false); assert.equal(a.pictures(ben).own, false); await shows(a, ben, B1, 'Ben hatte es freigegeben'); [a, b].forEach(m => m.stop()); await s.close();
  });

  test('Second own device: own picture, permission, received and self-chosen ones; without sync nothing is on servers', async () => {
    const s = await startServer({ port: 0 }), [a, b, ben, anna] = await pair(s); await a.setPicture(A1); await b.setPicture(B1); await a.showPicture(ben, true); await b.showPicture(anna, true); await shows(a, ben, B1);
    const a2 = await user(s, '', { nsec: a.me.nsec }); await shows(a2, a2.me.pubkey, A1, 'eigenes'); await shows(a2, ben, B1, 'von Ben'); await until(() => a2.pictures(ben).shown, 'permission'); await a2.setPictureFor(ben, A2); await shows(a, ben, A2, 'Picture on your side'); await a2.setPicture(jpeg(7)); await shows(a, anna, jpeg(7)); await shows(b, anna, jpeg(7), 'neue Fassung vom zweiten Gerät'); await a.showPicture(ben, false); await until(() => !a2.pictures(ben).shown, 'taken back'); await shows(b, anna, null);
    assert.ok(!JSON.stringify([...s.events.values()]).includes(b64(A1).slice(40, 90)), 'everything encrypted');
    [a, a2, b].forEach(m => m.stop()); await pause(300); // otherwise what they still send afterwards counts too
    const solo = await user(s, 'Solo', { devices: false }), n = s.events.size; await solo.setPicture(A1); await pause(300); assert.equal(s.events.size, n); solo.stop(); await s.close();
  });

  test('Picture for a group: applies only on my side, on all my devices, and goes when leaving', async () => {
    const s = await startServer({ port: 0 }), [a, b, ben] = await pair(s), c = await user(s, 'Cleo'); await a.join(await link(c)); const cleo = c.me.pubkey; await until(() => a.isContact(cleo), 'Cleo');
    const group = await a.createGroup([ben, cleo], 'Familie'); await until(() => b.conversation(group), 'with Ben'); assert.equal(a.picture(group), '');
    await a.setPictureFor(group, A1); await b.setPictureFor(group, B1); assert.deepEqual([a.picture(group), b.picture(group), a.pictures(group).own], [b64(A1), b64(B1), true]);
    const a2 = await user(s, '', { nsec: a.me.nsec }); await shows(a2, group, A1, 'zweites Gerät'); await a2.setPictureFor(group, A2); await shows(a, group, A2, 'von dort'); await pause(300);
    assert.equal(b.picture(group), b64(B1)); assert.ok(!holds(b, A1) && !holds(b, A2) && !holds(a, B1), 'nobody else gets it');
    await a.setPictureFor(group, null); assert.equal(a.picture(group), ''); await a.setPictureFor(group, A1); await a.deleteConversation(group); assert.equal(a.picture(group), ''); assert.ok(!holds(a, A1)); await until(() => !holds(a2, A1) && !holds(a2, A2), 'on the other device too'); await a.setPictureFor(group, A1); assert.ok(!holds(a, A1), 'no longer a member');
    [a, a2, b, c].forEach(m => m.stop()); await s.close();
  });

  test('Backup: pictures and permissions come along, nonsense does not', async () => {
    const s = await startServer({ port: 0 }), [a, b, ben, anna] = await pair(s); await a.setSettings({ showPic: true }); await a.setPicture(A1); await b.setPicture(B1); await a.showPicture(ben, true); await b.showPicture(anna, true); await shows(a, ben, B1); await a.setPictureFor(ben, A2); a.stop();
    const said = [], warn = console.warn; console.warn = (...x) => said.push(x.join(' ')); a.mem.tables.pics.set('f'.repeat(64), { id: 'f'.repeat(64), v: 1, at: { pic: 1 }, pic: { data: b64(svg), at: 1 } }); const bytes = await pack(a.mem, 'Drei grüne Äpfel'); console.warn = warn; assert.ok(said.filter(x => /Missing from the backup/.test(x)).every(x => x.endsWith(': pics.pic')), said.join());
    const store = new MemoryStore(); await unpack(store, bytes, 'Drei grüne Äpfel'); const d = await new Messenger({ store, defaults: a.defaults }).start(); assert.equal(d.picture(anna), b64(A1)); assert.equal(d.picture(ben), b64(A2)); assert.ok(d.pictures(ben).shown); assert.equal(d.settings.showPic, true); await d.setPictureFor(ben, null); assert.equal(d.picture(ben), b64(B1)); assert.equal(d.rows.pics.get('f'.repeat(64))?.pic, undefined); [b, d].forEach(m => m.stop()); await s.close();
  });

  test('Acquaintance over Bluetooth: exchange without a network, and everything stays when changing to a Nostr contact', async () => {
    const { s, a, b, ben, anna, end } = await found(); await a.setPicture(A1); await b.setPicture(B1); await until(() => b.pictures(anna).has, 'hint'); await b.askPicture(anna); await until(() => a.pictures(ben).wants, 'asked'); assert.ok(!holds(b, A1)); await a.showPicture(ben, true); await shows(b, anna, A1); await shows(a, ben, B1); await a.setPictureFor(ben, A2);
    await until(() => !a.outbox.size && !b.outbox.size, 'delivered'); await pause(200); assert.ok(![...s.events.values()].some(x => x.kind === 1059), 'nothing on the relay');
    await a.offerSwap(ben); await b.offerSwap(anna); const B = b.me.pubkey, A = a.me.pubkey; await until(() => a.isContact(B) && b.isContact(A) && !a.contact(ben) && !b.contact(anna), 'exchanged'); await shows(b, A, A1, 'ihr Bild zieht mit'); assert.equal(a.picture(B), b64(A2), 'picture on your side moves along'); assert.ok(a.pictures(B).shown && b.pictures(A).shown); assert.deepEqual([...a.rows.pics.keys()].filter(k => k.startsWith(ben)), []); assert.equal((await a.store.getAll('pics')).filter(x => x.id.startsWith(ben)).length, 0);
    await a.setPictureFor(B, null); assert.equal(a.picture(B), b64(B1)); await until(() => !b.conversation(A).waiting && !a.conversation(B).waiting, 'ready'); await a.setPicture(A2); await shows(b, A, A2, 'neue Fassung danach'); await end();
  });

  test('A no stays valid through the change, even if new contacts would otherwise get it automatically', async () => {
    const { a, b, ben, anna, end } = await found({ swap: m => m.setSettings({ showPic: true }) }); await a.setPicture(A1); await shows(b, anna, A1, 'von selbst'); await a.showPicture(ben, false); await shows(b, anna, null, 'zurück'); await a.offerSwap(ben); await b.offerSwap(anna); await until(() => a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey) && !a.contact(ben) && !b.contact(anna), 'exchanged'); await pause(500); assert.equal(a.pictures(b.me.pubkey).shown, false); assert.ok(!holds(b, A1)); await end();
  });
});
