// New group: choose contacts, name it, get going.
import { normalize } from '../core/text.js';
import { avatar, h, icon } from './dom.js';
import { t, tn } from './lang.js';
import { guard, page, topBar } from './parts.js';

/** Contacts to tick off; chosen: a set that follows along */
export function picker(m, contacts, chosen, changed) {
  const search = h('input', { class: 'input', type: 'search', placeholder: t('Search contacts'), 'aria-label': t('Search contacts'), oninput: () => {
    const q = normalize(search.value.trim());
    rows.forEach(([row, label]) => { row.hidden = !label.includes(q); });
    none.hidden = rows.some(([row]) => !row.hidden);
  } });
  const none = h('p', { class: 'muted', hidden: true }, t('No one by that name.'));
  const rows = contacts.map(({ id: pubkey }) => {
    const label = m.displayName(pubkey);
    const box = h('input', { type: 'checkbox', checked: chosen.has(pubkey), onchange: () => { if (box.checked) chosen.add(pubkey); else chosen.delete(pubkey); changed(); } });
    return [h('label', { class: 'row pick' }, avatar(pubkey, label), h('span', { class: 'grow ellipsis' }, label), box, h('span', { class: 'tick' }, icon('check'))), normalize(label)];
  });
  return [contacts.length > 7 && search, h('div', { class: 'rows' }, rows.map(r => r[0])), none];
}

export function render(root, _params, ctx) {
  const { m, go } = ctx, contacts = m.contacts().filter(c => !m.nearOnly(c.id)), chosen = new Set();
  if (!contacts.length) {
    root.append(topBar(ctx, t('New group')), page(h('div', { class: 'empty' }, h('p', {}, t('You need some contacts before you can start a group.')), h('a', { class: 'btn primary', href: '#/add' }, t('Add contact')))));
    return;
  }
  const name = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', placeholder: t('For example, Family') });
  const create = h('button', { class: 'btn primary wide', disabled: true });
  const update = () => { create.disabled = chosen.size < 2; create.textContent = chosen.size < 2 ? t('Pick at least two contacts') : tn(chosen.size, 'Create group with {n} contact', 'Create group with {n} contacts'); };
  const list = picker(m, contacts, chosen, () => update());
  update();
  root.append(topBar(ctx, t('New group')), h('form', { class: 'with-footer', onsubmit: guard(async () => {
    go(`chat/${await m.createGroup([...chosen], name.value)}`, { replace: true });
  }) },
  page(h('label', { class: 'field' }, h('span', {}, t('Group name')), name),
    list),
  h('footer', { class: 'footer stack' }, h('p', { class: 'muted small' }, t('You can add and remove people later.')), create)));
}
