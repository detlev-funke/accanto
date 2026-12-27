// Live-Standort gegen veränderte Apps: Vorbeihuschen, Wiederholen, Mitzählen
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Finder } from '../src/core/find.js';
import { pause } from './helpers.mjs';

const berlin = { lat: 52.5163, lon: 13.3777, acc: 8 }, now = () => Date.now() / 1000;
/** Ein Finder, dessen Meldungen in sent landen. Verschlüsselt wird nur dem Namen nach. */
function finder(me, others, blocked = []) {
  const sent = [], f = new Finder({
    seal: (id, text) => JSON.stringify({ from: me, id, text }), noise: text => JSON.stringify({ from: '?', id: '?', text }),
    open: (from, entry) => { const x = JSON.parse(entry); if (x.from !== from || x.id !== me) throw new Error('nicht für mich'); return x.text; },
    send: (conv, x) => sent.push(x), allowed: () => others.filter(o => !blocked.includes(o)), slots: () => others.length, heat: () => null, onchange() {},
  });
  return { f, sent, placesFor: id => sent.flatMap(x => x.to).map(e => JSON.parse(e)).filter(e => e.id === id && JSON.parse(e.text).lat) };
}
const hello = (s, n = 1, on = 1) => ({ on, s: s.repeat(16), n, to: [] });

