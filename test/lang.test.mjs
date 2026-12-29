// Übersetzungen: Jede Sprache ist vollständig, und Einsetzen, Mehrzahl und Sprachwahl stimmen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { check, collect, literals } from '../dev/lang.mjs';
import { CATALOG, LANGUAGES, toInterest } from '../src/core/interests.js';
import { LANGS, deviceLang, loadLang, num, t, tn, tnx, tx } from '../src/ui/lang.js';
import { catalog, interestName, languageName, storedInterest } from '../src/ui/names.js';

const found = collect();

test('Alle Texte der Oberfläche gehen durchs Wörterbuch', () => assert.deepEqual(found.problems, []));

test('Jede Sprache in LANGS hat genau ein Wörterbuch', () => {
  const files = readdirSync(new URL('../src/lang/', import.meta.url)).map(f => f.replace('.js', '')).sort();
  assert.deepEqual(files, LANGS.map(l => l.id).filter(id => id !== 'en').sort());
});

for (const { id, name } of LANGS) if (id !== 'en') test(`${name}: vollständig und richtig`, async () => {
  assert.deepEqual(check(id, (await import(`../src/lang/${id}.js`)).default, found), { missing: [], extra: [], wrong: [] });
});

test('Das Werkzeug findet Fehlendes, Überzähliges und Falsches', () => {
  const little = { keys: new Map([['Hallo {name}', ''], ['Ja', ''], ['Nein', '']]), plurals: new Map([['{n} Tage', {}], ['{n} Jahre', {}]]) };
  const r = check('ru', { 'Hallo {name}': 'Привет', Ja: 'Да', Weg: 'x', '{n} Tage': { one: '{n} день', few: '{n} дня', many: '{n} дней', other: '{n} дня' }, '{n} Jahre': { one: 'год', other: '{n} года' } }, little);
  assert.deepEqual(r.missing, ['Nein']);
  assert.deepEqual(r.extra, ['Weg']);
  assert.equal(r.wrong.length, 3); // Platzhalter, few, many
  assert.deepEqual(literals('a(/\'/, "x", `b ${c("d")} e`) // \'nein\'').map(x => x.value), ['x', 'b {1} e', 'd']);
});

test('Sprache des Geräts: erste, die es gibt, sonst Englisch', () => {
  const some = ['de', 'en', 'pt-BR', 'pt-PT', 'zh-Hans', 'zh-Hant', 'no'].map(id => ({ id }));
  for (const [wishes, id] of [[['de-AT', 'en'], 'de'], [['xx', 'de'], 'de'], [['xx'], 'en'], [[], 'en'], [['pt'], 'pt-BR'], [['pt-PT'], 'pt-PT'], [['zh-TW'], 'zh-Hant'], [['zh-CN'], 'zh-Hans'], [['nb-NO'], 'no']])
    assert.equal(deviceLang(wishes, some), id, wishes.join());
});

test('Englisch bleibt, wie es im Code steht', async () => {
  await loadLang('en');
  assert.equal(t('Hi {chat}', { chat: '{name}' }), 'Hi {name}');
  assert.equal(t('Queen|Chess'), 'Queen');
  assert.equal(t('a|b'), 'a|b');
  assert.equal(tn(1, 'one message', '{n} messages'), 'one message');
  assert.equal(tn(1200, 'one message', '{n} messages'), '1,200 messages');
  assert.equal(languageName('de'), 'German');
});

test('Deutsch: Einsetzen, Mehrzahl, Fehlertexte', async () => {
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

test('Interessen: gleiche id in jeder Sprache, gespeichert wird nie Übersetztes', async () => {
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
