import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STYLES, INKS, PAPERS, cleanStyle, styleToTag, styleFromTag } from '../src/core/styles.js';

const M = { id: 'mittelerde', size: 100, ink: 'sepia', paper: 'pergament' };

test('Vorgaben des Stils füllen Fehlendes auf', () => {
  assert.deepEqual(cleanStyle({ id: 'mittelerde' }), M);
  assert.deepEqual(cleanStyle({ id: 'mittelerde', size: 120, ink: 'rot', extra: 1 }), { ...M, size: 120, ink: 'rot' });
});

test('Klar ohne Abweichung ist kein Stil, mit Abweichung schon', () => {
  assert.equal(cleanStyle({ id: 'klar', size: 100, ink: 'normal', paper: 'blase' }), null);
  assert.deepEqual(cleanStyle({ id: 'klar', ink: 'rot' }), { id: 'klar', size: 100, ink: 'rot', paper: 'blase' });
  for (const x of [null, undefined, '', 'klar', 7, [], {}, { id: 'unbekannt' }]) assert.equal(cleanStyle(x), null);
});

test('Tag enthält nur Abweichungen; hin und zurück für alle Kombinationen', () => {
  assert.deepEqual(styleToTag(M), ['style', 'mittelerde']);
  assert.deepEqual(styleToTag({ ...M, size: 120, ink: 'rot' }), ['style', 'mittelerde', 'size=120', 'ink=rot']);
  assert.equal(styleToTag(null), null);
  assert.equal(styleToTag({ id: 'klar' }), null);
  for (const { id } of STYLES) for (const ink of INKS) for (const paper of PAPERS) for (const size of [80, 100, 160]) {
    const s = cleanStyle({ id, size, ink: ink.id, paper: paper.id });
    assert.deepEqual(styleFromTag(styleToTag(s) ?? undefined), s);
  }
});

test('Beide Ringschriften stehen direkt nach Mittelerde und bringen Glut und Ring mit', () => {
  assert.deepEqual(STYLES.slice(1, 4).map(s => s.id), ['mittelerde', 'ring', 'ringlesbar']);
  assert.deepEqual(styleFromTag(['style', 'ring']), { id: 'ring', size: 100, ink: 'glut', paper: 'ring' });
  assert.deepEqual(styleFromTag(['style', 'ringlesbar']), { id: 'ringlesbar', size: 100, ink: 'glut', paper: 'ring' });
  assert.deepEqual(styleToTag({ id: 'ring', ink: 'blau', paper: 'nacht' }), ['style', 'ring', 'ink=blau', 'paper=nacht']);
});

test('Bösartige und kaputte Tags', () => {
  assert.equal(styleFromTag(undefined), null);
  assert.equal(styleFromTag('style'), null);
  assert.equal(styleFromTag(['e', 'mittelerde']), null);
  for (const id of ['__proto__', 'constructor', 'toString', 'Mittelerde', 'klar;color:red', '', null, {}, ['mittelerde']]) assert.equal(styleFromTag(['style', id]), null);
  const bad = ['size=NaN', 'size=Infinity', 'size=-5', 'size=1e9', 'size=120px', 'size=', 'ink=red;background:url(https://boese.example)', 'ink=__proto__', 'ink=constructor',
    'paper=url(x)', 'paper=blase x', 'paper=PERGAMENT', '__proto__=x', 'constructor=1', null, 5, {}, ['size=120'], 'size=120\n', '='];
  for (const part of bad) assert.deepEqual(styleFromTag(['style', 'mittelerde', part]), M, String(part));
  assert.equal(styleFromTag(['style', 'mittelerde', 'size=999999']).size, 160);
  assert.equal(styleFromTag(['style', 'mittelerde', 'size=1']).size, 80);
  assert.equal(styleFromTag(['style', 'mittelerde', ...Array(50000).fill('size=x')]).size, 100);
  assert.equal({}.ink, undefined);
});

test('Bösartige Objekte', () => {
  for (const size of [NaN, Infinity, -Infinity, '120', {}, null, [120]]) assert.equal(cleanStyle({ id: 'mittelerde', size }).size, 100);
  assert.equal(cleanStyle({ id: 'mittelerde', size: 1e300 }).size, 160);
  assert.equal(cleanStyle({ id: 'mittelerde', size: 100.4 }).size, 100);
  assert.deepEqual(cleanStyle(JSON.parse('{"id":"mittelerde","__proto__":{"ink":"böse"},"ink":{"toString":1}}')), M);
});

test('css/styles.css kennt jede Schrift, Tinte und jedes Papier', () => {
  const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
  for (const { id } of STYLES.slice(1)) assert.match(css, new RegExp(`\\.s-${id}\\b`));
  for (const { id } of INKS) assert.match(css, new RegExp(`\\.ink-${id}\\b`));
  for (const { id } of PAPERS.slice(1)) assert.match(css, new RegExp(`\\.paper-${id}\\b`));
});
