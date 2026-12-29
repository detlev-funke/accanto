import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DECOS, MAX_DECOS, MOODS, STYLES, INKS, PAPERS, stylesOf, cleanStyle, styleToTag, styleFromTag } from '../src/core/styles.js';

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

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
test('Jede Schrift, Tinte, jedes Papier und jede Dekoration ist gezeichnet, jede Schriftdatei da', () => {
  const css = read('css/styles.css') + read('css/moods.css') + read('css/decos.css');
  for (const { id } of STYLES.slice(1)) assert.match(css, new RegExp(`\\.s-${id}\\b`));
  for (const { id } of INKS) assert.match(css, new RegExp(`\\.ink-${id}\\b`));
  for (const { id } of PAPERS) if (id !== 'blase') assert.match(css, new RegExp(`\\.paper-${id}\\b`));
  for (const { id } of DECOS) assert.match(css, new RegExp(`\\.d-${id}\\b`));
  const faces = new Set([...css.matchAll(/@font-face \{ font-family: '([^']+)'; src: url\('\.\.\/([^']+)'/g)].map(m => (assert.ok(existsSync(new URL(`../${m[2]}`, import.meta.url)), m[2]), m[1])));
  for (const { id, name } of STYLES) if (name) assert.ok(css.includes(`.s-${id} { --s-font: 'Msg ${name}'`) && faces.has(`Msg ${name}`), id);
  for (const m of css.matchAll(/url\('(zier\/[^']+)'\)/g)) assert.ok(existsSync(new URL(`../css/${m[1]}`, import.meta.url)), m[1]);
  const licences = read('fonts/LIZENZEN.md');
  for (const f of new Set([...css.matchAll(/fonts\/gefuehl\/([a-z-]+?)(-ext|-kyrillisch)?\.woff2/g)].map(m => m[1]))) assert.match(licences, new RegExp(`gefuehl/${f}\\.woff2.*lizenzen/`));
});

test('Zwölf Gefühle mit je zwei bis vier Schriften, keine doppelt; ihre Farben sind lesbar, auch mit jeder anderen Tinte', () => {
  assert.equal(MOODS.length, 13);
  for (const { id } of MOODS.slice(1)) assert.ok(stylesOf(id).length >= 2 && stylesOf(id).length <= 4, id);
  assert.equal(new Set(STYLES.map(s => s.id)).size, STYLES.length);
  const names = STYLES.flatMap(s => s.name ?? []); assert.equal(new Set(names).size, names.length);
  const parts = h => { const x = h.length === 4 ? [...h.slice(1)].map(c => c + c).join('') : h.slice(1); return [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16) / 255); };
  const light = rgb => rgb.map(c => c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4).reduce((n, c, i) => n + c * [.2126, .7152, .0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => p - q); return (y + .05) / (x + .05); };
  const css = read('css/moods.css'), inks = [...read('css/styles.css').matchAll(/\.ink-(\w+) \{ --msg-ink: light-dark\((#\w+), (#\w+)\)/g)], dark = css.match(/:is\(([^)]+)\)\.paper-stil/)[1];
  assert.equal(inks.length, INKS.length - 1);
  for (const [, id, ink, bg] of css.matchAll(/\.s-(\w+) .*--s-ink: (#\w+); --s-bg: (#\w+)/g)) {
    const deep = dark.split(', ').includes(`.s-${id}`), paper = parts(bg);
    assert.ok(contrast(parts(ink), paper) >= 4.5, id);
    for (const [, name, day, night] of inks) assert.ok(contrast(parts(deep ? night : day), deep ? paper.map(c => c * .7) : paper) >= 4.5, `${id} mit ${name}`);
  }
});

test('Farben eines Gefühls gibt es nur als Paar und nur bei seinen Schriften', () => {
  assert.deepEqual(cleanStyle({ id: 'wut4' }), { id: 'wut4', size: 100, ink: 'stil', paper: 'stil' });
  assert.equal(cleanStyle({ id: 'wut4', paper: 'blase' }).ink, 'normal');
  assert.equal(cleanStyle({ id: 'wut4', ink: 'rot' }).paper, 'stil');
  assert.deepEqual(cleanStyle({ id: 'mittelerde', ink: 'stil', paper: 'stil' }), M);
  assert.equal(cleanStyle({ id: 'klar', ink: 'stil', paper: 'stil' }), null);
});

test('Dekorationen: mehrere zugleich, begrenzt, Unbekanntes fällt weg', () => {
  assert.deepEqual(styleToTag({ id: 'blum1', deco: ['blumen', 'naht', 'böse', 'naht'] }), ['style', 'blum1', 'deco=naht.blumen']);
  assert.deepEqual(styleFromTag(['style', 'klar', 'deco=herzen']), { id: 'klar', size: 100, ink: 'normal', paper: 'blase', deco: ['herzen'] });
  assert.equal(cleanStyle({ id: 'wut1', deco: DECOS.map(d => d.id) }).deco.length, MAX_DECOS);
  const longest = styleToTag({ id: 'wut1', deco: DECOS.toSorted((a, b) => b.id.length - a.id.length).slice(0, MAX_DECOS).map(d => d.id) });
  assert.equal(styleFromTag(longest).deco.length, MAX_DECOS);
  for (const deco of ['deco=x', 'deco=', 'deco=..', 'deco=__proto__', 'deco=naht;x', 'deco=NAHT']) assert.deepEqual(styleFromTag(['style', 'mittelerde', deco]), M);
  for (const deco of ['naht', {}, null, 5, [{}], [null]]) assert.deepEqual(cleanStyle({ id: 'mittelerde', deco }), M);
});
