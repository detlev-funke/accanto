// Suggest hashtags while “#…” is being typed in the input field. The selection is a bar above the field.
import { cleanTag, extractTags, normalize } from '../core/text.js';
import { h, icon, iconBtn } from './dom.js';
import { t, tn } from './lang.js';

const MOST = 12, LATEST = 8;
/** Is the cursor at the end of a hashtag that has been started? → { from, to, word } */
export function tagAt(text, caret) {
  const m = /(?:^|[\s(])#((?:[\p{L}\p{M}\p{N}_-][\p{L}\p{M}\p{N}_/-]*)?)$/u.exec(text.slice(0, caret));
  return m && !/^[\p{L}\p{M}\p{N}_/-]/u.test(text.slice(caret)) ? { from: caret - m[1].length - 1, to: caret, word: m[1] } : null;
}
/** Word beginnings before hits in the middle, otherwise the order stays. */
export function pickTags(all, word, skip = []) {
  const q = normalize(word.normalize('NFC')), hits = all.filter(x => x !== cleanTag(word) && !skip.includes(x) && normalize(x).includes(q));
  return [...hits.filter(x => normalize(x).startsWith(q)), ...hits.filter(x => !normalize(x).startsWith(q))].slice(0, MOST);
}

/** The same for people in a group: “@Be…” */
const nameAt = (text, caret) => { const m = /(?:^|[\s(])@([^\n@]{0,40})$/u.exec(text.slice(0, caret)); return m ? { from: caret - m[1].length - 1, to: caret, word: m[1] } : null; };
const TAGS = { at: tagAt, pick: (all, word, rest, own) => pickTags(all, word, [...extractTags(rest), ...own ? [own] : []]), text: x => `#${x}`, sign: 'hash', show: x => x, label: () => t('Hashtags to choose from'), said: n => tn(n, '{n} hashtag to choose from', '{n} hashtags to choose from') };
/** people: { id, name: goes into the text, label: what I call them } */
export const NAMES = {
  at: nameAt, text: p => `@${p.name}`, sign: 'user', show: p => p.label, label: () => t('People to mention'), said: n => tn(n, 'One suggestion', '{n} suggestions'),
  pick: (all, word) => { const q = normalize(word), starts = s => normalize(s).split(/\s+/).some((_, i, w) => w.slice(i).join(' ').startsWith(q)); return word && all.some(p => p.name.toLowerCase() === word.toLowerCase().trimEnd()) && /\s$/.test(word) ? [] : all.filter(p => starts(p.name) || starts(p.label)).slice(0, MOST); },
};
/** load() → all hashtags, the best matches first; own: the thread being written in; changed(): text was completed */
export function createTagTips({ field, load, own, changed, kind = TAGS }) {
  const list = h('div', { class: 'tag-tips', id: `tips-${Math.random().toString(36).slice(2)}`, role: 'listbox', 'aria-label': kind.label(), hidden: true }), said = h('p', { class: 'visually-hidden', role: 'status' });
  let all = null, at = null, shown = [], now = -1, shut = null;
  field.setAttribute('aria-autocomplete', 'list'); field.setAttribute('aria-controls', list.id);
  function mark(i) {
    now = i;
    [...list.children].forEach((x, n) => x.setAttribute('aria-selected', String(n === i)));
    if (i < 0) return field.removeAttribute('aria-activedescendant');
    field.setAttribute('aria-activedescendant', list.children[i].id); list.children[i].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function hide() { if (list.hidden) return; list.hidden = true; shown = []; said.textContent = ''; mark(-1); }
  function take(tag) {
    const space = /^\s/.test(field.value.slice(at.to)) ? '' : ' ';
    field.setRangeText(`${kind.text(tag)}${space}`, at.from, at.to, 'end');
    if (!space) field.setSelectionRange(field.selectionEnd + 1, field.selectionEnd + 1);
    hide(); field.focus(); changed();
  }
  function draw() {
    at = document.activeElement === field && field.selectionStart === field.selectionEnd ? kind.at(field.value, field.selectionStart) : null;
    if (!at) { all = null; shut = null; return hide(); }
    if (shut === at.from) return hide();
    if (!all) { const mine = all = []; load().then(tags => { if (all === mine) { all = tags; if (all.length) draw(); } }, () => {}); return; } // fresh once per hashtag
    const rest = field.value.slice(0, at.from) + field.value.slice(at.to), next = kind.pick(all, at.word, rest, own);
    if (!next.length) return hide();
    if (next.map(kind.text).join() === shown.map(kind.text).join() && !list.hidden) return;
    shown = next; list.hidden = false;
    list.replaceChildren(...shown.map((tag, i) => h('button', { type: 'button', role: 'option', id: `${list.id}-${i}`, class: 'chip thread', tabIndex: -1, 'aria-selected': 'false', onpointerdown: e => e.preventDefault(), onclick: () => take(tag) }, icon(kind.sign), h('span', { class: 'ellipsis' }, kind.show(tag)))));
    list.scrollLeft = 0; mark(-1); said.textContent = kind.said(shown.length);
  }
  /** true: the key was meant for the suggestions. */
  function key(e) {
    if (list.hidden || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return false;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) mark(now < 0 ? (step > 0 ? 0 : shown.length - 1) : (now + step + shown.length) % shown.length);
    else if (e.key === 'Escape') { shut = at.from; hide(); }
    else if (e.key === 'Tab' && !e.shiftKey || e.key === 'Enter' && now >= 0) take(shown[Math.max(now, 0)]);
    else return false;
    e.preventDefault(); return true;
  }
  const watch = () => { if (document.activeElement === field || !list.hidden) draw(); };
  document.addEventListener('selectionchange', watch); field.addEventListener('blur', hide);
  return { el: [list, said], draw, key, hide, destroy: () => document.removeEventListener('selectionchange', watch) };
}

/** The # button: a list of the hashtags used last, to tap into the message. load(): the latest first; insert(text): at the cursor */
export function createTagMenu({ field, load, own, insert }) {
  const list = h('div', { class: 'tag-menu', role: 'menu', 'aria-label': t('Hashtags to choose from'), hidden: true });
  const button = iconBtn('hash', t('Add a tag'), () => { if (list.hidden) open(); else close(); }, { 'aria-haspopup': 'menu', 'aria-expanded': 'false', onpointerdown: e => { if (document.activeElement === field) e.preventDefault(); } }); // the keyboard stays
  function close() { list.hidden = true; button.setAttribute('aria-expanded', 'false'); }
  function put(text) { close(); field.focus(); insert(`${/(^|[\s(])$/.test(field.value.slice(0, field.selectionStart)) ? '' : ' '}${text}`); }
  const item = (label, run) => h('button', { type: 'button', role: 'menuitem', class: 'row', onpointerdown: e => e.preventDefault(), onclick: run }, icon('hash'), h('span', { class: 'grow ellipsis' }, label));
  async function open() {
    const there = [...extractTags(field.value), own], tags = (await load().catch(() => [])).filter(x => !there.includes(x)).slice(0, LATEST);
    if (!tags.length) return put('#');
    list.replaceChildren(...tags.map(x => item(x, () => put(`#${x}${/^\s/.test(field.value.slice(field.selectionEnd)) ? '' : ' '}`))), item(t('New tag'), () => put('#')));
    list.lastChild.classList.add('new'); list.lastChild.firstChild.replaceWith(icon('plus'));
    list.hidden = false; button.setAttribute('aria-expanded', 'true');
  }
  const outside = e => { if (!list.hidden && !list.contains(e.target) && !button.contains(e.target)) close(); }, onKey = e => { if (!list.hidden && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); button.focus(); } };
  document.addEventListener('pointerdown', outside); document.addEventListener('keydown', onKey, true);
  return { el: list, button, close, destroy() { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', onKey, true); } };
}
