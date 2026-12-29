// Search periods: boundaries by the calendar, also when the clocks change, and what the search makes of them.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { dayOf } from '../src/core/jots.js';
import { bounds, SPANS } from '../src/core/span.js';
import { user } from './helpers.mjs';

process.env.TZ = 'Europe/Berlin';
const days = (span, now, firstDay) => { const { from, to } = bounds(span, { now, firstDay }); return [from, to - 1].map(x => Number.isFinite(x) ? dayOf(x) : x > 0 ? 'offen' : 'immer').join(' '); };

describe('Periods', () => {
  test('Boundaries: turn of the year, start of the week, leap year', () => {
    const now = new Date(2026, 0, 1, 15); // Thursday
    assert.deepEqual(SPANS.map(x => days(x, now)), ['2026-01-01 2026-01-01', '2025-12-31 2025-12-31', '2025-12-29 2026-01-04', '2025-12-22 2025-12-28', '2026-01-01 2026-01-31', '2025-12-01 2025-12-31', '2026-01-01 2026-12-31']);
    assert.equal(days('week', now, 7), '2025-12-28 2026-01-03'); const sunday = new Date(2026, 2, 8, 23, 59); assert.equal(days('week', sunday), '2026-03-02 2026-03-08'); assert.equal(days('week', sunday, 7), '2026-03-08 2026-03-14');
    assert.equal(days('lastmonth', new Date(2028, 2, 31)), '2028-02-01 2028-02-29');
  });
  test('Clock change: the day has 23 or 25 hours', () => {
    const hours = now => { const { from, to } = bounds('today', { now }); return (to - from) / 3600; };
    assert.deepEqual([hours(new Date(2026, 2, 29, 12)), hours(new Date(2026, 9, 25, 12)), hours(new Date(2026, 5, 1))], [23, 25, 24]);
  });
  test('Custom period: both days count, one may be missing, swapping them does no harm', () => {
    assert.equal(days({ from: '2026-03-09', to: '2026-03-12' }), '2026-03-09 2026-03-12'); assert.equal(days({ from: '2026-03-12', to: '2026-03-09' }), '2026-03-09 2026-03-12');
    assert.equal(days({ from: '2026-03-09', to: '' }), '2026-03-09 offen'); assert.equal(days({ from: '', to: '2026-03-09' }), 'immer 2026-03-09'); assert.equal(days({ from: 'Unsinn' }), 'immer offen'); assert.equal(days(null), 'immer offen');
  });
  test('Search: messages, to-dos and diary from that time, even without a word; nothing without either', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), me = a.me.pubkey, { from, to } = bounds('today'), past = bounds('yesterday');
    await a.send(me, { text: 'Garten heute' }); await a.send(me, { text: 'Einkaufen' }); await a.addTodo({ text: 'Garten gießen' }); await a.saveDiary({ day: dayOf(past.from + 3600), text: 'Garten gestern' }); await a.saveDiary({ day: dayOf(), text: 'Regen' });
    const found = async (q, x) => { const r = await a.search(q, x); return [r.messages.map(m => m.text).sort(), r.todos.map(x => x.text), r.diary.map(x => x.text), r.conversations.length]; };
    assert.deepEqual(await found('', { from, to }), [['Einkaufen', 'Garten heute'], ['Garten gießen'], ['Regen'], 0]); assert.deepEqual(await found('garten', { from, to }), [['Garten heute'], ['Garten gießen'], [], 0]);
    assert.deepEqual(await found('garten', past), [[], [], ['Garten gestern'], 0]); assert.deepEqual(await found(''), [[], [], [], 0]); assert.deepEqual(await found('', { ...past, conv: 'f'.repeat(64) }), [[], [], [], 0]);
    assert.equal((await a.media({ type: 'image', from, to })).length, 0); a.stop(); await s.close();
  });
});
