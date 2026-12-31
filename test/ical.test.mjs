import test from 'node:test';
import assert from 'node:assert/strict';
import { busyFrom, moment } from '../server/kalender.mjs';
import { busyNow, cleanBusy, cleanCard, cleanFeed, cleanMail, cleanProject } from '../src/core/bridge.js';

const at = iso => Date.parse(iso) / 1000, cal = (...events) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VTIMEZONE\r\nTZID:Europe/Berlin\r\nBEGIN:STANDARD\r\nDTSTART:19701025T030000\r\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\n${events.map((e, i) => `BEGIN:VEVENT\r\nUID:${e.match(/^UID:(.*)$/m)?.[1] ?? i}\r\n${e.trim().split('\n').filter(l => !l.startsWith('UID')).map(l => l.trim()).join('\r\n')}\r\nEND:VEVENT`).join('\r\n')}\r\nEND:VCALENDAR\r\n`;
const read = (text, from = '2027-01-01', to = '2028-01-01', more) => busyFrom(text, at(`${from}T00:00Z`), at(`${to}T00:00Z`), { zone: 'Europe/Berlin', ...more }).map(([a, b, k]) => `${new Date(a * 1000).toISOString().slice(0, 16)} ${(b - a) / 60} ${k[0]}`);

test('Clocks of a zone, also around the changeover', () => {
  assert.equal(moment(at('2027-01-10T09:00Z'), 'Europe/Berlin'), at('2027-01-10T08:00Z'));
  assert.equal(moment(at('2027-07-10T09:00Z'), 'Europe/Berlin'), at('2027-07-10T07:00Z'));
  assert.equal(moment(at('2027-03-28T09:00Z'), 'Europe/Berlin'), at('2027-03-28T07:00Z'));
  assert.equal(moment(at('2027-07-10T09:00Z'), 'America/New_York'), at('2027-07-10T13:00Z'));
});
test('Single events: with a zone, in UTC, without one, a length, whole days, folded lines', () => {
  assert.deepEqual(read(cal('DTSTART;TZID=Europe/Berlin:20270201T100000\nDTEND;TZID=Europe/Berlin:20270201T113000', 'DTSTART:20270202T100000Z\nDTEND:20270202T103000Z', 'DTSTART:20270203T100000\nDURATION:PT1H30M', 'DTSTART;VALUE=DATE:20270204\nDTEND;VALUE=DATE:20270206', 'DTSTART;TZID="W. Europe Standard Time":20270207T100000\nDTEND;TZID="W. Europe Standard Time":20270207T110000')),
    ['2027-02-01T09:00 90 m', '2027-02-02T10:00 30 m', '2027-02-03T09:00 90 m', '2027-02-03T23:00 2880 a', '2027-02-07T09:00 60 m']);
  assert.deepEqual(read(cal('DTSTART:20270202T100000Z\nDTEND:20270202T103000Z').replace('T10', 'T1\r\n 0')), ['2027-02-02T10:00 30 m']);
});
test('Free, cancelled, declined and reminders do not count', () => {
  const slot = 'DTSTART:20270202T100000Z\nDTEND:20270202T103000Z\n';
  assert.deepEqual(read(cal(`${slot}TRANSP:TRANSPARENT`, `${slot}STATUS:CANCELLED`, `${slot}X-MICROSOFT-CDO-BUSYSTATUS:FREE`, `${slot}ATTENDEE;CN="Anna; B";PARTSTAT=DECLINED:mailto:Anna@example.org`), undefined, undefined, { mail: 'anna@example.org' }), []);
  assert.equal(read(cal(`${slot}ATTENDEE;PARTSTAT=DECLINED:mailto:ben@example.org\nBEGIN:VALARM\nDTSTART:20270101T000000Z\nTRANSP:TRANSPARENT\nEND:VALARM`), undefined, undefined, { mail: 'anna@example.org' }).length, 1);
});
test('Repeating: weekdays, every other week, the last Friday, exceptions, moved ones', () => {
  const start = 'DTSTART;TZID=Europe/Berlin:20270104T090000\nDTEND;TZID=Europe/Berlin:20270104T091500\n';
  assert.equal(read(cal(`${start}RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR`), '2027-01-01', '2027-02-01').length, 20);
  assert.deepEqual(read(cal(`${start}RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=4`)).map(x => x.slice(5, 16)), ['01-04T08:00', '01-06T08:00', '01-18T08:00', '01-20T08:00']);
  assert.deepEqual(read(cal(`${start}RRULE:FREQ=DAILY;UNTIL=20270106T080000Z`)).map(x => x.slice(5, 10)), ['01-04', '01-05', '01-06']);
  assert.deepEqual(read(cal('DTSTART;TZID=Europe/Berlin:20270129T140000\nDTEND;TZID=Europe/Berlin:20270129T150000\nRRULE:FREQ=MONTHLY;BYDAY=-1FR'), '2027-01-01', '2027-05-01').map(x => x.slice(5, 16)), ['01-29T13:00', '02-26T13:00', '03-26T13:00', '04-30T12:00']);
  assert.deepEqual(read(cal('DTSTART;TZID=Europe/Berlin:20270131T140000\nDTEND;TZID=Europe/Berlin:20270131T150000\nRRULE:FREQ=MONTHLY'), '2027-01-01', '2027-06-01').map(x => x.slice(5, 10)), ['01-31', '03-31', '05-31']);
  assert.deepEqual(read(cal('DTSTART;VALUE=DATE:20200229\nRRULE:FREQ=YEARLY'), '2024-01-01', '2029-01-01').map(x => x.slice(0, 10)), ['2024-02-28', '2028-02-28']);
  assert.deepEqual(read(cal(`UID:x\n${start}RRULE:FREQ=DAILY;COUNT=4\nEXDATE;TZID=Europe/Berlin:20270105T090000`, 'UID:x\nRECURRENCE-ID;TZID=Europe/Berlin:20270106T090000\nDTSTART;TZID=Europe/Berlin:20270106T160000\nDTEND;TZID=Europe/Berlin:20270106T170000')), ['2027-01-04T08:00 15 m', '2027-01-06T15:00 60 m', '2027-01-07T08:00 15 m']);
  assert.deepEqual(read(cal(`${start}RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3`)).map(x => x.slice(5, 10)), ['01-04', '01-29', '02-26']);
});
test('A series from long ago is quick, garbage does not hang', () => {
  const t = Date.now(); assert.equal(read(cal('DTSTART:19900101T100000Z\nDTEND:19900101T110000Z\nRRULE:FREQ=DAILY'), '2027-01-01', '2027-01-15').length, 14);
  for (const rule of ['FREQ=WEEKLY;BYDAY=XX', 'FREQ=MONTHLY;BYMONTHDAY=32', 'FREQ=SECONDLY', 'FREQ=YEARLY;BYMONTH=13', 'INTERVAL=0', 'FREQ=DAILY;INTERVAL=-1;COUNT=x']) read(cal(`DTSTART:20270104T100000Z\nDTEND:20270104T110000Z\nRRULE:${rule}`), '2027-01-01', '2027-02-01');
  assert.ok(Date.now() - t < 2000); assert.throws(() => busyFrom('<html>', 0, 1), /isn’t a calendar/);
});
test('Busy now: the most important one, and what follows directly', () => {
  const list = cleanBusy([[300, 400, 'meeting'], [100, 200, 'meeting'], [200, 260, 'meeting'], [150, 1000, 'away'], [5, 1, 'meeting'], [1, 2, 'x'], 'x']);
  assert.equal(list.length, 4); assert.deepEqual(busyNow(list.filter(x => x[2] === 'meeting'), 120), { s: 'meeting', until: 400, next: 200 });
  assert.deepEqual(busyNow(list, 160), { s: 'away', until: 1000, next: 200 }); assert.deepEqual(busyNow(list, 50), { s: '', until: 0, next: 100 }); assert.equal(busyNow([], 1).next, Infinity);
});
test('Only what makes sense gets through', () => {
  assert.equal(cleanMail(' Anna@Example.org '), 'anna@example.org'); assert.equal(cleanMail('anna'), '');
  assert.equal(cleanFeed('webcal://example.org/a.ics'), 'https://example.org/a.ics'); assert.equal(cleanFeed('http://example.org'), ''); assert.equal(cleanFeed('file:///etc/passwd'), '');
  assert.equal(cleanProject({ id: 'jira:ABC', name: 'Shop', url: 'javascript:x' }).url, undefined); assert.equal(cleanProject({ id: 'x:1', name: 'a' }), null);
  assert.equal(cleanCard({}), null); assert.deepEqual(cleanCard({ services: ['jira', 'x'], projects: 'x', trouble: ['jira'] }), { services: ['jira'], projects: [], mail: '', feed: false, taken: false, trouble: ['jira'] });
});
