// Mein Profil: Name, Bilder, wer sie sieht, und wofür ich brenne.
import { h, icon, toast } from './dom.js';
import { myFace } from './faces.js';
import { t } from './lang.js';
import { guard, live, page, section, settingToggle, topBar } from './parts.js';

export function render(root, _params, ctx) {
  const { m } = ctx, face = myFace(ctx), toggle = settingToggle(m);
  const name = h('input', { class: 'input', maxLength: 60, required: true, autocomplete: 'nickname', value: m.me.name, 'aria-label': t('Mein Name') });
  const save = h('button', { class: 'btn', disabled: true }, t('Speichern'));
  name.addEventListener('input', () => { save.disabled = !name.value.trim() || name.value.trim() === m.me.name; });

  root.append(topBar(ctx, t('Mein Profil')), page(
    section(null, h('p', { class: 'muted small' }, t('Deinen Namen sehen nur deine Kontakte und Gruppen. Deine Bilder sieht nur, wem du sie zeigst.')), h('form', { class: 'inline', onsubmit: guard(async () => { await m.setName(name.value); name.value = m.me.name; save.disabled = true; toast(t('Name gespeichert')); }) }, name, save), face.el,
      h('div', { class: 'rows' }, toggle('showPic', t('Neue Kontakte sehen meine Bilder'), t('Ausgeschaltet erfahren sie nur, dass es welche gibt, und du gibst sie jedem einzeln frei.')))),
    section(t('Dafür brenne ich'), h('div', { class: 'rows' }, h('a', { class: 'row', href: '#/favorites' }, icon('star'), h('span', { class: 'grow' }, t('Ansehen und ergänzen'), h('span', { class: 'block muted small' }, t('Was du gern tust und magst. Deine Kontakte können es sehen.'))), icon('next'))))));
  return live(ctx, ['account', 'contacts', 'pics'], face.draw);
}
