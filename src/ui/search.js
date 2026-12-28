// Suche über alles. Der Zustand bleibt erhalten, damit man aus einem Treffer zur Liste zurückkommt.
import { noonOf } from '../core/jots.js';
import { bounds, SPANS } from '../core/span.js';
import { normalize, words } from '../core/text.js';
import { avatar, copyText, fmtDay, fmtDuration, fmtWhen, h, icon, iconBtn, sheet } from './dom.js';
import { date, dateRange, firstDay, list as listed, num, t, tk, tn } from './lang.js';
import { chunked, live, plural } from './parts.js';
import { thumbnails } from './media.js';
import { highlight, snippet } from './richtext.js';
import { openViewer } from './viewer.js';

const TYPES = [['', tk('Alle')], ['image', tk('Bilder')], ['link', tk('Links')], ['file', tk('Dateien')], ['audio', tk('Audio')]];
const TIMES = { today: tk('Heute'), yesterday: tk('Gestern'), week: tk('Diese Woche'), lastweek: tk('Letzte Woche'), month: tk('Dieser Monat'), lastmonth: tk('Letzter Monat'), year: tk('Dieses Jahr') };
const FIRST = 3;
const windowOf = span => bounds(span, { firstDay: firstDay() });
/** „21.–27. Dez.“; das Jahr nur, wenn es nicht das laufende ist */
function days(span) {
  const { from, to } = windowOf(span), last = to - 43_200, year = ts => new Date(ts * 1000).getFullYear(), now = new Date().getFullYear(), own = [from, last].every(ts => !Number.isFinite(ts) || year(ts) === now), opts = { day: 'numeric', month: 'short', ...(!own && { year: 'numeric' }) };
  return from === -Infinity ? t('bis {day}', { day: date(last, opts) }) : to === Infinity ? t('ab {day}', { day: date(from, opts) }) : dateRange(from, last, opts);
}
const spanName = span => typeof span === 'string' ? t(TIMES[span]) : days(span);
const fresh = () => ({ query: '', type: '', conv: null, span: null, open: new Map(), scroll: 0, account: null });
let state = fresh();
/** Neue Suche beginnen, auf Wunsch gleich in einem Chat. */
export const resetSearch = (patch = {}) => { state = { ...fresh(), ...patch }; };

