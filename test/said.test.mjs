// Sprachnachrichten in Text: Speichern und Finden im Kern, dazu das Gespräch mit einer nachgebildeten Hülle.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { pack, unpack } from '../src/core/backup.js';
import { fromBase64 } from '../src/core/bytes.js';
import { MemoryStore } from './memory-store.mjs';
import { got, pair, until, user } from './helpers.mjs';

const PASS = 'Vier grüne Birnen am Baum', voice = { bytes: new Uint8Array(900).fill(7), mime: 'audio/mp4', name: '', duration: 12, waveform: [5, 50, 90] };
const found = async (m, q) => (await m.search(q)).messages.map(x => x.id);
const done = async (s, ...all) => { all.forEach(m => m.stop()); await s.close(); };

describe('Text einer Sprachnachricht', () => {
  test('Bleibt auf diesem Gerät, übersteht den Neustart, die Suche findet Teilwörter', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), { id } = await a.sendFile(toB, voice);
    await got(b, id); const events = s.events.size, changes = []; b.addEventListener('change', ({ detail }) => changes.push(detail));
    await b.setSaid(id, 'Wir treffen uns im Kindergarten.');
    assert.ok(changes.some(c => c.type === 'message' && c.message?.id === id), 'die Blase erfährt davon');
    assert.deepEqual([await found(b, 'garten'), await found(b, 'treff kinder'), await found(b, 'schule')], [[id], [id], []]);
    assert.equal((await b.search('garten', { conv: fromA })).messages[0].said, 'Wir treffen uns im Kindergarten.');
    await b.send(fromA, { text: 'ok' }); await until(() => a.byConv.get(toB).at(-1).text === 'ok', 'Antwort');
    assert.equal(s.events.size - events <= 3, true); assert.equal(a.message(id).said, undefined, 'drüben kommt nichts an');
    b.stop(); const again = await user(s, '', { store: b.mem }); assert.equal((await again.messages(fromA)).find(x => x.id === id).said, 'Wir treffen uns im Kindergarten.'); assert.deepEqual(await found(again, 'garten'), [id]);
    await again.setSaid(id, ''); assert.equal('said' in await b.mem.get('messages', id), false); await done(s, a, again);
  });

  test('Verschwindet mit der Nachricht, hier wie für alle, und kommt nicht nachträglich zurück', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), [one, two] = [await a.sendFile(toB, voice), await a.sendFile(toB, voice)];
    for (const m of [a, b]) for (const { id } of [one, two]) { await got(m, id); await m.setSaid(id, 'Geheimer Treffpunkt'); }
    await a.remove(one.id, { everyone: true }); await until(() => b.message(one.id)?.deleted, 'für alle gelöscht'); await b.remove(two.id, { everyone: false });
    for (const [m, id] of [[a, one.id], [b, one.id], [b, two.id]]) {
      await m.setSaid(id, 'zu spät'); // eine Erkennung, die beim Löschen noch lief
      await until(async () => !(await m.mem.get('messages', id))?.said, 'aus der Datenbank'); assert.ok(!(await found(m, 'treffpunkt')).includes(id)); assert.ok(!(await found(m, 'spät')).includes(id));
    }
    assert.deepEqual(await found(a, 'treffpunkt'), [two.id]); await done(s, a, b);
  });

  test('Nur an Sprachnachrichten, höchstens 60 000 Zeichen', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), text = await a.send(toB, { text: 'Hallo' }), { id } = await a.sendFile(toB, voice);
    await a.setSaid(text.id, 'nein'); assert.equal(a.message(text.id).said, undefined); await a.setSaid('gibt es nicht', 'nein');
    await a.setSaid(id, 'x'.repeat(70_000)); assert.equal(a.message(id).said.length, 60_000); await done(s, a, b);
  });

  test('Die Sicherung nimmt ihn mit, eine fremde Datei schmuggelt keinen hinein', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), { id } = await a.sendFile(toB, voice), text = await a.send(toB, { text: 'Hallo' });
    await a.setSaid(id, 'Bis Dienstag'); await a.mem.put('messages', { ...await a.mem.get('messages', text.id), said: 'falscher Text' });
    const store = new MemoryStore(); await unpack(store, await pack(a.mem, PASS), PASS); assert.equal((await store.get('messages', id)).said, 'Bis Dienstag'); assert.equal((await store.get('messages', text.id)).said, undefined);
    const again = await user(s, '', { store }); assert.deepEqual(await found(again, 'dienst'), [id]); await done(s, a, b, again);
  });
});

