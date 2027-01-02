// Translating messages in the app: the conversation with a mock shell.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const calls = [], say = o => globalThis.accantoEvent(JSON.stringify(o)), code = c => Object.assign(new Error(c), { code: c }); let answer = {};
globalThis.accantoNative = { qr: true, call: (id, method, json) => { const args = JSON.parse(json); calls.push([method, args]); Promise.resolve().then(() => answer[method]?.(args)).then(value => say({ t: 'result', id, ok: true, value: value ?? null }), e => say({ t: 'result', id, ok: false, error: e.message, code: e.code })); } };
const { detect, info, run } = await import('../src/platform/translate.js'), signal = new AbortController().signal;
const langs = [{ id: 'en-US', state: 'missing' }, { id: 'en-GB', state: 'ready' }, { id: 'de', state: 'ready' }, { id: 'fr', state: 'missing' }];

test('What the phone does not offer does not exist here', async () => {
  answer = {}; assert.equal(await info('de'), null); assert.equal(await detect('Hi'), null); await assert.rejects(run('Hi', 'en', { ready: true, signal }), { code: 'failed' });
  answer = { 'translate.info': () => ({ load: '', langs: [{ id: 'de', state: 'ready' }] }) }; assert.equal(await info('de'), null, 'only the own language');
});
test('One entry per language, the one that is ready first, and then spelled the way the phone does', async () => {
  answer = { 'translate.info': () => ({ load: 'settings', langs }), 'translate.detect': () => ({ lang: 'en-GB', sure: .7 }), 'translate.run': a => ({ texts: a.texts.map(x => x.toUpperCase()) }) };
  assert.deepEqual(await info('de'), { load: 'settings', langs: [{ id: 'en', state: 'ready' }, { id: 'fr', state: 'missing' }] }); assert.deepEqual(await detect('Hi'), { id: 'en', sure: .7 });
  assert.equal(await run('a\n\nb 👍', 'en', { ready: true, signal }), 'A\n\nB 👍'); const { job, ...rest } = calls.at(-1)[1]; assert.ok(job); assert.deepEqual(rest, { from: 'en-GB', to: 'de', texts: ['a', 'b 👍'] });
  calls.length = 0; assert.equal(await run('👍', 'en', { ready: true, signal }), '👍'); assert.deepEqual(calls, [], 'nothing to ask');
});
test('Cancelled tells the shell, errors keep only what the page needs', async () => {
  answer['translate.run'] = () => { throw code('lang'); }; await assert.rejects(run('a', 'fr', { ready: false, signal }), { code: 'lang' });
  answer['translate.run'] = () => { throw code('odd'); }; await assert.rejects(run('a', 'en', { ready: true, signal }), { code: 'failed' });
  const stop = new AbortController(); answer['translate.run'] = () => new Promise(() => {}); const job = run('a', 'en', { ready: true, signal: stop.signal }); setTimeout(() => stop.abort(), 5);
  await assert.rejects(job, { name: 'AbortError' }); const [asked, stopped] = calls.slice(-2); assert.deepEqual([stopped[0], stopped[1].job], ['translate.stop', asked[1].job]);
});
