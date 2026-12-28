// Geplante und lautlose Nachrichten, die Erinnerung ans Tagebuch und seine Vorlagen
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import * as backup from '../src/core/backup.js';
import { cleanEntry, dayOf, partsOf } from '../src/core/jots.js';
import { DIARY, LATE, nextAt } from '../src/core/planned.js';
import { pair, pause, until, user } from './helpers.mjs';

const now = () => Math.floor(Date.now() / 1000), texts = (m, conv) => m.messages(conv).then(l => l.map(x => x.text));
/** Zeit vergeht: Der Termin rückt in die Vergangenheit, dann sieht die App wieder nach. */
const elapse = async (m, id, ago) => { const row = await m.mem.get('planned', id); await m.mem.put('planned', { ...row, at: now() - ago }); };
const again = (s, m) => { m.stop(); return user(s, '', { store: m.mem, devices: false }); };

test('Nächster Termin nach dem Kalender, auch über Mitternacht und Zeitumstellung', () => {
  const at = (...x) => new Date(...x).getTime() / 1000;
  assert.equal(nextAt('21:00', at(2026, 2, 9, 20, 59)), at(2026, 2, 9, 21)); assert.equal(nextAt('21:00', at(2026, 2, 9, 21)), at(2026, 2, 10, 21));
  assert.equal(nextAt('00:05', at(2026, 11, 31, 23)), at(2027, 0, 1, 0, 5));
  for (let d = 0; d < 366; d++) assert.equal(new Date(nextAt('21:00', at(2026, 0, d, 22)) * 1000).getHours(), 21);
});

describe('Geplant', () => {
  test('Geht zur rechten Zeit raus, vorher sieht es niemand, und meine Seite gilt nicht als gelesen', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, toA] = await pair(s), before = (await texts(b, toA)).length;
    await assert.rejects(a.plan(toB, { at: now() - 5, text: 'x' }), /schon vorbei/); await assert.rejects(a.plan(toB, { at: now() + 500 * 86400, text: 'x' }), /im Voraus/);
    await assert.rejects(a.plan(toB, { at: now() + 60, text: ' ' }), /Schreib erst/); await assert.rejects(a.plan('0'.repeat(64), { at: now() + 60, text: 'x' }), /nicht gefunden/);
    const row = await a.plan(toB, { at: now() + 2, text: 'Alles Gute! #fest', silent: true }); await a.plan(toB, { at: now() + 900, text: 'später' });
    assert.deepEqual(a.planned(toB).map(x => [x.text, x.late]), [['Alles Gute! #fest', false], ['später', false]]); assert.equal(a.planned(a.me.pubkey).length, 0);
    await b.send(toA, { text: 'Bist du da?' }); await until(() => a.conversation(toB).unread === 1, 'da');
    assert.ok(!(await texts(a, toB)).includes(row.text)); assert.equal((await texts(b, toA)).length, before + 1);
    await until(async () => (await texts(b, toA)).includes(row.text), 'angekommen'); assert.ok(now() >= row.at);
    const got = (await b.messages(toA)).find(x => x.text === row.text); assert.equal(got.silent, true); assert.deepEqual(got.tags, ['fest']); assert.equal(got.diary, undefined);
    assert.equal(a.conversation(toB).unread, 1); assert.deepEqual(a.planned().map(x => x.text), ['später']); assert.equal((await a.mem.getAll('planned')).length, 1); await s.close();
  });
  test('Etwas verspätet geht raus, sehr verspätet wartet auf mich; kein Abbruch verschickt doppelt', async () => {
    const s = await startServer({ port: 0 }); let [a, b, toB, toA] = await pair(s);
    const [x, y, z] = [await a.plan(toB, { at: now() + 600, text: 'kurz' }), await a.plan(toB, { at: now() + 600, text: 'lang' }), await a.plan(toB, { at: now() + 600, text: 'schon weg' })];
    await a.send(toB, { text: 'schon weg' }); await a.mem.put('planned', { ...z, begun: now() }); // ausgegangen, nachdem es raus war
    await elapse(a, x.id, 300); await elapse(a, y.id, LATE + 60); await elapse(a, z.id, 5);
    a = await again(s, a); await until(async () => (await texts(b, toA)).includes('kurz'), 'kurz verspätet'); await until(() => a.planned().length === 1, 'eine wartet');
    assert.deepEqual(a.planned().map(p => [p.text, p.late]), [['lang', true]]); assert.equal(a.dues().length, 0);
    await a.sendPlanned(y.id); await until(async () => (await texts(b, toA)).includes('lang'), 'auf Wunsch'); await pause(200);
    assert.equal((await texts(b, toA)).filter(t => t === 'schon weg').length, 1); assert.equal(a.planned().length, 0); await s.close();
  });
  test('Verschieben, löschen, Chat weg, Kontakt blockiert', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, toA] = await pair(s), plan = text => a.plan(toB, { at: now() + 300, text });
    const x = await plan('eins'), y = await plan('zwei'); await a.replan(x.id, { at: now() + 900 }); assert.deepEqual(a.planned().map(p => p.text), ['zwei', 'eins']);
    await a.unplan(y.id); await assert.rejects(a.replan(x.id, { at: now() + 900, text: ' ' }), /Schreib erst/); await a.replan(x.id, { at: now() + 900, text: 'uno', silent: true }); assert.deepEqual(a.planned().map(p => [p.text, p.silent]), [['uno', true]]); await a.deleteConversation(toB); assert.equal(a.planned().length, 0);
    const z = await plan('drei'); await a.block(toB); assert.equal(a.planned().length, 0); await assert.rejects(a.plan(toB, { at: now() + 60, text: 'x' }), /nicht gefunden/);
    await elapse(a, z.id, 5); const n = await again(s, a); await until(async () => !(await n.mem.getAll('planned')).length, 'aufgeräumt'); assert.ok(!(await texts(b, toA)).includes('drei')); await s.close();
  });
  test('Bleibt auf diesem Gerät: nichts auf den Servern, nichts in der Sicherung', async () => {
    const s = await startServer({ port: 0 }), [a, , toB] = await pair(s); await pause(2500); const n = s.events.size, row = await a.plan(toB, { at: now() + 300, text: 'geheimer Plan' }); await pause(2500); // erst sind die Quittungen vom Kennenlernen durch
    assert.equal(s.events.size, n); assert.equal(backup.check('planned', row), null); await s.close();
  });
  test('Auch Dateien gehen lautlos', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, toA] = await pair(s); await a.sendFile(toB, { bytes: new Uint8Array(20).fill(7), mime: 'text/plain', name: 'a.txt', silent: true });
    await until(async () => (await b.messages(toA)).some(x => x.type === 'file' && x.silent), 'lautlos'); assert.ok(backup.check('messages', { ...(await b.messages(toA)).at(-1) }).silent); await s.close();
  });
});

