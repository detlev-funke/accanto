// Suche über alles. Der Zustand bleibt erhalten, damit man aus einem Treffer zur Liste zurückkommt.
import { normalize, words } from '../core/text.js';
import { avatar, fmtDuration, fmtWhen, h, icon, iconBtn, sheet } from './dom.js';
import { chunked, live, plural } from './parts.js';
import { thumbnails } from './media.js';
import { highlight, snippet } from './richtext.js';
import { openViewer } from './viewer.js';

const TYPES = [['', 'Alle'], ['image', 'Bilder'], ['link', 'Links'], ['file', 'Dateien'], ['audio', 'Audio']];
const FIRST = 3;
const fresh = () => ({ query: '', type: '', conv: null, open: new Map(), scroll: 0, account: null });
let state = fresh();
/** Neue Suche beginnen, auf Wunsch gleich in einem Chat. */
export const resetSearch = (patch = {}) => { state = { ...fresh(), ...patch }; };

export function render(root, _params, ctx) {
  const { m } = ctx;
  if (state.account !== m.me.pubkey) resetSearch({ conv: state.account ? null : state.conv, account: m.me.pubkey });
  const input = h('input', { class: 'input', type: 'search', value: state.query, placeholder: 'Nachrichten, Namen, #Threads', 'aria-label': 'Suchen', enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'off' });
  const filters = h('div', { class: 'chips filters', role: 'group', 'aria-label': 'Filter' }), count = h('p', { class: 'muted small count', role: 'status' }), results = h('div', { class: 'results' });
  const scroller = h('div', { class: 'scroll' }, count, results);
  root.append(h('header', { class: 'bar search-bar' }, iconBtn('back', 'Zurück', () => ctx.back()), h('form', { class: 'grow', role: 'search', onsubmit: e => { e.preventDefault(); input.blur(); } }, input)), filters, scroller);
  const tiles = thumbnails(ctx);

  let timer, token = 0;
  const change = patch => { Object.assign(state, patch, { open: new Map(), scroll: 0 }); scroller.scrollTop = 0; drawFilters(); run(); };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => change({ query: input.value }), 120); });

  function drawFilters() {
    const conv = state.conv && m.conversation(state.conv);
    filters.replaceChildren(h('button', { class: 'chip', 'aria-pressed': String(!!conv), onclick: pickChat }, h('span', { class: 'ellipsis' }, conv ? conv.name : 'Alle Chats'), icon('down')),
      h('span', { class: 'divider' }), ...TYPES.map(([id, label]) => h('button', { class: 'chip', 'aria-pressed': String(state.type === id), onclick: () => change({ type: id }) }, label)));
  }
  function pickChat() {
    const row = (id, node, label) => [h('button', { class: 'row', onclick: () => { s.close(); change({ conv: id }); } }, node, h('span', { class: 'grow ellipsis' }, label), state.conv === id && icon('check')), normalize(label)];
    const rows = [row(null, h('span', { class: 'avatar sm plain' }, icon('search')), 'Alle Chats'), ...m.conversations().filter(c => c.last).map(c => row(c.id, avatar(c.id, c.name, { group: c.group, small: true }), c.name))];
    const find = h('input', { class: 'input', type: 'search', placeholder: 'Chat suchen', 'aria-label': 'Chat suchen', oninput: () => rows.forEach(([el, label]) => { el.hidden = !label.includes(normalize(find.value.trim())); }) });
    const s = sheet(h('div', { class: 'stack' }, rows.length > 9 && find, h('div', { class: 'rows' }, rows.map(r => r[0]))), { title: 'Wo suchen?' });
  }

  async function run() {
    const mine = ++token, { query, type, conv } = state, asked = words(query).length > 0;
    const found = asked ? await m.search(query, { conv, limit: Infinity }) : { conversations: [], messages: type ? await m.media({ conv, type }) : [] };
    if (mine !== token) return;
    const messages = !type || !asked ? found.messages : found.messages.filter(x => type === 'link' ? x.links.length : x.type === type);
    const conversations = type ? [] : found.conversations, groups = Map.groupBy(messages, x => x.conv);
    count.textContent = !asked && !type ? '' : !messages.length && !conversations.length ? '' : [
      conversations.length && plural(conversations.length, 'Chat', 'Chats'),
      messages.length && `${plural(messages.length, asked ? 'Nachricht' : 'Eintrag', asked ? 'Nachrichten' : 'Einträge')}${groups.size > 1 ? ` in ${groups.size} Chats` : ''}`].filter(Boolean).join(' und ');
    if (!messages.length && !conversations.length) { results.replaceChildren(nothing(asked, query, type, conv)); return; }
    const parts = [conversations.length > 0 && people(conversations, query), ...[...groups].map(([id, list]) => group(id, list, query))].filter(Boolean);
    results.replaceChildren(); stopChunks();
    stopChunks = chunked(results, parts, part => part, Math.max(20, state.scroll ? parts.length : 0));
    scroller.scrollTop = state.scroll;
  }
  let stopChunks = () => {};

  function nothing(asked, query, type, conv) {
    if (!asked && !type) return h('div', { class: 'empty' }, h('p', {}, 'Schon ein Teil eines Wortes genügt: „garten“ findet auch „Kindergarten“. Mehrere Wörter grenzen ein.'));
    const label = TYPES.find(t => t[0] === type)[1];
    return h('div', { class: 'empty' }, h('p', {}, asked ? `Nichts gefunden für „${query.trim()}“${type ? ` unter ${label}` : ''}${conv ? ' in diesem Chat' : ''}.` : `Noch keine Einträge unter ${label}${conv ? ' in diesem Chat' : ''}.`),
      type || conv ? h('button', { class: 'btn', onclick: () => change({ type: '', conv: null }) }, 'Überall suchen') : h('p', { class: 'small' }, 'Versuch es mit einem kürzeren Wortteil.'));
  }
  const people = (list, query) => {
    const all = state.open.has('people') ? list : list.slice(0, 5);
    return h('section', { class: 'hits' }, h('h2', { class: 'list-head' }, 'Kontakte und Gruppen'), all.map(c => h('a', { class: 'row', href: `#/chat/${c.id}` }, avatar(c.id, c.name, { group: c.group, small: true }),
      h('span', { class: 'grow' }, h('span', { class: 'block ellipsis' }, highlight(c.name, query)), c.group && h('span', { class: 'block ellipsis small muted' }, highlight(c.peers.map(p => m.displayName(p)).join(', '), query))))),
    all.length < list.length && more(`Alle ${list.length} zeigen`, () => state.open.set('people', 1)));
  };
  const more = (label, open) => h('button', { class: 'more', onclick: e => { state.scroll = scroller.scrollTop; open(e); run(); } }, label);

  function group(id, list, query) {
    const conv = m.conversation(id), size = state.open.get(id) ?? FIRST, rest = list.length - size;
    return h('section', { class: 'hits' },
      h('a', { class: 'row hit-head', href: `#/chat/${id}` }, avatar(id, conv.name, { group: conv.group, small: true }), h('h2', { class: 'grow ellipsis' }, conv.name), h('span', { class: 'muted small' }, plural(list.length, 'Treffer', 'Treffer'))),
      list.slice(0, size).map(msg => hit(msg, list, query)),
      rest > 0 && more(rest > 100 ? `100 weitere zeigen (von ${list.length.toLocaleString('de')})` : `Alle ${list.length} zeigen`, () => state.open.set(id, size + 100)));
  }
  function hit(msg, list, query) {
    const text = normalize(msg.text), tags = msg.tags.filter(t => !text.includes(`#${normalize(t)}`)).map(t => `#${t}`).join(' ');
    const label = { audio: `Sprachnachricht${msg.file?.duration ? `, ${fmtDuration(msg.file.duration)}` : ''}`, image: 'Bild', file: 'Datei' }[msg.type];
    const line = msg.file ? [label, msg.file.name && [' · ', highlight(msg.file.name, query)]] : snippet(msg.text, query);
    const link = h('a', { class: 'hit', href: `#/chat/${msg.conv}/m/${msg.id}` },
      h('span', { class: 'line small muted' }, h('span', { class: 'grow ellipsis' }, msg.mine ? 'Du' : m.displayName(msg.from)), h('time', {}, fmtWhen(msg.ts))),
      h('span', { class: 'hit-text' }, line, tags && h('span', { class: 'hit-tags' }, ' ', highlight(tags, query))));
    if (msg.type !== 'image') return link;
    const pictures = list.filter(x => x.type === 'image');
    return h('div', { class: 'hit-picture' }, tiles.tile(msg, () => openViewer(ctx, pictures, pictures.indexOf(msg))), link);
  }

  drawFilters(); run();
  if (!state.query) input.focus();
  const off = live(ctx, ['message'], run, 400);
  scroller.addEventListener('scroll', () => { state.scroll = scroller.scrollTop; }, { passive: true });
  return () => { clearTimeout(timer); token++; off(); stopChunks(); tiles.stop(); };
}
