// Meetups: what counts as one, who is coming, settling, moving and calling off, the reminder, newcomers, Bluetooth and the calendar file
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { check } from '../src/core/backup.js';
import { calendarFile, cleanMeetup, cleanMeetupChange, cleanStored, foldMeetup, MAYBE, NO, overAt, replies, YES } from '../src/core/meetup.js';
import { caughtUp, connect, found, known, pair, pause, secretOf, inject, texts, until, user } from './helpers.mjs';

const now = () => Math.floor(Date.now() / 1000), HOUR = 3600, A = 'a'.repeat(64), B = 'b'.repeat(64), C = 'c'.repeat(64);
const on = (...at) => at.map(x => ({ at: x })), see = (m, id) => m.meetupOf(m.message(id));
const three = async () => { const s = await startServer({ port: 0 }), [a, b, c] = await Promise.all(['Anna', 'Ben', 'Caro'].map(n => user(s, n))); await Promise.all([connect(a, b), connect(a, c)]); const g = await a.createGroup([b.me.pubkey, c.me.pubkey], 'Gruppe'); await until(() => b.conversation(g) && c.conversation(g), 'group'); return { s, a, b, c, all: [a, b, c], g }; };

test('Only well-formed meetups, whatever arrives', () => {
  for (const bad of [null, 'x', {}, { title: 'x' }, { title: ' ', when: on(2e9) }, { title: 'x', when: [] }, { title: 'x', when: on('2e9', 1.5, -1, 9e15) }, { title: ['x'], when: on(2e9) }]) assert.equal(cleanMeetup(bad), null, JSON.stringify(bad));
  const x = cleanMeetup({ title: ' Kino\n\u202Eam  See ', when: [{ at: 2e9 + 60, end: 2e9 }, { at: 2e9, end: 2e9 + 60, more: 1 }, { at: 2e9 }], place: { name: 'x'.repeat(500), lat: 48.1234567, lon: 11, secret: 1 }, note: 'a\u0000\nb', off: 'yes', replies: { [A]: {} } });
  assert.deepEqual(x, { title: 'Kino am See', when: [{ at: 2e9 }, { at: 2e9 + 60 }], place: { name: 'x'.repeat(120), lat: 48.12346, lon: 11 }, note: 'a\nb' });
  assert.equal(cleanMeetup({ title: 'x', when: on(...Array.from({ length: 40 }, (_, i) => 2e9 + i)) }).when.length, 10); assert.equal(cleanMeetup({ title: 'x', when: on(2e9), place: { lat: 99, lon: 1 } }).place, null); assert.equal(cleanMeetup({ title: 'x'.repeat(9999), when: on(2e9) }).title.length, 120);
  assert.deepEqual(cleanMeetupChange({ title: '', when: 'x', place: null, off: true, from: A }), { place: null, off: true });
  assert.deepEqual(cleanStored({ title: 'x', when: on(2e9), replies: { [A]: { 2000000000: 2, 5: 2 }, nobody: { 2000000000: 2 }, [B]: { 2000000000: 7 } } }).replies, { [A]: { 2000000000: 2 } });
});
test('The newest answer counts, whoever suggested it is in, and a date that moves is open again', () => {
  const first = cleanMeetup({ title: 'x', when: on(2e9, 2e9 + 60) }), vote = (from, ts, a) => ({ id: `${ts}`, from, ts, a }), votes = [vote(B, 9, { 2000000000: NO }), vote(B, 5, { 2000000000: YES }), vote(C, 5, { 2000000060: MAYBE }), vote('fremd', 1, { 2000000000: YES })];
  assert.deepEqual([...replies(first, A, votes, [A, B, C])], [[A, { 2000000000: YES, 2000000060: YES }], [B, { 2000000000: NO }], [C, { 2000000060: MAYBE }]]);
  assert.deepEqual([...replies(first, A, [vote(A, 1, { 2000000000: NO })], [A])], [[A, { 2000000000: NO, 2000000060: YES }]]);
  const moved = foldMeetup(first, [{ id: 'b', ts: 9, x: { when: on(2e9 + 120) } }, { id: 'a', ts: 7, x: { when: on(2e9), title: 'y' } }]); assert.deepEqual([moved.title, moved.when], ['y', on(2e9 + 120)]); assert.deepEqual([...replies(moved, A, votes, [A, B, C]).keys()], [A]);
  assert.equal(overAt(first), 2e9 + 60 + 3 * HOUR); assert.equal(overAt({ when: [{ at: 2e9, end: 2e9 + 5 }] }), 2e9 + 5);
});
test('Calendar file: times in UTC, special characters escaped, no line too long', () => {
  const x = cleanMeetup({ title: 'Essen; Trinken, Reden', when: [{ at: Date.UTC(2027, 0, 9, 17) / 1000, end: Date.UTC(2027, 0, 9, 19, 30) / 1000 }], place: { name: 'Café Ü', lat: 48.1, lon: 11.5 }, note: `Bitte\nEND:VEVENT mitbringen ${'ä😀'.repeat(60)}` }), text = calendarFile(A, x, 1.8e9), lines = text.split('\r\n');
  for (const l of ['DTSTART:20270109T170000Z', 'DTEND:20270109T193000Z', 'SUMMARY:Essen\\; Trinken\\, Reden', 'LOCATION:Café Ü', 'GEO:48.1;11.5']) assert.ok(lines.includes(l), l);
  assert.ok(lines.every(l => Buffer.byteLength(l) <= 75)); assert.equal(lines.filter(l => l === 'END:VEVENT').length, 1); assert.match(text.replace(/\r\n /g, ''), /DESCRIPTION:Bitte\\nEND:VEVENT mitbringen (ä😀){60}\r\n/); assert.match(calendarFile(A, { ...x, when: on(x.when[0].at) }, 1.8e9), /DTEND:20270109T180000Z/);
});

