// Formatted messages: the tree from core/markdown.js as DOM, with colours for source code. Plus the strip of buttons for writing.
import { colour } from '../core/code.js';
import { blocks, inline } from '../core/markdown.js';
import { copyText, h, icon, iconBtn } from './dom.js';
import { t } from './lang.js';
import { highlight, richText } from './richtext.js';

/** o: { query, onTag } as in richText */
const line = (text, o) => inline(text).map(function draw(x) {
  if (x.type === 'text') return richText(x.text, o);
  if (x.type === 'code') return h('code', {}, highlight(x.text, o.query));
  if (x.type === 'link') return h('a', { class: 'msg-link', href: x.href, title: x.href, target: '_blank', rel: 'noopener noreferrer' }, highlight(x.text, o.query));
  return h({ bold: 'strong', italic: 'em', strike: 's' }[x.type], {}, x.sub.map(draw));
});

function codeBox({ text, lang }, { query, still }) {
  const parts = query ? highlight(text, query) : colour(text, lang).map(([s, kind]) => kind ? h('span', { class: `c-${kind}` }, s) : s);
  return h('figure', { class: 'code-box' }, (lang || !still) && h('figcaption', {}, h('span', { class: 'grow' }, lang), !still && iconBtn('copy', t('Copy code'), () => copyText(text))), h('pre', { tabIndex: still ? null : 0 }, h('code', {}, parts)));
}

/** still: preview while writing, nothing to press in it */
export const formatted = (text, o = {}) => h('div', { class: 'formatted' }, blocks(text).map(function draw(x) {
  if (x.type === 'code') return codeBox(x, o);
  if (x.type === 'head') return h(`h${x.level + 3}`, {}, line(x.text, o));
  if (x.type === 'rule') return h('hr');
  if (x.type === 'quote') return h('blockquote', {}, x.blocks.map(draw));
  if (x.type === 'table') return h('div', { class: 'table-box' }, h('table', {}, h('thead', {}, h('tr', {}, x.head.map(c => h('th', {}, line(c, o))))), h('tbody', {}, x.rows.map(r => h('tr', {}, r.map(c => h('td', {}, line(c, o))))))));
  if (x.type === 'list') return h(x.numbered ? 'ol' : 'ul', { start: x.numbered && x.start !== 1 ? x.start : null }, x.items.map(y => h('li', { class: y.done === undefined ? '' : 'task' }, y.done !== undefined && h('span', { class: `task-box ${y.done ? 'done' : ''}`, role: 'img', 'aria-label': y.done ? t('Done') : t('Open|To-do') }, y.done && icon('check')), h('div', {}, line(y.text, o), (y.sub ?? []).map(draw)))));
  return h('p', {}, line(x.text, o));
}));

// --- Writing ---
/** Put marks around the selection, or take them away again */
function wrap(field, mark) {
  const { selectionStart: a, selectionEnd: b, value } = field, n = mark.length;
  if (value.slice(a - n, a) === mark && value.slice(b, b + n) === mark) { field.setRangeText(value.slice(a, b), a - n, b + n); field.setSelectionRange(a - n, b - n); return; }
  field.setRangeText(`${mark}${value.slice(a, b)}${mark}`, a, b); field.setSelectionRange(a + n, b + n);
}
/** Put something before every line of the selection, or take it away again */
function prefix(field, make, known) {
  const { value } = field, a = value.lastIndexOf('\n', field.selectionStart - 1) + 1, end = value.indexOf('\n', field.selectionEnd), b = end < 0 ? value.length : end;
  const lines = value.slice(a, b).split('\n'), off = lines.every(x => known.test(x)), next = lines.map((x, i) => off ? x.replace(known, '') : make(i) + x).join('\n');
  field.setRangeText(next, a, b, 'end'); if (lines.length > 1) field.setSelectionRange(a, a + next.length);
}
function fence(field) {
  const { selectionStart: a, selectionEnd: b, value } = field, before = a && value[a - 1] !== '\n' ? '\n' : '', after = b < value.length && value[b] !== '\n' ? '\n' : '';
  field.setRangeText(`${before}\`\`\`\n${value.slice(a, b)}\n\`\`\`${after}`, a, b); const at = a + before.length + 4; field.setSelectionRange(at, at + b - a);
}
/** Is the cursor inside a code box that is still being written? Then Enter makes a new line. */
export const inFence = field => (field.value.slice(0, field.selectionStart).match(/^ {0,3}```/gm) ?? []).length % 2 === 1;

const KEYS = { b: '**', i: '*', e: '`' };
/** changed(): the text is different now */
export function createFormatBar(field, changed) {
  const doing = run => () => { field.focus(); run(); changed(); }, keep = { onpointerdown: e => e.preventDefault() };
  const letter = (text, label, cls, run) => h('button', { type: 'button', class: `icon-btn ${cls}`, 'aria-label': label, title: label, ...keep, onclick: doing(run) }, text);
  const el = h('div', { class: 'format-bar', role: 'toolbar', 'aria-label': t('Formatting'), hidden: true },
    letter('B', t('Bold'), 'f-bold', () => wrap(field, '**')), letter('I', t('Italic'), 'f-italic', () => wrap(field, '*')), letter('S', t('Struck through'), 'f-strike', () => wrap(field, '~~')),
    letter('`a`', t('Code'), 'f-code', () => wrap(field, '`')), iconBtn('code', t('Code box'), doing(() => fence(field)), keep),
    iconBtn('list', t('List'), doing(() => prefix(field, () => '- ', /^\s*[-*+] (?!\[)/)), keep), letter('1.', t('Numbered list'), '', () => prefix(field, i => `${i + 1}. `, /^\s*\d+\. /)),
    iconBtn('todo', t('Checklist'), doing(() => prefix(field, () => '- [ ] ', /^\s*[-*+] \[[ xX]\] /)), keep), letter('›', t('Quote'), 'f-quote', () => prefix(field, () => '> ', /^> ?/)));
  return { el, key(e) { const mark = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && KEYS[e.key.toLowerCase()]; if (!mark) return false; e.preventDefault(); wrap(field, mark); changed(); return true; } };
}