describe('Tagebuch', () => {
  test('Erinnerung: einmal am Tag, nur ohne Eintrag, höchstens eine steht da', async () => {
    const s = await startServer({ port: 0 }); let a = await user(s, 'Anna', { devices: false }); const me = a.me.pubkey, notes = async m => (await m.messages(me)).filter(x => x.diary).map(x => x.text);
    await a.remindDiary('21:00', 'Wie war dein Tag?'); assert.equal(a.diaryClock, '21:00'); assert.equal(a.planned().length, 0); assert.equal(a.dues()[0].at, nextAt('21:00'));
    await elapse(a, DIARY, 0); a = await again(s, a); await until(async () => (await notes(a)).length === 1, 'erinnert'); assert.ok(a.dues()[0].at > now());
    await pause(1100); await elapse(a, DIARY, 0); const old = (await a.messages(me)).find(x => x.diary).id; a = await again(s, a); await until(async () => (await a.messages(me)).find(x => x.diary)?.id !== old && (await notes(a)).length === 1, 'die alte ist weg');
    await a.saveDiary({ day: dayOf(), text: 'Schön' }); await until(async () => !(await notes(a)).length, 'erledigt');
    await elapse(a, DIARY, 0); a = await again(s, a); await until(() => a.dues()[0]?.at > now(), 'weitergestellt'); await pause(100); assert.equal((await notes(a)).length, 0, 'schon geschrieben');
    await elapse(a, DIARY, 2 * 86400); a = await again(s, a); await until(() => a.dues()[0]?.at > now(), 'weitergestellt'); assert.equal((await notes(a)).length, 0, 'verpasste Tage zählen nicht');
    await a.remindDiary('', ''); assert.equal(a.diaryClock, ''); assert.equal(a.dues().length, 0); await s.close();
  });
  test('Vorlagen: Antworten kommen so wieder heraus, freie und kaputte Einträge bleiben Text', async () => {
    const e = cleanEntry({ text: 'egal', form: 'rueck', parts: ['Sonne \n\nund Meer', ' ', 'Mehr davon'] }); assert.equal(e.text, 'Sonne \n\nund Meer\n\nMehr davon'); assert.deepEqual(partsOf(e), ['Sonne \n\nund Meer', '', 'Mehr davon']);
    assert.deepEqual(partsOf(cleanEntry({ form: 'dank', parts: ['', 'b'] })), ['', 'b']); assert.equal(partsOf({ text: 'frei' }), null); assert.equal(partsOf({ ...e, text: 'geändert' }), null); assert.equal(partsOf({ ...e, cuts: [-1] }), null); assert.equal(cleanEntry({ text: 'a', form: '<b>', parts: ['x'] }).form, undefined);
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), b = await user(s, '', { nsec: a.me.nsec }), x = await a.saveDiary({ day: dayOf(), form: 'rueck', parts: ['Sonne', '', 'Meer'] });
    await until(() => b.diary().length === 1, 'da'); assert.deepEqual(partsOf(b.diary()[0]), ['Sonne', '', 'Meer']); assert.equal((await b.search('meer')).diary.length, 1);
    await assert.rejects(a.saveDiary({ form: 'rueck', parts: ['', ' '] }), /löschen/);
    await a.saveDiary({ id: x.id, version: x.version, day: x.day, form: 'rueck', parts: ['Sonne', 'Wind', 'Meer'] }); await until(() => partsOf(b.diary()[0])?.[1] === 'Wind', 'geändert');
    assert.deepEqual(backup.check('diary', a.rows.diary.get(x.id)).entry.cuts, [5, 4, 4]); await a.saveDiary({ id: x.id, day: x.day, text: 'frei' }); assert.equal(a.diary()[0].form, undefined); await s.close();
  });
});
