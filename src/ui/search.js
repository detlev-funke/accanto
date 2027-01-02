// Search across everything. The state is kept so that you can get back from a hit to the list.
import { plainText } from '../core/markdown.js';
import { noonOf } from '../core/jots.js';
import { bounds, SPANS } from '../core/span.js';
import { normalize, words } from '../core/text.js';
import { avatar, copyText, fmtDay, fmtDuration, fmtWhen, h, icon, iconBtn, sheet } from './dom.js';
import { date, dateRange, firstDay, list as listed, num, t, tk, tn } from './lang.js';
import { chunked, live, plural } from './parts.js';
import { thumbnails } from './media.js';
import { highlight, snippet } from './richtext.js';
import { openViewer } from './viewer.js';

const TYPES = [['', tk('All')], ['image', tk('Photos')], ['link', tk('Links')], ['file', tk('Files')], ['audio', tk('Audio')]];
const TIMES = { today: tk('Today'), yesterday: tk('Yesterday'), week: tk('This week'), lastweek: tk('Last week'), month: tk('This month'), lastmonth: tk('Last month'), year: tk('This year') };
const FIRST = 3;
const windowOf = span => bounds(span, { firstDay: firstDay() });
/** “21–27 Dec”; the year only if it is not the current one */
function days(span) {
  const { from, to } = windowOf(span), last = to - 43_200, year = ts => new Date(ts * 1000).getFullYear(), now = new Date().getFullYear(), own = [from, last].every(ts => !Number.isFinite(ts) || year(ts) === now), opts = { day: 'numeric', month: 'short', ...(!own && { year: 'numeric' }) };
  return from === -Infinity ? t('until {day}', { day: date(last, opts) }) : to === Infinity ? t('from {day}', { day: date(from, opts) }) : dateRange(from, last, opts);
}
const spanName = span => typeof span === 'string' ? t(TIMES[span]) : days(span);
const fresh = () => ({ query: '', type: '', conv: null, span: null, open: new Map(), scroll: 0, account: null });
let state = fresh();
/** Start a new search, directly in one chat if wanted. */
export const resetSearch = (patch = {}) => { state = { ...fresh(), ...patch }; };

