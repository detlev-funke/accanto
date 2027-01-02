// Translating messages: cutting texts, the setting for each chat, and the conversation with a mock browser (the mock shell is in translate-app.test.mjs).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { pack, unpack } from '../src/core/backup.js';
import { base, pieces } from '../src/platform/translate.js';
import { MemoryStore } from './memory-store.mjs';
import { connect, pair, until, user } from './helpers.mjs';

const PASS = 'Vier grüne Birnen am Baum', signal = new AbortController().signal, src = new URL('../src/platform/translate.js', import.meta.url).href;
const whole = text => pieces(text).map(x => x.say + x.keep).join('');
const shout = text => pieces(text).map(x => x.say.toUpperCase() + x.keep).join('');
/** The module anew, in a device of its own; globals are only put there while it loads */
let n = 0;
async function device(globals) {
  const before = Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  for (const [k, value] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  try { return await import(`${src}?${++n}`); } finally { for (const [k, d] of before) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k]; }
}
const brands = (...names) => ({ userAgentData: { brands: names.map(brand => ({ brand, version: '150' })) } });
/** Browser with its own translator: knows English and Norwegian into German, Norwegian still has to be downloaded */
function chrome() {
  const log = [], have = new Set(['en']), state = (from, to) => to !== 'de' || !['en', 'no'].includes(from) ? 'unavailable' : have.has(from) ? 'available' : 'downloadable';
  const Translator = {
    availability: async ({ sourceLanguage: a, targetLanguage: b }) => state(a, b),
    create: async ({ sourceLanguage: from, targetLanguage: to, monitor }) => {
      log.push(`create ${from}`); if (Translator.refuse) throw new DOMException('tap needed', 'NotAllowedError');
      monitor({ addEventListener: (_, fn) => { if (!have.has(from)) { fn({ loaded: .5 }); fn({ loaded: 1 }); } } }); have.add(from);
      return { translate: async (text, { signal }) => { signal.throwIfAborted(); log.push(text); return `[${to}] ${text}`; }, destroy: () => log.push(`destroy ${from}`) };
    },
  };
  return { log, Translator, LanguageDetector: { availability: async () => 'available', create: async () => ({ detect: async text => [{ detectedLanguage: text.includes('hei') ? 'no' : 'en', confidence: .9 }] }) } };
}

describe('Cutting for the translator', () => {
  test('Line breaks, spaces and symbols stay exactly where they are', () => {
    for (const text of ['Hello', 'Hello \n\n  how are you?  \n- one\n- two 🎉\n', '\n\n', '', '👍', 'a\r\nb', '12:30\nsee you']) assert.equal(whole(text), text);
    assert.equal(shout('One\n\n 👍 \n  two '), 'ONE\n\n 👍 \n  TWO '); assert.deepEqual(pieces('👍 12').map(x => x.say), [''], 'nothing to translate');
  });
  test('Long lines are cut at the end of a sentence, otherwise between words, and never lose anything', () => {
    const long = 'This is a sentence. '.repeat(200), parts = pieces(long); assert.equal(whole(long), long); assert.ok(parts.length >= 4); assert.ok(parts.every(x => x.say.length <= 1000 && x.say.endsWith('.')));
    for (const text of ['word '.repeat(900), 'x'.repeat(2500), '😀a'.repeat(900), '今日は良い天気です。'.repeat(300)]) { assert.equal(whole(text), text); assert.ok(pieces(text).every(x => (x.say + x.keep).length <= 1000 && x.say.isWellFormed())); }
  });
  test('Languages by their plain code', () => assert.deepEqual(['en-GB', 'pt_BR', 'no', 'nn', 'nb', 'zh-Hant', 'iw', 'und', '', undefined, '??'].map(base), ['en', 'pt', 'nb', 'nb', 'nb', 'zh', 'he', null, null, null, null]));
});

describe('In the browser', () => {
  test('Only browsers that promise to translate on the device count; elsewhere nothing is asked', async () => {
    for (const nav of [brands('Chromium', 'Some Cloud Browser'), {}, brands()]) { const c = chrome(), t = await device({ ...c, navigator: nav }); assert.equal(await t.info('de'), null); }
    assert.equal(await (await device({ navigator: brands('Google Chrome') })).info('de'), null, 'without the interface');
    for (const name of ['Google Chrome', 'Microsoft Edge']) { const t = await device({ ...chrome(), navigator: brands('Chromium', name) }); assert.deepEqual(await t.info('de'), { load: 'here', langs: [{ id: 'en', state: 'ready' }, { id: 'nb', state: 'missing' }] }); assert.equal(await t.info('sq'), null, 'not into this language'); }
  });
  test('Asking downloads nothing; translating keeps the lines and reports the download', async () => {
    const c = chrome(), t = await device({ ...c, navigator: brands('Google Chrome') }), at = []; await t.info('de'); assert.deepEqual(c.log, []);
    assert.deepEqual(await t.detect('hei hei'), { id: 'nb', sure: .9 }); assert.equal(await t.run('Hi\n\nyou', 'en', { ready: true, signal }), '[de] Hi\n\n[de] you');
    assert.equal(await t.run('hei', 'nb', { ready: false, signal, onLoad: x => at.push(x) }), '[de] hei'); assert.deepEqual(at, [.5, 1]); assert.deepEqual(c.log.filter(x => /^(create|destroy)/.test(x)), ['create en', 'create no', 'destroy en']);
  });
  test('Cancelled, refused, unknown', async () => {
    const c = chrome(), t = await device({ ...c, navigator: brands('Google Chrome') }), stop = new AbortController(); await t.info('de'); stop.abort(); await assert.rejects(t.run('Hi', 'en', { ready: true, signal: stop.signal }), { name: 'AbortError' });
    await assert.rejects(t.run('Hi', 'fr', { ready: true, signal }), { code: 'failed' }); c.Translator.refuse = true; await assert.rejects(t.run('hei', 'nb', { signal }), { code: 'lang' });
    c.Translator.refuse = false; assert.equal(await t.run('hei', 'nb', { signal }), '[de] hei', 'the second time it works');
  });
});

describe('Always translate', () => {
  test('For one chat, on all own devices, in the backup, and nobody else learns about it', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), b2 = await user(s, '', { nsec: b.me.nsec }), c = await user(s, 'Cleo'); await connect(b, c); assert.equal(a.uses('translate'), false); assert.equal(b.translates(fromA), false);
    const g = await b.createGroup([fromA, c.me.pubkey], 'Chor'); await until(() => b2.contact(fromA) && b2.conversation(g), 'second device knows both');
    await b.setTranslate(fromA, true); await b.setTranslate(g, true); await until(() => b2.translates(fromA) && b2.translates(g), 'second device'); assert.equal(a.translates(toB), false); await until(() => a.conversation(g), 'group'); assert.equal(a.translates(g), false);
    const copy = new MemoryStore(); await unpack(copy, await pack(b.mem, PASS), PASS); assert.equal((await copy.getAll('contacts')).find(x => x.id === fromA).translate, true); assert.equal((await copy.getAll('groups')).find(x => x.id === g).translate, true);
    await b.setTranslate(g, false); await until(() => !b2.translates(g), 'off again'); await b.removeContact(fromA); assert.equal(b.translates(fromA), false); assert.equal(b.rows.contacts.get(fromA).translate, false);
    for (const m of [a, b, b2, c]) m.stop(); await s.close();
  });
});
