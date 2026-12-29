import test from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, AREAS, LANGUAGES, areasOf, guess, suggest, toInterest } from '../src/core/interests.js';

test('Katalog und Sprachen: ids und Texte eindeutig, jeder Eintrag findet sich selbst', () => {
  for (const list of [CATALOG, LANGUAGES]) {
    assert.equal(new Set(list.map(c => c.id)).size, list.length);
    assert.equal(new Set(list.map(c => c.text.toLowerCase())).size, list.length);
    for (const { id, text } of list) { assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/); assert.ok(text && [...text].length <= 40); }
  }
  for (const { id, text } of CATALOG) assert.deepEqual(toInterest(text), { id, text });
  assert.ok(CATALOG.length >= 150 && new Set(CATALOG.map(c => c.group)).size === 12);
});

test('toInterest führt Schreibweisen zusammen', () => {
  for (const text of ['  climbing ', 'CLIMBING', 'Climb\u00ADing', 'Ｃlimbing']) assert.deepEqual(toInterest(text), { id: 'climbing', text: 'Climbing' });
  assert.equal(toInterest('BOARD-GAMES').id, 'board-games');
  assert.equal(toInterest('science  fiction').id, 'science-fiction');
  assert.equal(toInterest('Cafe\u0301').id, toInterest('Café').id);
  assert.deepEqual(toInterest(' Rhabarber \n Kuchen'), { id: 'x:rhabarber kuchen', text: 'Rhabarber Kuchen' });
  assert.notEqual(toInterest('Drücken').id, toInterest('Drucken').id);
  for (const text of ['', '  \n', '-', null, undefined]) assert.equal(toInterest(text), null);
  assert.equal([...toInterest('🔥'.repeat(60)).text].length, 40);
});

test('suggest: Wortanfang zuerst, Gewähltes fehlt', () => {
  const texts = (...args) => suggest(...args).map(c => c.text);
  assert.equal(texts('ba')[0], 'Basketball');
  assert.ok(texts('games', [], 20).includes('Board games'));
  const back = texts('ba', [], 20);
  assert.ok(back.indexOf('Baking') < back.indexOf('Bread baking'));
  assert.ok(!texts('climb', [{ id: 'climbing' }]).includes('Climbing') && !texts('climb', ['climbing']).includes('Climbing'));
  assert.equal(suggest('e', [], 5).length, 5);
  assert.deepEqual(suggest(' '), []);
  assert.deepEqual(suggest('turk', [], 8, LANGUAGES).map(l => l.id), ['tr']);
});

test('Kategorie aus dem Namen erraten, sonst die allgemeinen', () => {
  const ids = title => guess(title).map(c => c.id); assert.deepEqual(ids('Chess in the park').slice(0, 2), ['chess', 'books']); assert.equal(ids('Science-Fiction night')[0], 'science-fiction'); assert.deepEqual(ids('Chessboard'), ids('')); assert.deepEqual(ids(''), ['books', 'music', 'places', 'sports', 'films', 'food', 'travelling', 'games']);
});

test('Vor dem Herz nur grobe Bereiche; freie Einträge kommen nicht vor', () => {
  assert.deepEqual(areasOf([{ id: 'jazz' }, { id: 'opera' }, { id: 'chess' }, { id: 'x:geheim' }]), ['games', 'music']); assert.equal(new Set(AREAS.map(a => a.id)).size, 12); assert.ok(AREAS.every(a => a.id && a.text)); assert.ok(CATALOG.every(c => AREAS.some(a => a.id === c.area)));
});
