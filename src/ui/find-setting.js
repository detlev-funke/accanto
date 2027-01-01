// Search in the settings. It reads the very pages it leads to, so every switch is found in every language without keeping a list.
import { normalize, words } from '../core/text.js';
import { h, icon } from './dom.js';
import { t } from './lang.js';
import { highlight, snippet } from './richtext.js';

// The hits themselves are still on screen for a moment when the page changes.
const SPOTS = 'section, .row, .field, .symbol-row, input[aria-label]', HINT = '.small, p', SKIP = '[hidden], .member, .server, .setting-search';
const TEXT = 'p, .chip, .btn:not(form .btn)';
const flat = text => text.replace(/\s+/g, ' ').trim();
/** Text of a row without its explanation */
function nameOf(el) {
  const copy = (el.querySelector('.grow') ?? el).cloneNode(true); copy.querySelectorAll('.small, svg, input, button').forEach(x => x.remove());
  return flat(copy.textContent);
}
/** Everything on a page that has a name: { el, name, hint, under: heading above it } */
export function spots(root) {
  return [...root.querySelectorAll(SPOTS)].filter(el => !el.closest(SKIP)).map(el => {
    const under = el.parentElement.closest('section')?.querySelector(':scope > h2')?.textContent ?? '';
    if (el.matches('section')) { const own = [...el.querySelectorAll(TEXT)].filter(x => !x.closest('.row, [hidden]')); return { el, name: flat(el.querySelector(':scope > h2')?.textContent ?? ''), hint: own.map(x => flat(x.textContent)).join(' · '), under: '' }; }
    if (el.matches('input')) return { el, name: el.getAttribute('aria-label'), hint: '', under };
    return { el, name: el.matches('.field') ? flat(el.querySelector('label, span')?.textContent ?? '') : nameOf(el), hint: flat([...el.querySelectorAll(HINT)].map(x => x.textContent).join(' ')), under };
  }).filter(x => x.name);
}

/** What a page says without a heading belongs to the page itself. */
const loose = root => [...root.querySelectorAll(TEXT)].filter(x => !x.closest('.row, section, [hidden]')).map(x => flat(x.textContent)).join(' · ');

/** What fits, best first: { name, hint, under, title }. Headings only help along, otherwise a whole page would match. */
export function rank(all, query) {
  const want = words(query); if (!want.length) return [];
  const seen = new Set();
  return all.map(x => {
    const name = normalize(x.name), hint = normalize(x.hint ?? ''), around = normalize(`${x.under ?? ''} ${x.title ?? ''}`), own = want.filter(w => name.includes(w) || hint.includes(w));
    if (!own.length || !want.every(w => own.includes(w) || around.includes(w))) return null;
    const inName = own.every(w => name.includes(w));
    return { ...x, inName, score: !inName ? 3 : name.startsWith(want[0]) ? 0 : name.split(/[^\p{L}\p{N}]+/u).some(part => part.startsWith(want[0])) ? 1 : 2 };
  }).filter(Boolean).sort((a, b) => a.score - b.score).filter(x => { const id = `${x.name}\n${x.hint}`; return !seen.has(id) && seen.add(id); }); // the same switch on two pages: once is enough
}

const mark = el => { el.classList.add('spot'); setTimeout(() => el.classList.remove('spot'), 2200); };
/** Scroll to the place and make it stand out briefly. Some pages only fill up after a moment. */
function point(path, name, tries = 15) {
  if (location.hash.replace(/^#\/?/, '') !== path) return tries > 0 ? void setTimeout(point, 100, path, name, tries - 1) : undefined;
  const el = spots(document.getElementById('main')).find(x => x.name === name)?.el;
  if (!el) return tries > 0 ? void setTimeout(point, 100, path, name, tries - 1) : undefined;
  const spot = el.matches('input') ? el.closest('form, label') ?? el : el;
  spot.scrollIntoView({ block: el.matches('section') ? 'start' : 'center' }); mark(spot);
  (spot.matches('a, button') ? spot : spot.querySelector('input[type=checkbox], input[type=radio], a, button'))?.focus({ preventScroll: true });
}

// Coming back from a hit, the search is still there; going anywhere else ends it.
let kept = null;
globalThis.addEventListener?.('hashchange', () => { const path = location.hash.replace(/^#\/?/, ''); if (kept && path !== 'settings' && path !== kept.path) kept = null; });

/**
 * pages: () => [{ path, icon, title, build: () => { body, off } }], or { icon, title, hint, here: element } for something on the overview itself; rest: what makes way for the hits; built: called once the pages were put together.
 * → { el, off }
 */
export function settingSearch(ctx, { pages, rest, built }) {
  const hits = h('div', { class: 'rows' }), none = h('p', { class: 'muted', role: 'status', hidden: true });
  const input = h('input', { class: 'input', type: 'search', placeholder: t('Search settings'), 'aria-label': t('Search settings'), enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  let ready = null, late;
  const prepare = () => ready ??= pages().map(page => {
    if (page.here) return { ...page, root: h('div') };
    try { const { body, off } = page.build(); return { ...page, off, root: h('div', {}, body) }; } catch (e) { console.warn('Settings search', page.path, e.message); return { ...page, root: h('div') }; }
  });
  const open = ({ path, name, here }) => {
    if (here) { input.value = ''; draw(); mark(here); return here.querySelector('select, button')?.focus({ preventScroll: true }); }
    kept = { path, query: input.value }; ctx.go(path); if (name) point(path, name); };
  function draw() {
    const query = input.value.trim(); rest.hidden = !!query; hits.hidden = !query; none.hidden = true;
    if (!query) return hits.replaceChildren();
    if (!ready) { prepare(); built?.(); late = setTimeout(draw, 400); }
    const all = ready.flatMap(({ path, icon: sign, title, hint, here, root }) => [{ path, sign, here, name: title, hint: hint ?? loose(root) }, ...spots(root).map(x => ({ ...x, path, sign, title }))]), found = rank(all, query);
    hits.replaceChildren(...found.map(x => h('button', { type: 'button', class: 'row', onclick: () => open({ path: x.path, name: x.title && x.name, here: x.here }) }, icon(x.sign), h('span', { class: 'grow' }, highlight(x.name, query),
      x.title && h('span', { class: 'block muted small' }, x.title), !x.inName && h('span', { class: 'block muted small' }, snippet(x.hint, query, 90))), icon('next'))));
    none.hidden = found.length > 0; if (!found.length) none.textContent = t('Nothing found for “{query}”.', { query });
  }
  input.addEventListener('input', draw);
  const el = h('div', { class: 'stack setting-search' }, h('form', { role: 'search', onsubmit: e => { e.preventDefault(); input.blur(); } }, input), none, hits);
  if (kept) { input.value = kept.query; kept = null; draw(); } else hits.hidden = true;
  return { el, off() { clearTimeout(late); ready?.forEach(page => page.off?.()); } };
}
