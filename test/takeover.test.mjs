// Reading chats from other messengers. There are no real exports here: all files are rebuilt after the sources named in src/core/chat-text.js and threema.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readChat } from '../src/core/chat-text.js';
import { check } from '../src/core/backup.js';
import { step, strangerOf } from '../src/core/takeover.js';
import { table } from '../src/core/threema.js';
import { listZip, readZip } from '../src/core/unzip.js';
import { zipOf } from './zips.mjs';

const at = (...x) => new Date(...x).getTime() / 1000, L = '\u200e', ME = 'a'.repeat(64), ANNA = 'b'.repeat(64), BEN = 'c'.repeat(64);
const short = text => readChat(text).rows.map(r => [Math.floor(r.ts), r.who, r.text || (r.file && `[${r.file.name ?? r.file.mime}]`)]);
const all = async (...x) => { const { n } = await step({ job: 'make', ...x[0] }); const out = []; for (let from = 0; from < n; from += 500) out.push(...await step({ job: 'next', from, n: 500 })); return out; };

test('WhatsApp on Android, German', () => {
  const r = readChat([
    '14.03.26, 09:41 - Nachrichten und Anrufe sind Ende-zu-Ende-verschlüsselt. Tippe, um mehr zu erfahren.',
    '14.03.26, 09:41 - Anna Muster: Guten Morgen!', '14.03.26, 09:41 - Jo: Moin', 'zweite Zeile', '', '12:30 - 13:00 Mittag', '14.03.26, 09:42 - Anna Muster: <Medien ausgeschlossen>',
    '14.03.26, 09:43 - Jo: Diese Nachricht wurde gelöscht.', '14.03.26, 09:44 - Anna Muster: Um acht? <Diese Nachricht wurde bearbeitet.>', '14.03.26, 09:45 - Jo: IMG-20260314-WA0003.jpg (Datei angehängt)', 'Am See', '14.03.26, 09:46 - Anna Muster: a < b und <3 <drei kleine Worte> da',
  ].join('\n'));
  assert.equal(r.source, 'whatsapp'); assert.equal(r.ask, null); assert.deepEqual(r.people, [{ name: 'Anna Muster', n: 4 }, { name: 'Jo', n: 3 }]);
  assert.deepEqual(r.rows.map(x => [Math.floor(x.ts) - at(2026, 2, 14, 9, 41), x.who, x.text, x.file?.name]), [[0, 'Anna Muster', 'Guten Morgen!', undefined], [0, 'Jo', 'Moin\nzweite Zeile\n\n12:30 - 13:00 Mittag', undefined], [60, 'Anna Muster', '', null],
    [180, 'Anna Muster', 'Um acht?', undefined], [240, 'Jo', '', 'IMG-20260314-WA0003.jpg'], [240, 'Jo', 'Am See', undefined], [300, 'Anna Muster', 'a < b und <3 <drei kleine Worte> da', undefined]]);
  assert.equal(r.rows[3].edited, true); assert.ok(r.rows[0].ts < r.rows[1].ts, 'the order within a minute stays');
});

