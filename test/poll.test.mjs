// Polls, planning poker and decision poker: what counts, that nobody can peek or cheat, and that all devices see the same
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanAnswer, cleanPoll, estimate, missing, ranking, standing, tally } from '../src/core/poll.js';

const A = 'a'.repeat(64), B = 'b'.repeat(64), C = 'c'.repeat(64);
const form = (fields, more) => cleanPoll({ kind: 'form', title: 'Frage', fields, ...more });
test('Only well-formed polls and answers', () => {
  for (const bad of [null, {}, { kind: 'form', title: 'x' }, { kind: 'form', title: '', fields: [{ t: 'text' }] }, { kind: 'form', title: 'x', fields: [{ t: 'one', options: ['a'] }] }, { kind: 'form', title: 'x', fields: [{ t: 'when', options: ['morgen'] }] }, { kind: 'plan', title: 'x', options: ['1'] }, { kind: 'x', title: 'x', options: ['1', '2'] }]) assert.equal(cleanPoll(bad), null);
  const p = form([{ t: 'one', q: ' Wo? ', options: ['Berg', 'See', 'See', ''], must: true }, { t: 'many', options: ['a', 'b'], own: true }, { t: 'scale', to: 99 }, { t: 'number', unit: '€' }, { t: 'text' }, { t: 'when', options: ['2027-02-01T10:00', '2027-01-01', 'x'] }], { until: 5, hidden: 1 });
  assert.deepEqual(p.fields[0], { t: 'one', q: 'Wo?', must: true, options: ['Berg', 'See'] }); assert.equal(p.fields[2].to, 5); assert.deepEqual(p.fields[5].options, ['2027-01-01', '2027-02-01T10:00']); assert.equal(p.hidden, undefined);
  assert.deepEqual(cleanAnswer(p, [1, ['b', 'Eigenes', 0, 0], 6, 'x', '  ', [2, null]]), [[1], [1, 'Eigenes', 0], null, null, null, [2, null]]); assert.equal(cleanAnswer(p, [1]), null); assert.equal(cleanAnswer(p, Array(6).fill(null)), null);
  assert.equal(missing(p, [null, [0], 1, 1, 'x', null]), 0); assert.equal(missing(p, [[0], null, null, null, null, null]), -1);
});
test('Open: the newest answer counts, and nothing after the end', () => {
  const poll = form([{ t: 'one', options: ['x', 'y'] }], { until: 100 }), vote = (from, ts, a, id = `${from[0]}${ts}`) => ({ id, from, ts, content: JSON.stringify({ r: 1, a }) });
  const votes = [vote(A, 5, [0]), vote(A, 9, [1]), vote(B, 6, [0]), vote(B, 7, null), vote(C, 101, [0]), { id: 'z', from: C, ts: 1, content: 'kaputt' }], at = now => standing({ id: 'p', from: A, poll }, { votes, opens: [], rules: [] }, now);
  assert.deepEqual([...at(50).rounds[0].answers], [[A, [[1]]]]); assert.equal(at(50).over, false); assert.equal(at(100).over, true);
  const end = standing({ id: 'p', from: A, poll }, { votes, opens: [], rules: [{ id: 'r', from: B, ts: 1, content: '{"r":1,"do":"end"}' }, { id: 's', from: A, ts: 7, content: '{"r":1,"do":"end"}' }] }, 50); assert.equal(end.over, true); assert.deepEqual([...end.rounds[0].answers], [[A, [[0]]]], 'only whoever asked can end it');
});
test('Results', () => {
  const p = form([{ t: 'many', options: ['a', 'b'], own: true }, { t: 'number' }, { t: 'when', options: ['2027-01-01', '2027-01-02'] }, { t: 'scale', to: 3 }, { t: 'text' }]), all = new Map([[A, [[0, 'Neu'], 2, [2, 1], 3, 'gut']], [B, [[0, 1, 'neu'], 4, [0, 2], 1, null]]]);
  assert.deepEqual(tally(p, 0, all).rows.map(r => [r.label, r.who.length]), [['a', 2], ['b', 1], ['Neu', 2]]); assert.deepEqual(tally(p, 1, all).stats, { n: 2, min: 2, max: 4, mean: 3, median: 3 });
  assert.deepEqual(tally(p, 2, all).rows.map(r => r.best), [false, true]); assert.equal(tally(p, 3, all).stats.mean, 2); assert.equal(tally(p, 4, all).n, 1);
  const plan = cleanPoll({ kind: 'plan', title: 'x', options: ['1', '2', '5', '0,5'] }), e = estimate(plan, new Map([[A, 0], [B, 2], [C, -1]])); assert.deepEqual([e.unsure, e.low, e.high, e.stats.mean, plan.options[e.near], e.agreed], [1, 0, 2, 3, '2', false]);
  const shirts = cleanPoll({ kind: 'plan', title: 'x', options: ['S', 'M', 'L'] }); assert.equal(estimate(shirts, new Map([[A, 0], [B, 2], [C, 2]])).near, 2); assert.equal(estimate(shirts, new Map([[A, 1], [B, 1]])).agreed, true); assert.equal(estimate(shirts, new Map()).near, null);
  const d = cleanPoll({ kind: 'decide', title: 'x', options: ['rot', 'blau', 'grün'] }); assert.deepEqual(ranking(d, new Map([[A, [3, 2, 1]], [B, [0, 2, 2]]])).map(x => x.label), ['blau', 'grün', 'rot']);
});