describe('Finden, geschützt', { concurrency: 6 }, () => {
  test('Kurz auftauchen bringt keinen Ort; wer zwei Sekunden zu sehen ist, bekommt ihn', async () => {
    const { f, sent, placesFor } = finder('A', ['B', 'C']); f.start('g', now() + 600); f.place(berlin);
    f.receive('g', 'B', hello('1')); f.receive('g', 'B', hello('1', 2, 0)); f.receive('g', 'C', hello('2'));
    assert.equal(placesFor('B').length + placesFor('C').length, 0); const [left] = f.view('g').people.filter(p => p.id === 'B'); assert.ok(left.left, 'bleibt als „macht nicht mehr mit“ sichtbar'); assert.equal(left.here, false);
    await pause(4600); assert.equal(placesFor('B').length, 0); assert.ok(placesFor('C').length); assert.equal(JSON.parse(placesFor('C')[0].text).r[0], '2'.repeat(16)); const count = sent.length;
    for (let i = 0; i < 200; i++) { f.receive('g', 'B', hello('3', 2 * i + 1)); f.receive('g', 'B', { ...hello('3', 2 * i + 2, 0), s: '3'.repeat(16) }); } assert.ok(sent.length - count <= 1, 'An und Aus treibt mich nicht zum Senden'); f.close();
  });

  test('Alte Meldungen noch einmal eingespielt: weder wieder dabei noch am alten Ort', async () => {
    const { f } = finder('A', ['B']), b = finder('B', ['A']); f.start('g', now() + 600); b.f.start('g', now() + 600); f.place(berlin); b.f.place(berlin);
    const pass = () => { for (const x of b.sent.splice(0)) { f.receive('g', 'B', x); kept.push(x); } }, kept = []; const mine = f.view('g'); assert.ok(mine.on);
    b.f.receive('g', 'A', { on: 1, s: 'a'.repeat(16), n: 1, to: [] }); pass(); await pause(100); const old = kept.at(-1); b.f.stop('g'); pass(); assert.ok(f.view('g').people[0].left);
    f.receive('g', 'B', old); assert.ok(f.view('g').people[0].left, 'nicht wieder dabei');
    b.f.start('g', now() + 600); pass(); assert.ok(f.view('g').people[0].here); f.receive('g', 'B', { ...old, n: 99 }); assert.ok(f.view('g').people[0].here);
    f.receive('g', 'B', { on: 0, s: old.s, n: 100, to: [] }); assert.ok(f.view('g').people[0].here, 'ein altes Ende beendet die neue Teilnahme nicht');
    f.stop('g'); f.start('g', now() + 600); f.place(berlin);
    f.receive('g', 'B', { on: 1, s: 'b'.repeat(16), n: 5, to: [JSON.stringify({ from: 'B', id: 'A', text: JSON.stringify({ r: ['c'.repeat(16)], lat: 1, lon: 1 }) })] }); assert.equal(f.view('g').people[0].lat, null, 'Ort aus einer früheren Teilnahme'); f.close(); b.f.close();
  });

  test('Zwei Geräte: Wer weiter teilt, bleibt zu sehen; ein beendetes Gerät lässt sich nicht zurückholen', () => {
    const { f } = finder('A', ['B']); f.start('g', now() + 600); const s = () => f.view('g').people[0]; f.receive('g', 'B', hello('1')); f.receive('g', 'B', hello('2')); f.receive('g', 'B', hello('1', 2)); f.receive('g', 'B', hello('2', 2, 0)); assert.ok(s().here); f.receive('g', 'B', hello('1', 3)); assert.ok(s().here && !s().left);
    f.receive('g', 'B', hello('1', 4, 0)); assert.ok(s().left); f.receive('g', 'B', hello('2', 9)); assert.ok(s().left); f.stop('g'); f.start('g', now() + 600); f.receive('g', 'B', hello('2', 10)); assert.equal(f.view('g').people.length, 0, 'auch nicht nach meinem Neustart'); for (const x of '3456789') f.receive('g', 'B', hello(x)); assert.ok(s().here); f.close();
  });

  test('Immer gleich viele, gleich lange Einträge ohne Namen; Blockierte bekommen nichts', async () => {
    const { f, sent, placesFor } = finder('A', ['B', 'C', 'D'], ['D']); f.start('g', now() + 600); f.place(berlin); for (const [id, s] of [['B', '1'], ['D', '4']]) f.receive('g', id, hello(s)); await pause(4600); f.place({ ...berlin, lat: -12.123456, lon: -123.123456, acc: 99_999 }); f.stop('g');
    assert.ok(sent.length > 2); assert.ok(sent.every(x => x.to.length === 3 && x.to.every(e => JSON.parse(e).text.length === 192))); assert.ok(sent.every(x => Object.keys(x).join() === 'on,s,n,p,to')); assert.ok(placesFor('B').length); assert.equal(placesFor('D').length, 0);
  });

  test('Zusehen: bekommt den Ort erst nach zwei Sekunden, gibt keinen her und ist für den anderen zu sehen', async () => {
    const a = finder('A', ['B']), b = finder('B', ['A']), pass = () => { for (const x of a.sent.splice(0)) b.f.receive('g', 'A', x); for (const x of b.sent.splice(0)) a.f.receive('g', 'B', x); };
    a.f.start('g', now() + 600, 15); a.f.place(berlin); b.f.watch('g', now() + 600); b.f.place(berlin); assert.deepEqual(b.f.active(), []); assert.ok(b.sent.every(x => x.on === 2)); pass(); assert.equal(b.f.view('g').people[0].lat, null);
    for (let i = 0; i < 12; i++) { await pause(500); pass(); } const v = b.f.view('g'); assert.equal(v.on, false); assert.ok(v.watching); assert.equal(v.me, null); assert.equal(v.people[0].lat, berlin.lat); assert.equal(v.people[0].distance, null);
    assert.deepEqual(a.f.view('g').watchers, ['B']); assert.deepEqual(a.f.view('g').people, []); assert.equal(b.placesFor('A').length, 0);
    b.f.receive('g', 'A', { on: 2, s: 'e'.repeat(16), n: 1, p: 20, to: [JSON.stringify({ from: 'A', id: 'B', text: JSON.stringify({ r: ['0'.repeat(16)], lat: 1, lon: 1 }) })] }); assert.equal(b.f.view('g').people[0].lat, berlin.lat, 'wer nur zusieht, nennt keinen Ort');
    b.f.unwatch('g'); pass(); assert.deepEqual(a.f.view('g').watchers, []); assert.deepEqual(a.f.view('g').people, []); b.f.start('g', now() + 600); b.f.unwatch('g'); assert.ok(b.f.view('g').on, 'wer teilt, hört damit nicht auf'); a.f.close(); b.f.close();
  });

  test('Nach Ablauf geht nichts mehr hinaus, auch wenn der Zeitgeber geschlafen hat', () => {
    const { f, sent, placesFor } = finder('A', ['B']); f.start('g', now() + .05); const end = Date.now() + 80; while (Date.now() < end); // blockiert alle Zeitgeber
    f.place(berlin); f.receive('g', 'B', hello('1')); assert.equal(f.view('g').on, false); assert.deepEqual(sent.map(x => x.on), [1, 0]); assert.equal(placesFor('B').length, 0);
  });
});

// mit gestellter Uhr, deshalb für sich allein
test('Takt: langsam heißt seltener senden, und solange gilt man noch als dabei', async t => {
  const { f, sent } = finder('A', ['B']); t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 1.8e12 }); const pass = seconds => { for (let i = 0; i < seconds * 2; i++) t.mock.timers.tick(500); }; f.start('g', now() + 36_000, 300); f.receive('g', 'B', { ...hello('1'), p: 300 }); f.receive('g', 'B', { ...hello('2'), p: 7 });
  pass(30); const n = sent.length; pass(600); assert.ok(sent.length - n <= 3, `${sent.length - n} Meldungen in zehn Minuten`); assert.ok(sent.length > n); assert.equal(sent.at(-1).p, 300); assert.ok(f.view('g').people[0].here);
  f.pace('g', 5); const m = sent.length; pass(60); assert.ok(sent.length - m >= 11 && sent.length - m <= 14, `${sent.length - m}`); pass(400); assert.equal(f.view('g').people[0]?.here ?? false, false); f.close();
});