test('WhatsApp on the iPhone: invisible marks, tags, what was left out, calls and notices', () => {
  const r = readChat([
    `[14.03.26, 13:02:44] Anna: ${L}Nachrichten und Anrufe sind Ende-zu-Ende-verschlüsselt.`, '[14.03.26, 13:02:44] Anna: Hallo', 'Du',
    `${L}[14.03.26, 13:02:50] Jo: Schau mal ${L}<Anhang: 00000012-PHOTO-2026-03-14-13-02-44.jpg>`, `${L}[14.03.26, 13:03:01] Jo: ${L}Bild weggelassen`, `${L}[14.03.26, 13:03:02] Jo: ${L}Sprachnachricht weggelassen`, `${L}[14.03.26, 13:03:05] Anna: ${L}Verpasster Sprachanruf`,
    `${L}[14.03.26, 13:04:00] Anna: ${L}Standort: https://maps.google.com/?q=52.5,13.4`, `[14.03.26, 13:05:00] Anna: Neu ${L}<Diese Nachricht wurde bearbeitet.>`, `[14.03.26, 13:06:00] Anna: ${L}Diese Nachricht wurde gelöscht.`, `[14.03.26, 13:07:00] \u202a+49 170 1234567\u202c: Wer ist da?`,
  ].join('\r\n'));
  assert.deepEqual(r.rows.map(x => [x.who, x.text, x.file && (x.file.name ?? x.file.mime)]), [['Anna', 'Hallo\nDu', null], ['Jo', 'Schau mal', null], ['Jo', '', '00000012-PHOTO-2026-03-14-13-02-44.jpg'], ['Jo', '', 'image/jpeg'], ['Jo', '', 'audio/mp4'],
    ['Anna', 'Standort: https://maps.google.com/?q=52.5,13.4', null], ['Anna', 'Neu', null], ['+49 170 1234567', 'Wer ist da?', null]]);
  assert.equal(r.rows[6].edited, true); assert.equal(r.rows[0].ts, at(2026, 2, 14, 13, 2, 44));
});

test('dates and times of many languages', () => {
  const when = at(2026, 2, 14, 21, 5);
  for (const line of ['14/03/26 21:05 - A: x', '3/14/26, 9:05\u202fPM - A: x', '2026-03-14 21:05 - A: x', '2026. 03. 14. 21:05 - A: x', '14. 03. 2026. 21:05 - A: x', '14/3/2026, 9:05 p. m. - A: x', '14.03.26, 9:05 abends - A: x', '14.3.2026 г., 21:05 ч. - A: x', '14.3.2026 klo 21.05 - A: x', '21:05, 14/03/2026 - A: x', '14/03/2026 à 21:05 - A: x',
    '٢٠٢٦/٣/١٤، ٩:٠٥ م - A: x', '2026/3/14 下午9:05 - A: x', '[14.03.26, 21:05:00] A: x', '[2026-03-14, 9:05:00 PM] A: x', '[14/3/2026, 9:05:00 μ.μ.] A: x', '14.3.2026 akşam 9:05 - A: x'])
    assert.deepEqual(short(line), [[when, 'A', 'x']], line);
  assert.deepEqual(short('14.03.26, 12:10 nachts - A: x\n14.03.26, 12:10 mittags - A: y').map(x => x[0]), [at(2026, 2, 14, 0, 10), at(2026, 2, 14, 12, 10)]);
});

test('day or month first? The whole history decides, otherwise the question comes', () => {
  const of = (...dates) => readChat(dates.map(d => `${d}, 10:00 - A: x`).join('\n'), { now: at(2026, 11, 1) });
  assert.deepEqual([of('01/02/26', '13/02/26').order, of('02/01/26', '02/13/26').order], ['dmy', 'mdy']);
  assert.equal(of('02/01/26', '03/01/26', '04/01/26', '01/02/26').order, 'dmy', 'otherwise time would run backwards'); assert.equal(of('02/01/26', '03/01/26', '04/01/26', '01/02/26').ask, null);
  const open = of('03/04/26', '04/04/26'); assert.deepEqual(open.ask, [{ order: 'dmy', ts: at(2026, 3, 3, 10) }, { order: 'mdy', ts: at(2026, 2, 4, 10) }]);
  assert.equal(readChat('03/04/26, 10:00 - A: x', { order: 'mdy', now: at(2026, 11, 1) }).rows[0].ts, at(2026, 2, 4, 10));
  assert.equal(of('05/05/26').ask, null, 'both are the same'); assert.equal(of('03.04.26').ask, null, 'with dots the day is in front');
  assert.equal(readChat('01/12/26, 10:00 - A: x', { now: at(2026, 5, 1) }).order, 'mdy', 'nothing comes from the future');
});

test('a chat pasted into a message stays one message, other text files are none', () => {
  const r = readChat('14.03.26, 09:41 - A: Schau:\n[13.03.26, 08:00:00] B: alt\n3/12/26, 8:00 AM - C: noch älter\n14.03.26, 09:42 - A: ja\n14.03.26, 09:43 - A: gut');
  assert.equal(r.rows.length, 3); assert.match(r.rows[0].text, /noch älter$/);
  assert.equal(readChat('Hallo\nWelt: ja'), null); assert.equal(readChat(''), null);
});

