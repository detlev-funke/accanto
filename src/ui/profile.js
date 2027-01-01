// My profile: name, pictures, who sees them, and what I am passionate about. With several profiles the tabs at the top say which one this is about.
import { h, icon, toast } from './dom.js';
import { myFace } from './faces.js';
import { t } from './lang.js';
import { profileName, profileRows, profileTabs } from './profiles.js';
import { stateRow } from './state.js';
import { guard, live, page, section, settingToggle, topBar } from './parts.js';

export function render(root, _params, ctx) {
  const { m } = ctx, face = myFace(ctx), toggle = settingToggle(m), profiles = profileRows(ctx), tabs = profileTabs(ctx, { stay: true }), about = h('p', { class: 'muted small' });
  const name = h('input', { class: 'input', maxLength: 60, required: true, autocomplete: 'nickname', value: m.me.name, 'aria-label': t('My name') });
  const save = h('button', { class: 'btn', disabled: true }, t('Save'));
  name.addEventListener('input', () => { save.disabled = !name.value.trim() || name.value.trim() === m.me.name; });

  const state = stateRow(ctx), work = ctx.profile.kind === 'work', role = h('input', { class: 'input', maxLength: 60, autocomplete: 'organization-title', value: m.role(), placeholder: t('e.g. project manager') }), keep = h('button', { class: 'btn', disabled: true }, t('Save'));
  role.addEventListener('input', () => { keep.disabled = role.value.trim() === m.role(); });
  const list = m.uses('interests') && h('div', { class: 'rows' }, h('a', { class: 'row', href: '#/favorites' }, icon('star'), h('span', { class: 'grow' }, t('View and add'), h('span', { class: 'block muted small' }, work ? t('What colleagues can ask you about.') : t('What you like and like to do. Your contacts can see it.'))), icon('next')));

  const say = () => { const seen = t('Only your contacts and groups see your name. Only people you show them to see your pictures.'); about.textContent = tabs.el.hidden ? seen : `${t('Everything here belongs only to “{name}”.', { name: profileName(ctx.profile) })} ${seen}`; };
  const renamed = () => { say(); profiles.draw(); }; say(); document.addEventListener('profiles', renamed);
  root.append(topBar(ctx, t('My profile')), tabs.el, page(
    section(null, about, h('form', { class: 'inline', onsubmit: guard(async () => { await m.setName(name.value); name.value = m.me.name; save.disabled = true; toast(t('Name saved')); }) }, name, save), h('div', { class: 'rows' }, state.el), face.el,
      h('div', { class: 'rows' }, toggle('showPic', t('New contacts see my pictures'), t('When off, they only learn that there are some, and you share them with each person yourself.')))),
    work ? section(t('Role and expertise'), h('form', { class: 'field', onsubmit: guard(async () => { await m.setRole(role.value); role.value = m.role(); keep.disabled = true; toast(t('Saved')); }) }, h('label', { for: role.id = 'role' }, t('Your role')), h('div', { class: 'inline' }, role, keep)), list)
      : list && section(t('What I love'), list),
    section(null, h('div', { class: 'rows' }, h('a', { class: 'row', href: '#/places' }, icon('find'), h('span', { class: 'grow' }, t('My places'), h('span', { class: 'block muted small' }, t('Give where you are a name of its own.'))), icon('next')))),
    profiles.el));
  const off = live(ctx, ['account', 'contacts', 'pics'], face.draw);
  const offState = live(ctx, ['state', 'settings'], state.draw);
  return () => { off(); offState(); tabs.off(); document.removeEventListener('profiles', renamed); };
}
