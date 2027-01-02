// Shared expenses: what counts as one, to the cent, as few payments as possible, changing and deleting, the same sums everywhere, newcomers, those who leave, Bluetooth and the table
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { check, pack, unpack } from '../src/core/backup.js';
import { currencyFor, CURRENCIES, parseAmount, plainAmount } from '../src/core/currency.js';
import { balances, cleanExpense, cleanStored, expenseTable, freshest, handedOver, payments, sharesOf, versions } from '../src/core/expense.js';
import { MemoryStore } from './memory-store.mjs';
import { caughtUp, connect, found, inject, known, pair, secretOf, until, user } from './helpers.mjs';

const now = () => Math.floor(Date.now() / 1000), [A, B, C, D] = ['a', 'b', 'c', 'd'].map(x => x.repeat(64)), DAY = '2027-01-02', even = (...who) => Object.fromEntries(who.map(p => [p, null]));
const pizza = (by, who, sum = 3000, more) => ({ title: 'Pizza', sum, cur: 'EUR', by, for: who, day: DAY, ...more }), see = (m, id) => m.expenseOf(m.message(id)), due = (m, g) => m.evenOut(g).map(x => [x.from, x.to, x.sum]).sort();
const three = async () => { const s = await startServer({ port: 0 }), [a, b, c] = await Promise.all(['Anna', 'Ben', 'Caro'].map(n => user(s, n))); await Promise.all([connect(a, b), connect(a, c)]); const g = await a.createGroup([b.me.pubkey, c.me.pubkey], 'WG'); await until(() => b.conversation(g) && c.conversation(g), 'group'); return { s, a, b, c, all: [a, b, c], ids: [a, b, c].map(m => m.me.pubkey), g }; };

test('Only well-formed expenses, whatever arrives', () => {
  const ok = pizza(A, even(A, B)); assert.deepEqual(cleanExpense({ ...ok, title: ' Piz\n\u202Eza ', more: 1, slim: true, last: [1, A] }), { ...ok, title: 'Piz za' });
  for (const bad of [null, 'x', [], {}, { title: '' }, { title: ['x'] }, { sum: 0 }, { sum: -5 }, { sum: 1.5 }, { sum: '5' }, { sum: 1e13 }, { sum: NaN }, { cur: 'eur' }, { cur: 'EURO' }, { by: 'x' }, { by: [A] }, { for: {} }, { for: [A] }, { for: { [A]: -1, [B]: null } }, { for: { [A]: 1.5, [B]: null } }, { for: { x: null } }, { for: { [A]: 2999 } }, { for: { [A]: 3001, [B]: null } }, { day: '2027-02-30' }, { day: 5 }, { day: '1999-01-01' }, { for: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [String(i).padStart(64, '0'), null])) }]) assert.equal(cleanExpense(bad && typeof bad === 'object' && !Array.isArray(bad) && Object.keys(bad).length ? { ...ok, ...bad } : bad), null, JSON.stringify(bad)?.slice(0, 80));
  assert.equal(cleanExpense({ ...ok, title: 'x'.repeat(5000) }).title.length, 120); assert.deepEqual(cleanExpense({ ...ok, for: { [B]: 1000, [A]: 2000 } }).for, { [A]: 2000, [B]: 1000 });
  const back = { sum: 5, cur: 'EUR', by: A, day: DAY, back: true }; assert.deepEqual(cleanExpense({ ...back, title: 'x', for: even(B) }), { ...back, title: '', for: even(B) }); for (const who of [even(A), even(B, C), { [B]: 5 }]) assert.equal(cleanExpense({ ...back, for: who }), null);
  // In a chat of two by role, in a group by key, never the other way round
  const two = pizza('from', even('from', 'to')); assert.deepEqual([cleanExpense(two, true) !== null, cleanExpense(two, false), cleanExpense(ok, true), cleanExpense(ok, false) !== null], [true, null, null, true]);
  assert.deepEqual(cleanStored({ ...ok, title: 'geheim', slim: true, last: [7, A] }), { ...ok, title: '', slim: true, last: [7, A] }); assert.equal('last' in cleanStored({ ...ok, last: [7, 'x'] }), false); assert.equal(cleanStored({ ...ok, title: '' }), null);
});

