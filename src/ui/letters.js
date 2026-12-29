// Was manche Schriften mit ihren Buchstaben machen: hüpfen, lauter werden, zittern, absinken, kippen. Der Text selbst bleibt, wie er ist: Vorlesen, Suchen und Kopieren gehen wie immer.
import { styleOf } from '../core/styles.js';
import { h } from './dom.js';

const R = [0, 3, -2, 4, -3, 1, -4, 2], r = i => R[i % 8], LONGEST = 600; // Zeichen; dahinter bleibt es bei der Schrift allein
const PLAIN = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Common}\p{Script=Inherited}]+$/u, LETTER = /^\p{L}/u; // Arabisch und andere verbinden ihre Buchstaben
const CUT = ['abril-fatface', 'special-elite', 'bungee', 'permanent-marker', 'luckiest-guy', 'chewy', 'limelight'].map(f => f.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' '));
const CHIPS = [['#fff', '#b3241a'], ['#222', '#f3e3a2'], ['#fff', '#222'], ['#222', '#fff'], ['#fff', '#1f5fa8'], ['#222', '#f7b9c4']];
const move = (x, y, turn) => ({ transform: `translate(${x.toFixed(3)}em, ${y.toFixed(3)}em) rotate(${turn.toFixed(1)}deg)` });
const swap = (c, up) => { const x = up ? c.toUpperCase() : c.toLowerCase(); return x.length === c.length ? x : c; }; // ß bleibt ß

/** (Buchstabe, Stelle, Länge) → [Buchstabe, Aussehen, Klasse] */
const EFFECTS = {
  laut: (c, i, n) => [c, { fontSize: `${(.85 + .65 * Math.max(0, 1 - (n - 1 - i) / Math.min(n, 40))).toFixed(2)}em` }],
  zittern: (c, i) => [c, move(r(i) * .008, r(i * 5) * .016, r(i * 3) * 1.3)],
  welle: (c, i) => [c, move(0, Math.sin(i * .75) * .12, Math.cos(i * .75) * 5)],
  sinken: (c, i) => [c, { ...move(0, Math.min(.28, i * .012), i % 5 === 4 ? 7 : 0), opacity: Math.max(.72, 1 - i * .012).toFixed(2) }],
  huepfen: (c, i, n, k) => [c, move(0, k % 2 ? -.09 : .03, r(i * 3) * 1.4)],
  schnipsel: (c, i) => !LETTER.test(c) ? [c, {}] : [i % 3 ? c : swap(c, true), { ...move(0, 0, r(i * 3) * 1.3), fontFamily: `'Msg ${CUT[i * 5 % 7]}', var(--body)`, color: CHIPS[(i * 5 + 1) % 6][0], background: CHIPS[(i * 5 + 1) % 6][1] }, 'cut'],
  kippen: null, // ganze Wörter, macht css/decos.css
};
const graphemes = globalThis.Intl?.Segmenter ? s => Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), x => x.segment) : s => [...s];

/** el: Element mit dem Text einer Nachricht. Links und Hashtags bleiben, wie sie sind. */
export function dressLetters(el, style) {
  const { fx } = styleOf(style?.id);
  if (!fx) return;
  const nodes = [], walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) if (!walk.currentNode.parentElement.closest('a, button, h3') && walk.currentNode.data.trim()) nodes.push(walk.currentNode);
  const total = nodes.reduce((n, x) => n + x.data.replace(/\s/g, '').length, 0);
  let i = 0, k = 0; // k zählt nur Buchstaben
  for (const node of nodes) {
    if (i > LONGEST) break;
    const parts = node.data.split(/(\s+)/).filter(Boolean).map(word => {
      if (/^\s/.test(word) || !PLAIN.test(word)) return word;
      if (!EFFECTS[fx]) return h('span', { class: 'w' }, word);
      const letters = graphemes(word).map(c => {
        const [text, look, cls] = EFFECTS[fx](c, i++, total, LETTER.test(c) ? k++ : k), box = h('i', { class: cls ?? '' }, text);
        Object.assign(box.style, look);
        return box;
      });
      return letters.length > 16 ? letters : h('span', { class: 'w' }, letters);
    });
    node.replaceWith(h('span', { class: `fx fx-${fx}`, 'aria-hidden': 'true' }, parts.flat()), h('span', { class: 'visually-hidden fx-text' }, node.data));
  }
}
