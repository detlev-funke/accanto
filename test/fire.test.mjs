// Lagerfeuer: geheimer Vergleich, Funken, Herzen
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { Compare, Secretly } from '../src/core/psi.js';
import { randomBytes } from '../src/core/bytes.js';
import { Fire } from '../src/core/fire.js';
import { generateKey, getPublicKey } from '../src/core/nostr.js';
import { Air } from './radio.mjs';
import { got, like, pair, pause, until, user } from './helpers.mjs';

const items = (...ids) => ids.map(id => ({ id, text: id }));
const server = () => startServer({ port: 0 });
const atFire = async (air, m, { likes = [], doubts = [], languages = [] } = {}) => { await like(m, ...likes); await m.setSettings({ doubts: items(...doubts), languages }); await m.useRadio(air.radio()); await m.lightFire(); };
const sparks = m => m.fire().people.filter(p => !p.contact);
const finish = (air, ...users) => { users.forEach(m => m.stop()); air.close(); };
const contain = (big, text) => Buffer.from(big).includes(Buffer.from(text));

describe('Geheimer Vergleich', { concurrency: 4 }, () => {
  test('Jede Seite erfährt genau die eigenen Treffer; alles ist immer gleich lang', async () => {
    const a = new Compare('A', 'B', ['jazz', 'schach', 'wandern'], ['jazz', 'schach', 'wandern', 'oper']), b = new Compare('B', 'A', ['oper', 'schach'], ['oper', 'schach', 'jazz']), [x, y] = await Promise.all([a.open(), b.open()]), [ya, xb] = [await a.answer(y), await b.answer(x)];
    assert.deepEqual((await a.result(xb)).sort(), ['oper', 'schach']); assert.deepEqual((await b.result(ya)).sort(), ['jazz', 'schach']);
    const empty = new Compare('C', 'A', [], []); assert.equal((await empty.open()).length, x.length); assert.equal((await empty.answer(x)).length, xb.length); assert.deepEqual(await empty.result(await a.answer(await empty.open())), []); await assert.rejects(a.answer(randomBytes(x.length))); await assert.rejects(a.answer(x.subarray(1)));
  });

  test('Gespiegelt ergibt die eigene Liste keinen Treffer', async () => { const a = new Compare('A', 'M', ['jazz'], ['jazz']), x = await a.open(); assert.deepEqual(await a.result(await a.answer(x)), []); });

  test('Geheimes Ja: nur bei zweimal Ja erfährt es jemand', () => {
    for (const [p, q] of [[1, 1], [1, 0], [0, 1], [0, 0]]) { const a = new Secretly(!!p, 'k'), b = new Secretly(!!q, 'k'), { bytes, both } = a.third(b.second(a.first())); assert.equal(!!both, !!(p && q)); assert.equal(!!b.done(bytes), !!(p && q)); }
  });
});

