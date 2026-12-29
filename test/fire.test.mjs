// Campfire: secret comparison, sparks, hearts
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { Compare, Secretly } from '../src/core/psi.js';
import { randomBytes } from '../src/core/bytes.js';
import { Fire } from '../src/core/fire.js';
import { generateKey, getPublicKey } from '../src/core/nostr.js';
import { Air } from './radio.mjs';
import { got, known, like, pair, pause, until, user } from './helpers.mjs';

const items = (...ids) => ids.map(id => ({ id, text: id }));
const server = () => startServer({ port: 0 });
const atFire = async (air, m, { likes = [], doubts = [], languages = [] } = {}) => { await like(m, ...likes); await m.setSettings({ doubts: items(...doubts), languages }); await m.useRadio(air.radio()); await m.lightFire(); };
const sparks = m => m.fire().people.filter(p => !p.contact);
const finish = (air, ...users) => { users.forEach(m => m.stop()); air.close(); };
const contain = (big, text) => Buffer.from(big).includes(Buffer.from(text));

describe('Secret comparison', { concurrency: 4 }, () => {
  test('Each side learns exactly its own matches; everything is always the same length', async () => {
    const a = new Compare('A', 'B', ['jazz', 'schach', 'wandern'], ['jazz', 'schach', 'wandern', 'oper']), b = new Compare('B', 'A', ['oper', 'schach'], ['oper', 'schach', 'jazz']), [x, y] = await Promise.all([a.open(), b.open()]), [ya, xb] = [await a.answer(y), await b.answer(x)];
    assert.deepEqual((await a.result(xb)).sort(), ['oper', 'schach']); assert.deepEqual((await b.result(ya)).sort(), ['jazz', 'schach']);
    const empty = new Compare('C', 'A', [], []); assert.equal((await empty.open()).length, x.length); assert.equal((await empty.answer(x)).length, xb.length); assert.deepEqual(await empty.result(await a.answer(await empty.open())), []); await assert.rejects(a.answer(randomBytes(x.length))); await assert.rejects(a.answer(x.subarray(1)));
  });

  test('Mirrored back, your own list yields no match', async () => { const a = new Compare('A', 'M', ['jazz'], ['jazz']), x = await a.open(); assert.deepEqual(await a.result(await a.answer(x)), []); });

  test('Secret yes: only with two yeses does anyone learn of it', () => {
    for (const [p, q] of [[1, 1], [1, 0], [0, 1], [0, 0]]) { const a = new Secretly(!!p, 'k'), b = new Secretly(!!q, 'k'), { bytes, both } = a.third(b.second(a.first())); assert.equal(!!both, !!(p && q)); assert.equal(!!b.done(bytes), !!(p && q)); }
  });
});