test('Every cent ends up somewhere, the same way on every device', () => {
  assert.deepEqual(sharesOf(pizza(B, even(C, A, B), 1000)), [[C, 333], [A, 333], [B, 334]]); assert.deepEqual(sharesOf(pizza(B, even(C, A, B), 1001)), [[C, 333], [A, 334], [B, 334]]); assert.deepEqual(sharesOf(pizza(D, even(C, A, B), 1001)), [[C, 333], [A, 334], [B, 334]]);
  assert.deepEqual(sharesOf(pizza(A, { [A]: null, [B]: 500, [C]: null }, 1001)), [[A, 251], [B, 500], [C, 250]]); assert.deepEqual(sharesOf(pizza(A, even(A, B, C), 2)), [[A, 1], [B, 1], [C, 0]]);
  for (let i = 1; i < 400; i++) for (const n of [1, 2, 3, 7]) assert.equal(sharesOf(pizza(A, even(...[A, B, C, D, '1', '2', '3'].slice(0, n)), i)).reduce((s, [, x]) => s + x, 0), i);
});

test('As few payments as possible, and afterwards everyone is even', () => {
  const run = b => { const out = payments(new Map(Object.entries(b))), left = { ...b }; for (const { from, to, sum } of out) { assert.ok(sum > 0); left[from] += sum; left[to] -= sum; } assert.ok(Object.values(left).every(x => !x), JSON.stringify([b, out])); return out; };
  assert.deepEqual(run({ A: 30, B: -10, C: -20 }), [{ from: 'C', to: 'A', sum: 20 }, { from: 'B', to: 'A', sum: 10 }]); assert.deepEqual(run({ A: 0 }), []);
  // The largest first would need five here
  assert.equal(run({ A: 7, B: 5, C: 3, D: -6, E: -6, F: -3 }).length, 4); assert.equal(run({ A: 10, B: 7, C: -6, D: -5, E: -4, F: -2 }).length, 4);
  /** Most groups that come out even, tried out one by one */
  const groups = list => { if (!list.length) return 0; const [x, ...rest] = list; let most = 1; for (let mask = 0; mask < 1 << rest.length; mask++) { const part = rest.filter((_, i) => mask >> i & 1); if (x + part.reduce((a, b) => a + b, 0) === 0) most = Math.max(most, 1 + groups(rest.filter((_, i) => !(mask >> i & 1)))); } return most; };
  let seed = 7; const dice = n => { seed = seed * 48271 % 2147483647; return seed % n; };
  for (let k = 0; k < 150; k++) { const n = 2 + dice(7), list = Array.from({ length: n - 1 }, () => dice(13) - 6); list.push(-list.reduce((a, b) => a + b, 0)); const open = list.filter(Boolean); assert.equal(run(Object.fromEntries(list.map((x, i) => [`p${i}`, x]))).length, open.length - groups(open), JSON.stringify(list)); }
  const many = Object.fromEntries(Array.from({ length: 99 }, (_, i) => [`p${i}`, (i + 1) ** 2])); many.p99 = -Object.values(many).reduce((a, b) => a + b); const t = performance.now(); assert.equal(run(many).length, 99); assert.ok(performance.now() - t < 1000);
  const all = [pizza(A, even(A, B, C)), pizza(B, even(A, B), 1000), { ...pizza(C, even(A)), off: true }, { ...pizza(A, even(B), 500), cur: 'CHF' }].map(x => ({ ...x, shares: sharesOf(x) }));
  assert.deepEqual(balances(all), balances(all.toReversed())); assert.deepEqual([...balances(all)].map(([cur, b]) => [cur, b.get(A), b.get(B), b.get(C)]), [['CHF', 500, -500, undefined], ['EUR', 1500, -500, -1000]]);
});