describe('Am Feuer', { concurrency: 6 }, () => {
  test('Zwei Fremde sehen, wie viel sie teilen; zwei Herzen machen sie zu Kontakten, ganz ohne Netz', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(), found = []; await s.close(); air.rssi = -60;
    for (const m of [a, b]) m.addEventListener('change', e => { if (e.detail.type === 'sparked') found.push([m.me.name, e.detail]); });
    await atFire(air, a, { likes: ['jazz', 'chess'], doubts: ['opera'], languages: ['de', 'en'] }); await atFire(air, b, { likes: ['chess', 'opera', 'x:geheim'], languages: ['de'] });
    await until(() => sparks(a).length && sparks(b).length, 'Funken'); const [x] = sparks(a), [y] = sparks(b); assert.deepEqual([x.areas, x.languages, x.name, x.heart], [['games', 'music'], ['de'], null, false]); assert.deepEqual(y.areas, ['games', 'music']); await until(() => sparks(a)[0].heat > .5, 'Wärme'); assert.equal(a.conversations().length + b.conversations().length, 0);
    a.giveHeart(x.id, true); a.near.hurry(); b.near.hurry(); await pause(700); assert.equal(found.length, 0); assert.equal(sparks(b)[0].heart, false); b.giveHeart(y.id, true); for (let i = 0; i < 8 && found.length < 2; i++) { a.near.hurry(); b.near.hurry(); await pause(400); }
    await until(() => found.length === 2, 'gefunkt'); assert.deepEqual(found.find(f => f[0] === 'Anna')[1].warm, ['chess']); assert.deepEqual(found.find(f => f[0] === 'Anna')[1].cold, ['opera']); assert.equal(a.displayName(b.me.pubkey), 'Ben'); assert.equal(b.displayName(a.me.pubkey), 'Anna');
    const m = await a.send(b.me.pubkey, { text: 'Hallo du' }); await got(b, m.id); await until(() => a.fire().people.some(p => p.contact && p.name === 'Ben') && !sparks(a).length, 'sitzt mit Namen da'); assert.ok(!air.frames.some(f => contain(f, 'schach') || contain(f, 'Anna'))); finish(air, a, b);
  });

  test('Nach dem Wechsel der Kennung bleibt es derselbe Funke; geänderte Interessen zählen neu; Ausblenden und Löschen', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); await atFire(air, a); await atFire(air, b, { likes: ['jazz'] }); await until(() => sparks(a).length && sparks(b).length, 'Funken'); const [x] = sparks(a), [y] = sparks(b); assert.deepEqual(x.areas, []);
    await like(a, 'jazz'); a.near.turn(); b.near.turn(); for (let i = 0; i < 8 && !(sparks(a)[0]?.areas.length && sparks(b)[0]?.areas.length); i++) { a.near.hurry(); b.near.hurry(); await pause(400); } assert.deepEqual([sparks(a).map(p => [p.id, p.areas.length]), sparks(b).map(p => [p.id, p.areas.length])], [[[x.id, 1]], [[y.id, 1]]]);
    a.hideSpark(x.id); assert.equal(sparks(a).length, 0); assert.equal(sparks(b).length, 1); b.giveHeart(y.id, true); a.near.hurry(); b.near.hurry(); await pause(600); assert.equal(sparks(a).length, 0); assert.equal(b.contacts().length, 0);
    await a.leaveFire(); assert.deepEqual(a.fire(), { on: false, until: 0, burn: 0, people: [] }); assert.equal(a.near, null); assert.equal(a.settings.near, false); await s.close(); finish(air, a, b);
  });

  const seated = async () => { const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); await s.close(); await atFire(air, a, { likes: ['jazz'] }); await atFire(air, b, { likes: ['jazz'] }); await until(() => sparks(a).length && sparks(b).length, 'Funken'); return [air, a, b]; };
  const meetings = async (n, users, done = () => false) => { for (let i = 0; i < n && !done(); i++) { users.forEach(m => m.near?.hurry()); await pause(400); } };
  const hearts = async (a, b) => { a.giveHeart(sparks(a)[0].id, true); b.giveHeart(sparks(b)[0].id, true); await meetings(12, [a, b], () => a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey)); };
  const invitesOf = m => [...m.rows.invites.values()].filter(i => i.status === 'open').length;

  test('Ohne Herz kommt niemand an Konto oder Kontakt, egal was er schickt', async () => {
    const [air, a, b] = await seated(), seen = [], fire = b.near.fire, meet = fire.meet.bind(fire), message = b.near.onmessage;
    fire.meet = l => { meet(l); if (!l.conv) return; const card = { pubkey: b.me.pubkey, name: 'x', s: b.near.prove(l.link, Uint8Array.from(Buffer.from(b.me.pubkey, 'hex'))) }; for (const t of ['agreed', 'karte', 'ok', 'invite', 'w']) b.near.sendTo(l.link, { t, ...card, card, out: true, code: b.inviteCode('0'.repeat(64)) }); };
    b.near.onmessage = (c, head, ...rest) => { if (!c) seen.push(head.t); return message(c, head, ...rest); }; await meetings(5, [a, b]); assert.deepEqual(seen, []); assert.equal(a.contacts().length, 0); assert.equal(invitesOf(a), 0); finish(air, a, b);
  });

  test('Eine Karte mit fremdem Schlüssel zählt nicht', async () => {
    const s = await server(), [air, a, b] = await seated(), c = await user(s, 'Clara'), send = b.near.sendTo.bind(b.near); b.near.sendTo = (link, head, body) => send(link, head.t === 'karte' ? { ...head, pubkey: c.me.pubkey } : head, body);
    await hearts(a, b); assert.equal(a.contacts().length, 0); assert.equal(a.contact(c.me.pubkey), undefined); await s.close(); finish(air, a, b, c);
  });

  test('Karte nehmen und auflegen: höchstens dreimal, dann ist das Herz zurück und ich erfahre es', async () => {
    const [air, a, b] = await seated(), send = b.near.sendTo.bind(b.near), on = b.near.onmessage; let cards = 0, refused = 0; a.addEventListener('change', e => { if (e.detail.type === 'refused') refused++; });
    b.addEventListener('change', e => { if (e.detail.type === 'refused') b.giveHeart(sparks(b)[0].id, true); }); // eine veränderte App bremst sich nicht
    b.near.sendTo = (l, head, body) => head.t === 'karte' ? Promise.resolve(true) : send(l, head, body); b.near.onmessage = (c, head, body, link) => { if (!c && head.t === 'karte') { cards++; b.near.rest(link, true); return Promise.resolve(); } return on(c, head, body, link); };
    a.giveHeart(sparks(a)[0].id, true); b.giveHeart(sparks(b)[0].id, true); await meetings(60, [a, b], () => refused); await meetings(6, [a, b]); assert.equal(refused, 1); assert.ok(cards >= 1 && cards <= 3, `${cards} Karten`); assert.equal(sparks(a)[0].heart, false); assert.equal(a.contacts().length, 0); finish(air, a, b);
  });

  test('Nach Entfernen und Blockieren sitze ich unter neuem Schlüssel am Feuer; andere Funken bleiben', async () => {
    for (const way of ['removeContact', 'block']) {
      const s = await server(), [a, b, c] = await Promise.all([user(s, 'Anna'), user(s, 'Ben'), user(s, 'Clara')]), air = new Air(); await s.close(); for (const m of [a, b, c]) await atFire(air, m, { likes: ['jazz'] }); await until(() => sparks(a).length === 2 && sparks(b).length === 2 && sparks(c).length === 2, 'Funken');
      const before = a.near.fire.me, radio = a.near.id, ids = sparks(a).map(x => x.id); for (const x of ids) a.giveHeart(x, true); b.giveHeart(sparks(b)[0].id, true); b.giveHeart(sparks(b)[1].id, true); await meetings(20, [a, b, c], () => a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey)); assert.ok(a.isContact(b.me.pubkey));
      const [clara] = sparks(a).map(x => x.id); assert.ok(clara); await a[way](b.me.pubkey); assert.notEqual(a.near.fire.me, before); assert.notEqual(a.near.id, radio); await meetings(8, [a, b, c]); assert.ok(sparks(a).some(x => x.id === clara), 'Clara bleibt derselbe Funke'); assert.equal(sparks(c).length, 2); finish(air, a, b, c);
    }
  });

  test('Großer Andrang: danach geht es langsam weiter, aber niemand wird ausgesperrt', async () => {
    const opened = [], near = { id: '0'.repeat(12), proven: () => true, prove: () => '', called: () => false, peers: () => [], signal: () => undefined, rest() {}, sendTo: async (l, head) => { if (head.t === 'offen') opened.push(l); return true; } };
    const fire = new Fire({ near, profile: () => ({ areas: [], languages: [], topics: [] }), people: () => [], onchange() {}, onend() {} }), knock = async link => { fire.meet({ link, out: false }); await fire.message(link, { t: 'feuer', p: getPublicKey(generateKey()), s: '' }); };
    for (let i = 0; i < 60; i++) { await knock(`neu${i}`); await until(() => i >= 40 || opened.length > i, 'Antwort'); if (i >= 40) fire.lost(`neu${i}`); } assert.equal(opened.length, 40);
    await knock('Clara'); await until(() => opened.includes('Clara'), 'Clara kommt dran', 4000); assert.ok(opened.length <= 42); fire.stop();
  });

  test('Funkabriss beim ersten Treffen: gleich noch einmal', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); await s.close(); let cut = 0;
    for (const m of [a, b]) { await like(m, 'jazz'); await m.useRadio(air.radio()); const { radio } = m, send = radio.send; radio.send = async (link, data) => { if (data.length > 1300 && cut < 1) { cut++; air.setDown(true); air.setDown(false); throw new Error('Abriss'); } return send(link, data); }; }
    const t = Date.now(); await a.lightFire(); await b.lightFire(); await until(() => sparks(a).length && sparks(b).length, 'Funken trotz Abriss', 8000); assert.equal(cut, 1); assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`); finish(air, a, b);
  });

  test('Nach dem Treffer bleibt die Verbindung offen, niemand verschwindet, und Text geht sofort über Funk', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air({ every: 1000 }); await s.close();
    for (const m of [a, b]) { await m.useRadio(air.radio()); await m.lightFire(); }
    await until(() => sparks(a).length && sparks(b).length, 'Funken', 6000); const links = air.links; let empty = 0;
    const watch = setInterval(() => { for (const m of [a, b]) if (!m.fire().people.length) empty++; }, 5);
    a.giveHeart(sparks(a)[0].id, true); b.giveHeart(sparks(b)[0].id, true);
    await until(() => a.near.has(b.me.pubkey) && b.near.has(a.me.pubkey), 'Funk als Kontakte', 5000);
    await a.send(b.me.pubkey, { text: 'Hallo Ben' }); await until(() => [...b.msgs.values()].some(m => m.text === 'Hallo Ben'), 'Text', 2000);
    await pause(3000); clearInterval(watch);
    assert.equal(air.links, links); assert.equal(empty, 0); finish(air, a, b);
  });

  test('Bleibt die Antwort nach dem Treffer aus, verbinden sie sich neu, und beide bleiben sichtbar', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air({ every: 1000 }); await s.close();
    for (const m of [a, b]) { await m.useRadio(air.radio()); await m.lightFire(); }
    await until(() => sparks(a).length && sparks(b).length, 'Funken', 6000); const links = air.links; let empty = 0;
    const mute = new Set(); // ab dem Vorschlag kommt auf dieser Verbindung nichts mehr an
    for (const m of [a, b]) { const { near, radio } = m, { renew } = near, { send } = radio; near.renew = (link, conv) => { mute.add(link); renew.call(near, link, conv); }; radio.send = (link, data) => mute.has(link) ? Promise.resolve() : send(link, data); }
    const watch = setInterval(() => { for (const m of [a, b]) if (!m.fire().people.length) empty++; }, 5);
    a.giveHeart(sparks(a)[0].id, true); b.giveHeart(sparks(b)[0].id, true);
    await until(() => a.near.has(b.me.pubkey) && b.near.has(a.me.pubkey), 'Funk als Kontakte', 9000); clearInterval(watch);
    assert.equal(mute.size, 1); assert.ok(air.links > links); assert.equal(empty, 0); finish(air, a, b);
  });

  test('Genaue Kategorien sieht vor dem Winken nur, wem ich sie offen zeige; freien Text von Fremden nie', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); assert.equal(a.settings.openTopics, false); await a.setSettings({ openTopics: true }); const seen = m => sparks(m)[0]?.topics.map(x => x.id + (x.both ? '!' : ''));
    await atFire(air, a, { likes: ['jazz', 'chess', 'x:kauf bei mir', 'x:moor'] }); await atFire(air, b, { likes: ['chess', 'x:moor', 'opera'] }); await until(() => seen(a) && seen(b)?.length, 'Funken');
    assert.deepEqual(seen(a), []); assert.deepEqual(seen(b).slice(0, 2).sort(), ['chess!', 'x:moor!']); assert.deepEqual(seen(b).slice(2), ['jazz']); assert.equal(sparks(b)[0].areas.length, 2); assert.equal(sparks(b)[0].name, null);
    await a.setSettings({ openTopics: false }); await until(() => !seen(b)?.length, 'gleich wieder verborgen', 2000); assert.equal(sparks(b)[0].areas.length, 2); await s.close(); finish(air, a, b);
  });

  test('Offen gezeigte Kategorien: Unsinn schadet nicht', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); await atFire(air, a, { likes: ['jazz'] }); await b.useRadio(air.radio()); await like(b, 'jazz');
    await b.lightFire(); const send = b.near.sendTo.bind(b.near); b.near.sendTo = (l, head, body) => send(l, head.t === 'feuer' ? { ...head, themen: [null, 7, {}, 'jazz', 'jazz', '__proto__', 'x'.repeat(500), ...Array(200).fill('chess')] } : head, body);
    await until(() => sparks(a)[0]?.topics.length, 'Funke'); assert.deepEqual(sparks(a)[0].topics.map(x => x.id), ['jazz', 'chess']); await s.close(); finish(air, a, b);
  });

  test('Wie lange ich sichtbar bin, ist einstellbar und zählt bei jeder Wahl neu', async () => {
    const s = await server(), a = await user(s, 'Anna'), air = new Air(); await a.useRadio(air.radio()); const left = () => Math.round((a.fire().until - Date.now() / 1000) / 60);
    a.feedFire(); assert.equal(a.fire().on, false); // eine Dauer zu wählen macht noch nicht sichtbar
    await a.lightFire(); assert.equal(left(), 120); assert.equal(a.fire().burn, 7200);
    for (const [minutes, want] of [[15, 15], [480, 480], [100_000, 480], ['quatsch', 120]]) { await a.setSettings({ fireMinutes: minutes }); a.feedFire(); assert.equal(left(), want); }
    await s.close(); finish(air, a);
  });

  test('Anwählen scheitert zweimal: gleich noch einmal, ohne auf ein neues Signal zu warten', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air({ every: 1000 }); await s.close(); let failed = 0;
    for (const m of [a, b]) { await m.useRadio(air.radio()); const { radio } = m, connect = radio.connect; radio.connect = async id => { if (failed++ < 2) throw new Error('133'); return connect(id); }; }
    await a.lightFire(); await b.lightFire(); await until(() => failed, 'erster Versuch', 4000); const t = Date.now(); await until(() => sparks(a).length && sparks(b).length, 'Funken trotzdem', 4000); assert.ok(Date.now() - t < 2200, `${Date.now() - t} ms`); finish(air, a, b);
  });

  test('Entfernt oder blockiert: Das alte Herz holt niemanden zurück, es bleibt keine Einladung offen', async () => {
    for (const way of ['removeContact', 'block']) { const [air, a, b] = await seated(); await hearts(a, b); await until(() => a.near.has(b.me.pubkey), 'verbunden'); assert.equal(invitesOf(a) + invitesOf(b), 0); await a[way](b.me.pubkey); await meetings(6, [a, b]); assert.equal(a.isContact(b.me.pubkey), false, way); assert.ok(!sparks(a).some(p => p.heart)); if (way === 'block') { assert.equal(sparks(a).length, 0); assert.equal(b.near.has(a.me.pubkey), false); } finish(air, a, b); }
  });

  test('Funk reißt nach dem Beitritt ab, das Hallo kommt übers Relay: trotzdem gefunkt, niemand sitzt doppelt, Entfernen gilt', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(), found = []; for (const m of [a, b]) m.addEventListener('change', e => { if (e.detail.type === 'sparked') found.push(m.me.name); }); await atFire(air, a, { likes: ['jazz'] }); await atFire(air, b, { likes: ['jazz'] }); await until(() => sparks(a).length && sparks(b).length, 'Funken');
    let joiner; for (const m of [a, b]) { const send = m.near.sendTo.bind(m.near); m.near.sendTo = async (link, head, body) => { if (head.t === 'w' && !joiner) { joiner = m; air.setDown(true); return false; } return send(link, head, body); }; }
    a.giveHeart(sparks(a)[0].id, true); b.giveHeart(sparks(b)[0].id, true); await meetings(12, [a, b], () => joiner); await until(() => a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey) && found.length === 2, 'Kontakt übers Relay'); air.setDown(false);
    const other = joiner === a ? b : a; await until(() => a.near.has(b.me.pubkey) && b.near.has(a.me.pubkey), 'Funkkontakt'); assert.equal(sparks(a).length + sparks(b).length, 0); assert.equal(found.length, 2); await other.removeContact(joiner.me.pubkey); await meetings(6, [a, b]); assert.equal(other.isContact(joiner.me.pubkey), false); await s.close(); finish(air, a, b);
  });

  test('Bricht die andere Seite immer wieder ab, sammeln sich keine Einladungen', async () => {
    const [air, a, b] = await seated(), message = b.near.onmessage; let cut = 0; b.near.onmessage = (c, head, body, link) => !c && head.t === 'invite' ? (cut++, b.near.rest(link, true), Promise.resolve()) : message(c, head, body, link); const other = a.near.onmessage; a.near.onmessage = (c, head, body, link) => !c && head.t === 'invite' ? (cut++, a.near.rest(link, true), Promise.resolve()) : other(c, head, body, link);
    a.giveHeart(sparks(a)[0].id, true); b.giveHeart(sparks(b)[0].id, true); await meetings(12, [a, b], () => cut > 1); assert.ok(cut > 1, `${cut} Abrisse`); assert.ok(invitesOf(a) <= 1 && invitesOf(b) <= 1); a.near.onmessage = other; b.near.onmessage = message; await meetings(12, [a, b], () => a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey)); await until(() => a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey), 'heilt'); await pause(200); assert.equal(invitesOf(a) + invitesOf(b), 0); finish(air, a, b);
  });

  test('Umgebungssuche mit Code geht auch am Feuer, vor und nach dem ersten Funken', async () => {
    for (const both of [true, false]) {
      const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); await s.close(); await atFire(air, a); if (both) { await atFire(air, b); await until(() => sparks(a).length && sparks(b).length, 'Funken'); } else { await b.setSettings({ near: true }); await b.useRadio(air.radio()); }
      await a.searchNearby(true); await b.searchNearby(true); await until(() => a.nearby()[0] && a.nearby()[0].code === b.nearby()[0]?.code, 'derselbe Code'); const { code, link } = a.nearby()[0]; await pause(2500); assert.equal(a.nearby()[0]?.code, code); assert.equal(b.nearby()[0]?.code, code); await a.confirmNearby(link); await b.confirmNearby(b.nearby()[0].link); await until(() => a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey), 'Kontakt'); await a.searchNearby(false); await b.searchNearby(false); await until(() => a.near.has(b.me.pubkey) && !sparks(a).length && !sparks(b).length, 'nicht doppelt'); finish(air, a, b);
    }
  });

  test('Ohne eigenes Feuer sieht mich niemand; eigene Geräte und Blockierte sitzen nicht mit am Feuer', async () => {
    const s = await server(), [a, b, toB] = await pair(s), a2 = await user(s, 'Anna', { nsec: a.me.nsec }), c = await user(s, 'Cem'), air = new Air(); await until(() => a2.isContact(toB), 'abgeglichen'); await a2.block(toB); await until(() => a.contact(toB).status === 'blocked', 'blockiert');
    await atFire(air, a); await atFire(air, a2); await atFire(air, b); await c.setSettings({ near: true }); await c.useRadio(air.radio()); await pause(3500); for (const m of [a, a2, b, c]) assert.deepEqual(m.fire().people, []); assert.equal(a.near.has(toB), false); await s.close(); finish(air, a, a2, b, c);
  });

  test('Wer sein Feuer später anzündet, wird trotzdem gleich gesehen', async () => {
    const s = await server(), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), air = new Air(); await b.setSettings({ near: true }); await b.useRadio(air.radio()); await atFire(air, a); await pause(3000); assert.equal(sparks(a).length, 0);
    await b.lightFire(); await until(() => sparks(a).length && sparks(b).length, 'Funken', 8000); await b.leaveFire(); assert.ok(b.near, 'Funk für Kontakte bleibt an'); await s.close(); finish(air, a, b);
  });

  test('Viele am Feuer: alle finden sich, Verbindungen bleiben nicht stehen', async () => {
    const s = await server(), all = await Promise.all(['A', 'B', 'C', 'D', 'E'].map(n => user(s, n))), air = new Air(); for (const m of all) await atFire(air, m, { likes: ['jazz'] }); await until(() => all.every(m => sparks(m).length === 4 && sparks(m).every(p => p.areas.length === 1)), 'alle da', 25_000); await until(() => all.every(m => m.radio.ends.size <= 4), 'Platz bleibt'); await pause(2500); assert.ok(all.every(m => m.radio.ends.size <= 4)); await s.close(); finish(air, ...all);
  });
});
