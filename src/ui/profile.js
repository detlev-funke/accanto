// My profile: name, pictures, who sees them, and what I am passionate about.
import { h, icon, toast } from './dom.js';
import { myFace } from './faces.js';
import { t } from './lang.js';
import { guard, live, page, section, settingToggle, topBar } from './parts.js';

export function render(root, _params, ctx) {
  const { m } = ctx, face = myFace(ctx), toggle = settingToggle(m);
  const name = h('input', { class: 'input', maxLength: 60, required: true, autocomplete: 'nickname', value: m.me.name, 'aria-label': t('My name') });
  const save = h('button', { class: 'btn', disabled: true }, t('Save'));
  name.addEventListener('input', () => { save.disabled = !name.value.trim() || name.value.trim() === m.me.name; });

  root.append(topBar(ctx, t('My profile')), page(
    section(null, h('p', { class: 'muted small' }, t('Only your contacts and groups see your name. Only people you show them to see your pictures.')), h('form', { class: 'inline', onsubmit: guard(async () => { await m.setName(name.value); name.value = m.me.name; save.disabled = true; toast(t('Name saved')); }) }, name, save), face.el,
      h('div', { class: 'rows' }, toggle('showPic', t('New contacts see my pictures'), t('When off, they only learn that there are some, and you share them with each person yourself.')))),
    m.uses('interests') && section(t('What I love'), h('div', { class: 'rows' }, h('a', { class: 'row', href: '#/favorites' }, icon('star'), h('span', { class: 'grow' }, t('View and add'), h('span', { class: 'block muted small' }, t('What you like and like to do. Your contacts can see it.'))), icon('next'))))));
  return live(ctx, ['account', 'contacts', 'pics'], face.draw);
}
