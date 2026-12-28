// Aus einer anderen App geteilt: aussuchen, wer es bekommt. Abgeschickt wird erst im Chat.
import { normalize } from '../core/text.js';
import { forget, shared } from '../platform/shared.js';
import { handOver } from './composer.js';
import { avatar, fmtSize, h, icon } from './dom.js';
import { t, tn } from './lang.js';
import { page, topBar } from './parts.js';
import { chatOf } from './shortcuts.js';

/** Aus dem Menü des App-Symbols: gleich in den Chat */
export function renderTo(_root, { to }, ctx) { const conv = chatOf(ctx.m, to); queueMicrotask(() => ctx.go(conv ? `chat/${conv}` : '', { replace: true })); }

/** to: im Teilen-Menü schon ausgesucht */
export function render(root, { id, to }, ctx) {
  const { m, go } = ctx, urls = [], body = h('div', {}, h('p', { class: 'muted', role: 'status' }, t('Lädt …'))); let gone = false;
  root.append(topBar(ctx, t('Teilen mit')), page(body));
  const nothing = text => body.replaceChildren(h('div', { class: 'empty' }, h('p', {}, text), h('a', { class: 'btn', href: '#/' }, t('Zur Übersicht'))));

  function what({ text, files }) {
    const pics = files.filter(f => f.type.startsWith('image/')), rest = files.filter(f => !pics.includes(f)), show = pics.slice(0, 4);
    return h('div', { class: 'shared' },
      show.length > 0 && h('div', { class: 'shared-pics' }, show.map(f => { const src = URL.createObjectURL(f); urls.push(src); return h('img', { src, alt: '', decoding: 'async' }); }), pics.length > show.length && h('span', { class: 'muted' }, `+${pics.length - show.length}`)),
      rest.slice(0, 4).map(f => h('p', { class: 'shared-file' }, icon('file'), h('span', { class: 'grow ellipsis' }, f.name), h('span', { class: 'muted small' }, fmtSize(f.size)))),
      rest.length > 4 && h('p', { class: 'muted small' }, tn(rest.length - 4, 'und {n} weitere Datei', 'und {n} weitere Dateien')),
      text && h('p', { class: 'shared-text' }, text.length > 300 ? `${text.slice(0, 300)}…` : text));
  }
  const pick = (conv, found) => { handOver(conv, found); go(`chat/${conv}`, { replace: true }); };
  function choose(found) {
    const mine = m.me.pubkey, chats = m.conversations().filter(c => c.accepted && c.id !== mine);
    const row = (conv, name, face) => [h('button', { type: 'button', class: 'row', onclick: () => pick(conv, found) }, face, h('span', { class: 'grow ellipsis' }, name)), normalize(name)];
    const rows = [...chats.map(c => row(c.id, c.name, avatar(c.id, c.name, { group: c.group }))), row(mine, t('Notizen an mich'), avatar(mine, '', { notes: true }))];
    const none = h('p', { class: 'muted', hidden: true }, t('Niemand mit diesem Namen.'));
    const search = h('input', { class: 'input', type: 'search', placeholder: t('Kontakte durchsuchen'), 'aria-label': t('Kontakte durchsuchen'), oninput: () => {
      const q = normalize(search.value.trim());
      for (const [el, name] of rows) el.hidden = !name.includes(q);
      none.hidden = rows.some(([el]) => !el.hidden);
    } });
    body.replaceChildren(what(found), rows.length > 7 ? search : '', h('div', { class: 'rows' }, rows.map(r => r[0])), none);
  }
  shared(id).then(found => { const conv = to && chatOf(m, to); if (!gone) found ? conv ? pick(conv, found) : choose(found) : nothing(t('Hier wartet nichts mehr. Teile es aus der anderen App noch einmal.')); },
    e => { console.warn('Teilen', e.message); forget(id).catch(() => {}); if (!gone) nothing(t(e.message)); });
  return () => { gone = true; urls.forEach(u => URL.revokeObjectURL(u)); };
}
