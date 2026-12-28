// Was nur ich sehe: To-dos, Tagebuch und der Chat „Notizen an mich“, dazu das Gesundheitstagebuch, als Reiter nebeneinander.
import { h, icon, iconBtn } from './dom.js';
import { t } from './lang.js';
import { topBar } from './parts.js';
import { resetSearch } from './search.js';

export const onlyMe = m => h('p', { class: 'only-me small' }, icon('lock'), h('span', {}, m.devices ? t('Nur du siehst das, auf allen deinen Geräten.') : t('Nur du siehst das, und es bleibt auf diesem Gerät.')));
/** Reiter ersetzen einander, „Zurück“ führt also immer hinaus. */
export function tabs(ctx, now) {
  const all = [['todos', 'todo', t('To-dos'), 'todos'], ['diary', 'diary', t('Tagebuch'), 'diary'], ['notes', 'edit', t('Notizen'), `chat/${ctx.m.me.pubkey}`], ['health', 'pulse', t('Gesundheit'), 'health']];
  return h('div', { class: 'tabs mine', role: 'tablist', 'aria-label': t('Für mich') }, all.map(([id, sign, label, path]) =>
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === now), onclick: () => { if (id !== now) ctx.go(path, { replace: true }); } }, icon(sign), h('span', { class: 'ellipsis' }, label))));
}
export function head(ctx, now, title) {
  const bar = topBar(ctx, title);
  bar.append(iconBtn('search', t('Suchen'), () => { resetSearch(); ctx.go('search'); }));
  return [bar, tabs(ctx, now)];
}
