// Suche über alles. Der Zustand bleibt erhalten, damit man aus einem Treffer zur Liste zurückkommt.
import { noonOf } from '../core/jots.js';
import { normalize, words } from '../core/text.js';
import { avatar, copyText, fmtDay, fmtDuration, fmtWhen, h, icon, iconBtn, sheet } from './dom.js';
import { date, list as listed, t, tk, tn } from './lang.js';
import { chunked, live, plural } from './parts.js';
import { thumbnails } from './media.js';
import { highlight, snippet } from './richtext.js';
import { openViewer } from './viewer.js';

const TYPES = [['', tk('Alle')], ['image', tk('Bilder')], ['link', tk('Links')], ['file', tk('Dateien')], ['audio', tk('Audio')]];
const FIRST = 3;
const fresh = () => ({ query: '', type: '', conv: null, open: new Map(), scroll: 0, account: null });
let state = fresh();
/** Neue Suche beginnen, auf Wunsch gleich in einem Chat. */
export const resetSearch = (patch = {}) => { state = { ...fresh(), ...patch }; };

export function render(root, _params, ctx) {
  const { m } = ctx;
  if (state.account !== m.me.pubkey) resetSearch({ ...(!state.account && { conv: state.conv, query: state.query }), account: m.me.pubkey });
  const input = h('input', { class: 'input', type: 'search', value: state.query, placeholder: t('Nachrichten, Namen, #Threads'), 'aria-label': t('Suchen'), enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'off' });
  const filters = h('div', { class: 'chips filters', role: 'group', 'aria-label': t('Filter') }), count = h('p', { class: 'muted small count', role: 'status' }), results = h('div', { class: 'results' });
  let copy = null;
  const copyBtn = h('button', { class: 'btn plain small', hidden: true, onclick: () => copy?.() }, icon('copy'), t('Alle Treffer kopieren')), summary = h('div', { class: 'found-line' }, count, copyBtn);
  const scroller = h('div', { class: 'scroll' }, summary, results);
  root.append(h('header', { class: 'bar search-bar' }, iconBtn('back', t('Zurück'), () => ctx.back()), h('form', { class: 'grow', role: 'search', onsubmit: e => { e.preventDefault(); input.blur(); } }, input)), filters, scroller);
  const tiles = thumbnails(ctx);

  let timer, token = 0;
  const change = patch => { Object.assign(state, patch, { open: new Map(), scroll: 0 }); scroller.scrollTop = 0; drawFilters(); run(); };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => change({ query: input.value }), 120); });

  function drawFilters() {
    const conv = state.conv && m.conversation(state.conv);
    filters.replaceChildren(h('button', { class: 'chip', 'aria-pressed': String(!!conv), onclick: pickChat }, h('span', { class: 'ellipsis' }, conv ? conv.name : t('Alle Chats')), icon('down')),
      h('span', { class: 'divider' }), ...TYPES.map(([id, label]) => h('button', { class: 'chip', 'aria-pressed': String(state.type === id), onclick: () => change({ type: id }) }, t(label))));
  }
  function pickChat() {
    const row = (id, node, label) => [h('button', { class: 'row', onclick: () => { s.close(); change({ conv: id }); } }, node, h('span', { class: 'grow ellipsis' }, label), state.conv === id && icon('check')), normalize(label)];
    const rows = [row(null, h('span', { class: 'avatar sm plain' }, icon('search')), t('Alle Chats')), ...m.conversations().filter(c => c.last).map(c => row(c.id, avatar(c.id, c.name, { group: c.group, notes: c.notes, small: true }), c.name))];
    const find = h('input', { class: 'input', type: 'search', placeholder: t('Chat suchen'), 'aria-label': t('Chat suchen'), oninput: () => rows.forEach(([el, label]) => { el.hidden = !label.includes(normalize(find.value.trim())); }) });
    const s = sheet(h('div', { class: 'stack' }, rows.length > 9 && find, h('div', { class: 'rows' }, rows.map(r => r[0]))), { title: t('Wo suchen?') });
  }

  async function run() {
    const turn = ++token, { query, type, conv } = state, asked = words(query).length > 0;
    const found = asked ? await m.search(query, { conv, limit: Infinity }) : { conversations: [], messages: type ? await m.media({ conv, type }) : [], todos: [], diary: [] };
    if (turn !== token) return;
    const messages = !type || !asked ? found.messages : found.messages.filter(x => type === 'link' ? x.links.length : x.type === type);
    const conversations = type ? [] : found.conversations, own = type ? [] : [['todos', 'todo', t('To-dos'), found.todos], ['diary', 'diary', t('Tagebuch'), found.diary]].filter(x => x[3].length), groups = Map.groupBy(messages, x => x.conv);
    const some = asked ? plural(messages.length, 'Nachricht', 'Nachrichten') : plural(messages.length, 'Eintrag', 'Einträge');
    count.textContent = !asked && !type ? '' : listed([
      conversations.length && plural(conversations.length, 'Chat', 'Chats'), !type && found.todos.length && plural(found.todos.length, 'To-do', 'To-dos'), !type && found.diary.length && plural(found.diary.length, 'Tagebucheintrag', 'Tagebucheinträge'),
      messages.length && (groups.size > 1 ? tn(groups.size, '{what} in {n} Chat', '{what} in {n} Chats', { what: some }) : some)].filter(Boolean));
    const lines = asText(messages, own); copyBtn.hidden = !lines.n; copy = () => copyText(lines.text(), tn(lines.n, 'Ein Treffer kopiert', '{n} Treffer kopiert'));
    if (!messages.length && !conversations.length && !own.length) { results.replaceChildren(nothing(asked, query, type, conv)); return; }
    const parts = [conversations.length > 0 && people(conversations, query), ...own.map(x => mine(...x, query)), ...[...groups].map(([id, list]) => group(id, list, query))].filter(Boolean);
    results.replaceChildren(); stopChunks();
    stopChunks = chunked(results, parts, part => part, Math.max(20, state.scroll ? parts.length : 0));
    scroller.scrollTop = state.scroll;
  }
  let stopChunks = () => {};

  function nothing(asked, query, type, conv) {
    if (!asked && !type) return h('div', { class: 'empty' }, h('p', {}, t('Schon ein Teil eines Wortes genügt: „garten“ findet auch „Kindergarten“. Mehrere Wörter grenzen ein.')));
    const words = { query: query.trim(), type: t(TYPES.find(([id]) => id === type)[1]) };
    const text = !asked ? conv ? t('Noch keine Einträge unter {type} in diesem Chat.', words) : t('Noch keine Einträge unter {type}.', words)
      : type ? conv ? t('Nichts gefunden für „{query}“ unter {type} in diesem Chat.', words) : t('Nichts gefunden für „{query}“ unter {type}.', words)
        : conv ? t('Nichts gefunden für „{query}“ in diesem Chat.', words) : t('Nichts gefunden für „{query}“.', words);
    return h('div', { class: 'empty' }, h('p', {}, text),
      type || conv ? h('button', { class: 'btn', onclick: () => change({ type: '', conv: null }) }, t('Überall suchen')) : h('p', { class: 'small' }, t('Versuch es mit einem kürzeren Wortteil.')));
  }
  /** Alle Treffer als Text, auch die noch zugeklappten: je Chat eine Überschrift, darin von alt nach neu, wie man sie liest. */
  function asText(messages, own) {
    const at = ts => date(ts, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const line = x => {
      const kind = { audio: t('Sprachnachricht'), image: t('Bild'), file: t('Datei') }[x.type], tags = x.tags.filter(tag => !normalize(x.text).includes(`#${normalize(tag)}`)).map(tag => ` #${tag}`).join('');
      return `${at(x.ts)} ${x.mine ? t('Du') : m.displayName(x.from)}: ${kind ? `[${kind}${x.file?.name ? `: ${x.file.name}` : ''}]${x.said ? ` ${x.said}` : ''}` : x.text}${tags}`;
    };
    const useful = messages.filter(x => x.text || x.file), byChat = Map.groupBy(useful, x => x.conv);
    return { n: useful.length + own.reduce((n, x) => n + x[3].length, 0), text: () => [
      ...own.map(([path, , title, list]) => [title, ...(path === 'diary' ? list.toReversed() : list).map(x => x.day ? `${fmtDay(noonOf(x.day))}: ${x.text}` : `${x.done ? '☑' : '☐'} ${x.text}`)]),
      ...[...byChat].map(([id, list]) => [m.conversation(id).name, ...list.toReversed().map(line)])].map(x => x.join('\n')).join('\n\n') };
  }
  const people = (list, query) => {
    const all = state.open.has('people') ? list : list.slice(0, 5);
    return h('section', { class: 'hits' }, h('h2', { class: 'list-head' }, t('Kontakte und Gruppen')), all.map(c => h('a', { class: 'row', href: `#/chat/${c.id}` }, avatar(c.id, c.name, { group: c.group, notes: c.notes, small: true }),
      h('span', { class: 'grow' }, h('span', { class: 'block ellipsis' }, highlight(c.name, query)), c.group && h('span', { class: 'block ellipsis small muted' }, highlight(c.peers.map(p => m.displayName(p)).join(', '), query))))),
    all.length < list.length && more(t('Alle {n} zeigen', { n: list.length }), () => state.open.set('people', 1)));
  };
  const mine = (path, sign, title, list, query) => {
    const size = state.open.get(path) ?? FIRST;
    return h('section', { class: 'hits' }, h('a', { class: 'row hit-head', href: `#/${path}` }, h('span', { class: 'avatar sm plain' }, icon(sign)), h('h2', { class: 'grow ellipsis' }, title), h('span', { class: 'muted small' }, plural(list.length, 'Treffer', 'Treffer'))),
      list.slice(0, size).map(x => h('a', { class: `hit ${x.done ? 'done' : ''}`, href: `#/${path}/${x.id}` }, x.day && h('span', { class: 'line small muted' }, h('time', {}, fmtDay(noonOf(x.day)))), h('span', { class: 'hit-text' }, snippet(x.text, query)))),
      list.length > size && more(t('Alle {n} zeigen', { n: list.length }), () => state.open.set(path, Infinity)));
  };
  const more = (label, open) => h('button', { class: 'more', onclick: e => { state.scroll = scroller.scrollTop; open(e); run(); } }, label);

  function group(id, list, query) {
    const conv = m.conversation(id), size = state.open.get(id) ?? FIRST, rest = list.length - size;
    return h('section', { class: 'hits' },
      h('a', { class: 'row hit-head', href: `#/chat/${id}` }, avatar(id, conv.name, { group: conv.group, notes: conv.notes, small: true }), h('h2', { class: 'grow ellipsis' }, conv.name), h('span', { class: 'muted small' }, plural(list.length, 'Treffer', 'Treffer'))),
      list.slice(0, size).map(msg => hit(msg, list, query)),
      rest > 0 && more(rest > 100 ? t('100 weitere zeigen (von {n})', { n: list.length }) : t('Alle {n} zeigen', { n: list.length }), () => state.open.set(id, size + 100)));
  }
  function hit(msg, list, query) {
    const text = normalize(msg.text), tags = msg.tags.filter(tag => !text.includes(`#${normalize(tag)}`)).map(tag => `#${tag}`).join(' ');
    const label = { audio: `${t('Sprachnachricht')}${msg.file?.duration ? `, ${fmtDuration(msg.file.duration)}` : ''}`, image: t('Bild'), file: t('Datei') }[msg.type];
    const line = msg.file ? [label, msg.file.name && [' · ', highlight(msg.file.name, query)], msg.said && [': ', snippet(msg.said, query)]] : snippet(msg.text, query);
    const link = h('a', { class: 'hit', href: `#/chat/${msg.conv}/m/${msg.id}` },
      h('span', { class: 'line small muted' }, h('span', { class: 'grow ellipsis' }, msg.mine ? t('Du') : m.displayName(msg.from)), h('time', {}, fmtWhen(msg.ts))),
      h('span', { class: 'hit-text' }, line, tags && h('span', { class: 'hit-tags' }, ' ', highlight(tags, query))));
    if (msg.type !== 'image') return link;
    const pictures = list.filter(x => x.type === 'image');
    return h('div', { class: 'hit-picture' }, tiles.tile(msg, () => openViewer(ctx, pictures, pictures.indexOf(msg))), link);
  }

  drawFilters(); run();
  if (!state.query) input.focus();
  const off = live(ctx, ['message', 'todos', 'diary'], run, 400);
  scroller.addEventListener('scroll', () => { state.scroll = scroller.scrollTop; }, { passive: true });
  return () => { clearTimeout(timer); token++; off(); stopChunks(); tiles.stop(); };
}
