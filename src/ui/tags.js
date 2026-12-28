// Hashtags als Baum: „#politik/china“ liegt unter „#politik“. Chips mit Ausklappliste für Chatkopf und Infos, dazu die Übersicht über alle Chats.
import { normalize } from '../core/text.js';
import { avatar, h, icon, sheet } from './dom.js';
import { compare, num, t, tn } from './lang.js';
import { live, page, topBar } from './parts.js';
import { resetSearch } from './search.js';

const NAMES = 3, WIDTH = 280, EDGE = 8, GAP = 6, FIND = 9;
const label = x => tn(x.n, 'Thread {tag}, {n} Nachricht', 'Thread {tag}, {n} Nachrichten', { tag: x.tag });
/** Der Baum als Liste von A bis Z, jedes Unterthema unter seinem Thema: [[Knoten, Tiefe, Thema darüber]] */
const flat = (nodes, depth = 0, above = null) => nodes.toSorted((a, b) => compare(a.name, b.name)).flatMap(x => [[x, depth, above], ...flat(x.sub, depth + 1, x)]);

/** tree: aus tagTree(); open(tag); sign: was vor dem Namen steht */
export const tagChips = (tree, open, sign = '#') => tree.flatMap(x => {
  const chip = h('button', { type: 'button', class: 'chip thread', 'aria-label': label(x) }, `${sign}${x.name}`, h('span', { class: 'thread-count' }, num(x.n)), x.sub.length > 0 && icon('down'));
  if (!x.sub.length) { chip.addEventListener('click', () => open(x.tag)); return [chip]; }
  const item = (y, depth) => h('button', { type: 'button', class: 'row', vars: { '--depth': depth }, 'aria-label': label(y), onclick: () => { box.hidePopover(); open(y.tag); } },
    h('span', { class: 'grow ellipsis' }, depth ? y.name : t('Alles in #{tag}', { tag: x.tag })), h('span', { class: 'muted small' }, num(y.n)));
  const box = h('div', { class: 'tag-drop', popover: 'auto' }, item(x, 0), flat(x.sub, 1).map(y => item(...y)));
  box.addEventListener('beforetoggle', e => {
    if (e.newState !== 'open') return;
    const at = chip.getBoundingClientRect(), under = innerHeight - at.bottom, up = under < 260 && at.top > under; // unten kein Platz: nach oben aufklappen
    Object.assign(box.style, { left: `${Math.max(EDGE, Math.min(at.left, innerWidth - WIDTH - EDGE))}px`, top: up ? 'auto' : `${at.bottom + GAP}px`, bottom: up ? `${under + at.height + GAP}px` : 'auto', maxHeight: `${(up ? at.top : under) - GAP - EDGE}px` });
  });
  chip.popoverTargetElement = box;
  return [chip, box];
});

/** Alle Tags aus allen Chats, von A bis Z. */
export function render(root, _params, ctx) {
  const { m, go } = ctx;
  let rows = [], dead = false;
  const field = h('input', { class: 'input', type: 'search', placeholder: t('Tag suchen'), 'aria-label': t('Tag suchen'), autocomplete: 'off', autocapitalize: 'off', hidden: true, oninput: show });
  const list = h('div', { class: 'rows tag-list' }), empty = h('div', { class: 'empty', hidden: true });
  root.append(topBar(ctx, t('Tags')), page(field, list, empty));

  const thread = (conv, tag) => go(`chat/${conv}/t/${encodeURIComponent(tag)}`);
  /** Nur in einem Chat: gleich dorthin. Sonst wählen, in welchem, oder alles zusammen in der Suche. */
  function open(x) {
    const chats = [...x.convs].sort((a, b) => b[1] - a[1]);
    if (chats.length === 1) return thread(chats[0][0], x.tag);
    const row = (sign, name, n, run) => h('button', { type: 'button', class: 'row', onclick: () => { s.close(); run(); } }, sign, h('span', { class: 'grow ellipsis' }, name), h('span', { class: 'muted small' }, num(n)));
    const s = sheet(h('div', { class: 'rows' }, row(h('span', { class: 'avatar sm plain' }, icon('search')), t('Alle Chats'), x.n, () => { resetSearch({ query: `#${x.tag}` }); go('search'); }),
      chats.map(([id, n]) => { const c = m.conversation(id); return row(avatar(id, c.name, { group: c.group, notes: c.notes, small: true }), c.name, n, () => thread(id, x.tag)); })), { title: `#${x.tag}` });
  }
  function show() {
    const q = normalize(field.value.trim().replace(/^#/, '')), fits = x => normalize(x.tag).includes(q) || x.sub.some(fits);
    let n = 0; for (const [x, el] of rows) if (!(el.hidden = !fits(x))) n++;
    empty.hidden = n > 0;
    empty.replaceChildren(h('p', {}, rows.length ? t('Nichts gefunden für „{query}“.', { query: field.value.trim() }) : t('Noch keine Tags. Schreib zum Beispiel #urlaub in eine Nachricht. Mit einem Schrägstrich ordnest du ein Unterthema ein: #urlaub/italien')));
  }
  async function draw() {
    const tree = await m.allTags();
    if (dead) return;
    const names = x => { const all = [...x.convs].sort((a, b) => b[1] - a[1]).map(([id]) => m.conversation(id).name); return all.length > NAMES ? `${all.slice(0, NAMES).join(', ')} +${num(all.length - NAMES)}` : all.join(', '); };
    rows = flat(tree).map(([x, depth, above]) => [x, h('button', { type: 'button', class: 'row', vars: { '--depth': depth }, onclick: () => open(x) },
      h('span', { class: 'grow' }, h('span', { class: 'block ellipsis tag-name' }, depth ? x.name : `#${x.name}`), x.convs.size !== above?.convs.size && h('span', { class: 'block ellipsis small muted' }, names(x))), h('span', { class: 'muted small' }, num(x.n)))]);
    field.hidden = rows.length <= FIND && !field.value;
    list.replaceChildren(...rows.map(r => r[1])); show();
  }
  draw();
  const off = live(ctx, ['message', 'contacts'], draw, 400);
  return () => { dead = true; off(); };
}