test('The newest state counts, whatever order it arrives in', () => {
  const first = pizza(A, even(A, B)), one = pizza(A, even(A, B), 4000), two = pizza(A, even(B), 5000), c = [{ id: B, ts: 9, x: two }, { id: A, ts: 9, x: one }, { id: C, ts: 7, x: null }, { id: D, ts: 8, x: first }];
  assert.deepEqual(versions(first, 1, c).map(v => v.x.sum), [3000, 3000, 4000, 5000]); assert.deepEqual(versions(first, 1, c.toReversed()), versions(first, 1, c));
  // Handed over, an older change that arrives late does not undo anything
  const handed = handedOver(first, 1, [c[0]], true); assert.deepEqual(handed, { ...two, title: '', slim: true, last: [9, B] }); assert.deepEqual(versions(handed, 1, c).map(v => v.x.sum), [5000]); assert.equal(versions(handed, 1, [{ id: A, ts: 10, x: one }]).at(-1).x.sum, 4000);
  assert.deepEqual(freshest(first, handed), { ...two, title: 'Pizza', last: [9, B] }); assert.equal(freshest(handed, first), handed); assert.equal(freshest(handed, { ...handed }), handed); assert.equal(handedOver(first, 1, [], false).last, undefined);
});

test('Amounts as people type them, and the table', () => {
  for (const [text, cur, dec, want] of [['12', 'EUR', ',', 1200], ['12,5', 'EUR', ',', 1250], ['12.50', 'EUR', ',', 1250], ['1.234,56', 'EUR', ',', 123456], ['1,234.56', 'USD', '.', 123456], ['1.234', 'EUR', ',', 123400], ['1 234,5', 'EUR', ',', 123450], ["1'234.50", 'CHF', '.', 123450], [',5', 'EUR', ',', 50], ['12,', 'EUR', ',', 1200], ['0,01', 'EUR', ',', 1], ['0', 'EUR', ',', 0], ['1.500', 'JPY', '.', 1500], ['1.500', 'KWD', '.', 1500], ['1.500', 'KWD', ',', 1500000], ['1.5', 'JPY', '.', null], ['1,234.567', 'USD', '.', null], ['0.125', 'EUR', '.', null], ['12.34.56', 'EUR', '.', null], ['-5', 'EUR', '.', null], ['5 €', 'EUR', ',', null], ['1e5', 'EUR', '.', null], ['', 'EUR', '.', null], ['9'.repeat(18), 'EUR', '.', null]]) assert.equal(parseAmount(text, cur, dec), want, `${text} ${cur}`);
  for (const n of [0, 1, 99, 100, 123456]) for (const cur of ['EUR', 'JPY', 'KWD']) assert.equal(parseAmount(plainAmount(n, cur, ','), cur, ','), n);
  assert.deepEqual(['DE', 'AT', 'CH', 'GB', 'BG', 'US', 'JP', ''].map(x => currencyFor(x)), ['EUR', 'EUR', 'CHF', 'GBP', 'EUR', 'USD', 'JPY', 'EUR']); assert.deepEqual([currencyFor('', 'Europe/London'), currencyFor('', 'Europe/Berlin')], ['GBP', 'EUR']); assert.ok(CURRENCIES.length > 140 && CURRENCIES.every(c => /^[A-Z]{3}$/.test(c)));
  const all = [{ ...pizza(A, even(A, B), 1001, { title: '=1+1; "x"' }), id: A, ts: 2 }, { sum: 500, cur: 'EUR', by: B, for: even(A), back: true, title: '', day: '2027-01-01', id: B, ts: 1 }].map(x => ({ ...x, shares: sharesOf(x) })), name = p => p[0].toUpperCase(), head = ['Tag', 'Wofür', 'Wer', 'Betrag', 'Währung'];
  assert.equal(expenseTable(all, { head, back: 'Ausgleich', name, dec: ',' }), '\uFEFF"Tag";"Wofür";"Wer";"Betrag";"Währung";"A";"B"\r\n"2027-01-01";"Ausgleich";"B";"5,00";"EUR";"5,00";""\r\n"2027-01-02";"\'=1+1; ""x""";"A";"10,01";"EUR";"5,01";"5,00"\r\n'); assert.match(expenseTable(all, { head, back: 'x', name, dec: '.' }), /"10\.01","EUR"/);
});

