// Shared from another app: choose who gets it. It is only sent from within the chat.
import { forget, shared } from '../platform/shared.js';
import { handOver } from './composer.js';
import { fmtSize, h, icon } from './dom.js';
import { chatList } from './forward.js';
import { t, tn } from './lang.js';
import { page, topBar } from './parts.js';
import { profileTabs } from './profiles.js';
import { chatOf } from './shortcuts.js';
import { looksOld, openTakeover } from './takeover.js';

/** From the app icon's menu: straight to the chat */
export function renderTo(_root, { to }, ctx) { const conv = chatOf(ctx.m, to); queueMicrotask(() => ctx.go(conv ? `chat/${conv}` : '', { replace: true })); }

/** to: already chosen in the share menu */
export function render(root, { id, to }, ctx) {
  const { m, go } = ctx, urls = [], body = h('div', {}, h('p', { class: 'muted', role: 'status' }, t('Loading…'))); let gone = false;
  const tabs = profileTabs(ctx, { stay: true });
  root.append(topBar(ctx, t('Share with')), tabs.el, page(body));
  const nothing = text => body.replaceChildren(h('div', { class: 'empty' }, h('p', {}, text), h('a', { class: 'btn', href: '#/' }, t('Go to overview'))));

  function what({ text, files }) {
    const pics = files.filter(f => f.type.startsWith('image/')), rest = files.filter(f => !pics.includes(f)), show = pics.slice(0, 4);
    return h('div', { class: 'shared' },
      show.length > 0 && h('div', { class: 'shared-pics' }, show.map(f => { const src = URL.createObjectURL(f); urls.push(src); return h('img', { src, alt: '', decoding: 'async' }); }), pics.length > show.length && h('span', { class: 'muted' }, `+${pics.length - show.length}`)),
      rest.slice(0, 4).map(f => h('p', { class: 'shared-file' }, icon('file'), h('span', { class: 'grow ellipsis' }, f.name), h('span', { class: 'muted small' }, fmtSize(f.size)))),
      rest.length > 4 && h('p', { class: 'muted small' }, tn(rest.length - 4, 'and {n} more file', 'and {n} more files')),
      text && h('p', { class: 'shared-text' }, text.length > 300 ? `${text.slice(0, 300)}…` : text));
  }
  const pick = (conv, found) => { handOver(m, conv, found); go(`chat/${conv}`, { replace: true }); };
  function choose(found) {
    const { search, list, none } = chatList(m, (conv, name, face) => h('button', { type: 'button', class: 'row', onclick: () => pick(conv, found) }, face, h('span', { class: 'grow ellipsis' }, name)));
    const old = looksOld(found.files) && h('div', { class: 'rows' }, h('button', { type: 'button', class: 'row', onclick: () => openTakeover(ctx, found.files) }, icon('archive'), h('span', { class: 'grow' }, t('Bring over chats from WhatsApp or Threema'))));
    body.replaceChildren(what(found), old || '', search || '', list, none);
  }
  shared(id).then(found => { const conv = to && chatOf(m, to); if (!gone) found ? conv ? pick(conv, found) : choose(found) : nothing(t('Nothing is waiting here any more. Share it from the other app again.')); },
    e => { console.warn('Share', e.message); forget(id).catch(() => {}); if (!gone) nothing(t(e.message)); });
  return () => { gone = true; tabs.off(); urls.forEach(u => URL.revokeObjectURL(u)); };
}
