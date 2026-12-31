// What only I see: to-dos, diary and the chat “Notes to self”, plus the health diary, as tabs side by side.
import { h, icon, iconBtn } from './dom.js';
import { t } from './lang.js';
import { topBar } from './parts.js';
import { resetSearch } from './search.js';

/** Where “For me” leads: the first of what is switched on */
export const minePath = m => ['todos', 'diary'].find(id => m.uses(id)) ?? `chat/${m.me.pubkey}`;
export const onlyMe = m => h('p', { class: 'only-me small' }, icon('lock'), h('span', {}, m.devices ? t('Only you can see this, on all your devices.') : t('Only you can see this, and it stays on this device.')));
/** Tabs replace each other, so “Back” always leads out. */
export function tabs(ctx, now) {
  const all = [['todos', 'todo', t('To-dos'), 'todos'], ['diary', 'diary', t('Diary'), 'diary'], ['notes', 'edit', t('Notes'), `chat/${ctx.m.me.pubkey}`], ['health', 'pulse', t('Health'), 'health']].filter(([id]) => id === now || id === 'notes' || ctx.m.uses(id));
  return h('div', { class: 'tabs mine', role: 'tablist', 'aria-label': t('For me') }, all.map(([id, sign, label, path]) =>
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === now), onclick: () => { if (id !== now) ctx.go(path, { replace: true }); } }, icon(sign), h('span', { class: 'ellipsis' }, label))));
}
export function head(ctx, now, title) {
  const bar = topBar(ctx, title);
  bar.append(iconBtn('search', t('Search'), () => { resetSearch(); ctx.go('search'); }));
  return [bar, tabs(ctx, now)];
}
