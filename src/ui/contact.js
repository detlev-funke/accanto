// Ein Kontakt: umbenennen, schreiben, blockieren, entfernen. Auch für Leute, die ich nur aus einer Gruppe kenne.
import { avatar, confirmSheet, h, icon, toast } from './dom.js';
import { guard, live, page, topBar } from './parts.js';

export function render(root, { pubkey }, ctx) {
  const { m, go } = ctx;
  const draw = () => {
    if (!/^[0-9a-f]{64}$/.test(pubkey) || pubkey === m.me.pubkey || !(m.contact(pubkey) || m.theirName(pubkey))) return root.replaceChildren(topBar(ctx, 'Kontakt'), page(h('div', { class: 'empty' }, h('p', {}, 'Diesen Kontakt gibt es nicht.'))));
    const contact = m.contact(pubkey), status = contact?.status, name = m.displayName(pubkey), profile = m.theirName(pubkey);
    const field = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', value: contact?.name ?? '', placeholder: profile || 'Name', 'aria-label': 'Name bei dir' });
    const save = h('button', { class: 'btn', disabled: true }, 'Speichern');
    field.addEventListener('input', () => { save.disabled = field.value.trim() === (contact?.name ?? ''); });
    root.replaceChildren(topBar(ctx, 'Kontakt'), page(
      h('div', { class: 'person' }, avatar(pubkey, name), h('h2', {}, name),
        profile && profile !== name && h('p', { class: 'muted small' }, `Nennt sich „${profile}“`),
        status === 'blocked' ? h('p', { class: 'danger small' }, 'Blockiert – Nachrichten kommen nicht an') : !status && h('p', { class: 'muted small' }, 'Nicht in deinen Kontakten')),
      (status === 'contact' || status === 'request') && h('button', { class: 'btn primary wide', onclick: () => go(`chat/${pubkey}`) }, icon('send'), 'Nachricht schreiben'),
      status === 'contact' && h('form', { class: 'field', onsubmit: guard(async () => { await m.renameContact(pubkey, field.value); draw(); toast('Name gespeichert'); }) },
        h('span', {}, 'Name bei dir'), h('div', { class: 'inline' }, field, save)),
      h('div', { class: 'rows' },
        !status && (h('button', { class: 'row', onclick: guard(async () => { await m.askMember(pubkey); draw(); toast(`${name} bekommt deine Anfrage`); }) }, icon('plus'), h('span', { class: 'grow' }, m.asked(pubkey) ? ['Noch einmal anfragen', h('span', { class: 'block muted small' }, 'Deine Anfrage ist unterwegs')] : 'Als Kontakt anfragen'))),
        status === 'blocked'
          ? h('button', { class: 'row', onclick: guard(() => m.unblock(pubkey)) }, icon('check'), h('span', { class: 'grow' }, 'Nicht mehr blockieren', h('span', { class: 'block muted small' }, 'Auch Nachrichten aus der Zwischenzeit können dann erscheinen')))
          : h('button', { class: 'row danger', onclick: guard(async () => {
            if (await confirmSheet({ title: `${name} blockieren?`, text: 'Neue Nachrichten von dieser Person kommen nicht mehr an, auch nicht in gemeinsamen Gruppen. Sie erfährt davon nichts.', ok: 'Blockieren', danger: true })) { await m.block(pubkey); go('', { replace: true }); }
          }) }, icon('block'), h('span', { class: 'grow' }, 'Blockieren')),
        status === 'contact' && h('button', { class: 'row danger', onclick: guard(async () => {
          if (await confirmSheet({ title: `${name} entfernen?`, text: 'Die Verbindung und der Verlauf werden auf allen deinen Geräten gelöscht. Die Person erreicht dich nicht mehr und erfährt nichts davon. Wieder verbinden könnt ihr euch nur mit einer Einladung.', ok: 'Entfernen', danger: true })) { await m.removeContact(pubkey); go('', { replace: true }); }
        }) }, icon('trash'), h('span', { class: 'grow' }, 'Kontakt entfernen')))));
  };
  draw();
  const typing = () => root.querySelector('form .btn')?.disabled === false;
  return live(ctx, ['contacts', 'groups', 'invites'], () => { if (!typing()) draw(); });
}
