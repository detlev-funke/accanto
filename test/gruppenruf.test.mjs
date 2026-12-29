// Gruppenanrufe (src/core/call.js): jede Person mit jeder verbunden, kommen, gehen, abstürzen, zu viele. Uhr, Weg und Verbindung sind nachgebaut wie in call.test.mjs.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { fakeTrack, Net } from './phones.mjs';

const media = (video = true) => ({ audio: fakeTrack('audio'), video: video ? fakeTrack('video') : null });
const why = d => d.phone.view()?.why, at = d => d.phone.view()?.state, up = d => d.phone.view()?.people.filter(p => p.up).map(p => p.id).sort().join('') ?? '';
const setup = (names, options) => { const net = new Net(options); net.group = [...names]; return [net, ...net.group.map(n => net.device(n))]; };
/** Sind genau diese miteinander verbunden, jede mit jeder? */
const mesh = (...all) => all.every(d => at(d) === 'on' && up(d) === all.filter(x => x !== d).map(x => x.who).sort().join(''));
/** Die ersten n sprechen miteinander. */
const talk = async (net, ...all) => { const [first, ...rest] = all; await first.phone.start('G', media()); await net.run(300); for (const d of rest) { d.phone.accept(media()); await net.run(150); } await net.until(() => mesh(...all)); return first.phone.view().id; };