test('In a group: several dates, answers, settling, moving, calling off', async () => {
  const { s, a, b, c, all, g } = await three(), sat = now() + 48 * HOUR, sun = sat + 24 * HOUR, told = []; c.addEventListener('change', e => { if (e.detail.type === 'rescheduled') told.push(e.detail.message.id); });
  await assert.rejects(a.suggestMeetup(g, { title: 'Kino', when: on(now() - 60) }), /already passed/); await assert.rejects(a.suggestMeetup(g, { title: 'Kino', when: [] }), /missing/);
  const { id } = await a.suggestMeetup(g, { title: 'Kino', when: on(sun, sat), place: { name: 'Odeon' }, note: 'Popcorn' }); await until(() => all.every(m => see(m, id)), 'there'); const ms = b.message(id); assert.deepEqual([ms.type, ms.text, ms.unread], ['meetup', 'Kino\nOdeon\nPopcorn', true]);
  await b.answerMeetup(id, { [sat]: YES }); await b.answerMeetup(id, { [sun]: NO }); await c.answerMeetup(id, { [sat]: MAYBE });
  await until(() => all.every(m => see(m, id).dates[0].who[MAYBE].length && see(m, id).dates[1].who[NO].length), 'answers'); const x = see(a, id);
  assert.deepEqual(x.dates.map(d => d.who), [[[], [c.me.pubkey], [a.me.pubkey, b.me.pubkey]], [[b.me.pubkey], [], [a.me.pubkey]]]); assert.deepEqual([x.set, x.host, x.left], [false, true, []]); assert.equal(b.meetups().length, 0, 'not settled yet');
  await assert.rejects(b.changeMeetup(id, { title: 'Oper' }), /not available/); await inject(s, b, secretOf(a, g), { kind: 1049, content: '{"title":"Oper","off":true}', tags: [['g', g], ['e', id]], created_at: now() });
  await a.changeMeetup(id, { when: on(sat) }); await until(() => all.every(m => see(m, id).set), 'settled'); await until(() => told.length === 1, 'told'); assert.deepEqual([see(b, id).coming, b.meetups(g).length, c.meetups().length, see(c, id).title], [true, 1, 0, 'Kino']);
  await a.changeMeetup(id, { title: 'Kino ' }); await a.changeMeetup(id, { title: 'Filmabend' }); await until(() => c.message(id).text.startsWith('Filmabend'), 'new title'); assert.equal(told.length, 1, 'nobody is told about a new title');
  await a.changeMeetup(id, { when: on(sat + HOUR) }); await until(() => !see(b, id).mine && see(c, id).left.length === 2, 'asked anew'); assert.equal(b.meetups().length, 0); assert.ok(see(a, id).coming);
  await a.changeMeetup(id, { off: true }); await until(() => see(b, id).off && see(c, id).off && told.length === 3, 'called off'); await assert.rejects(b.answerMeetup(id, { [sat + HOUR]: YES }), /over/); assert.equal(a.meetups().length, 0);
  for (const m of all) for (const t of ['messages', 'ops']) for (const row of await m.mem.getAll(t)) if (row.kind === 'meetup' || (row.targets?.[0] === id && [1045, 1049].includes(row.kind))) { const kept = check(t, row); assert.deepEqual([kept.meetup, kept.content], [row.meetup, row.content]); }
  await a.remove(id, { everyone: true }); await until(() => c.message(id).deleted, 'deleted'); assert.equal(see(c, id), null); assert.equal(JSON.stringify([c.message(id), ...c.ops.values()]).includes('Filmabend'), false); await s.close();
});