test('In a group: entering, changing, giving back, deleting, and nobody changes what others entered', async () => {
  const { s, a, b, c, all, ids: [A, B, C], g } = await three(), same = (want, what) => until(() => all.every(m => JSON.stringify(due(m, g)) === JSON.stringify(want.toSorted())), what);
  await assert.rejects(a.addExpense(g, pizza(A, {})), /missing/); await assert.rejects(a.addExpense(a.me.pubkey, pizza(A, even(A))), /not found/);
  const { id } = await a.addExpense(g, pizza(A, even(A, B, C))); await same([[B, A, 1000], [C, A, 1000]], 'first'); const got = b.message(id); assert.deepEqual([got.type, got.text, got.unread, b.conversation(g).unread], ['expense', 'Pizza', true, 1]);
  await b.addExpense(g, pizza(B, { [A]: null, [C]: 500 }, 1500, { title: 'Bier' })); await same([[C, A, 1000], [C, B, 500]], 'two payments are enough');
  await a.changeExpense(id, pizza(A, even(A, B, C), 3600)); await until(() => see(c, id).sum === 3600, 'changed'); assert.deepEqual(see(c, id).steps.map(x => x.sum), [3000, 3600]); await a.changeExpense(id, pizza(A, even(A, B, C), 3600)); assert.equal(see(a, id).steps.length, 2, 'nothing new, nothing sent');
  await assert.rejects(b.changeExpense(id, pizza(A, even(C))), /not available/); await assert.rejects(b.remove(id, { everyone: false }), /count for everyone/); await assert.rejects(b.remove(id, { everyone: true }), /your own/);
  await inject(s, b, secretOf(a, g), { kind: 1049, content: JSON.stringify(pizza(B, even(A), 99)), tags: [['g', g], ['e', id]], created_at: now() + 5 }, { kind: 1054, content: JSON.stringify(pizza('from', even('to'), 99)), tags: [['g', g]], created_at: now() }, { kind: 1054, content: '{"sum":1}', tags: [['g', g]], created_at: now() });
  const back = await c.addExpense(g, { back: true, sum: 1200, cur: 'EUR', by: C, for: even(A), day: DAY }); await until(() => all.every(m => m.expenses(g).length === 3), 'given back'); assert.deepEqual([see(a, id).sum, see(a, id).by], [3600, A]);
  assert.deepEqual(due(a, g), due(b, g)); assert.deepEqual(due(a, g), due(c, g)); await a.remove(id, { everyone: true }); await until(() => all.every(m => see(m, id)?.off), 'deleted'); assert.deepEqual([see(b, id).sum, see(b, id).title, b.message(id).deleted], [3600, 'Pizza', false]); await same([[A, B, 1500], [A, C, 700]], 'no longer counts');
  for (const m of all) for (const t of ['messages', 'ops']) for (const row of await m.mem.getAll(t)) if (row.kind === 'expense' || row.targets?.[0] === id) { const kept = check(t, row); assert.deepEqual([kept?.expense, kept?.content], [row.expense, row.content]); }
  const copy = new MemoryStore(); await unpack(copy, await pack(b.mem, 'drei grüne Äpfel'), 'drei grüne Äpfel'); assert.equal((await copy.getAll('messages')).filter(x => x.expense).length, 3);
  await a.remove(id, { everyone: true }); await until(() => b.message(id).deleted, 'then also its text'); assert.equal(JSON.stringify([b.message(id), ...[...b.ops.values()].filter(o => o.targets[0] === id)]).includes('Pizza'), false);
  await a.pin(back.id, 'pin'); await until(async () => (await b.pinned(g)).length === 1, 'pinned'); await s.close();
});