describe('Gruppenanrufe', () => {
  test('Klingelt bei allen, wer annimmt, ist mit jedem verbunden; je Paar ein Angebot', async () => {
    const [net, a, b, c, d] = setup('ABCD'); await a.phone.start('G', media()); await net.run(300); assert.deepEqual([b, c, d].map(at), ['ring', 'ring', 'ring']); assert.equal(net.pcs.length, 0);
    const from = net.time; b.phone.accept(media()); c.phone.accept(media()); await net.until(() => mesh(a, b, c)); assert.ok(net.time - from < 1500, `${net.time - from} ms`); assert.equal(net.pcs.length, 6); assert.equal(net.offers, 3);
    assert.deepEqual(d.phone.inside(a.phone.view().id), ['A', 'B', 'C'], 'auch wer nicht drin ist, sieht es'); d.phone.hangup(); await net.run(300); assert.ok(mesh(a, b, c), 'Ablehnen beendet nichts'); assert.equal(net.notes.filter(x => x.who === 'D')[0].x.s, 'no');
  });

  test('Später dazukommen, gehen; allein endet er', async () => {
    const [net, a, b, c, d] = setup('ABCD'), id = await talk(net, a, b); await net.run(60_000); assert.equal(why(c), 'missed'); assert.equal(c.phone.running('G'), id);
    c.phone.join(id, 'G', media()); await net.until(() => mesh(a, b, c)); assert.ok(Math.abs(c.phone.view().since - a.phone.view().since) < 2000, 'eine Dauer für alle');
    a.phone.hangup(); await net.run(500); assert.ok(mesh(b, c)); assert.deepEqual(d.phone.inside(id).sort(), ['B', 'C']); await net.run(5000); const mine = c.phone.call.media.audio;
    b.phone.hangup(); await net.run(500); assert.equal(why(c), 'end'); assert.equal(mine.readyState, 'ended'); assert.equal(d.phone.running('G'), null); const last = net.notes.filter(x => x.who === 'C').at(-1).x; assert.equal(last.on, true); assert.ok(last.secs >= 65);
    await net.run(1000); assert.throws(() => { d.phone.join(id, 'G', media()); d.phone.join(id, 'G', media()); }, /already on a call/); await net.run(12_000); assert.equal(why(d), 'end', 'da war niemand mehr');
    // Wer ging, darf wiederkommen
    const next = await talk(net, a, b, c); c.phone.hangup(); await net.run(3000); assert.ok(mesh(a, b)); c.phone.clear(); c.phone.join(next, 'G', media()); await net.until(() => mesh(a, b, c));
  });

  test('Niemand kommt; einer nimmt an und geht vor dem Verbinden', async () => {
    const [net, a, b] = setup('ABC'); await a.phone.start('G', media()); await net.run(1000); b.phone.accept(media()); await net.run(50); b.phone.hangup(); await net.run(2000); assert.equal(at(a), 'call'); await net.run(50_000); assert.equal(why(a), 'none'); assert.equal(net.notes.filter(x => x.who === 'A').at(-1).x.on, undefined);
  });

  test('Absturz: nach kurzer Zeit weg, die anderen sprechen weiter; danach neu dazugekommen', async () => {
    const [net, a, b, c, d] = setup('ABCD'), id = await talk(net, a, b, c); await net.run(20_000); net.crash(c); await net.run(4000); assert.equal(a.phone.view().people.length, 2); await net.run(16_000);
    for (const x of [a, b]) { assert.equal(at(x), 'on'); assert.equal(x.phone.view().people.length, 1); } await net.run(3000); assert.deepEqual(d.phone.inside(id).sort(), ['A', 'B']);
    const c2 = net.device('C'); await net.run(6000); c2.phone.join(id, 'G', media()); await net.until(() => mesh(a, b, c2)); net.crash(c2); await net.run(1000); const c3 = net.device('C'); await net.run(5500); c3.phone.join(id, 'G', media()); await net.until(() => mesh(a, b, c3), 3000); // noch ehe der Absturz auffiel
  });

  test('Mein Netz ist kurz weg: Ich bin danach wieder dabei; bleibt es weg, endet der Anruf bei mir', async () => {
    const [net, a, b, c] = setup('ABC'); await talk(net, a, b, c); const { since } = c.phone.view(), alone = (x, y) => [x, y].includes(c), dark = () => { net.drop = m => m.from === 'C'; net.lag = (from, to) => to === 'C' ? 1e6 : 40; net.parted = alone; net.pcs.filter(p => alone(p.owner, p.peer?.owner)).forEach(p => p.become('disconnected')); };
    dark(); await net.until(() => at(c) === 'link', 25_000); assert.ok(mesh(a, b)); assert.equal(c.phone.view().people.length, 0);
    net.drop = () => false; net.lag = () => 40; net.parted = () => false; await net.until(() => mesh(a, b, c)); assert.equal(c.phone.view().since, since);
    dark(); await net.run(40_000); assert.equal(why(c), 'lost'); assert.ok(mesh(a, b));
  });

  test('Gleichzeitig dazugekommen: kein Durcheinander, auch wenn vieles verloren geht', async () => {
    for (const loss of [0, .35]) {
      let seed = 7; const chance = () => (seed = seed * 16807 % 2147483647) / 2147483647, [net, a, b, c, d] = setup('ABCD'); net.drop = () => chance() < loss; net.lag = () => 20 + chance() * 200;
      await a.phone.start('G', media()); await net.run(600); for (const x of [b, c, d]) assert.ok(x.phone.accept(media())); await net.until(() => mesh(a, b, c, d), 20_000); await net.run(30_000); assert.ok(mesh(a, b, c, d));
    }
  });

  test('Zwei beginnen gleichzeitig: Alle landen in einem Anruf', async () => {
    for (const ids of [['1', '2'], ['2', '1']]) {
      const [net, a, b, c, d] = setup('ABCD', { ids }); await Promise.all([a.phone.start('G', media()), b.phone.start('G', media())]); await net.run(400); await net.until(() => mesh(a, b)); assert.deepEqual([a, b].map(x => x.phone.view().id), ['1', '1']);
      assert.equal(at(c), 'ring'); assert.equal(c.phone.view().id, '1'); c.phone.accept(media()); await net.until(() => mesh(a, b, c)); assert.equal(d.phone.running('G'), '1'); assert.ok(net.notes.some(x => x.id === '2' && x.x.s === 'same'));
    }
    // c hat den falschen schon angenommen, ehe der andere begann
    const [net, a, b, c] = setup('ABC', { ids: ['2', '1'] }); b.phone.invited = (real => x => net.later(() => real(x), 1500))(b.phone.invited.bind(b.phone)); await a.phone.start('G', media()); await net.run(200); c.phone.accept(media()); await net.run(100); await b.phone.start('G', media()); await net.until(() => mesh(a, b, c), 15_000); assert.equal(c.phone.view().id, '1');
  });

  test('Höchstens fünf: Die sechste Person erfährt es, auch wenn zwei um den letzten Platz laufen', async () => {
    const [net, ...all] = setup('ABCDEF'), five = all.slice(0, 5), f = all[5], id = await talk(net, ...five); assert.equal(at(f), 'ring'); assert.equal(f.phone.accept(media()), false); assert.equal(why(f), 'full'); await net.run(5000); assert.throws(() => f.phone.join(id, 'G', media()), /is full/); assert.equal(net.pcs.filter(p => p.connectionState === 'connected').length, 20);
    for (let round = 0; round < 6; round++) {
      let seed = round + 3; const chance = () => (seed = seed * 16807 % 2147483647) / 2147483647, [net, ...all] = setup('ABCDEF'), id = await talk(net, ...all.slice(0, 4)); net.lag = () => 20 + chance() * 250; await net.run(50_000);
      for (const x of all.slice(4)) x.phone.join(id, 'G', media()); await net.run(9000); const out = all.filter(x => why(x) === 'full'); assert.equal(out.length, 1, `Runde ${round}`); assert.ok(out[0] === all[4] || out[0] === all[5]); assert.ok(mesh(...all.filter(x => x !== out[0])), `Runde ${round}`);
    }
  });

  test('Eigenes zweites Gerät: klingelt mit, das zuletzt angenommene spricht', async () => {
    const [net, a, b, c] = setup('ABC'), b2 = net.device('B'); await a.phone.start('G', media()); await net.run(300); assert.equal(at(b2), 'ring'); b.phone.accept(media()); await net.run(300); assert.equal(why(b2), 'other');
    c.phone.accept(media()); await net.until(() => mesh(a, b, c)); await net.run(6000); b2.phone.join(a.phone.view().id, 'G', media()); await net.until(() => mesh(a, b2, c)); assert.equal(at(b), 'over'); assert.equal(a.phone.view().people.length, 2);
  });

  test('Zwei finden keinen Weg zueinander: Die übrigen merken nichts, der Anruf bleibt', async () => {
    const [net, a, b, c] = setup('ABC'); net.parted = (x, y) => [x, y].includes(b) && [x, y].includes(c); await a.phone.start('G', media()); await net.run(300); for (const x of [b, c]) x.phone.accept(media()); await net.run(40_000); assert.equal(up(a), 'BC'); assert.equal(up(b), 'A'); assert.equal(at(b), 'on');
    assert.equal(b.phone.view().people.find(p => p.id === 'C').failed, true); net.parted = () => false; await net.until(() => mesh(a, b, c), 45_000);
    const [n2, d, e] = setup('AB'); n2.cut = true; await d.phone.start('G', media()); await n2.run(300); e.phone.accept(media()); await n2.run(30_000); assert.deepEqual([why(d), why(e)], ['path', 'path']);
  });

  test('Bild wird mit jeder Person kleiner und danach wieder größer', async () => {
    const [net, a, b, c, d] = setup('ABCD'); await talk(net, a, b); const sent = () => net.pcs.filter(p => p.owner === a && p.connectionState === 'connected').map(p => p.kinds.find(k => k.receiver.track.kind === 'video').sender.p.encodings[0]); await net.run(100); assert.equal(sent()[0].maxBitrate, undefined);
    c.phone.accept(media()); await net.until(() => mesh(a, b, c)); await net.run(100); const two = sent(); assert.equal(two.length, 2); assert.ok(two.every(e => e.maxBitrate === 900_000 && e.scaleResolutionDownBy === 1.5));
    d.phone.accept(media()); await net.until(() => mesh(a, b, c, d)); await net.run(100); const three = sent(); assert.ok(three.length === 3 && three.every(e => e.maxBitrate < 900_000 && e.scaleResolutionDownBy === 2));
    d.phone.hangup(); c.phone.hangup(); await net.run(500); assert.equal(sent()[0].maxBitrate, undefined); assert.equal(sent()[0].scaleResolutionDownBy, 1);
  });

  test('Blockiert, entfernt, selbst gegangen: Verbindung sofort zu', async () => {
    const [net, a, b, c] = setup('ABC'); await talk(net, a, b, c); a.phone.recheck('G', who => who !== 'C'); await net.run(100); assert.equal(up(a), 'B'); assert.deepEqual(a.phone.inside(a.phone.view().id), ['B']); await net.run(6000); assert.equal(up(a), 'B', 'kommt nicht wieder'); assert.equal(up(b), 'AC');
    b.phone.recheck('G', who => who !== null); assert.equal(at(b), 'over');
  });

  test('Untergeschobenes: neuer Fingerabdruck, falsche Sitzung, alter Zähler, Rauswurf durch andere', async () => {
    const [net, a, b, c] = setup('ABC'); const log = []; net.watch = m => log.push(m); const id = await talk(net, a, b, c), link = a.phone.call.links.get('B'), before = net.pcs.length, desc = log.find(m => m.y === 'desc' && m.from !== 'A' && m.to === 'A')?.x ?? log.find(m => m.y === 'desc').x;
    const fake = (more, from = 'B') => a.phone.heard('G', from, { ...desc, c: id, s: link.s, t: a.phone.call.s, n: 5000 + log.length + Math.floor(Math.random() * 400), y: 'desc', g: link.g + 1, d: { type: link.first ? 'answer' : 'offer', sdp: 'v=0\r\na=fingerprint:sha-256 EE:EE\r\na=pc:1\r\n' }, ...more });
    fake({}); fake({ t: 'f000000000000000' }); fake({}, 'C'); a.phone.heard('G', 'C', { c: id, s: link.s, n: 6001, y: 'bye', why: 'end' }); a.phone.heard('G', 'C', { c: id, s: a.phone.call.links.get('C').s, t: a.phone.call.s, n: 6002, y: 'bye', why: 'full' }); a.phone.heard('G', 'C', { c: id, s: 'aaaaaaaaaaaaaaaa', t: a.phone.call.s, n: 1, y: 'bye', why: 'other' });
    for (const m of log.filter(m => m.to === 'A' || m.to === 'G')) if (m.from !== 'A') a.phone.heard('G', m.from, m.x); await net.run(8000); assert.ok(mesh(a, b, c)); assert.equal(net.pcs.length, before); assert.ok(!net.pcs.some(p => /EE:EE/.test(p.remoteDescription?.sdp)));
    // Ein Mitglied verbraucht Zähler und Sitzung eines anderen: Dessen eigene Meldungen gelten weiter.
    const s = a.phone.call.links.get('B').s; for (const d of [a, c]) { d.phone.heard('G', 'C', { c: id, s, n: 1e9, y: 'bye' }); d.phone.heard('G', 'C', { c: id, s, n: 1e9 + 1, y: 'in', j: 1 }); } await net.run(20_000); assert.ok(up(a).includes('B')); assert.ok(a.phone.inside(id).includes('B')); b.phone.hangup(); await net.run(500); assert.ok(!up(a).includes('B'), 'auch sein Auflegen kommt an');
  });
});