describe('At the fire', { concurrency: 6 }, () => {
  test('Two strangers see how much they share; two hearts make them contacts, entirely without a network', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(), found = []; await s.close(); air.rssi = -60;
    for (const m of [a, b]) m.addEventListener('change', e => { if (e.detail.type === 'sparked') found.push([m.me.name, e.detail]); });
    await atFire(air, a, { likes: ['jazz', 'chess'], doubts: ['opera'], languages: ['de', 'en'] }); await atFire(air, b, { likes: ['chess', 'opera', 'x:geheim'], languages: ['de'] });
    await until(() => sparks(a).length && sparks(b).length, 'sparks'); const [x] = sparks(a), [y] = sparks(b); assert.deepEqual([x.areas, x.languages, x.name, x.heart], [['games', 'music'], ['de'], null, false]); assert.deepEqual(y.areas, ['games', 'music']); await until(() => sparks(a)[0].heat > .5, 'Warmth'); assert.equal(a.conversations().length + b.conversations().length, 0);
    a.giveHeart(x.id, true); a.near.hurry(); b.near.hurry(); await pause(700); assert.equal(found.length, 0); assert.equal(sparks(b)[0].heart, false); b.giveHeart(y.id, true); for (let i = 0; i < 8 && found.length < 2; i++) { a.near.hurry(); b.near.hurry(); await pause(400); }
    await until(() => found.length === 2, 'sparked'); assert.deepEqual(found.find(f => f[0] === 'Anna')[1].warm, ['chess']); assert.deepEqual(found.find(f => f[0] === 'Anna')[1].cold, ['opera']); assert.equal(a.displayName(known(a, b)), 'Ben'); assert.equal(b.displayName(known(b, a)), 'Anna'); assert.equal(a.isContact(b.me.pubkey), false);
    const m = await a.send(known(a, b), { text: 'Hallo du' }); await got(b, m.id); await until(() => a.fire().people.some(p => p.contact && p.name === 'Ben') && !sparks(a).length, 'sits there by name'); assert.ok(!air.frames.some(f => contain(f, 'schach') || contain(f, 'Anna'))); finish(air, a, b);
  });

  test('After the ID changes it stays the same spark; changed interests count anew; hiding and deleting', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); await atFire(air, a); await atFire(air, b, { likes: ['jazz'] }); await until(() => sparks(a).length && sparks(b).length, 'sparks'); const [x] = sparks(a), [y] = sparks(b); assert.deepEqual(x.areas, []);
    await like(a, 'jazz'); a.near.turn(); b.near.turn(); for (let i = 0; i < 8 && !(sparks(a)[0]?.areas.length && sparks(b)[0]?.areas.length); i++) { a.near.hurry(); b.near.hurry(); await pause(400); } assert.deepEqual([sparks(a).map(p => [p.id, p.areas.length]), sparks(b).map(p => [p.id, p.areas.length])], [[[x.id, 1]], [[y.id, 1]]]);
    a.hideSpark(x.id); assert.equal(sparks(a).length, 0); assert.equal(sparks(b).length, 1); b.giveHeart(y.id, true); a.near.hurry(); b.near.hurry(); await pause(600); assert.equal(sparks(a).length, 0); assert.equal(b.contacts().length, 0);
    await a.leaveFire(); assert.deepEqual(a.fire(), { on: false, until: 0, burn: 0, people: [] }); assert.equal(a.near, null); assert.equal(a.settings.near, false); await s.close(); finish(air, a, b);
  });

  const seated = async () => { const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); await s.close(); await atFire(air, a, { likes: ['jazz'] }); await atFire(air, b, { likes: ['jazz'] }); await until(() => sparks(a).length && sparks(b).length, 'sparks'); return [air, a, b]; };
  const meetings = async (n, users, done = () => false) => { for (let i = 0; i < n && !done(); i++) { users.forEach(m => m.near?.hurry()); await pause(400); } };
  const hearts = async (a, b) => { a.giveHeart(sparks(a)[0].id, true); b.giveHeart(sparks(b)[0].id, true); await meetings(12, [a, b], () => known(a, b) && known(b, a)); };
  const invitesOf = m => [...m.rows.invites.values()].filter(i => i.status === 'open').length;

  test('Without a heart nobody gets at the account or contact, no matter what they send', async () => {
    const [air, a, b] = await seated(), seen = [], fire = b.near.fire, meet = fire.meet.bind(fire), message = b.near.onmessage;
    fire.meet = l => { meet(l); if (!l.conv) return; const card = { pubkey: b.me.pubkey, name: 'x', s: b.near.prove(l.link, Uint8Array.from(Buffer.from(b.me.pubkey, 'hex'))) }; for (const t of ['agreed', 'karte', 'ok', 'invite', 'w']) b.near.sendTo(l.link, { t, ...card, card, out: true, code: b.inviteCode('0'.repeat(64)) }); };
    b.near.onmessage = (c, head, ...rest) => { if (!c) seen.push(head.t); return message(c, head, ...rest); }; await meetings(5, [a, b]); assert.deepEqual(seen, []); assert.equal(a.contacts().length, 0); assert.equal(invitesOf(a), 0); finish(air, a, b);
  });


  test('Taking the card and hanging up: at most three times, then the heart is back and I am told', async () => {
    const [air, a, b] = await seated(), send = b.near.sendTo.bind(b.near), on = b.near.onmessage; let cards = 0, refused = 0; a.addEventListener('change', e => { if (e.detail.type === 'refused') refused++; });
    b.addEventListener('change', e => { if (e.detail.type === 'refused') b.giveHeart(sparks(b)[0].id, true); }); // a modified app does not slow itself down
    b.near.sendTo = (l, head, body) => head.t === 'karte' ? Promise.resolve(true) : send(l, head, body); b.near.onmessage = (c, head, body, link) => { if (!c && head.t === 'karte') { cards++; b.near.rest(link, true); return Promise.resolve(); } return on(c, head, body, link); };
    a.giveHeart(sparks(a)[0].id, true); b.giveHeart(sparks(b)[0].id, true); await meetings(60, [a, b], () => refused); await meetings(6, [a, b]); assert.equal(refused, 1); assert.ok(cards >= 1 && cards <= 3, `${cards} cards`); assert.equal(sparks(a)[0].heart, false); assert.equal(a.contacts().length, 0); finish(air, a, b);
  });

  test('After removing and blocking I sit at the fire under a new key; other sparks stay', async () => {
    for (const way of ['removeContact', 'block']) {
      const s = await server(), [a, b, c] = await Promise.all([user(s, 'Anna'), user(s, 'Ben'), user(s, 'Clara')]), air = new Air(); await s.close(); for (const m of [a, b, c]) await atFire(air, m, { likes: ['jazz'] }); await until(() => sparks(a).length === 2 && sparks(b).length === 2 && sparks(c).length === 2, 'sparks');
      const before = a.near.fire.me, radio = a.near.id, ids = sparks(a).map(x => x.id); for (const x of ids) a.giveHeart(x, true); b.giveHeart(sparks(b)[0].id, true); b.giveHeart(sparks(b)[1].id, true); await meetings(20, [a, b, c], () => known(a, b) && known(b, a)); const ben = known(a, b); assert.ok(ben);
      const [clara] = sparks(a).map(x => x.id); assert.ok(clara); await a[way](ben); assert.notEqual(a.near.fire.me, before); assert.notEqual(a.near.id, radio); await meetings(8, [a, b, c]); assert.ok(sparks(a).some(x => x.id === clara), 'Clara stays the same spark'); assert.equal(sparks(c).length, 2); finish(air, a, b, c);
    }
  });

  test('Big rush: after that it continues slowly, but nobody is locked out', async () => {
    const opened = [], near = { id: '0'.repeat(12), proven: () => true, prove: () => '', called: () => false, peers: () => [], signal: () => undefined, rest() {}, sendTo: async (l, head) => { if (head.t === 'offen') opened.push(l); return true; } };
    const fire = new Fire({ near, profile: () => ({ areas: [], languages: [], topics: [] }), people: () => [], onchange() {}, onend() {} }), knock = async link => { fire.meet({ link, out: false }); await fire.message(link, { t: 'feuer', p: getPublicKey(generateKey()), s: '' }); };
    for (let i = 0; i < 60; i++) { await knock(`neu${i}`); await until(() => i >= 40 || opened.length > i, 'answer'); if (i >= 40) fire.lost(`neu${i}`); } assert.equal(opened.length, 40);
    await knock('Clara'); await until(() => opened.includes('Clara'), 'Clara gets her turn', 4000); assert.ok(opened.length <= 42); fire.stop();
  });

  test('Bluetooth drops at the first meeting: once more straight away', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); await s.close(); let cut = 0;
    for (const m of [a, b]) { await like(m, 'jazz'); await m.useRadio(air.radio()); const { radio } = m, send = radio.send; radio.send = async (link, data) => { if (data.length > 1300 && cut < 1) { cut++; air.setDown(true); air.setDown(false); throw new Error('Abriss'); } return send(link, data); }; }
    const t = Date.now(); await a.lightFire(); await b.lightFire(); await until(() => sparks(a).length && sparks(b).length, 'sparks despite the drop', 8000); assert.equal(cut, 1); assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`); finish(air, a, b);
  });

  test('After the match the connection stays open, nobody disappears, and text goes over Bluetooth at once', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air({ every: 1000 }); await s.close();
    for (const m of [a, b]) { await m.useRadio(air.radio()); await m.lightFire(); }
    await until(() => sparks(a).length && sparks(b).length, 'sparks', 6000); const links = air.links; let empty = 0;
    const watch = setInterval(() => { for (const m of [a, b]) if (!m.fire().people.length) empty++; }, 5);
    a.giveHeart(sparks(a)[0].id, true); b.giveHeart(sparks(b)[0].id, true);
    await until(() => a.near.has(known(a, b)) && b.near.has(known(b, a)), 'Bluetooth as contacts', 5000);
    await a.send(known(a, b), { text: 'Hallo Ben' }); await until(() => [...b.msgs.values()].some(m => m.text === 'Hallo Ben'), 'text', 2000);
    await pause(3000); clearInterval(watch);
    assert.equal(air.links, links); assert.equal(empty, 0); finish(air, a, b);
  });

  test('If the answer after the match fails to come, they reconnect, and both stay visible', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air({ every: 1000 }); await s.close();
    for (const m of [a, b]) { await m.useRadio(air.radio()); await m.lightFire(); }
    await until(() => sparks(a).length && sparks(b).length, 'sparks', 6000); const links = air.links; let empty = 0;
    const mute = new Set(); // from the proposal on, nothing more arrives on this connection
    for (const m of [a, b]) { const { near, radio } = m, { renew } = near, { send } = radio; near.renew = (link, conv) => { mute.add(link); renew.call(near, link, conv); }; radio.send = (link, data) => mute.has(link) ? Promise.resolve() : send(link, data); }
    const watch = setInterval(() => { for (const m of [a, b]) if (!m.fire().people.length) empty++; }, 5);
    a.giveHeart(sparks(a)[0].id, true); b.giveHeart(sparks(b)[0].id, true);
    await until(() => a.near.has(known(a, b)) && b.near.has(known(b, a)), 'Bluetooth as contacts', 9000); clearInterval(watch);
    assert.ok(mute.size <= 2, `${mute.size} silent connections`); assert.ok(air.links > links); assert.equal(empty, 0); finish(air, a, b);
  });

  test('Before waving, exact categories are seen only by those I show them to openly; free text from strangers never', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); assert.equal(a.settings.openTopics, false); await a.setSettings({ openTopics: true }); const seen = m => sparks(m)[0]?.topics.map(x => x.id + (x.both ? '!' : ''));
    await atFire(air, a, { likes: ['jazz', 'chess', 'x:kauf bei mir', 'x:moor'] }); await atFire(air, b, { likes: ['chess', 'x:moor', 'opera'] }); await until(() => seen(a) && seen(b)?.length, 'sparks');
    assert.deepEqual(seen(a), []); assert.deepEqual(seen(b).slice(0, 2).sort(), ['chess!', 'x:moor!']); assert.deepEqual(seen(b).slice(2), ['jazz']); assert.equal(sparks(b)[0].areas.length, 2); assert.equal(sparks(b)[0].name, null);
    await a.setSettings({ openTopics: false }); await until(() => !seen(b)?.length, 'hidden again at once', 2000); assert.equal(sparks(b)[0].areas.length, 2); await s.close(); finish(air, a, b);
  });

  test('Categories shown openly: nonsense does no harm', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); await atFire(air, a, { likes: ['jazz'] }); await b.useRadio(air.radio()); await like(b, 'jazz');
    await b.lightFire(); const send = b.near.sendTo.bind(b.near); b.near.sendTo = (l, head, body) => send(l, head.t === 'feuer' ? { ...head, themen: [null, 7, {}, 'jazz', 'jazz', '__proto__', 'x'.repeat(500), ...Array(200).fill('chess')] } : head, body);
    await until(() => sparks(a)[0]?.topics.length, 'spark'); assert.deepEqual(sparks(a)[0].topics.map(x => x.id), ['jazz', 'chess']); await s.close(); finish(air, a, b);
  });

  test('How long I am visible can be set and counts anew with every choice', async () => {
    const s = await server(), a = await user(s, 'Anna'), air = new Air(); await a.useRadio(air.radio()); const left = () => Math.round((a.fire().until - Date.now() / 1000) / 60);
    a.feedFire(); assert.equal(a.fire().on, false); // choosing a duration does not make you visible yet
    await a.lightFire(); assert.equal(left(), 120); assert.equal(a.fire().burn, 7200);
    for (const [minutes, want] of [[15, 15], [480, 480], [100_000, 480], ['quatsch', 120]]) { await a.setSettings({ fireMinutes: minutes }); a.feedFire(); assert.equal(left(), want); }
    await s.close(); finish(air, a);
  });

  test('Dialling fails twice: once more straight away, without waiting for a new signal', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air({ every: 10_000 }); await s.close(); let failed = 0;
    for (const m of [a, b]) { await m.useRadio(air.radio()); const { radio } = m, connect = radio.connect; radio.connect = async id => { if (failed++ < 2) throw new Error('133'); return connect(id); }; }
    await a.lightFire(); await b.lightFire(); await until(() => failed, 'first attempt', 15_000); const t = Date.now(); await until(() => sparks(a).length && sparks(b).length, 'sparks anyway', 8000); assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`); finish(air, a, b);
  });

  test('Removed or blocked: the old heart brings nobody back, no invite stays open', async () => {
    for (const way of ['removeContact', 'block']) { const [air, a, b] = await seated(); await hearts(a, b); await until(() => a.near.has(known(a, b)), 'connected'); assert.equal(invitesOf(a) + invitesOf(b), 0); const ben = known(a, b), anna = known(b, a); await a[way](ben); await meetings(6, [a, b]); assert.equal(a.isContact(ben), false, way); assert.ok(!sparks(a).some(p => p.heart)); if (way === 'block') { assert.equal(sparks(a).length, 0); assert.equal(b.near.has(anna), false); } finish(air, a, b); }
  });



  test('Searching nearby with a code also works at the fire, before and after the first spark', async () => {
    for (const both of [true, false]) {
      const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); await s.close(); await atFire(air, a); if (both) { await atFire(air, b); await until(() => sparks(a).length && sparks(b).length, 'sparks'); } else { await b.setSettings({ near: true }); await b.useRadio(air.radio()); }
      await a.searchNearby(true); await b.searchNearby(true); await until(() => a.nearby()[0] && a.nearby()[0].code === b.nearby()[0]?.code, 'the same code'); const { code, link } = a.nearby()[0]; await pause(2500); assert.equal(a.nearby()[0]?.code, code); assert.equal(b.nearby()[0]?.code, code); await a.confirmNearby(link); await b.confirmNearby(b.nearby()[0].link); await until(() => known(a, b) && known(b, a), 'Contact'); await a.searchNearby(false); await b.searchNearby(false); await until(() => a.near.has(known(a, b)) && !sparks(a).length && !sparks(b).length, 'not twice'); finish(air, a, b);
    }
  });

  test('Without a fire of my own nobody sees me; own devices and blocked people do not sit at the fire', async () => {
    const s = await server(), [a, b, toB] = await pair(s), a2 = await user(s, 'Anna', { nsec: a.me.nsec }), c = await user(s, 'Cem'), air = new Air(); await until(() => a2.isContact(toB), 'synced'); await a2.block(toB); await until(() => a.contact(toB).status === 'blocked', 'blocked');
    await atFire(air, a); await atFire(air, a2); await atFire(air, b); await c.setSettings({ near: true }); await c.useRadio(air.radio()); await pause(3500); for (const m of [a, a2, b, c]) assert.deepEqual(m.fire().people, []); assert.equal(a.near.has(toB), false); await s.close(); finish(air, a, a2, b, c);
  });

  test('Whoever lights their fire later is still seen straight away', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); await b.setSettings({ near: true }); await b.useRadio(air.radio()); await atFire(air, a); await pause(3000); assert.equal(sparks(a).length, 0);
    await b.lightFire(); await until(() => sparks(a).length && sparks(b).length, 'sparks', 8000); await b.leaveFire(); assert.ok(b.near, 'Bluetooth for contacts stays on'); await s.close(); finish(air, a, b);
  });

  test('Many at the fire: all find each other, connections do not linger', async () => {
    const s = await server(), all = await Promise.all(['A', 'B', 'C', 'D', 'E'].map(n => user(s, n))), air = new Air(); for (const m of all) await atFire(air, m, { likes: ['jazz'] }); await until(() => all.every(m => sparks(m).length === 4 && sparks(m).every(p => p.areas.length === 1)), 'all there', 25_000); await until(() => all.every(m => m.radio.ends.size <= 4), 'room remains'); await pause(2500); assert.ok(all.every(m => m.radio.ends.size <= 4)); await s.close(); finish(air, ...all);
  });
});
