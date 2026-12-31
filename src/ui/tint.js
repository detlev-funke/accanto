// Chat colour per person or group: colours your own bubbles in the chat and the initials everywhere.
import { COLORS } from '../core/styles.js';
import { h, icon, useTints } from './dom.js';
import { t } from './lang.js';
import { guard } from './parts.js';

const hueOf = color => COLORS.find(c => c.id === color)?.hue;
/** now(): the profile on screen */
export const startTints = now => useTints(id => { const m = now()?.m; return m?.me && hueOf(m.color(id)); });
/** Colours a chat; without a colour of its own the usual one stays. */
export function tint(el, color) {
  const hue = hueOf(color);
  el.classList.toggle('tinted', hue !== undefined);
  if (hue === undefined) el.style.removeProperty('--tint'); else el.style.setProperty('--tint', hue);
}
/** Row on the contact and group page */
export function colorRow({ m }, id, done) {
  const now = m.color(id), pick = color => guard(async () => { await m.setColor(id, color); done(); document.querySelector(`.tints [data-id="${color}"]`)?.focus(); });
  const dot = (color, label, hue) => h('button', { type: 'button', role: 'radio', class: `tint ${color ? '' : 'none'}`, 'data-id': color, 'aria-checked': String(now === color), 'aria-label': label, title: label, vars: hue === undefined ? {} : { '--tint': hue }, onclick: pick(color) }, now === color && icon('check'));
  return h('div', { class: 'row tint-row' }, icon('style'), h('div', { class: 'grow' }, h('span', { class: 'block' }, t('Chat color')), h('span', { class: 'block muted small' }, m.devices ? t('Only you see this, on all your devices.') : t('Only you can see this.')),
    h('div', { class: 'tints', role: 'radiogroup', 'aria-label': t('Chat color') }, dot('', t('Default')), COLORS.map(c => dot(c.id, t(c.label), c.hue)))));
}
