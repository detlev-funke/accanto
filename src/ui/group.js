// Neue Gruppe: Kontakte auswählen, benennen, loslegen.
import { normalize } from '../core/text.js';
import { avatar, h, icon, toast } from './dom.js';
import { guard, page, topBar } from './parts.js';

export function render(root, _params, ctx) {
  const { m, go } = ctx, contacts = m.contacts(), chosen = new Set();
  if (!contacts.length) {
    root.append(topBar(ctx, 'Neue Gruppe'), page(h('div', { class: 'empty' }, h('p', {}, 'Für eine Gruppe brauchst du erst Kontakte.'), h('a', { class: 'btn primary', href: '#/add' }, 'Kontakt hinzufügen'))));
    return;
  }
  const name = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', placeholder: 'Zum Beispiel Familie' });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Kontakte durchsuchen', 'aria-label': 'Kontakte durchsuchen', oninput: () => {
    const q = normalize(search.value.trim());
    rows.forEach(([row, label]) => { row.hidden = !label.includes(q); });
    none.hidden = rows.some(([row]) => !row.hidden);
  } });
  const none = h('p', { class: 'muted', hidden: true }, 'Niemand mit diesem Namen.');
  const create = h('button', { class: 'btn primary wide', disabled: true });
  const update = () => { create.disabled = chosen.size < 2; create.textContent = chosen.size < 2 ? 'Wähle mindestens zwei Kontakte' : `Gruppe mit ${chosen.size} Kontakten erstellen`; };
  const rows = contacts.map(({ pubkey }) => {
    const label = m.displayName(pubkey);
    const box = h('input', { type: 'checkbox', onchange: () => { box.checked ? chosen.add(pubkey) : chosen.delete(pubkey); update(); } });
    return [h('label', { class: 'row pick' }, avatar(pubkey, label), h('span', { class: 'grow ellipsis' }, label), box, h('span', { class: 'tick' }, icon('check'))), normalize(label)];
  });
  update();
  root.append(topBar(ctx, 'Neue Gruppe'), h('form', { class: 'with-footer', onsubmit: guard(async () => {
    const same = m.conversations().find(c => c.group && c.peers.length === chosen.size && c.peers.every(p => chosen.has(p)));
    if (same) toast('Mit genau diesen Leuten gibt es schon eine Gruppe');
    go(`chat/${same?.id ?? await m.openConversation([...chosen], name.value)}`, { replace: true });
  }) },
  page(h('label', { class: 'field' }, h('span', {}, 'Name der Gruppe'), name),
    contacts.length > 7 && search, h('div', { class: 'rows' }, rows.map(r => r[0])), none),
  h('footer', { class: 'footer stack' }, h('p', { class: 'muted small' }, 'Die Mitglieder stehen danach fest. Für eine andere Runde legst du eine neue Gruppe an.'), create)));
}
