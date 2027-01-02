// Questions to get to know each other: rules, lists in every language, and the whole way between two people.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import { pack, unpack } from '../src/core/backup.js';
import { sha256 } from '../vendor/noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '../src/core/bytes.js';
import { encrypt44 } from '../src/core/nostr.js';
import talk, { LIST, MAX_ANSWER, ask, clean, mine, pick, reveal, used } from '../src/games/talk.js';
import { LANGS } from '../src/ui/lang.js';
import { found, got, pair, pause, until, user } from './helpers.mjs';
import { MemoryStore } from './memory-store.mjs';

Object.assign(globalThis, { matchMedia: () => ({ matches: false, addEventListener() {} }), document: { hidden: true, addEventListener() {} }, addEventListener() {} });
const { startNotices } = await import('../src/ui/notices.js');

const lists = id => JSON.parse(readFileSync(new URL(`../src/data/talk-${id}.json`, import.meta.url), 'utf8'));
const SALT = 'a'.repeat(32), id = n => String(n).repeat(64).slice(0, 64), lock = x => Buffer.from(x).toString('base64'), open = x => Buffer.from(x, 'base64').toString();
const run = (...moves) => moves.reduce((s, [player, move, as]) => { const next = talk.play(s, player, move, as); assert.ok(next, move.slice(0, 40)); return next; }, talk.start());
const OPEN = { kind: 'open', items: [17] }, PAIRS = { kind: 'pairs', items: [3, 14, 15] };

