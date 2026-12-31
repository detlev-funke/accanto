import assert from 'node:assert/strict';
import { test } from 'node:test';
import { colour } from '../src/core/code.js';
import { blocks, hasMarkup, inline, plainText, withoutCode } from '../src/core/markdown.js';

const kinds = s => inline(s).map(x => x.type).join();
test('Inline: bold, italic, struck out, code, links', () => {
  assert.equal(kinds('a **b** *c* _d_ ~~e~~ `f` [g](https://x.de/h_(i))'), 'text,bold,text,italic,text,italic,text,strike,text,code,text,link');
  assert.equal(inline('[g](https://x.de/h_(i))')[0].href, 'https://x.de/h_(i)');
  assert.deepEqual(inline('**fett *und* schräg**')[0].sub.map(x => x.type), ['text', 'italic', 'text']);
  for (const s of ['2 * 3 * 4', 'snake_case_name', 'a*b*c', '5 ** 2', '* allein', 'https://x.de/a_b_c', '__init__', '\\*nicht\\*']) assert.ok(kinds(s) === 'text' || s === '__init__', s);
  assert.equal(inline('\\*nicht\\*')[0].text, '*nicht*'); assert.equal(inline('`**kein Fett**`')[0].type, 'code');
  assert.equal(kinds('[böse](javascript:alert(1))'), 'text');
});
test('Blocks: headings, lists, tasks, quotes, code, tables', () => {
  const all = blocks('# Titel\nText\nweiter\n\n- eins\n  - tiefer\n- [x] zwei\n1. a\n2. b\n> zitiert\n> - drin\n```js\n# kein Titel\n\n**x**\n```\n---\n| A | B |\n|---|---|\n| 1 | 2 |');
  assert.deepEqual(all.map(x => x.type), ['head', 'p', 'list', 'list', 'quote', 'code', 'rule', 'table']);
  assert.equal(all[1].text, 'Text\nweiter'); assert.equal(all[2].items[0].sub[0].items[0].text, 'tiefer'); assert.equal(all[2].items[1].done, true); assert.equal(all[3].numbered, true);
  assert.equal(all[5].text, '# kein Titel\n\n**x**'); assert.equal(all[5].lang, 'js'); assert.deepEqual(all[7].rows, [['1', '2']]);
  assert.equal(blocks('#hashtag')[0].type, 'p'); assert.equal(blocks('```\noffen')[0].type, 'code');
  assert.ok(!hasMarkup('ganz normal, #tag und 3 * 4')); assert.ok(hasMarkup('**so**'));
  assert.equal(plainText('# T\n- [ ] **a**\n`b`'), 'T\n☐ a\nb');
  assert.equal(withoutCode('#ja `#nein`\n```c\n#include\n```\n#auch').replace(/\s+/g, ' ').trim(), '#ja #auch');
});
test('Deep nesting and long lines stay quick', () => {
  const t = performance.now();
  for (const s of ['>'.repeat(20000), '*a '.repeat(15000), '['.repeat(20000), '`'.repeat(20001), '**a'.repeat(9000), '_a'.repeat(15000), '~~a'.repeat(9000), Array.from({ length: 2000 }, (_, i) => ' '.repeat(i % 50) + '- x').join('\n'), '|'.repeat(20000)]) { const u = performance.now(); plainText(s); assert.ok(performance.now() - u < 400, `${s.slice(0, 6)} took ${Math.round(performance.now() - u)} ms`); }
  assert.ok(performance.now() - t < 2000);
});
test('Colours: nothing gets lost', () => {
  const js = 'const a = "x // y"; // Notiz\nreturn fetch(`u${a}`, 0x1F);', parts = colour(js, 'js'), of = k => parts.filter(x => x[1] === k).map(x => x[0]);
  assert.equal(parts.map(x => x[0]).join(''), js); assert.deepEqual(of('key'), ['const', 'return']); assert.deepEqual(of('note'), ['// Notiz']); assert.deepEqual(of('fn'), ['fetch']); assert.deepEqual(of('num'), ['0x1F']);
  for (const [s, lang] of [['def f(x):\n  """doc"""\n  return x # hm', 'python'], ['SELECT a FROM b -- x', 'sql'], ['.a { color: #fff; }', 'css'], ['<a href="x">b</a><!-- c -->', 'html'], ['+neu\n-alt\n@@ 1 @@', 'diff'], ['if [ $# -gt 0 ]; then echo "$x"; fi', 'bash'], ['irgendwas', 'klingonisch']]) {
    const p = colour(s, lang); assert.equal(p.map(x => x[0]).join(''), s, lang); if (lang !== 'klingonisch') assert.ok(p.some(x => x[1]), lang);
  }
});