export function render(root, _params, ctx) {
  const { m } = ctx;
  if (state.account !== m.me.pubkey) resetSearch({ ...(!state.account && { conv: state.conv, query: state.query }), account: m.me.pubkey });
  const input = h('input', { class: 'input', type: 'search', value: state.query, placeholder: t('Nachrichten, Namen, #Threads'), 'aria-label': t('Suchen'), enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'off' });
  const filters = h('div', { class: 'chips filters', role: 'group', 'aria-label': t('Filter') }), count = h('p', { class: 'muted small count', role: 'status' }), results = h('div', { class: 'results' });
  const tools = h('div', { class: 'found-tools' }), summary = h('div', { class: 'found-line' }, count, tools);
  const scroller = h('div', { class: 'scroll' }, summary, results);
  root.append(h('header', { class: 'bar search-bar' }, iconBtn('back', t('Zurück'), () => ctx.back()), h('form', { class: 'grow', role: 'search', onsubmit: e => { e.preventDefault(); input.blur(); } }, input)), filters, scroller);
  const tiles = thumbnails(ctx);

  let timer, token = 0;
  let picked = null, boxes = [], all = [], total = ''; // picked: Kennungen der angehakten Treffer, null: Es wird nichts ausgewählt; boxes: { el, ids, sum } zum Nachzeichnen
  const change = patch => { picked = null; Object.assign(state, patch, { open: new Map(), scroll: 0 }); scroller.scrollTop = 0; drawFilters(); run(); };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => change({ query: input.value }), 120); });

  function drawFilters() {
    const conv = state.conv && m.conversation(state.conv);
    filters.replaceChildren(h('button', { class: 'chip', 'aria-pressed': String(!!conv), onclick: pickChat }, h('span', { class: 'ellipsis' }, conv ? conv.name : t('Alle Chats')), icon('down')),
      h('button', { class: 'chip', 'aria-pressed': String(!!state.span), onclick: pickSpan }, h('span', { class: 'ellipsis' }, state.span ? spanName(state.span) : t('Jederzeit')), icon('down')),
      h('span', { class: 'divider' }), ...TYPES.map(([id, label]) => h('button', { class: 'chip', 'aria-pressed': String(state.type === id), onclick: () => change({ type: id }) }, t(label))));
  }
  function pickChat() {
    const row = (id, node, label) => [h('button', { class: 'row', onclick: () => { s.close(); change({ conv: id }); } }, node, h('span', { class: 'grow ellipsis' }, label), state.conv === id && icon('check')), normalize(label)];
    const rows = [row(null, h('span', { class: 'avatar sm plain' }, icon('search')), t('Alle Chats')), ...m.conversations().filter(c => c.last).map(c => row(c.id, avatar(c.id, c.name, { group: c.group, notes: c.notes, small: true }), c.name))];
    const find = h('input', { class: 'input', type: 'search', placeholder: t('Chat suchen'), 'aria-label': t('Chat suchen'), oninput: () => rows.forEach(([el, label]) => { el.hidden = !label.includes(normalize(find.value.trim())); }) });
    const s = sheet(h('div', { class: 'stack' }, rows.length > 9 && find, h('div', { class: 'rows' }, rows.map(r => r[0]))), { title: t('Wo suchen?') });
  }

  function pickSpan() {
    const { span } = state, custom = span && typeof span === 'object' ? span : null, pick = x => { s.close(); change({ span: x }); };
    const row = (x, label, hint) => h('button', { class: 'row', 'aria-pressed': String(span === x), onclick: () => pick(x) }, h('span', { class: 'grow' }, label, hint && h('span', { class: 'block muted small' }, hint)), span === x && icon('check'));
    const day = (label, value) => { const field = h('input', { type: 'date', class: 'input', value: value ?? '', oninput: () => { use.disabled = !from.value && !to.value; } }); return [field, h('label', { class: 'field' }, h('span', {}, label), field)]; };
    const [from, fromEl] = day(t('Von'), custom?.from), [to, toEl] = day(t('Bis'), custom?.to), use = h('button', { class: 'btn primary wide', disabled: !custom }, t('Übernehmen'));
    const s = sheet(h('div', { class: 'stack' }, h('div', { class: 'rows' }, row(null, t('Jederzeit')), SPANS.map(x => row(x, t(TIMES[x]), days(x)))),
      h('form', { class: 'stack own-span', onsubmit: e => { e.preventDefault(); if (from.value || to.value) pick({ from: from.value, to: to.value }); } }, h('h3', {}, t('Eigener Zeitraum')), h('div', { class: 'from-to' }, fromEl, toEl), use)), { title: t('Aus welcher Zeit?') });
  }

  async function run() {
    const turn = ++token, { query, type, conv, span } = state, asked = words(query).length > 0, time = span ? windowOf(span) : {}, any = !type && !asked && !span;
    const found = !type || asked ? await m.search(query, { conv, limit: Infinity, ...time }) : { conversations: [], messages: await m.media({ conv, type, ...time }), todos: [], diary: [], health: [] };
    if (turn !== token) return;
    const messages = !type || !asked ? found.messages : found.messages.filter(x => type === 'link' ? x.links.length : x.type === type);
    const conversations = type ? [] : found.conversations, own = type ? [] : [['todos', 'todo', t('To-dos'), found.todos], ['diary', 'diary', t('Tagebuch'), found.diary], ['health', 'pulse', t('Gesundheit'), found.health]].filter(x => x[3].length), groups = Map.groupBy(messages, x => x.conv);
    const some = asked || !type ? plural(messages.length, 'Nachricht', 'Nachrichten') : plural(messages.length, 'Eintrag', 'Einträge');
    total = any ? '' : listed([
      conversations.length && plural(conversations.length, 'Chat', 'Chats'), !type && found.todos.length && plural(found.todos.length, 'To-do', 'To-dos'), !type && found.diary.length && plural(found.diary.length, 'Tagebucheintrag', 'Tagebucheinträge'), !type && found.health.length && plural(found.health.length, 'Eintrag zur Gesundheit', 'Einträge zur Gesundheit'),
      messages.length && (groups.size > 1 ? tn(groups.size, '{what} in {n} Chat', '{what} in {n} Chats', { what: some }) : some)].filter(Boolean));
    const useful = messages.filter(copyable);
    all = [...own.flatMap(x => x[3]), ...useful].map(x => x.id); boxes = [];
    drawTools = () => {
      const n = picked ? all.filter(id => picked.has(id)).length : all.length, small = (label, onclick, props) => h('button', { type: 'button', class: 'btn plain small', onclick, ...props }, label);
      const copy = async () => { const chosen = x => !picked || picked.has(x.id); await copyText(asText(useful.filter(chosen), own.map(([a, b, c, list]) => [a, b, c, list.filter(chosen)]).filter(x => x[3].length)), tn(n, 'Ein Treffer kopiert', '{n} Treffer kopiert')); if (picked) pick(null); };
      count.textContent = picked ? t('{n} von {all} ausgewählt', { n: num(n), all: num(all.length) }) : total; summary.classList.toggle('picking', !!picked);
      const focus = [...tools.children].indexOf(document.activeElement);
      tools.replaceChildren(...!all.length ? [] : picked ? [small(n < all.length ? t('Alle') : t('Keine'), () => { picked = new Set(n < all.length ? all : []); paint(); }), small([icon('copy'), t('Kopieren')], copy, { disabled: !n }), iconBtn('close', t('Auswahl beenden'), () => pick(null))]
        : [all.length > 1 && small(t('Auswählen'), () => pick(new Set(all))), small([icon('copy'), all.length > 1 ? t('Alle kopieren') : t('Kopieren')], copy)].filter(Boolean));
      if (focus >= 0) tools.children[Math.min(focus, tools.children.length - 1)]?.focus({ preventScroll: true });
    };
    if (!messages.length && !conversations.length && !own.length) { results.replaceChildren(nothing(asked, state)); drawTools(); return; }
    const parts = [conversations.length > 0 && !picked && people(conversations, query), ...own.map(x => mine(...x, query)), ...[...groups].map(([id, list]) => group(id, list, query))].filter(Boolean);
    paint(); results.replaceChildren(); stopChunks();
    stopChunks = chunked(results, parts, part => part, Math.max(20, state.scroll ? parts.length : 0));
    scroller.scrollTop = state.scroll;
  }
  let stopChunks = () => {}, drawTools = () => {};

  // --- Auswählen, was kopiert wird: anfangs alles, einzeln oder je Chat abwählbar ---
  const copyable = x => !!(x.text || x.file);
  const pick = set => { state.scroll = scroller.scrollTop; picked = set; run(); };
  function paint() {
    for (const { el, ids, sum } of boxes) { const n = ids.filter(id => picked?.has(id)).length; el.setAttribute('aria-checked', !n ? 'false' : n === ids.length ? 'true' : 'mixed'); if (sum) sum.textContent = t('{n} von {all}', { n: num(n), all: num(ids.length) }); }
    drawTools();
  }
  const tick = () => h('span', { class: 'tick' }, icon('check'));
  /** Zeile zum Anhaken statt zum Öffnen */
  function box(ids, props, ...children) {
    const el = h('button', { type: 'button', role: 'checkbox', ...props, onclick: () => { const on = ids.every(id => picked.has(id)); for (const id of ids) if (on) picked.delete(id); else picked.add(id); paint(); } }, children);
    boxes.push({ el, ids, sum: el.querySelector('.sum') }); return el;
  }
  /** Überschrift eines Chats: führt dorthin, beim Auswählen hakt sie alles darunter an oder ab */
  const head = (list, href, face, title) => { const ids = list.filter(copyable).map(x => x.id), name = h('h2', { class: 'grow ellipsis' }, title); return picked && ids.length ? h('h2', { class: 'hit-pick' }, box(ids, { class: 'row hit-head' }, tick(), h('span', { class: 'grow ellipsis' }, title), h('span', { class: 'muted small sum' }))) : h('a', { class: 'row hit-head', href }, face, name, h('span', { class: 'muted small' }, plural(list.length, 'Treffer', 'Treffer'))); };
  const line = (x, href, cls, ...children) => picked && copyable(x) ? box([x.id], { class: cls }, tick(), ...children) : h('a', { class: cls, href }, children);

  function nothing(asked, { query, type, conv, span }) {
    if (!asked && !type && !span) return h('div', { class: 'empty' }, h('p', {}, t('Schon ein Teil eines Wortes genügt: „garten“ findet auch „Kindergarten“. Mehrere Wörter grenzen ein.')));
    const words = { query: query.trim(), type: t(TYPES.find(([id]) => id === type)[1]) };
    const text = !asked && !type ? t('Aus dieser Zeit gibt es nichts.') : !asked ? conv ? t('Noch keine Einträge unter {type} in diesem Chat.', words) : t('Noch keine Einträge unter {type}.', words)
      : type ? conv ? t('Nichts gefunden für „{query}“ unter {type} in diesem Chat.', words) : t('Nichts gefunden für „{query}“ unter {type}.', words)
        : conv ? t('Nichts gefunden für „{query}“ in diesem Chat.', words) : t('Nichts gefunden für „{query}“.', words);
    return h('div', { class: 'empty' }, h('p', {}, text), span && h('p', { class: 'small' }, t('Zeitraum: {span}', { span: spanName(span) })),
      type || conv || span ? h('button', { class: 'btn', onclick: () => change({ type: '', conv: null, span: null }) }, t('Überall suchen')) : h('p', { class: 'small' }, t('Versuch es mit einem kürzeren Wortteil.')));
  }
  /** Treffer als Text, auch die noch zugeklappten: je Chat eine Überschrift, darin von alt nach neu, wie man sie liest. */
  function asText(messages, own) {
    const at = ts => date(ts, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const line = x => {
      const kind = { audio: t('Sprachnachricht'), image: t('Bild'), file: t('Datei') }[x.type], tags = x.tags.filter(tag => !normalize(x.text).includes(`#${normalize(tag)}`)).map(tag => ` #${tag}`).join('');
      return `${at(x.ts)} ${x.mine ? t('Du') : m.displayName(x.from)}: ${kind ? `[${kind}${x.file?.name ? `: ${x.file.name}` : ''}]${x.said ? ` ${x.said}` : ''}` : x.text}${tags}`;
    };
    const byChat = Map.groupBy(messages, x => x.conv);
    return [
      ...own.map(([path, , title, list]) => [title, ...(path === 'todos' ? list : list.toReversed()).map(x => x.at ? `${date(x.at, { dateStyle: 'medium', timeStyle: 'short' })}: ${x.text}` : x.day ? `${fmtDay(noonOf(x.day))}: ${x.text}` : `${x.done ? '☑' : '☐'} ${x.text}`)]),
      ...[...byChat].map(([id, list]) => [m.conversation(id).name, ...list.toReversed().map(line)])].map(x => x.join('\n')).join('\n\n');
  }
  const people = (list, query) => {
    const all = state.open.has('people') ? list : list.slice(0, 5);
    return h('section', { class: 'hits' }, h('h2', { class: 'list-head' }, t('Kontakte und Gruppen')), all.map(c => h('a', { class: 'row', href: `#/chat/${c.id}` }, avatar(c.id, c.name, { group: c.group, notes: c.notes, small: true }),
      h('span', { class: 'grow' }, h('span', { class: 'block ellipsis' }, highlight(c.name, query)), c.group && h('span', { class: 'block ellipsis small muted' }, highlight(c.peers.map(p => m.displayName(p)).join(', '), query))))),
    all.length < list.length && more(t('Alle {n} zeigen', { n: list.length }), () => state.open.set('people', 1)));
  };
  const mine = (path, sign, title, list, query) => {
    const size = state.open.get(path) ?? FIRST;
    return h('section', { class: 'hits' }, head(list, `#/${path}`, h('span', { class: 'avatar sm plain' }, icon(sign)), title),
      list.slice(0, size).map(x => line(x, `#/${path}/${x.id}`, `hit ${x.done ? 'done' : ''}`, (x.day || x.at) && h('span', { class: 'line small muted' }, h('time', {}, fmtDay(x.at ?? noonOf(x.day)))), h('span', { class: 'hit-text' }, snippet(x.text, query)))),
      list.length > size && more(t('Alle {n} zeigen', { n: list.length }), () => state.open.set(path, Infinity)));
  };
  const more = (label, open) => h('button', { class: 'more', onclick: e => { state.scroll = scroller.scrollTop; open(e); run(); } }, label);

  function group(id, list, query) {
    const conv = m.conversation(id), size = state.open.get(id) ?? FIRST, rest = list.length - size;
    return h('section', { class: 'hits' },
      head(list, `#/chat/${id}`, avatar(id, conv.name, { group: conv.group, notes: conv.notes, small: true }), conv.name),
      list.slice(0, size).map(msg => hit(msg, list, query)),
      rest > 0 && more(rest > 100 ? t('100 weitere zeigen (von {n})', { n: list.length }) : t('Alle {n} zeigen', { n: list.length }), () => state.open.set(id, size + 100)));
  }
  function hit(msg, list, query) {
    const text = normalize(msg.text), tags = msg.tags.filter(tag => !text.includes(`#${normalize(tag)}`)).map(tag => `#${tag}`).join(' ');
    const label = { audio: `${t('Sprachnachricht')}${msg.file?.duration ? `, ${fmtDuration(msg.file.duration)}` : ''}`, image: t('Bild'), file: t('Datei') }[msg.type];
    const what = msg.file ? [label, msg.file.name && [' · ', highlight(msg.file.name, query)], msg.said && [': ', snippet(msg.said, query)]] : snippet(msg.text, query);
    const link = line(msg, `#/chat/${msg.conv}/m/${msg.id}`, 'hit',
      h('span', { class: 'line small muted' }, h('span', { class: 'grow ellipsis' }, msg.mine ? t('Du') : m.displayName(msg.from)), h('time', {}, fmtWhen(msg.ts))),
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