test('Every language has all questions, each once, short enough and ready to be read', () => {
  assert.deepEqual(readdirSync(new URL('../src/data/', import.meta.url)).filter(f => f.startsWith('talk-')).sort(), LANGS.map(l => `talk-${l.id}.json`).sort());
  const en = lists('en');
  for (const { id: lang } of LANGS) {
    const { open: all, pairs, ...rest } = lists(lang), words = pairs.flat(); assert.deepEqual(rest, {});
    assert.equal(all.length, en.open.length, lang); assert.equal(pairs.length, en.pairs.length, lang); assert.ok(pairs.every(p => p.length === 2), lang);
    for (const x of [...all, ...words]) { assert.ok(typeof x === 'string' && x && x === clean(x), `${lang}: ${x}`); assert.doesNotMatch(x, /['"|]|\s\s/, `${lang}: ${x}`); }
    for (const x of all) { assert.match(x, lang === 'el' ? /;$/ : lang === 'fr' ? /\u00a0\?$/ : /\S\?$/, `${lang}: ${x}`); assert.ok(x.length <= 80, `${lang}: ${x}`); if (lang === 'es') assert.match(x, /^¿/); }
    for (const x of words) assert.ok(x.length <= 32, `${lang}: ${x}`);
    assert.equal(new Set(all).size, all.length, lang); assert.equal(new Set(words.map(x => x.toLowerCase())).size, words.length, lang);
    if (lang !== 'en') assert.ok(all.filter((x, i) => x === en.open[i]).length === 0, `${lang}: left in English`);
  }
  assert.ok(en.open.length >= 60 && en.pairs.length >= 60);
  // Numbers travel, not texts. So list 1 only ever grows at its end; if an entry has to mean something else, LIST goes up by one.
  assert.equal(LIST, 1); assert.equal(bytesToHex(sha256(utf8ToBytes(JSON.stringify([en.open.slice(0, 60), en.pairs.slice(0, 60)])))).slice(0, 16), 'd29f0c686fdfc4d1');
});

test('A round: asked with a commitment, answered, revealed', () => {
  let s = talk.start(); assert.deepEqual([0, 1].map(p => talk.due(s, p)), [true, false], 'whoever was invited may begin'); assert.equal(talk.pending(s), false);
  s = run([1, ask(OPEN, 'Im Wald.\nFrüh.', SALT, lock), id(1)]); const [q] = s.asked; // but the other one may too
  assert.deepEqual([q.kind, q.items, q.list, q.by, q.stage, q.answers], ['open', [17], LIST, 1, 'open', [null, null]]); assert.deepEqual([0, 1].map(p => talk.due(s, p)), [true, false]); assert.ok(talk.pending(s));
  assert.ok(!JSON.stringify(s).includes('Wald')); assert.deepEqual(mine(q, open), { salt: SALT, answer: 'Im Wald.\nFrüh.' }); assert.equal(mine(q, () => null), null); assert.equal(mine({ ...q, ref: 'o1.18' }, open), null);
  assert.equal(talk.play(s, 1, `antwort ${id(1)} ich`), null, 'not one’s own'); assert.equal(talk.play(s, 1, reveal(q, mine(q, open))), null, 'not before the other one'); assert.equal(talk.play(s, 0, `antwort ${id(2)} x`), null);
  s = talk.play(s, 0, `antwort ${id(1)} Am Meer.`); assert.deepEqual([s.asked[0].stage, s.asked[0].answers, talk.pending(s), talk.due(s, 0), talk.due(s, 1)], ['answered', ['Am Meer.', null], false, false, false]);
  for (const bad of [`zeig ${id(1)} ${SALT} Im Tal.`, `zeig ${id(1)} ${'b'.repeat(32)} Im Wald.\nFrüh.`]) assert.equal(talk.play(s, 1, bad), null, 'changed afterwards');
  assert.equal(talk.play(s, 0, reveal(q, mine(q, open))), null); assert.equal(talk.play(s, 0, `antwort ${id(1)} doch anders`), null);
  s = talk.play(s, 1, reveal(q, mine(q, open))); assert.deepEqual([s.asked[0].stage, s.asked[0].answers, s.over], ['done', ['Am Meer.', 'Im Wald.\nFrüh.'], null]); assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
});

test('Pairs, questions of their own, and skipping', () => {
  const first = run([0, ask(PAIRS, '01-', SALT, lock), id(1)]);
  for (const bad of ['01', '0101', '---', '012', 'xyz', ' 01']) assert.equal(talk.play(first, 1, `antwort ${id(1)} ${bad}`), null, bad);
  assert.deepEqual(talk.play(first, 1, `antwort ${id(1)} -1-`).asked[0].answers, [null, '-1-']);
  const own = run([0, ask({ kind: 'own', text: 'Was liest du gerade?' }, 'Krimi', SALT, lock), id(1)]); assert.deepEqual([own.asked[0].text, mine(own.asked[0], open).answer], ['Was liest du gerade?', 'Krimi']);
  for (const p of [0, 1]) { const s = talk.play(first, p, `weiter ${id(1)}`); assert.equal(s.asked[0].stage, 'skipped'); assert.equal(talk.play(s, 1, `antwort ${id(1)} 010`), null); assert.ok(!talk.due(s, 0) && !talk.due(s, 1), 'nobody is pushed afterwards'); assert.ok(talk.play(s, 0, ask(OPEN, 'x', SALT, lock), id(2)), 'on to the next one'); }
  assert.ok(talk.quiet(`weiter ${id(1)}`, false)); assert.ok(talk.quiet(`zeig ${id(1)} x`, true)); assert.ok(!talk.quiet(`zeig ${id(1)} x`, false)); assert.ok(!talk.quiet('antwort x', false));
});

test('One open question each, both can cross; rubbish does nothing', () => {
  const q = (n, salt = SALT) => ask({ kind: 'open', items: [n] }, 'ja', salt, lock), one = run([0, q(1), id(1)]), both = talk.play(one, 1, q(2), id(2));
  assert.equal(both.asked.length, 2); assert.deepEqual([0, 1].map(p => talk.due(both, p)), [true, true]); assert.equal(talk.play(both, 0, q(3), id(3)), null, 'no pile'); assert.equal(talk.play(one, 1, q(1), id(2)), null, 'a copied commitment');
  const [, ref, hash, secret] = q(5).split(' '), junk = ['', 'x', null, 7, {}, 'aufgeben', 'frage', `frage ${ref} ${hash}`, `frage o1. ${hash} ${secret}`, `frage o1.1,2 ${hash} ${secret}`, `frage p1.3,3 ${hash} ${secret}`, `frage x1.3 ${hash} ${secret}`, `frage o1.1234 ${hash} ${secret}`, `frage p1.${[...Array(11).keys()]} ${hash} ${secret}`, `frage o1.1 ${hash.slice(1)} ${secret}`, `frage o1.1 ${hash} ä`,
    `eigen ${hash} ${secret} `, `eigen ${hash} ${secret} zwei\nZeilen?`, `eigen ${hash} ${secret} ${'x'.repeat(201)}`, `eigen ${hash} ${secret} a\u202eb`, `weiter ${id(9)}`, 'weiter', 'antwort', `frage ${ref} ${hash} ${'A'.repeat(3000)}`];
  for (const move of junk) for (const p of [0, 1]) assert.equal(talk.play(one, p, move, id(4)), null, String(move).slice(0, 60));
  for (const text of ['', ' x', 'x ', 'a\u0000b', 'a\u202eb', 'x'.repeat(MAX_ANSWER + 1), 'a\n\n\nb', '\ud800']) assert.equal(talk.play(one, 1, `antwort ${id(1)} ${text}`), null, JSON.stringify(text).slice(0, 30));
  for (const p of [2, '0', null, undefined]) assert.equal(talk.play(talk.start(), p, q(1), id(1)), null);
  assert.equal(clean(`  a\u0000\r\nb\n\n\n\nc${'x'.repeat(600)}`).length, MAX_ANSWER); assert.equal(clean(clean(' a\u0000\r\nb\n\n\n\nc ')), 'a\nb\n\nc');
  const key = new Uint8Array(32).fill(7); for (const c of ['ж', '漢', '"', '\n-', '😀']) assert.ok(ask({ kind: 'own', text: clean(c.replace('\n', '').repeat(200), 200) }, clean(c.repeat(MAX_ANSWER)), SALT, x => encrypt44(x, key)).length <= 3000, `the longest fits into a move: ${c}`);
  let s = talk.start(); for (let i = 0; i < 200; i++) { assert.equal(s.over, null); s = talk.play(talk.play(s, i % 2, q(1, String(i).padStart(32, '0')), id(i + 1000)), 0, `weiter ${id(i + 1000)}`); }
  assert.deepEqual(s.over, { winner: null, reason: 'Finished' }, 'long, but not endless: what a game may hold is limited');
});

test('Easy ones first, nothing twice as long as there is something new', () => {
  for (let i = 0; i < 50; i++) { const gone = new Set(), seen = []; while (gone.size < 60) { const [n] = pick(60, gone); assert.ok(!gone.has(n) && n < 10 + gone.size); gone.add(n); seen.push(n); } assert.equal(new Set(seen).size, 60); assert.equal(pick(60, gone).length, 1); }
  assert.equal(new Set(pick(60, new Set([...Array(57).keys()]), 5)).size, 5); const s = run([0, ask(PAIRS, '01-', SALT, lock), id(1)]); assert.deepEqual([...used([s, s], 'pairs')], PAIRS.items); assert.equal(used([s], 'open').size, 0);
});

describe('Between two people', () => {
  let server; before(async () => { server = await startServer({ port: 0 }); }); after(() => server.close());
  const put = async (m, game, what, answer, salt = SALT) => { await m.playMove(game, ask(what, answer, salt, x => m.sealForMe(x))); return m.game(game).state.asked.at(-1); };
  const show = async (m, game) => { const q = m.game(game).state.asked.find(x => x.stage === 'answered' && x.by === m.game(game).me); await m.playMove(game, reveal(q, mine(q, x => m.openForMe(x)))); };

  test('The whole way, on a second device and in a backup too; who is waited for, what is unread', async () => {
    const [a, b, toB, fromA] = await pair(server), a2 = await user(server, '', { nsec: a.me.nsec }), { id: game } = await a.invitePlay(toB, 'talk'); await got(b, game); await until(() => a2.game(game), 'second device');
    assert.deepEqual([a, b].map(m => m.game(game).turn), [false, true]); await b.markSeen(game);
    const q = await put(a, game, PAIRS, '010'); await until(() => b.game(game).turn && b.message(game).unread, 'question'); assert.ok(!JSON.stringify(b.game(game).state).includes('010'), 'not to be seen yet'); await b.markSeen(game);
    await b.playMove(game, `antwort ${q.id} 011`); await until(() => a.message(game).unread && a2.message(game).unread, 'answer'); assert.equal(a.game(game).state.asked[0].answers[a.game(game).me], null);
    await show(a2, game); await until(() => [a, b, a2].every(m => m.game(game).state.asked[0].stage === 'done'), 'revealed everywhere'); // whichever device sees it first
    assert.equal(a.message(game).unread, true, 'my app’s own reveal does not count as read'); assert.equal(b.message(game).unread, true); assert.deepEqual(b.game(game).state, a.game(game).state);
    await a.markSeen(game); await b.markSeen(game); await until(() => !a2.message(game).unread, 'read on the other device');
    const late = await put(b, game, { kind: 'own', text: 'Und sonst?' }, 'Gut', 'c'.repeat(32)); await until(() => a.game(game).turn, 'own question'); await a.markSeen(game); await a.playMove(game, `weiter ${late.id}`); await until(() => !b.game(game).state.asked[1].stage.startsWith('open'), 'skipped'); await pause(40);
    assert.equal(b.message(game).unread, false, 'skipping tells nobody'); assert.equal(b.conversation(fromA).unread, 0); await assert.rejects(a.playMove(game, 'aufgeben'), /can’t make that move/);
    const copy = new MemoryStore(); await unpack(copy, await pack(a.mem, 'drei grüne Äpfel'), 'drei grüne Äpfel'); assert.equal((await copy.getAll('ops')).filter(o => o.kind === 1018).length, a.game(game).moves.length);
  });

  test('Both ask at the same moment: both questions are there, in the same order', async () => {
    const [a, b, toB] = await pair(server), { id: game } = await a.invitePlay(toB, 'talk'); await got(b, game);
    await Promise.all([put(a, game, OPEN, 'eins', 'd'.repeat(32)), put(b, game, { kind: 'open', items: [3] }, 'zwei', 'e'.repeat(32))]); await until(() => [a, b].every(m => m.game(game).state.asked.length === 2 && m.game(game).turn), 'both');
    assert.deepEqual(a.game(game).state, b.game(game).state);
  });

  test('Notifications: once per question and answer, none for skipping or for my own reveal', async () => {
    const [a, b, toB, fromA] = await pair(server), told = [], outside = { tag: x => x, link: x => x, label: x => x };
    startNotices({ m: a, outside }, { visible: false, on() {}, clear: async () => {}, ring: async () => {}, notify: async (tag, title, text, path) => { told.push([text, path]); } }, Promise.resolve());
    const { id: game } = await b.invitePlay(fromA, 'talk'); await until(() => told.length === 1, 'invite'); const q = await put(a, game, OPEN, 'x'); await until(() => b.game(game).turn, 'asked');
    await b.playMove(game, `antwort ${q.id} y`); await until(() => told.length === 2, 'answer'); await show(a, game); await pause(50); assert.equal(told.length, 2); assert.match(told[1][0], /Questions: Both answers are here/); assert.equal(told[1][1], `game/${game}`);
    const next = await put(b, game, { kind: 'open', items: [2] }, 'z', 'f'.repeat(32)); await until(() => told.length === 3, 'question'); assert.match(told[2][0], /Your turn/); await b.playMove(game, `weiter ${next.id}`); await until(() => !a.game(game).turn, 'taken back'); await pause(50); assert.equal(told.length, 3);
    assert.ok(toB);
  });
});

test('Over Bluetooth, without any network', async () => {
  const { a, b, ben, end } = await found({ net: false }), { id: game } = await a.invitePlay(ben, 'talk'); await until(() => b.game(game)?.turn, 'invite');
  await b.playMove(game, ask(OPEN, 'Am Feuer', SALT, x => b.sealForMe(x))); await until(() => a.game(game).turn, 'question'); await a.playMove(game, `antwort ${a.game(game).state.asked[0].id} ${'ж'.repeat(MAX_ANSWER)}`); await until(() => b.game(game).state.asked[0].stage === 'answered', 'answer');
  const [q] = b.game(game).state.asked; await b.playMove(game, reveal(q, mine(q, x => b.openForMe(x)))); await until(() => a.game(game).state.asked[0].answers.includes('Am Feuer'), 'revealed'); await end();
});