test('Threema on Android and iPhone, single chat', () => {
  const names = new Set(['ab12-foto.jpg', '1a2b.jpg']), a = readChat('[14.03.2026, 21:05] Ich: Hallo\n[14.03.2026, 21:06] Anna: Bild: Am See <ab12-foto.jpg>\n[14.03.2026, 21:07] Anna: Audio (0:12): <voice-77.aac>\n[14.03.2026, 21:08] Anna: Ort: Park <geo:52.5,13.4>', { names, threema: true });
  assert.deepEqual(a.rows.map(r => [r.who, r.text, r.file?.name]), [['Ich', 'Hallo', undefined], ['Anna', '', 'ab12-foto.jpg'], ['Anna', 'Am See', undefined], ['Anna', '', 'voice-77.aac'], ['Anna', 'Ort: Park <geo:52.5,13.4>', undefined]]);
  const when = at(2026, 1, 1, 13, 14, 15);
  for (const date of ['1. Februar 2026 um 13:14:15 MEZ', 'February 1, 2026 at 1:14:15 PM GMT+1', '1 février 2026 à 13:14:15 UTC+1', '1 de febrero de 2026, 13:14:15 CET', '1 lutego 2026 13:14:15 CET', '1 февраля 2026 г. в 13:14:15 GMT+1']) {
    const i = readChat(`<<< (Anna) ${date}: Hallo: du\r\nzwei\r\n>>> ${date}: Bild (1a2b.jpg), Bildunterschrift: Am See`, { names, threema: true });
    assert.deepEqual(i.rows.map(r => [Math.floor(r.ts), r.mine, r.who, r.text, r.file?.name]), [[when, false, 'Anna', 'Hallo: du\nzwei', undefined], [when, true, '', '', '1a2b.jpg'], [when, true, '', 'Am See', undefined]], date);
  }
});

test('ZIP: packed, every strength, wrong password, damaged, larger than promised', async () => {
  const text = 'Grüße '.repeat(5000);
  for (const o of [{}, { pack: false }, { password: 'geheim', bits: 128 }, { password: 'geheim', bits: 192, ae: 1 }, { password: 'schlüssel€', bits: 256 }, { password: 'geheim', pack: false }]) {
    const zip = zipOf([['a/b.txt', text], ['ü.txt', 'x']], o), list = await listZip(zip); assert.deepEqual(list.map(f => f.name), ['a/b.txt', 'ü.txt']);
    assert.equal(new TextDecoder().decode(await readZip(zip, list[0], o.password)), text);
    if (!o.password) continue;
    await assert.rejects(readZip(zip, list[0]), /locked/); await assert.rejects(readZip(zip, list[0], 'falsch'), /password is wrong/);
  }
  const good = zipOf([['a.txt', text]]), raw = new Uint8Array(await good.arrayBuffer()), [f] = await listZip(good);
  await assert.rejects(readZip(good, { ...f, size: 10 }), /damaged/); await assert.rejects(readZip(good, f, '', 100), /damaged/);
  raw[60] ^= 255; await assert.rejects(readZip(new Blob([raw]), f), /damaged/);
  await assert.rejects(listZip(new Blob([raw.subarray(0, 50)])), /damaged/); await assert.rejects(listZip(new Blob(['nichts'])), /damaged/);
});