describe('Gespräch mit der Hülle', async () => {
  const calls = []; let answer = {};
  const say = o => globalThis.accantoEvent(JSON.stringify(o));
  globalThis.accantoNative = { qr: true, call: (id, method, json) => { const args = JSON.parse(json); calls.push([method, args]); Promise.resolve(answer[method]?.(args)).then(value => say({ t: 'result', id, ok: true, value: value ?? null }), e => say({ t: 'result', id, ok: false, error: 'x', code: e.code })); } };
  const { pcm16, run } = await import('../src/platform/speech.js');
  const start = (n, over = {}) => { calls.length = 0; const seen = [], stop = new AbortController(); return { seen, stop, job: run(new Float32Array(n).fill(.5), 'de-DE', { onText: x => seen.push(x), onProgress: p => seen.push(p), signal: stop.signal, ...over }) }; };
  const names = () => calls.map(c => c[0].replace('speech.', '')).join(' '), code = c => Object.assign(new Error(c), { code: c });

  test('16 Bit, niedrigstes Byte zuerst, Übersteuertes gekappt', () => assert.deepEqual([...pcm16(new Float32Array([0, 1, -1, 2]))], [0, 0, 255, 127, 1, 128, 255, 127]));

  test('Ton geht in Stücken hinüber, das nächste erst nach der Bestätigung', async () => {
    let open = 0, most = 0; const parts = [];
    answer = { 'speech.feed': async a => { most = Math.max(most, ++open); await new Promise(r => setTimeout(r, 2)); open--; parts.push(fromBase64(a.data).length); say({ t: 'speech', job: a.job, text: `Teil ${parts.length}` }); say({ t: 'speech', job: 'fremd', text: 'Nachzügler' }); }, 'speech.end': () => ({ text: ' Hallo \n Welt ' }) };
    const { job, seen } = start(80_000); assert.equal(await job, 'Hallo Welt'); assert.deepEqual([names(), parts, most], ['start feed feed feed end', [64_000, 64_000, 32_000], 1]);
    assert.deepEqual(seen, ['Teil 1', .4, 'Teil 2', .8, 'Teil 3', 1]); assert.equal(calls[0][1].lang, 'de-DE');
  });

  test('Abbrechen, nichts verstanden, Sprachpaket fehlt', async () => {
    answer = {}; let x; answer['speech.feed'] = () => { x.stop.abort(); }; x = start(200_000); await assert.rejects(x.job, { name: 'AbortError' }); assert.equal(names(), 'start feed stop');
    answer = { 'speech.end': () => ({ text: ' ' }) }; await assert.rejects(start(10).job, { code: 'nothing' });
    answer = { 'speech.feed': () => { throw code('lang'); } }; await assert.rejects(start(10).job, { code: 'lang' }); assert.equal(names(), 'start feed stop');
  });
});

