// Ein Kontakt: umbenennen, Schlüssel, schreiben, blockieren, entfernen.
import { npubEncode } from '../core/nostr.js';
import { contactLink } from './add.js';
import { avatar, confirmSheet, copyText, h, icon, sheet, toast } from './dom.js';
import { guard, live, page, shortNpub, topBar } from './parts.js';

export function render(root, { pubkey }, ctx) {
  const { m, go, platform } = ctx;
  const draw = () => {
    if (!/^[0-9a-f]{64}$/.test(pubkey) || pubkey === m.me.pubkey) return root.replaceChildren(topBar(ctx, 'Kontakt'), page(h('div', { class: 'empty' }, h('p', {}, 'Diesen Kontakt gibt es nicht.'))));
    const contact = m.contact(pubkey), status = contact?.status, name = m.displayName(pubkey), profile = m.profiles.get(pubkey)?.name, npub = npubEncode(pubkey);
    const field = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', value: contact?.name ?? '', placeholder: profile || 'Name', 'aria-label': 'Name bei dir' });
    const save = h('button', { class: 'btn', disabled: true }, 'Speichern');
    field.addEventListener('input', () => { save.disabled = field.value.trim() === (contact?.name ?? ''); });
    root.replaceChildren(topBar(ctx, 'Kontakt'), page(
      h('div', { class: 'person' }, avatar(pubkey, name), h('h2', {}, name),
        profile && profile !== name && h('p', { class: 'muted small' }, `Nennt sich „${profile}“`),
        status === 'blocked' ? h('p', { class: 'danger small' }, 'Blockiert – Nachrichten kommen nicht an') : !status && h('p', { class: 'muted small' }, 'Nicht in deinen Kontakten')),
      status !== 'blocked' && h('button', { class: 'btn primary wide', onclick: guard(async () => go(`chat/${await m.openConversation([pubkey])}`)) }, icon('send'), 'Nachricht schreiben'),
      status === 'contact' && h('form', { class: 'field', onsubmit: guard(async () => { await m.renameContact(pubkey, field.value); draw(); toast('Name gespeichert'); }) },
        h('span', {}, 'Name bei dir'), h('div', { class: 'inline' }, field, save)),
      h('div', { class: 'rows' },
        !status && h('button', { class: 'row', onclick: guard(async () => { await m.addContact(pubkey); toast(`${m.displayName(pubkey)} ist jetzt dein Kontakt`); }) }, icon('plus'), h('span', { class: 'grow' }, 'Zu Kontakten hinzufügen')),
        h('button', { class: 'row', onclick: () => copyText(npub, 'Schlüssel kopiert') }, icon('copy'), h('span', { class: 'grow' }, 'Schlüssel kopieren', h('span', { class: 'block muted small mono ellipsis' }, shortNpub(pubkey)))),
        h('button', { class: 'row', onclick: () => sheet(h('div', { class: 'stack center' }, h('div', { class: 'qr' }, platform.qrSvg(contactLink(npub, name, contact?.code))), h('p', { class: 'muted small' }, 'So kann jemand anderes diesen Kontakt hinzufügen.')), { title: name }) }, icon('qr'), h('span', { class: 'grow' }, 'QR-Code zeigen')),
        status === 'blocked'
          ? h('button', { class: 'row', onclick: guard(() => m.unblock(pubkey)) }, icon('check'), h('span', { class: 'grow' }, 'Nicht mehr blockieren'))
          : h('button', { class: 'row danger', onclick: guard(async () => {
            if (await confirmSheet({ title: `${name} blockieren?`, text: 'Neue Nachrichten von dieser Person kommen nicht mehr an, auch nicht in gemeinsamen Gruppen. Sie erfährt davon nichts.', ok: 'Blockieren', danger: true })) { await m.block(pubkey); go('', { replace: true }); }
          }) }, icon('block'), h('span', { class: 'grow' }, 'Blockieren')),
        status === 'contact' && h('button', { class: 'row danger', onclick: guard(async () => {
          if (await confirmSheet({ title: `${name} entfernen?`, text: 'Der bisherige Verlauf bleibt erhalten.', ok: 'Entfernen', danger: true })) { await m.removeContact(pubkey); go('', { replace: true }); }
        }) }, icon('trash'), h('span', { class: 'grow' }, 'Kontakt entfernen')))));
  };
  draw();
  const typing = () => root.querySelector('form .btn')?.disabled === false;
  return live(ctx, ['contacts', 'profile'], () => { if (!typing()) draw(); });
}