test('from the ZIP to messages: stable ids, mapping, media, valid for the backup', async () => {
  const text = ['14.03.26, 09:41 - Anna: Hi https://example.org', '14.03.26, 09:41 - Jo: ja', '14.03.26, 09:41 - Jo: ja', '14.03.26, 09:42 - Anna: IMG-20260314-WA0003.jpg (Datei angehängt)', '14.03.26, 09:43 - Anna: IMG-20260314-WA0004.jpg (Datei angehängt)'];
  const file = zipOf([['__MACOSX/._x.txt', '?'], ['WhatsApp Chat mit Anna.txt', text.join('\n')], ['IMG-20260314-WA0003.jpg', 'bild']], { name: 'WhatsApp Chat mit Anna.zip' }), { source, all: many, chats: [chat] } = await step({ job: 'open', file });
  assert.deepEqual([source, many, chat.name, chat.group, chat.n, chat.media, chat.self, chat.known], ['whatsapp', false, 'Anna', false, 5, 1, 'Jo', false]);
  const rows = await all({ key: '', conv: ANNA, me: ME, self: 'Jo', who: { Anna: ANNA } });
  assert.equal(new Set(rows.map(r => r.id)).size, 5); assert.deepEqual(rows.map(r => r.from), [ANNA, ME, ME, ANNA, ANNA]); assert.deepEqual(rows[0].links, ['https://example.org/']);
  assert.deepEqual(rows.map(r => r.medium), [undefined, undefined, undefined, 'IMG-20260314-WA0003.jpg', undefined]); assert.equal(new TextDecoder().decode(await step({ job: 'medium', name: rows[3].medium })), 'bild');
  for (const r of rows) { const x = check('messages', r); assert.ok(x, JSON.stringify(r)); assert.deepEqual([x.took, x.type, x.way], ['whatsapp', r.type, `${ANNA} ~whatsapp`]); }
  // A later export without media that contains more: the same beginning has the same ids.
  const later = [...text.slice(0, 3), '14.03.26, 09:42 - Anna: <Medien ausgeschlossen>', '14.03.26, 09:43 - Anna: <Medien ausgeschlossen>', '15.03.26, 09:41 - Jo: neu'];
  await step({ job: 'open', file: new File([later.join('\n')], 'WhatsApp Chat mit Anna.txt') }); const more = await all({ key: '', conv: ANNA, me: ME, self: 'Jo', who: { Anna: ANNA } });
  assert.deepEqual(more.slice(0, 5).map(r => r.id), rows.map(r => r.id)); assert.equal(more.length, 6);
  // In a group unknown people keep their name.
  await step({ job: 'open', file: new File(['14.03.26, 09:41 - Anna: a\n14.03.26, 09:42 - Jo: b\n14.03.26, 09:43 - Cleo: c'], 'WhatsApp Chat mit Wandern.txt') });
  const group = await all({ key: '', conv: BEN, me: ME, self: 'Jo', who: { Anna: ANNA } }); assert.deepEqual([group[2].from, group[2].who, group[0].who], [strangerOf('Cleo'), 'Cleo', undefined]); assert.ok(check('messages', group[2]).who);
  await assert.rejects(step({ job: 'open', file: new File(['Einkauf: Milch'], 'liste.txt') }), /no chat in this file/);
});

