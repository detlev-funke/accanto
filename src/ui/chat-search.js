// Search within a chat: temporarily replaces the header and jumps from match to match.
import { inThread } from '../core/text.js';
import { h, iconBtn } from './dom.js';
import { t } from './lang.js';

export function createChatSearch({ m, id, tag, head, show, setQuery, restore }) {
  const self = { active: false, open, close };
  let hits = [], at = 0, timer;
  const input = h('input', { class: 'input', type: 'search', placeholder: t('Search this chat'), 'aria-label': t('Search this chat'), autocomplete: 'off', enterkeyhint: 'search', oninput: () => { clearTimeout(timer); timer = setTimeout(run, 150); } });
  const info = h('span', { class: 'small muted search-count', role: 'status' });
  const older = iconBtn('down', t('Older result'), () => step(1), { class: 'icon-btn up' }), newer = iconBtn('down', t('Newer result'), () => step(-1));

  async function run() {
    const query = input.value.trim();
    hits = query ? (await m.search(query, { conv: id, limit: 1000, wanted: () => self.active && query === input.value.trim() })).messages.filter(x => !tag || inThread(x.tags, tag)) : [];
    if (!self.active || query !== input.value.trim()) return;
    at = 0; setQuery(query); go();
  }
  function step(n) { if (hits.length) { at = (at + n + hits.length) % hits.length; go(); } }
  function go() {
    info.textContent = hits.length ? t('{n} of {max}', { n: at + 1, max: hits.length }) : input.value.trim() ? t('No results') : '';
    older.disabled = newer.disabled = hits.length < 2;
    if (hits.length) show(hits[at].id);
  }
  function open() {
    self.active = true;
    head.replaceChildren(iconBtn('close', t('Close search'), close), input, info, older, newer);
    go(); input.focus();
  }
  function close() { clearTimeout(timer); self.active = false; hits = []; input.value = ''; setQuery(''); restore(); }
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
  });
  return self;
}