// --- With real devices ---
import { startServer } from '../dev/server.mjs';
import { check } from '../src/core/backup.js';
import { MemoryStore } from './memory-store.mjs';
import { connect, pause, until, user } from './helpers.mjs';

async function three() {
  const s = await startServer({ port: 0 }), all = await Promise.all(['Anna', 'Ben', 'Cleo'].map(n => user(s, n))), [a, b, c] = all;
  await connect(a, b); await connect(a, c); await connect(b, c);
  const id = await a.createGroup([b.me.pubkey, c.me.pubkey], 'Runde'); await until(() => b.conversation(id)?.accepted && c.conversation(id)?.accepted, 'group');
  return { s, a, b, c, all, id };
}
const see = (m, id) => m.polls.view(m.message(id));
const kept = async m => { for (const t of ['messages', 'ops']) for (const row of await m.mem.getAll(t)) if (['poll', 'task'].includes(row.kind) || row.kind >= 1045) { const odd = check(t, row); assert.ok(odd, `${t} ${row.kind}`); for (const k of ['poll', 'task', 'content']) assert.deepEqual(odd[k], row[k]); } };

test('Planning poker: nobody can peek, everyone has played → open, a second round, the result goes to the task', async () => {
  const { s, a, b, c, all, id } = await three();
  const task = await a.addSharedTask(id, { title: 'Startseite bauen' }); await until(() => b.message(task.id) && c.message(task.id), 'task');
  const p = await a.polls.start(id, { kind: 'plan', title: 'Startseite bauen', options: ['1', '2', '3', '5'], unit: 'PT', task: task.id });
  await until(() => all.every(m => m.message(p.id)), 'poll'); assert.equal(b.message(p.id).type, 'poll');
  await a.polls.vote(p.id, 0); await b.polls.vote(p.id, 3); await b.polls.vote(p.id, 2); await until(() => see(c, p.id).now.voted.length === 2 && [...c.ops.values()].filter(o => o.kind === 1045).length === 3, 'votes');
  assert.deepEqual([see(c, p.id).now.shown, see(c, p.id).now.answers.size, see(b, p.id).own], [false, 0, 2]);
  for (const o of c.ops.values()) if (o.kind === 1045) { const x = JSON.parse(o.content); assert.deepEqual(Object.keys(x), ['r', 'h', 'm']); assert.equal(c.openForMe(x.m), null); }
  await assert.rejects(b.polls.reveal(p.id), /whoever asked/);
  await c.polls.vote(p.id, -1);
  for (const m of all) await until(() => see(m, p.id).now.answers.size === 3, 'opened');
  assert.deepEqual([a, b, c].map(m => see(c, p.id).now.answers.get(m.me.pubkey)), [0, 2, -1]); assert.equal(estimate(p.poll, see(a, p.id).now.answers).stats.mean, 2);
  await assert.rejects(b.polls.vote(p.id, 1), /over/);
  await a.polls.again(p.id); await until(() => all.every(m => see(m, p.id).round === 2), 'round two'); assert.equal(see(b, p.id).rounds[0].answers.size, 3); assert.equal(see(b, p.id).own, null);
  for (const m of all) await m.polls.vote(p.id, 1); await until(() => all.every(m => see(m, p.id).now.answers.size === 3), 'opened again');
  await a.polls.end(p.id, 1); await until(() => all.every(m => see(m, p.id).over && m.taskOf(m.message(task.id)).size === '2 PT'), 'size'); assert.equal(see(b, p.id).pick, 1);
  for (const m of all) await kept(m); await s.close();
});