// --- Threema data backup ---
const csv = (head, ...rows) => [head, ...rows].map(r => r.map(x => `"${String(x ?? '').replaceAll('\\', '\\\\').replaceAll('"', '""')}"`).join(',')).join('\n') + '\n';
const OLD = ['apiid', 'uid', 'isoutbox', 'isread', 'issaved', 'messagestae', 'posted_at', 'created_at', 'modified_at', 'type', 'body', 'isstatusmessage', 'caption'], NEW = [...OLD, 'quoted_message_apiid', 'delivered_at', 'read_at', 'g_msg_states', 'display_tags', 'edited_at', 'deleted_at'];
const T = at(2026, 2, 14, 21, 5) * 1000;
function threema({ old } = {}) {
  const head = old ? OLD : NEW, line = o => head.map(k => ({ isoutbox: 0, isread: 1, issaved: 1, isstatusmessage: 0, type: 'TEXT', created_at: o.posted_at, ...o })[k]);
  return [
    ['settings', csv(['version'], [old ? 12 : 27])], ['identity', 'GEHEIM-DARF-NIE-GELESEN-WERDEN'], ['nonces.csv', 'x'],
    ['contacts.csv', csv(['identity', 'publickey', 'firstname', 'lastname', 'nick_name', ...(old ? [] : ['hidden', 'identity_id'])], ['ABCD1234', 'ff', 'Anna', 'Muster', 'anni', 0, '17'], ['EFGH5678', 'ff', '', '', 'Ben', 1, '18'], ['LEER0000', 'ff', 'Nie', 'Geschrieben', '', 0, '19'])],
    [`message_${old ? 'ABCD1234' : '17'}.csv`, csv(head, line({ apiid: 'aa', uid: 'u1', posted_at: T, body: 'Er sagte: "ja", \\o/\nneue Zeile' }), line({ apiid: 'bb', uid: 'u2', posted_at: T + 1000, isoutbox: 1, body: 'Hallo @[ABCD1234]', quoted_message_apiid: 'aa', edited_at: T + 5000 }),
      line({ apiid: 'cc', uid: 'u3', posted_at: T + 2000, type: 'FILE', body: JSON.stringify([null, null, 'image/jpeg', 4, 'see.jpg', 1, true, 'Am See', null, {}]) }), line({ apiid: 'dd', uid: 'u4', posted_at: T + 3000, type: 'LOCATION', body: '[52.5,13.4,null,"Weg 1","Park"]' }), line({ apiid: 'ee', uid: 'u5', posted_at: T + 4000, type: 'BALLOT', body: '[1,5]' }),
      line({ apiid: 'ff', uid: 'u6', posted_at: T + 5000, type: 'VOICEMESSAGE', body: '[7,true,null,null]' }), line({ uid: 'u7', posted_at: T + 6000, type: 'VOIP_STATUS', body: '[1,{}]', isstatusmessage: 1 }), ...(old ? [] : [line({ apiid: 'gg', uid: 'u8', posted_at: T + 7000, body: '', deleted_at: T + 8000 })]))],
    ['groups.csv', csv(['id', 'creator', 'groupname', 'members', ...(old ? ['deleted'] : ['group_uid'])], ['0102', 'EFGH5678', 'Wandern', 'ABCD1234;EFGH5678;MICH0000', old ? 0 : '4'])],
    [`group_message_${old ? '0102-EFGH5678' : '4'}.csv`, csv(['identity', ...head], ['EFGH5678', ...line({ apiid: 'a1', uid: 'g1', posted_at: T + 9000, body: 'los' })], ['', ...line({ apiid: 'a2', uid: 'g2', posted_at: T + 9500, isoutbox: 1, body: 'ja' })])],
    ['ballot.csv', csv(['id', 'aid', 'creator', 'name'], [5, 'x1', 'ABCD1234', 'Wann?'])], ['ballot_choice.csv', csv(['id', 'ballot', 'name', 'order'], [2, 'x1-ABCD1234', 'Später', 2], [1, 'x1-ABCD1234', 'Jetzt', 1])],
    ...(old ? [] : [['contact_reactions.csv', csv(['identity', 'api_message_id', 'sender_identity', 'emoji_sequence', 'reacted_at'], ['ABCD1234', 'bb', 'ABCD1234', '👍', T], ['ABCD1234', 'aa', 'MICH0000', '🎉', T])]]),
    ['message_media_u3', 'jpeg'], ['message_thumbnail_u3', 'klein'], ['message_media_u6', 'ton'],
  ];
}
test('tables: quotes, backslashes, line breaks', () => {
  assert.deepEqual([...table('"a","b"\n"1","x ""y"" \\\\o/\nz"\n"2",""\n')], [{ a: '1', b: 'x "y" \\o/\nz' }, { a: '2', b: '' }]);
  const json = JSON.stringify(['a "b"', 'c\\d']); assert.equal([...table(csv(['a'], [json]))][0].a, json); assert.deepEqual([...table('')], []);
});
test('Threema data backup: all chats, old and new version', async () => {
  for (const old of [false, true]) {
    const file = zipOf(threema({ old }), { password: 'lang genug', name: 'threema-backup_1.zip' });
    assert.deepEqual(await step({ job: 'open', file }), { locked: true }); await assert.rejects(step({ job: 'open', file, password: 'falsch' }), /password is wrong/);
    const { all: many, chats } = await step({ job: 'open', file, password: 'lang genug' });
    assert.ok(many); assert.deepEqual(chats.map(c => [c.name, c.group, c.n, c.media, c.known, c.people.map(p => p.name)]), [['Wandern', true, 2, 0, true, ['Ben']], ['Anna Muster', false, 7, 2, true, ['Anna Muster']]]);
    await assert.rejects(step({ job: 'medium', name: 'identity' }), /damaged/, 'the private key stays closed');
    const rows = await all({ key: chats[1].key, conv: ANNA, me: ME, who: { 'Anna Muster': ANNA } });
    assert.deepEqual(rows.map(r => [r.mine, r.type, r.text]), [[false, 'text', 'Er sagte: "ja", \\o/\nneue Zeile'], [true, 'text', 'Hallo @Anna Muster'], [false, 'image', ''], [false, 'text', 'Am See'], [false, 'text', 'Park, Weg 1\nhttps://www.openstreetmap.org/?mlat=52.5&mlon=13.4'], [false, 'text', 'Wann?\n– Jetzt\n– Später'], [false, 'audio', '']]);
    assert.equal(rows[0].ts, T / 1000); assert.equal(rows[2].medium, 'message_media_u3'); assert.equal(rows[2].file.name, 'see.jpg'); assert.equal(rows[6].file.duration, 7); for (const r of rows) assert.ok(check('messages', r));
    if (!old) { assert.equal(rows[1].replyTo, rows[0].id); assert.ok(rows[1].editedAt); assert.deepEqual([rows[0].reactions, rows[1].reactions], [{ [ME]: '🎉' }, { [ANNA]: '👍' }]); }
    const group = await all({ key: chats[0].key, conv: BEN, me: ME, who: {} }); assert.deepEqual(group.map(r => [r.mine, r.who, r.text]), [[false, 'Ben', 'los'], [true, undefined, 'ja']]);
  }
});