export function render(root, _params, ctx) {
  const { m } = ctx;
  if (state.account !== m.me.pubkey) resetSearch({ ...(!state.account && { conv: state.conv, query: state.query }), account: m.me.pubkey });
  const input = h('input', { class: 'input', type: 'search', value: state.query, placeholder: t('Messages, names, #threads'), 'aria-label': t('Search'), enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'off' });
  const filters = h('div', { class: 'chips filters', role: 'group', 'aria-label': t('Filter') }), count = h('p', { class: 'muted small count', role: 'status' }), results = h('div', { class: 'results' });
  const tools = h('div', { class: 'found-tools' }), summary = h('div', { class: 'found-line' }, count, tools);
  const scroller = h('div', { class: 'scroll' }, summary, results);
  root.append(h('header', { class: 'bar search-bar' }, iconBtn('back', t('Back'), () => ctx.back()), h('form', { class: 'grow', role: 'search', onsubmit: e => { e.preventDefault(); input.blur(); } }, input)), filters, scroller);
  const tiles = thumbnails(ctx);

  let timer, token = 0;
  let picked = null, boxes = [], all = [], total = ''; // picked: IDs of the ticked hits, null: nothing is being selected; boxes: { el, ids, sum } for redrawing
  const change = patch => { picked = null; Object.assign(state, patch, { open: new Map(), scroll: 0 }); scroller.scrollTop = 0; drawFilters(); run(); };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => change({ query: input.value }), 120); });

  function drawFilters() {
    const conv = state.conv && m.conversation(state.conv);
    filters.replaceChildren(h('button', { class: 'chip', 'aria-pressed': String(!!conv), onclick: pickChat }, h('span', { class: 'ellipsis' }, conv ? conv.name : t('All chats')), icon('down')),
      h('button', { class: 'chip', 'aria-pressed': String(!!state.span), onclick: pickSpan }, h('span', { class: 'ellipsis' }, state.span ? spanName(state.span) : t('Any time')), icon('down')),
      h('span', { class: 'divider' }), ...TYPES.map(([id, label]) => h('button', { class: 'chip', 'aria-pressed': String(state.type === id), onclick: () => change({ type: id }) }, t(label))));
  }
  function pickChat() {
    const row = (id, node, label) => [h('button', { class: 'row', onclick: () => { s.close(); change({ conv: id }); } }, node, h('span', { class: 'grow ellipsis' }, label), state.conv === id && icon('check')), normalize(label)];
    const rows = [row(null, h('span', { class: 'avatar sm plain' }, icon('search')), t('All chats')), ...m.conversations().filter(c => c.last).map(c => row(c.id, avatar(c.id, c.name, { group: c.group, notes: c.notes, small: true }), c.name))];
    const find = h('input', { class: 'input', type: 'search', placeholder: t('Search chats'), 'aria-label': t('Search chats'), oninput: () => rows.forEach(([el, label]) => { el.hidden = !label.includes(normalize(find.value.trim())); }) });
    const s = sheet(h('div', { class: 'stack' }, rows.length > 9 && find, h('div', { class: 'rows' }, rows.map(r => r[0]))), { title: t('Where to look?') });
  }

  function pickSpan() {
    const { span } = state, custom = span && typeof span === 'object' ? span : null, pick = x => { s.close(); change({ span: x }); };
    const row = (x, label, hint) => h('button', { class: 'row', 'aria-pressed': String(span === x), onclick: () => pick(x) }, h('span', { class: 'grow' }, label, hint && h('span', { class: 'block muted small' }, hint)), span === x && icon('check'));
    const day = (label, value) => { const field = h('input', { type: 'date', class: 'input', value: value ?? '', oninput: () => { use.disabled = !from.value && !to.value; } }); return [field, h('label', { class: 'field' }, h('span', {}, label), field)]; };
    const [from, fromEl] = day(t('From'), custom?.from), [to, toEl] = day(t('To'), custom?.to), use = h('button', { class: 'btn primary wide', disabled: !custom }, t('Use this'));
    const s = sheet(h('div', { class: 'stack' }, h('div', { class: 'rows' }, row(null, t('Any time')), SPANS.map(x => row(x, t(TIMES[x]), days(x)))),
      h('form', { class: 'stack own-span', onsubmit: e => { e.preventDefault(); if (from.value || to.value) pick({ from: from.value, to: to.value }); } }, h('h3', {}, t('Custom range')), h('div', { class: 'from-to' }, fromEl, toEl), use)), { title: t('From when?') });
  }

  async function run() {
    const turn = ++token, { query, type, conv, span } = state, asked = words(query).length > 0, time = span ? windowOf(span) : {}, any = !type && !asked && !span;
    const found = !type || asked ? await m.search(query, { conv, limit: Infinity, ...time, wanted: () => turn === token }) : { conversations: [], messages: await m.media({ conv, type, ...time }), todos: [], diary: [], health: [] };
    if (turn !== token) return;
    const messages = !type || !asked ? found.messages : found.messages.filter(x => type === 'link' ? x.links.length : x.type === type);
    const conversations = type ? [] : found.conversations, own = type ? [] : [['todos', 'todo', t('To-dos'), found.todos], ['diary', 'diary', t('Diary'), found.diary], ['health', 'pulse', t('Health'), found.health]].filter(x => x[3].length), groups = Map.groupBy(messages, x => x.conv);
    const some = asked || !type ? plural(messages.length, 'message', 'messages') : plural(messages.length, 'item', 'items');
    total = any ? '' : listed([
      conversations.length && plural(conversations.length, 'chat', 'chats'), !type && found.todos.length && plural(found.todos.length, 'to-do', 'to-dos'), !type && found.diary.length && plural(found.diary.length, 'diary entry', 'diary entries'), !type && found.health.length && plural(found.health.length, 'health entry', 'health entries'),
      messages.length && (groups.size > 1 ? tn(groups.size, '{what} in {n} chat', '{what} in {n} chats', { what: some }) : some)].filter(Boolean));
    const useful = messages.filter(copyable);
    all = [...own.flatMap(x => x[3]), ...useful].map(x => x.id); boxes = [];
    drawTools = () => {
      const n = picked ? all.filter(id => picked.has(id)).length : all.length, small = (label, onclick, props) => h('button', { type: 'button', class: 'btn plain small', onclick, ...props }, label);
      const copy = async () => { const chosen = x => !picked || picked.has(x.id); await copyText(asText(useful.filter(chosen), own.map(([a, b, c, list]) => [a, b, c, list.filter(chosen)]).filter(x => x[3].length)), tn(n, 'One result copied', '{n} results copied')); if (picked) pick(null); };
      count.textContent = picked ? t('{n} of {all} selected', { n: num(n), all: num(all.length) }) : total; summary.classList.toggle('picking', !!picked);
      const focus = [...tools.children].indexOf(document.activeElement);
      tools.replaceChildren(...!all.length ? [] : picked ? [small(n < all.length ? t('All') : t('None'), () => { picked = new Set(n < all.length ? all : []); paint(); }), small([icon('copy'), t('Copy')], copy, { disabled: !n }), iconBtn('close', t('Stop selecting'), () => pick(null))]
        : [all.length > 1 && small(t('Select'), () => pick(new Set(all))), small([icon('copy'), all.length > 1 ? t('Copy all') : t('Copy')], copy)].filter(Boolean));
      if (focus >= 0) tools.children[Math.min(focus, tools.children.length - 1)]?.focus({ preventScroll: true });
    };
    if (!messages.length && !conversations.length && !own.length) { results.replaceChildren(nothing(asked, state)); drawTools(); return; }
    const parts = [conversations.length > 0 && !picked && people(conversations, query), ...own.map(x => mine(...x, query)), ...[...groups].map(([id, list]) => group(id, list, query))].filter(Boolean);
    paint(); results.replaceChildren(); stopChunks();
    stopChunks = chunked(results, parts, part => part, Math.max(20, state.scroll ? parts.length : 0));
    scroller.scrollTop = state.scroll;
  }
  let stopChunks = () => {}, drawTools = () => {};

  // --- Selecting what is copied: everything at first, can be deselected one by one or per chat ---
  const copyable = x => !!(x.text || x.file);
  const pick = set => { state.scroll = scroller.scrollTop; picked = set; run(); };
  function paint() {
    for (const { el, ids, sum } of boxes) { const n = ids.filter(id => picked?.has(id)).length; el.setAttribute('aria-checked', !n ? 'false' : n === ids.length ? 'true' : 'mixed'); if (sum) sum.textContent = t('{n} of {all}', { n: num(n), all: num(ids.length) }); }
    drawTools();
  }
  const tick = () => h('span', { class: 'tick' }, icon('check'));
  /** Row for ticking instead of opening */
  function box(ids, props, ...children) {
    const el = h('button', { type: 'button', role: 'checkbox', ...props, onclick: () => { const on = ids.every(id => picked.has(id)); for (const id of ids) if (on) picked.delete(id); else picked.add(id); paint(); } }, children);
    boxes.push({ el, ids, sum: el.querySelector('.sum') }); return el;
  }
  /** Heading of a chat: leads there, while selecting it ticks or unticks everything below it */
  const head = (list, href, face, title) => { const ids = list.filter(copyable).map(x => x.id), name = h('h2', { class: 'grow ellipsis' }, title); return picked && ids.length ? h('h2', { class: 'hit-pick' }, box(ids, { class: 'row hit-head' }, tick(), h('span', { class: 'grow ellipsis' }, title), h('span', { class: 'muted small sum' }))) : h('a', { class: 'row hit-head', href }, face, name, h('span', { class: 'muted small' }, plural(list.length, 'result', 'results'))); };
  const line = (x, href, cls, ...children) => picked && copyable(x) ? box([x.id], { class: cls }, tick(), ...children) : h('a', { class: cls, href }, children);

  function nothing(asked, { query, type, conv, span }) {
    if (!asked && !type && !span) return h('div', { class: 'empty' }, h('p', {}, t('Part of a word is enough: “ball” also finds “football”. Add more words to narrow it down.')));
    const words = { query: query.trim(), type: t(TYPES.find(([id]) => id === type)[1]) };
    const text = !asked && !type ? t('There’s nothing from this time.') : !asked ? conv ? t('Nothing under {type} in this chat yet.', words) : t('Nothing under {type} yet.', words)
      : type ? conv ? t('Nothing found for “{query}” under {type} in this chat.', words) : t('Nothing found for “{query}” under {type}.', words)
        : conv ? t('Nothing found for “{query}” in this chat.', words) : t('Nothing found for “{query}”.', words);
    return h('div', { class: 'empty' }, h('p', {}, text), span && h('p', { class: 'small' }, t('Time range: {span}', { span: spanName(span) })),
      type || conv || span ? h('button', { class: 'btn', onclick: () => change({ type: '', conv: null, span: null }) }, t('Search everywhere')) : h('p', { class: 'small' }, t('Try a shorter part of the word.')));
  }
  /** Hits as text, including those still collapsed: one heading per chat, below it from old to new, the way they are read. */
  function asText(messages, own) {
    const at = ts => date(ts, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const line = x => {
      const kind = { audio: t('Voice message'), image: t('Photo'), file: t('File') }[x.type], tags = x.tags.filter(tag => !normalize(x.text).includes(`#${normalize(tag)}`)).map(tag => ` #${tag}`).join('');
      return `${at(x.ts)} ${x.mine ? t('You') : m.author(x)}: ${kind ? `[${kind}${x.file?.name ? `: ${x.file.name}` : ''}]${x.said ? ` ${x.said}` : ''}` : x.text}${tags}`;
    };
    const byChat = Map.groupBy(messages, x => x.conv);
    return [
      ...own.map(([path, , title, list]) => [title, ...(path === 'todos' ? list : list.toReversed()).map(x => x.at ? `${date(x.at, { dateStyle: 'medium', timeStyle: 'short' })}: ${x.text}` : x.day ? `${fmtDay(noonOf(x.day))}: ${x.text}` : `${x.done ? '☑' : '☐'} ${x.text}`)]),
      ...[...byChat].map(([id, list]) => [m.conversation(id).name, ...list.toReversed().map(line)])].map(x => x.join('\n')).join('\n\n');
  }
  const people = (list, query) => {
    const all = state.open.has('people') ? list : list.slice(0, 5);
    return h('section', { class: 'hits' }, h('h2', { class: 'list-head' }, t('Contacts and groups')), all.map(c => h('a', { class: 'row', href: `#/chat/${c.id}` }, avatar(c.id, c.name, { group: c.group, notes: c.notes, small: true }),
      h('span', { class: 'grow' }, h('span', { class: 'block ellipsis' }, highlight(c.name, query)), c.group && h('span', { class: 'block ellipsis small muted' }, highlight(c.peers.map(p => m.displayName(p)).join(', '), query))))),
    all.length < list.length && more(t('Show all {n}', { n: list.length }), () => state.open.set('people', 1)));
  };
  const mine = (path, sign, title, list, query) => {
    const size = state.open.get(path) ?? FIRST;
    return h('section', { class: 'hits' }, head(list, `#/${path}`, h('span', { class: 'avatar sm plain' }, icon(sign)), title),
      list.slice(0, size).map(x => line(x, `#/${path}/${x.id}`, `hit ${x.done ? 'done' : ''}`, (x.day || x.at) && h('span', { class: 'line small muted' }, h('time', {}, fmtDay(x.at ?? noonOf(x.day)))), h('span', { class: 'hit-text' }, snippet(x.text, query)))),
      list.length > size && more(t('Show all {n}', { n: list.length }), () => state.open.set(path, Infinity)));
  };
  const more = (label, open) => h('button', { class: 'more', onclick: e => { state.scroll = scroller.scrollTop; open(e); run(); } }, label);

  function group(id, list, query) {
    const conv = m.conversation(id), size = state.open.get(id) ?? FIRST, rest = list.length - size;
    return h('section', { class: 'hits' },
      head(list, `#/chat/${id}`, avatar(id, conv.name, { group: conv.group, notes: conv.notes, small: true }), conv.name),
      list.slice(0, size).map(msg => hit(msg, list, query)),
      rest > 0 && more(rest > 100 ? t('Show 100 more (of {n})', { n: list.length }) : t('Show all {n}', { n: list.length }), () => state.open.set(id, size + 100)));
  }
  function hit(msg, list, query) {
    const text = normalize(msg.text), tags = msg.tags.filter(tag => !text.includes(`#${normalize(tag)}`)).map(tag => `#${tag}`).join(' ');
    const label = { audio: `${t('Voice message')}${msg.file?.duration ? `, ${fmtDuration(msg.file.duration)}` : ''}`, image: t('Photo'), file: t('File') }[msg.type];
    const what = msg.file ? [label, msg.file.name && [' · ', highlight(msg.file.name, query)], msg.said && [': ', snippet(msg.said, query)]] : snippet(msg.md ? plainText(msg.text) : msg.text, query);
    const link = line(msg, `#/chat/${msg.conv}/m/${msg.id}`, 'hit',
      h('span', { class: 'line small muted' }, h('span', { class: 'grow ellipsis' }, msg.mine ? t('You') : m.author(msg)), h('time', {}, fmtWhen(msg.ts))),
      h('span', { class: 'hit-text' }, what, tags && h('span', { class: 'hit-tags' }, ' ', highlight(tags, query))));
    if (msg.type !== 'image') return link;
    const pictures = list.filter(x => x.type === 'image');
    return h('div', { class: 'hit-picture' }, tiles.tile(msg, () => openViewer(ctx, pictures, pictures.indexOf(msg))), link);
  }

  drawFilters(); run();
  if (!state.query) input.focus();
  const off = live(ctx, ['message', 'todos', 'diary', 'health'], run, 400);
  scroller.addEventListener('scroll', () => { state.scroll = scroller.scrollTop; }, { passive: true });
  return () => { clearTimeout(timer); token++; off(); stopChunks(); tiles.stop(); };
}
