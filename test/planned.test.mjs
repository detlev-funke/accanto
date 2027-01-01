// Planned and silent messages, the diary reminder and its templates
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import * as backup from '../src/core/backup.js';
import { cleanEntry, dayOf, partsOf } from '../src/core/jots.js';
import { DIARY, LATE, nextAt } from '../src/core/planned.js';
import { pair, pause, until, user } from './helpers.mjs';

const now = () => Math.floor(Date.now() / 1000), texts = (m, conv) => m.messages(conv).then(l => l.map(x => x.text));
/** Time passes: the due time moves into the past, then the app checks again. */
const elapse = async (m, id, ago) => { const row = await m.mem.get('planned', id); await m.mem.put('planned', { ...row, at: now() - ago }); };
const again = (s, m) => { m.stop(); return user(s, '', { store: m.mem, devices: false }); };

test('Next due time by the calendar, also across midnight and clock changes', () => {
  const at = (...x) => new Date(...x).getTime() / 1000;
  assert.equal(nextAt('21:00', at(2026, 2, 9, 20, 59)), at(2026, 2, 9, 21)); assert.equal(nextAt('21:00', at(2026, 2, 9, 21)), at(2026, 2, 10, 21));
  assert.equal(nextAt('00:05', at(2026, 11, 31, 23)), at(2027, 0, 1, 0, 5));
  for (let d = 0; d < 366; d++) assert.equal(new Date(nextAt('21:00', at(2026, 0, d, 22)) * 1000).getHours(), 21);
});

test('What was typed but not sent is still there after a restart, per chat and thread, and goes with the chat', async () => {
  const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), d = text => ({ text, style: null, replyTo: null, about: null });
  a.keepUnsent(`${toB}/`, d('halb')); a.keepUnsent(`${toB}/urlaub`, d('im Thread')); a.keepUnsent(`${a.me.pubkey}/`, d('Notiz')); a.keepUnsent(`${'0'.repeat(64)}/`, d('niemand'));
  let again = await user(s, '', { store: a.mem, devices: false }); a.stop(); assert.deepEqual([...again.unsent].map(([k, x]) => [k, x.text]), [[`${toB}/`, 'halb'], [`${toB}/urlaub`, 'im Thread'], [`${again.me.pubkey}/`, 'Notiz']]);
  again.keepUnsent(`${again.me.pubkey}/`, null); await again.deleteConversation(toB); assert.equal(again.unsent.size, 0); assert.deepEqual((await again.mem.get('kv', 'unsent')).v, {});
  for (const m of [again, b]) m.stop(); await s.close();
});

describe('Planned', () => {
  test('Goes out at the right time, nobody sees it before, and my side does not count as read', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, toA] = await pair(s), before = (await texts(b, toA)).length;
    await assert.rejects(a.plan(toB, { at: now() - 5, text: 'x' }), /already passed/); await assert.rejects(a.plan(toB, { at: now() + 500 * 86400, text: 'x' }), /too far ahead/);
    await assert.rejects(a.plan(toB, { at: now() + 60, text: ' ' }), /message first/); await assert.rejects(a.plan('0'.repeat(64), { at: now() + 60, text: 'x' }), /not found/);
    const row = await a.plan(toB, { at: now() + 2, text: 'Alles Gute! #fest', silent: true }); await a.plan(toB, { at: now() + 900, text: 'später' });
    assert.deepEqual(a.planned(toB).map(x => [x.text, x.late]), [['Alles Gute! #fest', false], ['später', false]]); assert.equal(a.planned(a.me.pubkey).length, 0);
    await b.send(toA, { text: 'Bist du da?' }); await until(() => a.conversation(toB).unread === 1, 'there');
    assert.ok(!(await texts(a, toB)).includes(row.text)); assert.equal((await texts(b, toA)).length, before + 1);
    await until(async () => (await texts(b, toA)).includes(row.text), 'arrived'); assert.ok(now() >= row.at);
    const got = (await b.messages(toA)).find(x => x.text === row.text); assert.equal(got.silent, true); assert.deepEqual(got.tags, ['fest']); assert.equal(got.diary, undefined);
    assert.equal(a.conversation(toB).unread, 1); assert.deepEqual(a.planned().map(x => x.text), ['später']); assert.equal((await a.mem.getAll('planned')).length, 1); await s.close();
  });
  test('Slightly late goes out, very late waits for me; no interruption sends twice', async () => {
    const s = await startServer({ port: 0 }); let [a, b, toB, toA] = await pair(s);
    const [x, y, z] = [await a.plan(toB, { at: now() + 600, text: 'kurz' }), await a.plan(toB, { at: now() + 600, text: 'lang' }), await a.plan(toB, { at: now() + 600, text: 'schon weg' })];
    await a.send(toB, { text: 'schon weg' }); await a.mem.put('planned', { ...z, begun: now() }); // shut down after it had gone out
    await elapse(a, x.id, 300); await elapse(a, y.id, LATE + 60); await elapse(a, z.id, 5);
    a = await again(s, a); await until(async () => (await texts(b, toA)).includes('kurz'), 'slightly late'); await until(() => a.planned().length === 1, 'one is waiting');
    assert.deepEqual(a.planned().map(p => [p.text, p.late]), [['lang', true]]); assert.equal(a.dues().length, 0);
    await a.sendPlanned(y.id); await until(async () => (await texts(b, toA)).includes('lang'), 'on request'); await pause(200);
    assert.equal((await texts(b, toA)).filter(t => t === 'schon weg').length, 1); assert.equal(a.planned().length, 0); await s.close();
  });
  test('Reschedule, delete, chat gone, contact blocked', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, toA] = await pair(s), plan = text => a.plan(toB, { at: now() + 300, text });
    const x = await plan('eins'), y = await plan('zwei'); await a.replan(x.id, { at: now() + 900 }); assert.deepEqual(a.planned().map(p => p.text), ['zwei', 'eins']);
    await a.unplan(y.id); await assert.rejects(a.replan(x.id, { at: now() + 900, text: ' ' }), /message first/); await a.replan(x.id, { at: now() + 900, text: 'uno', silent: true }); assert.deepEqual(a.planned().map(p => [p.text, p.silent]), [['uno', true]]); await a.deleteConversation(toB); assert.equal(a.planned().length, 0);
    const z = await plan('drei'); await a.block(toB); assert.equal(a.planned().length, 0); await assert.rejects(a.plan(toB, { at: now() + 60, text: 'x' }), /not found/);
    await elapse(a, z.id, 5); const n = await again(s, a); await until(async () => !(await n.mem.getAll('planned')).length, 'cleaned up'); assert.ok(!(await texts(b, toA)).includes('drei')); await s.close();
  });
  test('Stays on this device: nothing on the servers, nothing in the backup', async () => {
    const s = await startServer({ port: 0 }), [a, , toB] = await pair(s); await pause(2500); const n = s.events.size, row = await a.plan(toB, { at: now() + 300, text: 'geheimer Plan' }); await pause(2500); // first the receipts from getting to know each other are through
    assert.equal(s.events.size, n); assert.equal(backup.check('planned', row), null); await s.close();
  });
  test('Files go silently too', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, toA] = await pair(s); await a.sendFile(toB, { bytes: new Uint8Array(20).fill(7), mime: 'text/plain', name: 'a.txt', silent: true });
    await until(async () => (await b.messages(toA)).some(x => x.type === 'file' && x.silent), 'silent'); assert.ok(backup.check('messages', { ...(await b.messages(toA)).at(-1) }).silent); await s.close();
  });
});