test('Entered without a network on several devices, it comes together the same way, also after a restart', async () => {
  const { s, a, b, c, ids: [A, B, C], g } = await three(), x = await a.addExpense(g, pizza(A, even(A, B, C))); const a2 = await user(s, 'Anna', { nsec: a.me.nsec }); await caughtUp(a2, a); await until(() => a2.message(x.id) && b.message(x.id) && c.message(x.id), 'there');
  const key = secretOf(a, g), at = now(), edit = (sum, ts) => ({ kind: 1049, content: JSON.stringify(pizza(A, even(A, B, C), sum)), tags: [['g', g], ['e', x.id]], created_at: ts }); // as two devices would have written them on their own
  await inject(s, a, key, edit(9000, at + 30), edit(6000, at + 10), { ...edit(0, at + 20), content: JSON.stringify({ sum: 0 }) });
  await Promise.all([b.addExpense(g, pizza(B, even(A, B), 1000)), c.addExpense(g, pizza(C, even(B, C), 701)), a.addExpense(g, { back: true, sum: 300, cur: 'CHF', by: A, for: even(B), day: DAY })]);
  const all = [a, a2, b, c]; await until(() => all.every(m => m.expenses(g).length === 4 && see(m, x.id).steps.length === 3), 'everywhere'); for (const m of all) assert.deepEqual(due(m, g), due(a, g)); assert.equal(see(c, x.id).sum, 9000); assert.deepEqual(a.evenOut(g).map(y => y.cur).toSorted(), ['CHF', 'EUR', 'EUR']);
  await a2.changeExpense(x.id, pizza(A, even(A, B, C), 300)); await until(() => all.every(m => see(m, x.id).sum === 300), 'from the other device, newer than all before');
  b.stop(); const again = await user(s, '', { store: b.mem, devices: false }); assert.deepEqual(due(again, g), due(a, g)); await s.close();
});

test('Old ones still count when the chat has long moved on', async () => {
  const s = await startServer({ port: 0 }); let [a, b, toB, toA] = await pair(s); await b.addExpense(toA, pizza(toA, even(toA, toB))); await until(() => a.expenses(toB).length, 'there');
  const key = secretOf(a, toB), t = now(); for (let i = 0; i < 320; i += 80) await inject(s, a, key, ...Array.from({ length: 80 }, (_, k) => ({ kind: 14, content: `x${i + k}`, tags: [['p', toB]], created_at: t + 1 }))); await until(async () => (await b.messages(toA)).length > 320, 'many', 15_000); await b.markRead(toA);
  b.stop(); b = await user(s, '', { store: b.mem, devices: false }); assert.deepEqual(due(b, toA), [[toB, toA, 1500]]); await s.close();
});

