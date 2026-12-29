// Emoji-Auswahl mit Suche. Die Daten (~100 KB) kommen erst beim ersten Öffnen.
import { normalize, words } from '../core/text.js';
import { h, icon } from './dom.js';
import { lang, t } from './lang.js';
import { plural } from './parts.js';

const KEY = 'accanto-emoji';
const NAMES = ['da', 'de', 'en', 'es', 'et', 'fi', 'fr', 'hu', 'it', 'lt', 'nb', 'nl', 'pl', 'pt', 'ru', 'sv', 'uk']; // Namen und Suchwörter gibt es in diesen Sprachen, sonst englisch (dev/build-emoji.mjs)
let data;
const load = () => data ??= fetch(new URL(`../data/emoji-${NAMES.includes(lang()) ? lang() : 'en'}.json`, import.meta.url)).then(r => { if (!r.ok) throw new Error(`Status ${r.status}`); return r.json(); })
  .then(groups => groups.map(({ g, e }) => ({ name: t(g), items: e.map(([emoji, text]) => ({ emoji, text, find: normalize(text) })) })))
  .catch(e => { data = null; throw e; });

const recent = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { return []; } };
function remember(emoji) {
  try { localStorage.setItem(KEY, JSON.stringify([emoji, ...recent().filter(e => e !== emoji)].slice(0, 24))); } catch { /* privater Modus */ }
}

/** Ganze Wörter vor Wortanfängen vor Wortteilen, Namen vor Schlagwörtern: „sonne“ zeigt erst die Sonne, dann die Sonnenblume. */
function find(groups, query) {
  const terms = words(query);
  const score = (text, w) => { const i = ` ${text} `.indexOf(` ${w} `); if (i >= 0) return i ? 1 : 0; return text.startsWith(w) ? 2 : text.includes(` ${w}`) ? 3 : text.includes(w) ? 5 : Infinity; };
  const rank = item => terms.reduce((n, w) => n + score(item.find, w), 0);
  return groups.flatMap(g => g.items).map(item => ({ item, r: rank(item) })).filter(x => x.r < Infinity).sort((a, b) => a.r - b.r).map(x => x.item);
}

/** Tafel zum Einbetten; onPick(emoji) je Auswahl. */
export function emojiPanel(onPick) {
  const body = h('div', { class: 'emoji-body' }), tabs = h('div', { class: 'emoji-tabs chips', role: 'group', 'aria-label': t('Categories') });
  const input = h('input', { class: 'input', type: 'search', placeholder: t('Search emoji'), 'aria-label': t('Search emoji'), autocomplete: 'off', enterkeyhint: 'search' });
  const key = ({ emoji, text }, i) => h('button', { type: 'button', tabindex: i ? '-1' : '0', 'data-emoji': emoji, 'aria-label': text ? `${emoji} ${text.split(' ').slice(0, 4).join(' ')}` : emoji, title: text ?? null }, emoji);
  const section = (name, items) => h('section', { 'aria-label': name }, h('h3', {}, name), h('div', { class: 'emoji-grid' }, items.map(key)));

  const show = async () => {
    let groups;
    try { groups = await load(); } catch { body.replaceChildren(h('div', { class: 'empty' }, h('p', {}, t('Couldn’t load the emoji.')), h('button', { type: 'button', class: 'btn', onclick: show }, icon('retry'), t('Try again')))); return; }
    const query = input.value.trim();
    tabs.hidden = !!query;
    if (query) {
      const hits = find(groups, query).slice(0, 120);
      return body.replaceChildren(hits.length ? section(plural(hits.length, 'result', 'results'), hits) : h('p', { class: 'empty' }, t('No emoji for “{query}”.', { query })));
    }
    const last = recent(), sections = [...(last.length ? [[t('Recent'), last.map(emoji => ({ emoji }))]] : []), ...groups.map(g => [g.name, g.items])].map(([n, items]) => section(n, items));
    body.replaceChildren(...sections);
    tabs.replaceChildren(...sections.map(s => h('button', { type: 'button', class: 'chip', onclick: () => { body.scrollTop = s.offsetTop - body.offsetTop; } }, s.getAttribute('aria-label'))));
  };

  input.addEventListener('input', show);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); if (input.value.trim()) body.querySelector('[data-emoji]')?.click(); } });
  body.addEventListener('click', e => { const emoji = e.target.closest('[data-emoji]')?.dataset.emoji; if (emoji) { remember(emoji); onPick(emoji); } });
  // Eine Tabulator-Station je Kategorie, darin mit den Pfeiltasten.
  body.addEventListener('keydown', e => {
    const now = e.target.closest('[data-emoji]'), step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!now || !(step || ['ArrowUp', 'ArrowDown'].includes(e.key))) return;
    e.preventDefault();
    const all = [...body.querySelectorAll('[data-emoji]')], i = all.indexOf(now);
    const next = step ? all[i + step] : e.key === 'ArrowDown' ? all.slice(i).find(b => b.offsetTop > now.offsetTop && b.offsetLeft >= now.offsetLeft) : all.slice(0, i).findLast(b => b.offsetTop < now.offsetTop && b.offsetLeft <= now.offsetLeft);
    next?.focus();
  });
  show();
  return h('div', { class: 'emoji-panel' }, input, tabs, body);
}