describe('Diary', () => {
  test('Reminder: once a day, only without an entry, at most one is shown', async () => {
    const s = await startServer({ port: 0 }); let a = await user(s, 'Anna', { devices: false }); const me = a.me.pubkey, notes = async m => (await m.messages(me)).filter(x => x.diary).map(x => x.text);
    await a.remindDiary('21:00', 'How was your day?'); assert.equal(a.diaryClock, '21:00'); assert.equal(a.planned().length, 0); assert.equal(a.dues()[0].at, nextAt('21:00'));
    await elapse(a, DIARY, 0); a = await again(s, a); await until(async () => (await notes(a)).length === 1, 'reminded'); assert.ok(a.dues()[0].at > now());
    await pause(1100); await elapse(a, DIARY, 0); const old = (await a.messages(me)).find(x => x.diary).id; a = await again(s, a); await until(async () => (await a.messages(me)).find(x => x.diary)?.id !== old && (await notes(a)).length === 1, 'the old one is gone');
    await a.saveDiary({ day: dayOf(), text: 'Schön' }); await until(async () => !(await notes(a)).length, 'done');
    await elapse(a, DIARY, 0); a = await again(s, a); await until(() => a.dues()[0]?.at > now(), 'moved on'); await pause(100); assert.equal((await notes(a)).length, 0, 'already written');
    await elapse(a, DIARY, 2 * 86400); a = await again(s, a); await until(() => a.dues()[0]?.at > now(), 'moved on'); assert.equal((await notes(a)).length, 0, 'missed days do not count');
    await a.remindDiary('', ''); assert.equal(a.diaryClock, ''); assert.equal(a.dues().length, 0); await s.close();
  });
  test('Templates: answers come out the way they went in, custom and broken entries stay text', async () => {
    const e = cleanEntry({ text: 'egal', form: 'rueck', parts: ['Sonne \n\nund Meer', ' ', 'Mehr davon'] }); assert.equal(e.text, 'Sonne \n\nund Meer\n\nMehr davon'); assert.deepEqual(partsOf(e), ['Sonne \n\nund Meer', '', 'Mehr davon']);
    assert.deepEqual(partsOf(cleanEntry({ form: 'dank', parts: ['', 'b'] })), ['', 'b']); assert.equal(partsOf({ text: 'frei' }), null); assert.equal(partsOf({ ...e, text: 'geändert' }), null); assert.equal(partsOf({ ...e, cuts: [-1] }), null); assert.equal(cleanEntry({ text: 'a', form: '<b>', parts: ['x'] }).form, undefined);
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), b = await user(s, '', { nsec: a.me.nsec }), x = await a.saveDiary({ day: dayOf(), form: 'rueck', parts: ['Sonne', '', 'Meer'] });
    await until(() => b.diary().length === 1, 'there'); assert.deepEqual(partsOf(b.diary()[0]), ['Sonne', '', 'Meer']); assert.equal((await b.search('meer')).diary.length, 1);
    await assert.rejects(a.saveDiary({ form: 'rueck', parts: ['', ' '] }), /delete/);
    await a.saveDiary({ id: x.id, version: x.version, day: x.day, form: 'rueck', parts: ['Sonne', 'Wind', 'Meer'] }); await until(() => partsOf(b.diary()[0])?.[1] === 'Wind', 'geändert');
    assert.deepEqual(backup.check('diary', a.rows.diary.get(x.id)).entry.cuts, [5, 4, 4]); await a.saveDiary({ id: x.id, day: x.day, text: 'frei' }); assert.equal(a.diary()[0].form, undefined); await s.close();
  });
});
