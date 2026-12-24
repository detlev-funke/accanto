import test from 'node:test';
import assert from 'node:assert/strict';
import * as t from '../src/core/text.js';

test('Links mitten im Text, ohne Satzzeichen, mit Klammern', () => {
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

test('Emoticons nur freistehend', () => {
  assert.equal(t.replaceEmoticons('Hallo :) <3 ;-)!'), 'Hallo 🙂 ❤️ 😉!');
  assert.equal(t.replaceEmoticons('https://x.de/:) a:)b 12:30 constructor'), 'https://x.de/:) a:)b 12:30 constructor');
});

test('Nur Emojis', () => {
  for (const s of ['😀', '❤️ 👍🏽', '👨‍👩‍👧‍👦', '🇩🇪🇮🇹', '1️⃣']) assert.ok(t.isEmojiOnly(s), s);
  for (const s of ['', '1', 'a 😀', '#', '😀'.repeat(7)]) assert.ok(!t.isEmojiOnly(s), s);
});

test('Suche: Teilwörter, Umlaute, ß, mehrere Wörter, Fundstellen im Original', () => {
  const s = 'Die Straße nach MÜNCHEN 🚆 ist schön';
  const found = q => t.matchRanges(s, q).map(([a, b]) => s.slice(a, b));
  assert.deepEqual(found('ünch'), ['ÜNCH']);
  assert.deepEqual(found('strass'), ['Straß']);
  assert.deepEqual(found('schon mun'), ['MÜN', 'schön']);
  assert.deepEqual(found('xyz'), []);
});

test('Präparierte Texte bremsen nicht', () => {
  const n = 60_000, start = performance.now();
  for (const s of [')', '.', '(', '#', '#a', 'a.', 'www.', ':)', ' :)', '_', 'https://a.de/)']) { const text = `https://a.de/${s.repeat(n / s.length)}`; t.tokenize(text); t.replaceEmoticons(text); t.isEmojiOnly(text); t.matchRanges(text, 'a'); }
  assert.ok(performance.now() - start < 4000, `${performance.now() - start} ms`);
});