test('Hidden: whoever opens something else is not counted, and an answer waits for its device', async () => {
  const { s, a, b, c, id } = await three();
  const p = await a.polls.start(id, { kind: 'decide', title: 'Farbe', options: ['rot', 'blau'] }); await until(() => b.message(p.id) && c.message(p.id), 'poll');
  await b.polls.vote(p.id, [3, 0]); await c.polls.vote(p.id, [1, 2]); await until(() => see(a, p.id).now.voted.length === 2, 'votes');
  b.sealed = b.openForMe; b.openForMe = () => null; // this device does not have the answer
  await a.polls.reveal(p.id); await until(() => see(a, p.id).now.answers.size === 1, 'one opened'); assert.deepEqual(see(a, p.id).now.closed, [b.me.pubkey]);
  await b.polls.host.open(b.message(p.id), JSON.stringify({ r: 1, a: [0, 3], s: 'ff' })); await until(() => [...a.ops.values()].some(o => o.kind === 1046 && o.from === b.me.pubkey), 'wrong one'); assert.equal(see(a, p.id).now.answers.size, 1);
  b.openForMe = b.sealed; for (const o of [...b.ops.values()]) if (o.kind === 1046 && o.from === b.me.pubkey) { b.ops.delete(o.id); b.opTargets.get(p.id).delete(o); }
  await b.polls.begin(); await until(() => see(a, p.id).now.answers.size === 2, 'the right one'); assert.deepEqual(ranking(p.poll, see(a, p.id).now.answers).map(x => x.label), ['rot', 'blau']);
  await a.polls.end(p.id, 0); await until(() => c.message(p.id).pin === 'decision', 'decision'); assert.equal((await c.pinned(id))[0].msg.id, p.id); await s.close();
});

test('Open poll, end time, second device, deleting', async () => {
  const s = await startServer({ port: 0 }), [a, b] = await Promise.all(['Anna', 'Ben'].map(n => user(s, n))); await connect(a, b); const conv = b.me.pubkey;
  const p = await a.polls.start(conv, { kind: 'form', title: 'Ausflug', fields: [{ t: 'one', options: ['Berg', 'See'], own: true, must: true }, { t: 'text' }] }); await until(() => b.message(p.id), 'poll');
  await assert.rejects(b.polls.vote(p.id, [null, 'egal']), /missing/); await b.polls.vote(p.id, [['Wald'], null]); await until(() => see(a, p.id).now.answers.size, 'answer'); assert.deepEqual(see(a, p.id).now.answers.get(conv), [['Wald'], null]);
  const b2 = await user(s, 'Ben', { nsec: b.me.nsec, store: new MemoryStore() }); await until(() => b2.message(p.id) && see(b2, p.id).own, 'second device');
  await b2.polls.vote(p.id, null); await until(() => !see(a, p.id).now.answers.size && !see(b, p.id).own, 'taken back');
  const soon = await a.polls.start(conv, { kind: 'form', title: 'Schnell', hidden: true, until: Math.floor(Date.now() / 1000) + 3, fields: [{ t: 'scale' }] }); await until(() => b.message(soon.id), 'second poll');
  await b.polls.vote(soon.id, [4]); await until(() => see(a, soon.id).now.voted.length, 'hidden vote'); assert.equal(see(a, soon.id).now.answers.size, 0);
  await until(() => see(a, soon.id).now.answers.size === 1, 'opens by itself'); assert.equal(see(a, soon.id).over, true);
  await a.remove(p.id, { everyone: true }); await until(() => b.message(p.id)?.deleted, 'deleted'); assert.equal(see(b, p.id), null); assert.ok([...b.ops.values()].filter(o => o.kind === 1045 && o.targets[0] === p.id).every(o => !o.content));
  await s.close();
});

test('Shared tasks: everyone can change them, different fields do not get in each other’s way, whoever leaves gives theirs back', async () => {
  const { s, a, b, c, all, id } = await three(); let told = 0; c.addEventListener('change', e => { if (e.detail.type === 'assigned') told++; });
  await assert.rejects(async () => a.addSharedTask(id, { title: ' ' }), /needs doing/);
  const x = await a.addSharedTask(id, { title: 'Kuchen backen', due: '2027-03-01' }), y = await b.addSharedTask(id, { title: 'Tisch decken', who: b.me.pubkey, due: '2027-02-01' }); await until(() => all.every(m => m.tasks(id).length === 2), 'tasks');
  assert.deepEqual(c.tasks(id).map(t => t.task.title), ['Tisch decken', 'Kuchen backen']);
  await Promise.all([a.changeTask(x.id, { who: c.me.pubkey }), b.changeTask(x.id, { title: 'Torte backen', note: 'ohne Nüsse' })]);
  await until(() => all.every(m => { const t = m.taskOf(m.message(x.id)); return t.who === c.me.pubkey && t.title === 'Torte backen'; }), 'both changes'); assert.equal(c.message(x.id).text, 'Torte backen'); await until(() => told === 1, 'told');
  await c.changeTask(x.id, { done: true }); await until(() => a.tasks(id).at(-1).task.done, 'done'); assert.equal(a.tasks(id).at(-1).task.doneBy, c.me.pubkey);
  await b.changeTask(x.id, { done: false }); await until(() => all.every(m => m.tasks(id).every(t => !t.task.done)), 'open again'); assert.equal((await a.search('torte')).messages[0].id, x.id);
  for (const m of all) await kept(m);
  await a.removeMember(id, b.me.pubkey); await until(() => c.taskOf(c.message(y.id)).who === '', 'free again');
  await c.changeTask(x.id, { done: true }); await until(() => a.taskOf(a.message(x.id)).done, 'still works'); await pause(50); await s.close();
});