test('50,000 messages are read quickly', () => {
  const lines = Array.from({ length: 50_000 }, (_, i) => { const d = new Date(2019, 0, 1, 0, i * 30); return `${String(d.getDate()).padStart(2, 0)}.${String(d.getMonth() + 1).padStart(2, 0)}.${d.getFullYear() % 100}, ${String(d.getHours()).padStart(2, 0)}:${String(d.getMinutes()).padStart(2, 0)} - ${i % 3 ? 'Anna' : 'Jo'}: Nachricht ${i}`; });
  const start = performance.now(), r = readChat(lines.join('\n')); assert.equal(r.rows.length, 50_000); assert.ok(performance.now() - start < 5000);
  for (let i = 1; i < r.rows.length; i++) if (r.rows[i].ts < r.rows[i - 1].ts) assert.fail(`${i} runs backwards`);
});

test('shared from WhatsApp without an archive: the text and the pictures next to it', async () => {
  const chat = new File(['14.03.26, 09:41 - Anna: IMG-20260314-WA0001.jpg (Datei angehängt)\n14.03.26, 09:42 - Jo: PTT-20260314-WA0002.opus (Datei angehängt)'], 'WhatsApp Chat mit Anna.txt'), pic = new File([new Uint8Array([1, 2, 3])], 'IMG-20260314-WA0001.jpg');
  const r = await step({ job: 'open', file: chat, loose: [pic] }); assert.equal(r.chats[0].media, 1);
  const rows = await all({ key: '', conv: ANNA, me: ME, self: 'Jo', who: { Anna: ANNA } }); assert.deepEqual(rows.map(x => [x.type, x.file.name, x.medium]), [['image', pic.name, pic.name], ['audio', null, undefined]]);
  assert.deepEqual([...await step({ job: 'medium', name: pic.name })], [1, 2, 3]);
});

test('nobody is taken for me just because of a name that means “I” somewhere', async () => {
  const r = await step({ job: 'open', file: new File(['14.03.26, 09:41 - Ben: a\n14.03.26, 09:42 - Zoe: b\n14.03.26, 09:43 - Anna: c'], 'WhatsApp Chat mit Wandern.txt') }); assert.equal(r.chats[0].self, undefined); assert.equal(r.chats[0].group, true);
});
