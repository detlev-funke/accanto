import test from 'node:test';
import assert from 'node:assert/strict';
import * as t from '../src/core/text.js';

test('Links in the middle of text, without punctuation, with brackets', () => {
  const links = s => t.tokenize(s).filter(x => x.type === 'link').map(x => x.value);
  assert.deepEqual(links('Schau mal https://example.org/a?b=1#c, toll!'), ['https://example.org/a?b=1#c']);
  assert.deepEqual(links('(https://de.wikipedia.org/wiki/Elben_(Mittelerde))'), ['https://de.wikipedia.org/wiki/Elben_(Mittelerde)']);
  assert.deepEqual(links('www.zug.de und bahn.de/plan?x=1. Dann heise.de!'), ['www.zug.de', 'bahn.de/plan?x=1', 'heise.de']);
  assert.deepEqual(links('ute@example.org, bild.jpg, z.B. so, 3.50, ende.Dann, javascript:alert(1)'), []);
  assert.deepEqual(t.extractLinks('bahn.de https://bahn.de/ bahn.de'), ['https://bahn.de/']);
});

test('Hashtags', () => {
  assert.deepEqual(t.extractTags('#Urlaub mit #Äpfeln, (#a-b) #1 a#b https://x.de/#nein ##doppelt &#39;'), ['urlaub', 'äpfeln', 'a-b']);
  const s = 'Hi #Tag, https://x.de! Ende';
  assert.equal(t.tokenize(s).map(x => x.value).join(''), s);
});

test('Hashtags with subtopics', () => {
  assert.deepEqual(t.extractTags('#Politik/China, #politik/china/handel/ #a//b (#x/y) #2026/urlaub #24/7 #1//a #/nein https://x.de/#a/b'), ['politik/china', 'politik/china/handel', 'a', 'x/y', '2026/urlaub']);
  for (const s of ['politik', 'politik/china', '2026/urlaub']) assert.ok(t.isTag(s), s);
  for (const s of ['', '/', 'a/', '/a', 'a//b', '24/7', 'a b', 'x'.repeat(51)]) assert.ok(!t.isTag(s), s);
  const long = t.extractTags(`#${'a'.repeat(49)}/b`); assert.deepEqual(long, ['a'.repeat(49)]); assert.ok(long.every(t.isTag));
  assert.ok(t.inThread(['politik/china'], 'politik')); assert.ok(!t.inThread(['politiker', 'politik'], 'politik/china')); assert.ok(!t.inThread(['politiker'], 'politik'));
});

test('Hashtags as a tree: subtopics count too, each message only once', () => {
  const list = [['a', 1, ['politik/china', 'politik/usa']], ['a', 5, ['politik/china']], ['b', 3, ['urlaub/2026/italien']], ['b', 4, ['garten', 'garten/rosen']]].map(([conv, ts, tags]) => ({ conv, ts, tags }));
  const short = x => [x.tag, x.name, x.n, x.ts, x.sub.map(short)];
  assert.deepEqual(t.tagTree(list).map(short), [['politik', 'politik', 2, 5, [['politik/china', 'china', 2, 5, []], ['politik/usa', 'usa', 1, 1, []]]],
    ['urlaub/2026/italien', 'urlaub/2026/italien', 1, 3, []], ['garten', 'garten', 1, 4, [['garten/rosen', 'rosen', 1, 4, []]]]]);
  assert.deepEqual([...t.tagTree(list)[0].convs], [['a', 2]]); assert.deepEqual(t.tagTree(list, 'politik').map(x => x.name), ['china', 'usa']); assert.deepEqual(t.tagTree(list, 'fehlt'), []);
});

test('Emoticons only when standing alone', () => {
  assert.equal(t.replaceEmoticons('Hallo :) <3 ;-)!'), 'Hallo 🙂 ❤️ 😉!');
  assert.equal(t.replaceEmoticons('https://x.de/:) a:)b 12:30 constructor'), 'https://x.de/:) a:)b 12:30 constructor');
});

test('Only emojis', () => {
  for (const s of ['😀', '❤️ 👍🏽', '👨‍👩‍👧‍👦', '🇩🇪🇮🇹', '1️⃣']) assert.ok(t.isEmojiOnly(s), s);
  for (const s of ['', '1', 'a 😀', '#', '😀'.repeat(7)]) assert.ok(!t.isEmojiOnly(s), s);
});

test('Search: partial words, umlauts, ß, several words, matches in the original', () => {
  const s = 'Die Straße nach MÜNCHEN 🚆 ist schön';
  const found = q => t.matchRanges(s, q).map(([a, b]) => s.slice(a, b));
  assert.deepEqual(found('ünch'), ['ÜNCH']);
  assert.deepEqual(found('strass'), ['Straß']);
  assert.deepEqual(found('schon mun'), ['MÜN', 'schön']);
  assert.deepEqual(found('xyz'), []);
});

test('Crafted texts do not slow things down', () => {
  const n = 60_000, start = performance.now();
  for (const s of [')', '.', '(', '#', '#a', 'a.', 'www.', ':)', ' :)', '_', 'https://a.de/)']) { const text = `https://a.de/${s.repeat(n / s.length)}`; t.tokenize(text); t.replaceEmoticons(text); t.isEmojiOnly(text); t.matchRanges(text, 'a'); }
  assert.ok(performance.now() - start < 4000, `${performance.now() - start} ms`);
});