test('Newcomers get the same sums without what it was for, those who leave stay in them', async () => {
  const { s, a, b, c, ids: [A, B, C], g } = await three(), d = await user(s, 'Dora'); await connect(a, d); const D = d.me.pubkey;
  const gift = await b.addExpense(g, pizza(B, even(A, B, C), 3000, { title: 'Geschenk für Dora' })), beer = await c.addExpense(g, pizza(C, even(A, C), 1000, { title: 'Bier' })), gone = await c.addExpense(g, pizza(C, even(A, C), 400)); await until(() => a.message(gone.id) && b.message(gone.id), 'all three'); await c.remove(gone.id, { everyone: true });
  await until(() => a.expenses(g).length === 3 && see(a, gone.id).off, 'there'); await c.deleteConversation(g); await until(() => !a.conversation(g).peers.includes(C) && !b.conversation(g).peers.includes(C), 'Caro has left', 15_000); assert.deepEqual(due(a, g), due(b, g)); assert.equal(a.displayName(C), 'Caro');
  assert.deepEqual(await a.addMembers(g, [D], 0), { history: true }); await until(() => d.expenses(g).length === 3, 'sums for Dora', 12_000); assert.deepEqual(due(d, g), due(a, g)); assert.equal(d.displayName(C), 'Caro');
  assert.equal((await d.messages(g)).some(m => m.expense), false, 'not in the history'); assert.equal(JSON.stringify([...d.msgs.values()]).includes('Geschenk'), false); assert.deepEqual([see(d, gift.id).slim, see(d, gift.id).sum, see(d, gift.id).title], [true, 3000, '']);
  const tea = await d.addExpense(g, pizza(D, even(A, B, D), 900, { title: 'Tee' })); await until(() => see(b, tea.id), 'from Dora'); await b.changeExpense(gift.id, pizza(B, even(A, B, C), 3300, { title: 'Geschenk für Dora' }));
  await until(() => see(d, gift.id).sum === 3300 && see(a, gift.id).sum === 3300, 'changed later'); assert.deepEqual(due(d, g), due(b, g)); assert.deepEqual(due(d, g), due(a, g)); assert.equal(d.message(gift.id).text, '');
  for (const row of await d.mem.getAll('messages')) if (row.kind === 'expense') assert.deepEqual(check('messages', row)?.expense, row.expense);
  // Someone else joins with the history: now with what it was for, as far as the one who adds them knows it
  const e = await user(s, 'Emil'); await connect(a, e); await a.addMembers(g, [e.me.pubkey], 7); await until(() => e.expenses(g).length === 4, 'sums for Emil', 12_000); assert.equal(see(e, beer.id).title, 'Bier'); assert.equal((await e.messages(g)).filter(m => m.expense).length, 4); assert.deepEqual(due(e, g), due(a, g)); await s.close();
});

test('In a chat of two over Bluetooth, and it stays when contacts are exchanged', async () => {
  const { a, b, ben, anna, end } = await found(), key = a.me.pubkey, { id } = await a.addExpense(ben, pizza(key, even(key, ben), 1001)); await until(() => see(b, id), 'there');
  assert.deepEqual([see(b, id).by, see(b, id).shares], [anna, [[anna, 501], [b.me.pubkey, 500]]]); assert.deepEqual(due(b, anna), [[b.me.pubkey, anna, 500]]); assert.equal(JSON.stringify([...b.msgs.values()].map(m => m.expense)).includes(key), false, 'no account key goes out');
  await b.addExpense(anna, { back: true, sum: 100, cur: 'EUR', by: b.me.pubkey, for: even(anna), day: DAY }); await until(() => due(a, ben)[0]?.[2] === 400, 'given back'); await a.changeExpense(id, pizza(key, even(ben), 1001)); await until(() => see(b, id).steps.length === 2, 'changed');
  await a.offerSwap(ben); await b.offerSwap(anna); await until(() => known(a, b) === b.me.pubkey && known(b, a) === key, 'exchanged', 15_000); const want = [[b.me.pubkey, key, 901]]; await until(() => JSON.stringify(due(a, b.me.pubkey)) === JSON.stringify(want) && JSON.stringify(due(b, key)) === JSON.stringify(want), 'still the same'); await end();
});

test('Deleting the chat for myself takes them along', async () => {
  const s = await startServer({ port: 0 }), [a, b, toB, toA] = await pair(s); await a.addExpense(toB, pizza(toA, even(toA, toB))); await b.addExpense(toA, pizza(toB, even(toA, toB), 400)); await until(() => a.expenses(toB).length === 2, 'there');
  await a.deleteConversation(toB); assert.equal(a.expenses(toB).length, 0); assert.equal(b.expenses(toA).length, 2); await s.close();
});