test('Reminder: moves along, goes when it is called off or I no longer come, survives a restart', async () => {
  const s = await startServer({ port: 0 }); let [a, b, toB] = await pair(s); const at = now() + 10 * HOUR, mine = () => b.planned(b.me.pubkey), { id } = await a.suggestMeetup(toB, { title: 'Baden', when: on(at) }); await until(() => b.message(id), 'there');
  await assert.rejects(b.remindMeetup(id, at - HOUR), /not available/); await b.answerMeetup(id, { [at]: YES }); await b.remindMeetup(id, at - HOUR); await b.remindMeetup(id, at - 2 * HOUR); assert.deepEqual(mine().map(x => [x.at, x.text]), [[at - 2 * HOUR, 'Baden']]); assert.equal(b.reminderOf(id), at - 2 * HOUR);
  b.stop(); b = await user(s, '', { store: b.mem, devices: false }); await pause(600); assert.equal(b.reminderOf(id), at - 2 * HOUR, 'still there');
  await a.changeMeetup(id, { title: 'Schwimmen' }); await until(() => mine()[0]?.text === 'Schwimmen', 'new text');
  await a.changeMeetup(id, { when: [{ at, end: at + HOUR }] }); await until(() => see(b, id).when[0].end, 'end'); assert.equal(mine().length, 1);
  await b.answerMeetup(id, { [at]: NO }); await until(() => !mine().length, 'no longer coming'); await b.answerMeetup(id, { [at]: MAYBE }); await b.remindMeetup(id, at - HOUR);
  await a.changeMeetup(id, { when: on(at + HOUR) }); await until(() => !mine().length, 'the new date is not agreed to yet'); assert.equal(a.reminderOf(id), 0);
  await a.remindMeetup(id, at); await a.changeMeetup(id, { when: on(at + 3 * HOUR) }); await until(() => a.reminderOf(id) === at + 2 * HOUR, 'moved along');
  await a.remindMeetup(id, now() + 1); await until(async () => (await texts(a, a.me.pubkey)).includes('Schwimmen'), 'reminded'); assert.equal(a.reminderOf(id), 0);
  await a.remindMeetup(id, at); await a.changeMeetup(id, { off: true }); await until(() => !a.reminderOf(id), 'called off'); await s.close();
});

test('Second device and newcomers see the same, and nobody can claim that others are coming', async () => {
  const { s, a, b, c, g } = await three(), at = now() + 30 * HOUR; const d = await user(s, 'Dora'); await connect(a, d);
  const { id } = await a.suggestMeetup(g, { title: 'Grillen', when: on(at) }); await until(() => see(b, id) && see(c, id), 'there'); await b.answerMeetup(id, { [at]: YES }); await c.answerMeetup(id, { [at]: NO }); await until(() => !see(a, id).left.length, 'answers');
  const b2 = await user(s, 'Ben', { nsec: b.me.nsec }); await caughtUp(b2, b); await until(() => see(b2, id)?.coming, 'second device'); assert.deepEqual(see(b2, id).dates, see(b, id).dates);
  await a.addMembers(g, [d.me.pubkey], 7); const x = await until(() => see(d, id), 'newcomer', 12_000); assert.deepEqual(x.dates[0].who, [[c.me.pubkey], [], [a.me.pubkey, b.me.pubkey]]); assert.deepEqual(x.left, [d.me.pubkey]);
  await d.answerMeetup(id, { [at]: YES }); await until(() => see(b, id).dates[0].who[YES].includes(d.me.pubkey), 'newcomer answers');
  await inject(s, c, secretOf(a, g), { kind: 1051, content: JSON.stringify({ title: 'Falsch', when: on(at), replies: { [b.me.pubkey]: { [at]: YES } } }), tags: [['g', g]], created_at: now() }); const fake = await until(() => a.meetupOf([...a.msgs.values()].find(m => m.text === 'Falsch')), 'made up'); assert.deepEqual(fake.dates[0].who[YES], [c.me.pubkey]); await s.close();
});

test('Over Bluetooth alone, and it stays when contacts are exchanged', async () => {
  const { a, b, ben, anna, end } = await found(), at = now() + 5 * HOUR, { id } = await a.suggestMeetup(ben, { title: 'Spaziergang', when: on(at) });
  await until(() => see(b, id), 'there'); assert.equal(b.conversation(anna).nearOnly, true); await b.answerMeetup(id, { [at]: YES }); await until(() => see(a, id).dates[0].who[YES].length === 2, 'answer'); await a.changeMeetup(id, { place: { name: 'Am Brunnen' } }); await until(() => see(b, id).place, 'place');
  await a.offerSwap(ben); await b.offerSwap(anna); await until(() => known(a, b) === b.me.pubkey && known(b, a) === a.me.pubkey, 'exchanged', 15_000);
  assert.deepEqual(see(a, id).dates[0].who[YES].toSorted(), [a.me.pubkey, b.me.pubkey].toSorted()); await until(() => see(b, id).dates[0].who[YES].length === 2, 'both'); await end();
});
