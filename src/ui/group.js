// Neue Gruppe: Kontakte auswählen, benennen, loslegen.
import { normalize } from '../core/text.js';
import { avatar, h, icon } from './dom.js';
import { t, tn } from './lang.js';
import { guard, page, topBar } from './parts.js';

export function render(root, _params, ctx) {
  const { m, go } = ctx, contacts = m.contacts().filter(c => !m.nearOnly(c.id)), chosen = new Set();
  if (!contacts.length) {
    root.append(topBar(ctx, t('Neue Gruppe')), page(h('div', { class: 'empty' }, h('p', {}, t('Für eine Gruppe brauchst du erst Kontakte.')), h('a', { class: 'btn primary', href: '#/add' }, t('Kontakt hinzufügen')))));
    return;
  }
  const name = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', placeholder: t('Zum Beispiel Familie') });
  const search = h('input', { class: 'input', type: 'search', placeholder: t('Kontakte durchsuchen'), 'aria-label': t('Kontakte durchsuchen'), oninput: () => {
    const q = normalize(search.value.trim());
    rows.forEach(([row, label]) => { row.hidden = !label.includes(q); });
    none.hidden = rows.some(([row]) => !row.hidden);
  } });
  const none = h('p', { class: 'muted', hidden: true }, t('Niemand mit diesem Namen.'));
  const create = h('button', { class: 'btn primary wide', disabled: true });
  const update = () => { create.disabled = chosen.size < 2; create.textContent = chosen.size < 2 ? t('Wähle mindestens zwei Kontakte') : tn(chosen.size, 'Gruppe mit {n} Kontakt erstellen', 'Gruppe mit {n} Kontakten erstellen'); };
  const rows = contacts.map(({ id: pubkey }) => {
    const label = m.displayName(pubkey);
    const box = h('input', { type: 'checkbox', onchange: () => { box.checked ? chosen.add(pubkey) : chosen.delete(pubkey); update(); } });
    return [h('label', { class: 'row pick' }, avatar(pubkey, label), h('span', { class: 'grow ellipsis' }, label), box, h('span', { class: 'tick' }, icon('check'))), normalize(label)];
  });
  update();
  root.append(topBar(ctx, t('Neue Gruppe')), h('form', { class: 'with-footer', onsubmit: guard(async () => {
    go(`chat/${await m.createGroup([...chosen], name.value)}`, { replace: true });
  }) },
  page(h('label', { class: 'field' }, h('span', {}, t('Name der Gruppe')), name),
    contacts.length > 7 && search, h('div', { class: 'rows' }, rows.map(r => r[0])), none),
  h('footer', { class: 'footer stack' }, h('p', { class: 'muted small' }, t('Die Mitglieder stehen danach fest. Für eine andere Runde legst du eine neue Gruppe an.')), create)));
}
