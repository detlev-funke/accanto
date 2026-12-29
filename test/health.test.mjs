// Gesundheitstagebuch: Ereignisse, Maßnahmen, Auswertung, Tabelle
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import * as backup from '../src/core/backup.js';
import { arrange, daysOf, names, review, table } from '../src/core/health.js';
import { pair, until, user } from './helpers.mjs';

const at = (...x) => new Date(...x).getTime() / 1000, now = at(2026, 2, 31, 12);
const c = (id, name, from, to, level = 0) => ({ id, kind: 'case', name, begin: from, to, level }), s = (id, of, name, ts, help = '') => ({ id, kind: 'step', of, name, begin: ts, help });
const rows = [c('a', 'Migräne', at(2026, 2, 9, 22), at(2026, 2, 10, 6), 7), s('b', 'a', 'Triptan', at(2026, 2, 9, 22, 30), 'yes'), c('c', 'migräne', at(2026, 2, 20, 8), at(2026, 2, 20, 12), 4), s('d', 'c', 'Triptan', at(2026, 2, 20, 9), 'no'), s('e', 'c', 'Ruhe', at(2026, 2, 20, 8, 5)),
  s('f', '', 'Magnesium', at(2026, 2, 21, 8)), c('g', 'Schwindel', at(2026, 2, 31, 9), 0), c('h', '', 5, 0), s('i', 'h', 'Tee', at(2026, 2, 1))];

test('Ordnen: Maßnahmen beim Ereignis, ohne eines für sich, Gelöschtes weg', () => {
  const list = arrange(rows); assert.deepEqual(list.map(x => x.id), ['g', 'f', 'c', 'a', 'i']); assert.deepEqual(list[2].steps.map(x => x.name), ['Ruhe', 'Triptan']);
  assert.deepEqual(names(list, 'case'), ['Schwindel', 'migräne']); assert.deepEqual(names(list, 'step', 'Migräne'), ['Triptan', 'Magnesium', 'Ruhe', 'Tee']);
});
test('Tage nach dem Kalender: über Mitternacht zwei, bis Mitternacht einer, auch bei der Zeitumstellung', () => {
  assert.deepEqual(daysOf(arrange([rows[0]])[0], now), ['2026-03-09', '2026-03-10']); assert.deepEqual(daysOf({ at: at(2026, 2, 9, 22), to: at(2026, 2, 10) }, now), ['2026-03-09']); assert.deepEqual(daysOf({ at: 100, to: 100 }, now).length, 1);
  assert.deepEqual(daysOf({ at: at(2026, 2, 28, 23), to: at(2026, 2, 30, 1) }, now), ['2026-03-28', '2026-03-29', '2026-03-30']); assert.equal(daysOf({ at: at(2026, 2, 1), to: 0 }, now).length, 31);
});
test('Auswertung', () => {
  const r = review(arrange(rows), { from: at(2026, 2, 2), now }); assert.equal(r.days, 30);
  assert.deepEqual(r.cases[0], { name: 'migräne', days: 3, n: 2, open: 0, hours: 6, level: 5.5 }); assert.deepEqual(r.cases[1], { name: 'Schwindel', days: 1, n: 1, open: 1, hours: null, level: null });
  assert.deepEqual(r.steps[0], { name: 'Triptan', days: 2, n: 2, asked: 2, helped: 1 }); assert.ok(!r.steps.some(x => x.name === 'Tee'), 'vor dem Zeitraum');
  assert.deepEqual(r.marks.get('2026-03-10'), { level: 7, case: true, step: false }); assert.deepEqual(r.marks.get('2026-03-21'), { level: 0, case: false, step: true });
  const only = review(arrange(rows), { from: at(2026, 2, 10), now, only: 'Migräne' }); assert.deepEqual(only.cases.map(x => [x.days, x.n]), [[2, 2]]); assert.deepEqual(only.steps.map(x => x.name).sort(), ['Ruhe', 'Triptan']);
});
test('Tabelle: eine Zeile je Maßnahme, Anführungszeichen und Formeln sind harmlos', () => {
  const text = table(arrange([{ ...rows[0], note: '=1+1 "so"' }, rows[1]]), { head: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], time: x => String(x), help: x => x }), lines = text.trim().split('\r\n');
  assert.equal(lines.length, 3); assert.ok(lines[1].endsWith(`;"'=1+1 ""so"""`)); assert.ok(lines[2].includes('"Migräne";"";') && lines[2].includes('"Triptan";"yes"')); assert.equal(text[0], '\uFEFF');
});
test('Zwei Geräte, Prüfung, Suche, Sicherung; kein Kontakt und kein Server liest mit', async () => {
  const srv = await startServer({ port: 0 }), [a, k] = await pair(srv), b = await user(srv, '', { nsec: a.me.nsec }), t0 = Math.floor(Date.now() / 1000);
  const id = await a.addHealth('case', { name: '  Migräne ' }), step = await a.addHealth('step', { of: id, name: 'Triptan 50 mg', at: undefined }); await until(() => b.health()[0]?.steps.length === 1, 'da');
  await Promise.all([a.saveHealth(id, { level: 7 }), b.saveHealth(id, { note: 'Wetterwechsel' }), b.addHealth('step', { of: id, name: 'Ruhe' })]); // gleichzeitig: nichts geht verloren
  for (const m of [a, b]) await until(() => { const x = m.health()[0]; return x.level === 7 && x.note === 'Wetterwechsel' && x.steps.length === 2; }, 'zusammen');
  await assert.rejects(a.addHealth('case', { name: ' ' }), /name/); await assert.rejects(a.saveHealth(id, { to: t0 - 999 }), /before the start/); await assert.rejects(a.saveHealth(id, { to: t0 + 9999 }), /in the future/); await assert.rejects(a.saveHealth(id, { at: NaN }), /time isn’t right/);
  await a.saveHealth(id, { at: t0 - 3600, to: t0 }); await a.saveHealth(step, { help: 'yes', level: 99 }); assert.equal(a.health()[0].steps.find(x => x.id === step).help, 'yes');
  assert.equal((await a.search('triptan')).health.length, 1); assert.deepEqual(backup.check('health', a.rows.health.get(id)), a.rows.health.get(id));
  assert.equal(k.health().length, 0); assert.ok(![...srv.events.values()].some(e => /Migr|Triptan|health/.test(JSON.stringify(e))));
  await b.removeHealth(id); await until(() => !a.health().length, 'gelöscht'); assert.ok(!JSON.stringify([...a.rows.health.values()]).includes('Wetterwechsel')); await srv.close();
});
