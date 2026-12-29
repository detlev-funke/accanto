// Translations: every language is complete, and insertion, plurals and language choice are right.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { check, collect, literals } from '../dev/lang.mjs';
import { CATALOG, LANGUAGES, toInterest } from '../src/core/interests.js';
import { LANGS, deviceLang, loadLang, num, regional, t, tn, tnx, tx } from '../src/ui/lang.js';
import { catalog, interestName, languageName, storedInterest } from '../src/ui/names.js';

const found = collect();

test('All UI texts go through the dictionary', () => assert.deepEqual(found.problems, []));

test('Every language in LANGS has exactly one dictionary', () => {
  const files = readdirSync(new URL('../src/lang/', import.meta.url)).map(f => f.replace('.js', '')).sort();
  assert.deepEqual(files, LANGS.map(l => l.id).filter(id => id !== 'en').sort());
});

for (const { id, name } of LANGS) if (id !== 'en') test(`${name}: complete and correct`, async () => {
  assert.deepEqual(check(id, (await import(`../src/lang/${id}.js`)).default, found), { missing: [], extra: [], wrong: [] });
});

test('The tool finds what is missing, surplus or wrong', () => {
  const little = { keys: new Map([['Hallo {name}', ''], ['Ja', ''], ['Nein', '']]), plurals: new Map([['{n} Tage', {}], ['{n} Jahre', {}]]) };
  const r = check('ru', { 'Hallo {name}': 'Привет', Ja: 'Да', Weg: 'x', '{n} Tage': { one: '{n} день', few: '{n} дня', many: '{n} дней', other: '{n} дня' }, '{n} Jahre': { one: 'год', other: '{n} года' } }, little);
  assert.deepEqual(r.missing, ['Nein']);
  assert.deepEqual(r.extra, ['Weg']);
  assert.equal(r.wrong.length, 3); // placeholders, few, many
  assert.deepEqual(literals('a(/\'/, "x", `b ${c("d")} e`) // \'nein\'').map(x => x.value), ['x', 'b {1} e', 'd']);
});

test('Device language: the first one available, otherwise English', () => {
  const some = ['de', 'en', 'pt-BR', 'pt-PT', 'zh-Hans', 'zh-Hant', 'no'].map(id => ({ id }));
  for (const [wishes, id] of [[['de-AT', 'en'], 'de'], [['xx', 'de'], 'de'], [['xx'], 'en'], [[], 'en'], [['pt'], 'pt-BR'], [['pt-PT'], 'pt-PT'], [['zh-TW'], 'zh-Hant'], [['zh-CN'], 'zh-Hans'], [['nb-NO'], 'no']])
    assert.equal(deviceLang(wishes, some), id, wishes.join());
});

test('English stays as it is in the code', async () => {
  await loadLang('en');
  assert.equal(t('Hi {chat}', { chat: '{name}' }), 'Hi {name}');
  assert.equal(t('Queen|Chess'), 'Queen');
  assert.equal(t('a|b'), 'a|b');
  assert.equal(tn(1, 'one message', '{n} messages'), 'one message');
  assert.equal(tn(1200, 'one message', '{n} messages'), '1,200 messages');
  assert.equal(languageName('de'), 'German');
});

test('German: insertion, plurals, error texts', async () => {
  await loadLang('de');
  const node = { knoten: true };
  assert.deepEqual(tx('Block {name}?', { name: node }), [node, ' blockieren?']);
  assert.equal(tn(1, '{n} member', '{n} members'), '1 Mitglied');
  assert.equal(tnx(2, '{n} member', '{n} members').join(''), '2 Mitglieder');
  assert.equal(t('Server error 500'), 'Server-Fehler 500');
  assert.equal(t('Upload failed (a.de: not reachable; b.de: error 413)'), 'Hochladen fehlgeschlagen (a.de: nicht erreichbar; b.de: Fehler 413)');
  assert.equal(t('No such entry here'), 'No such entry here');
  assert.equal(num(1200), '1.200');
  assert.equal(languageName('de'), 'Deutsch');
});

test('An English computer in Europe shows the time as is usual there', () => {
  const before = process.env.TZ, clock = (id, tags) => new Intl.DateTimeFormat(regional(id, tags), { timeStyle: 'short' }).format(new Date(2026, 11, 29, 22, 48));
  try {
    process.env.TZ = 'Europe/Berlin';
    for (const [id, tags] of [['de', ['en-US', 'en']], ['en', ['en-US']], ['en', ['en']], ['de', ['en-US', 'de-DE']], ['de', ['de-DE']], ['fr', ['en-US']]]) assert.equal(clock(id, tags), '22:48', `${id} ${tags}`);
    assert.equal(regional('de', ['de-AT']), 'de-AT'); assert.match(clock('en', ['en-AU']), /10:48/, 'another region was chosen on purpose');
    process.env.TZ = 'America/New_York';
    assert.match(clock('en', ['en-US']), /10:48.PM/); assert.equal(regional('de', ['en-US']), 'de-US');
  } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
});

test('Interests: same id in every language, translations are never stored', async () => {
  for (const { id: language } of LANGS) {
    await loadLang(language);
    const own = catalog();
    for (const [i, c] of CATALOG.entries()) {
      const x = toInterest(own[i].text, own);
      assert.equal(x.id, c.id, own[i].text);
      assert.deepEqual(storedInterest(x), { id: c.id, text: c.text });
      assert.equal(interestName(storedInterest(x)), own[i].text);
    }
    assert.ok(LANGUAGES.every(l => languageName(l.id)));
  }
  await loadLang('en');
  assert.deepEqual([interestName('Climbing'), interestName('Murmeln'), interestName({ id: 'murmeln', text: 'Murmeln' }), languageName('de')], ['Climbing', 'Murmeln', 'Murmeln', 'German']);
});
