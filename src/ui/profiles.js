// Several profiles side by side: tabs on the start page, the list on the profile page, adding one. Which one is on screen is decided in app.js.
import { openRestore } from './backup.js';
import { h, icon, sheet, toast } from './dom.js';
import { num, t, tn } from './lang.js';
import { importKey } from './onboarding.js';
import { guard, live, section } from './parts.js';

const SIGN = { private: 'user', work: 'work' };
/** What a new profile for work starts with; everything can be switched on later. */
export const PRESET = { private: {}, work: { meet: false, play: false, style: false, status: false, diary: false, health: false, place: false, format: true, pins: true, polls: true, poker: true, tasks: true, bridges: true } };
export const kindName = kind => kind === 'work' ? t('Work') : t('Private');
export const profileName = ({ name, kind }) => name || kindName(kind);
const waiting = c => c.m?.me ? c.m.conversations().filter(x => x.accepted && !x.muted).reduce((n, x) => n + x.unread, 0) : 0;
/** All that are ready to be shown: with a key, or locked */
const shown = ctx => ctx.all.filter(c => c.shut || c.m?.me);

/** Follows new messages in all profiles, not only in the one on screen */
function follow(ctx, draw) {
  const offs = ctx.all.filter(c => c.m).map(c => live(c, ['conversations', 'account'], draw)); document.addEventListener('profiles', draw);
  return () => { offs.forEach(off => off()); document.removeEventListener('profiles', draw); };
}
/** One tab per profile with what is new there; nothing at all while there is only one. stay: keep the address when switching (accepting an invite, sharing). */
export function profileTabs(ctx, { stay = false } = {}) {
  const el = h('div', { class: 'tabs profiles', role: 'tablist', 'aria-label': t('Profiles'), hidden: true });
  const draw = () => {
    const all = shown(ctx); el.hidden = all.length < 2; if (el.hidden) return;
    const focused = el.contains(document.activeElement) && document.activeElement.dataset.id;
    el.replaceChildren(...all.map(c => {
      const n = waiting(c), name = profileName(c.profile), here = c.profile.id === ctx.profile.id;
      return h('button', { type: 'button', role: 'tab', 'data-id': c.profile.id, 'aria-selected': String(here), 'aria-label': n ? `${name}, ${tn(n, '{n} unread', '{n} unread')}` : name, onclick: () => { if (!here) ctx.show(c.profile.id, stay ? location.hash.replace(/^#\/?/, '') : ''); } },
        icon(c.shut ? 'lock' : SIGN[c.profile.kind]), h('span', { class: 'ellipsis' }, name), n > 0 && h('span', { class: 'badge' }, n > 99 ? '99+' : num(n)));
    }));
    if (focused) el.querySelector(`[data-id="${focused}"]`)?.focus({ preventScroll: true });
  };
  draw(); return { el, draw, off: follow(ctx, draw) };
}

/** For the profile page: switch, rename, add. { el, off } */
export function profileList(ctx) {
  const box = h('div', { class: 'rows' });
  const draw = () => box.replaceChildren(...shown(ctx).map(c => {
    const here = c.profile.id === ctx.profile.id;
    return h('button', { class: 'row', 'aria-current': here ? 'true' : null, onclick: () => here ? editSheet(ctx) : ctx.show(c.profile.id, 'profile') }, icon(c.shut ? 'lock' : SIGN[c.profile.kind]),
      h('span', { class: 'grow' }, h('span', { class: 'block ellipsis' }, profileName(c.profile)), h('span', { class: 'block muted small ellipsis' }, [c.m?.me?.name, here && t('Open right now')].filter(Boolean).join(' · '))), here ? icon('edit', t('Edit')) : icon('next'));
  }), h('button', { class: 'row', onclick: () => addSheet(ctx) }, icon('plus'), h('span', { class: 'grow' }, t('Add a profile'), h('span', { class: 'block muted small' }, t('For work, for example. With its own key, contacts and settings.')))));
  draw(); return { el: section(t('Profiles on this device'), box), off: follow(ctx, draw) };
}

/** What for, and what it is called here: { el, value() } */
function kindFields(now = { kind: 'work', name: '' }) {
  let { kind } = now; const name = h('input', { class: 'input', maxLength: 24, autocomplete: 'off', value: now.name, placeholder: kindName(kind) });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': t('Kind of profile') }, ['work', 'private'].map(k => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(k === kind), onclick: e => { kind = k; for (const x of chips.children) x.setAttribute('aria-pressed', String(x === e.currentTarget)); name.placeholder = kindName(k); } }, icon(SIGN[k]), kindName(k))));
  return { el: [h('div', { class: 'field' }, h('span', {}, t('Kind of profile')), chips), h('label', { class: 'field' }, h('span', {}, t('Name of the profile (only you see it)')), name)], value: () => ({ kind, name: name.value }) };
}
function editSheet(ctx) {
  const fields = kindFields(ctx.profile);
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { await ctx.changeProfile(fields.value()); s.close(); toast(t('Name saved')); }) }, fields.el, h('button', { class: 'btn primary wide' }, t('Save'))), { title: t('Edit profile') });
}
function addSheet(ctx) {
  const fields = kindFields(), name = h('input', { class: 'input', required: true, maxLength: 60, autocomplete: 'nickname', value: ctx.m.me.name });
  const ready = () => ctx.addProfile(fields.value());
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => {
    if (!name.value.trim()) return;
    const { kind } = fields.value(), fresh = await ready(); await fresh.m.createAccount(name.value); await fresh.m.setSettings({ modules: PRESET[kind] }); // app.js shows it as soon as it has a key
  }) }, fields.el, h('label', { class: 'field' }, h('span', {}, t('Your name there')), name), h('button', { class: 'btn primary wide' }, t('Create profile')),
  h('button', { type: 'button', class: 'btn plain wide', onclick: guard(async () => { const { m } = await ready(); s.close(); importKey(m); }) }, t('I already have an Accanto key')),
  h('button', { type: 'button', class: 'btn plain wide', onclick: guard(async () => { const { m } = await ready(); s.close(); openRestore({ m }); }) }, t('Restore from a backup'))), { title: t('Add a profile') });
}