describe('Lange Aufnahmen mit Pausen', () => {
  const RATE = 16000;
  /** [Sekunden, laut?] → Ton; jede Sekunde Sprache trägt eine eigene Lautstärke, daran erkennt die nachgebildete Erkennung ihre „Wörter“ */
  const sound = plan => { let word = 0; return Float32Array.from(plan.flatMap(([seconds, loud]) => { const out = []; for (let i = 0; i < seconds; i++) { const level = loud ? 0.2 + 0.005 * word++ : 0; for (let k = 0; k < RATE; k++) out.push(k % 2 ? level : -level); } return out; })); };
  const wordsIn = samples => { const out = new Set(); for (const x of samples) if (Math.abs(x) > .1) out.add(`w${Math.round((Math.abs(x) - .2) / .005)}`); return [...out]; };
  const plan = [[1], [6, 1], [2], [5, 1], [10], [3, 1], [1], [40, 1], [8], [2, 1], [1]], spoken = 56;

  test('Nichts Hörbares geht verloren, kein Stück ist zu lang, Pausen sind kurz', async () => {
    const { pieces } = await import('../src/platform/pieces.js'), all = pieces(sound(plan));
    assert.equal(new Set(all.flatMap(wordsIn)).size, spoken); assert.ok(all.every(p => p.length <= 30.5 * RATE), 'zu lang');
    for (const p of all) { let run = 0, most = 0; for (const x of p.subarray(0, p.length - RATE / 2)) { run = Math.abs(x) > .1 ? 0 : run + 1; most = Math.max(most, run); } assert.ok(most <= .32 * RATE, `Pause ${most / RATE} s`); }
    assert.deepEqual(pieces(new Float32Array(0)), []); assert.equal(pieces(new Float32Array(RATE)).length, 1, 'Stille entscheidet die Erkennung');
  });
  test('Ohne Pause wird zwischen Wörtern geschnitten, nicht vor einem „t“', async () => {
    const { pieces } = await import('../src/platform/pieces.js'), s = sound([[50, 1]]), hush = (at, ms) => s.fill(0, at * RATE, (at + ms / 1000) * RATE);
    for (let at = 1; at < 50; at += 1.5) hush(at, 60); // Verschlusslaute mitten im Wort, ganz still
    hush(20.2, 140); hush(41.3, 140); // zwei Wortgrenzen
    const all = pieces(s); assert.equal(all.length, 2); assert.ok(Math.abs(all[0].length / RATE - .5 - 20.27) < .04, `geschnitten bei ${all[0].length / RATE - .5} s`);
    assert.equal(pieces(s.subarray(0, 25 * RATE)).length, 1, 'bis zu einer halben Minute bleibt es ganz');
  });
  test('Leise Aufnahme mit Rauschen', async () => {
    const { pieces } = await import('../src/platform/pieces.js'), s = sound(plan).map((x, i) => x * .05 + (i % 7 - 3) * .0004);
    const total = x => x.reduce((n, v) => n + (Math.abs(v) > .005 ? 1 : 0), 0); assert.equal(pieces(s).reduce((n, p) => n + total(p), 0), total(s));
  });
  test('Der Text ist vollständig und in der richtigen Reihenfolge', async () => {
    const { hearAll } = await import('../src/platform/pieces.js'), seen = []; let progress = 0;
    const text = await hearAll(sound(plan), async (p, told) => { const w = wordsIn(p).join(' '); told(w); return w; }, { onText: x => seen.push(x), onProgress: x => { assert.ok(x > progress); progress = x; } });
    const order = text.split(' ').map(w => Number(w.slice(1))); assert.deepEqual([...new Set(order)], Array.from({ length: spoken }, (_, i) => i)); assert.ok(Math.abs(progress - 1) < 1e-9); assert.ok(seen.every((x, i) => !i || x.length >= seen[i - 1].length), 'schrumpft nicht');
  });
  test('Kommt viel zu wenig, hört sie die Hälften einzeln', async () => {
    const { hearAll } = await import('../src/platform/pieces.js'); let calls = 0;
    const lazy = async p => { calls++; return wordsIn(p).slice(0, 4).join(' '); }, text = await hearAll(sound([[10, 1]]), lazy, { onText() {}, onProgress() {} });
    assert.equal(calls, 3); assert.equal(text.split(' ').length, 8);
  });
});
