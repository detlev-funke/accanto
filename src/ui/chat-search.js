// Suche innerhalb eines Chats: ersetzt vorübergehend die Kopfzeile und springt von Treffer zu Treffer.
import { h, iconBtn } from './dom.js';

export function createChatSearch({ m, id, tag, head, show, setQuery, restore }) {
  const self = { active: false, open, close };
  let hits = [], at = 0, timer;
  const input = h('input', { class: 'input', type: 'search', placeholder: 'In diesem Chat suchen', 'aria-label': 'In diesem Chat suchen', autocomplete: 'off', enterkeyhint: 'search', oninput: () => { clearTimeout(timer); timer = setTimeout(run, 150); } });
  const info = h('span', { class: 'small muted search-count', role: 'status' });
  const older = iconBtn('down', 'Älterer Treffer', () => step(1), { class: 'icon-btn up' }), newer = iconBtn('down', 'Neuerer Treffer', () => step(-1));

  async function run() {
    const query = input.value.trim();
    hits = query ? (await m.search(query, { conv: id, limit: 1000 })).messages.filter(x => !tag || x.tags.includes(tag)) : [];
    if (!self.active || query !== input.value.trim()) return;
    at = 0; setQuery(query); go();
  }
  function step(n) { if (hits.length) { at = (at + n + hits.length) % hits.length; go(); } }
  function go() {
    info.textContent = hits.length ? `${at + 1} von ${hits.length}` : input.value.trim() ? 'Keine Treffer' : '';
    older.disabled = newer.disabled = hits.length < 2;
    if (hits.length) show(hits[at].id);
  }
  function open() {
    self.active = true;
    head.replaceChildren(iconBtn('close', 'Suche schließen', close), input, info, older, newer);
    go(); input.focus();
  }
  function close() { clearTimeout(timer); self.active = false; hits = []; input.value = ''; setQuery(''); restore(); }
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
  });
  return self;
}
