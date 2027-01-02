// Settings, “Key and backup”: secret key, backup file, multiple devices, signing out.
import { openBackup } from './backup.js';
import { devicesSection } from './devices.js';
import { confirmSheet, copyText, h, icon, sheet } from './dom.js';
import { t } from './lang.js';
import { live, section } from './parts.js';
import { openTakeover } from './takeover.js';
import { rescueRow } from './rescue.js';

export function keysPage(ctx) {
  const { m } = ctx, devices = devicesSection(ctx, () => showSecret(m)), friends = h('div'), alone = h('p', { class: 'muted small' }, t('The secret key is your way in. Without it you can’t get back in, and nobody can replace it.'));
  const draw = () => { friends.replaceChildren(rescueRow(ctx)); alone.hidden = !!m.rescue.state()?.ready; }; draw();
  return { off: live(ctx, ['settings', 'account', 'sync', 'contacts'], () => { if (m.me) { devices.draw(); draw(); } }), body: [
    section(t('My key'), alone,
      h('div', { class: 'rows' },
        h('button', { class: 'row', onclick: () => showSecret(m) }, icon('key'), h('span', { class: 'grow' }, t('Back up secret key'))), friends)),
    section(t('Backup'), h('p', { class: 'muted small' }, t('Key, contacts, history and settings in one file, encrypted with a password. Pictures and files aren’t included.')),
      h('div', { class: 'rows' }, h('button', { class: 'row', onclick: () => openBackup(ctx) }, icon('download'), h('span', { class: 'grow' }, t('Back up everything to a file'))),
        h('button', { class: 'row', onclick: () => openTakeover(ctx) }, icon('archive'), h('span', { class: 'grow' }, t('Bring over chats from WhatsApp or Threema'))))),
    devices.el,
    h('div', { class: 'rows' }, h('button', { class: 'row danger', onclick: () => logout(ctx) }, icon('logout'), h('span', { class: 'grow' }, t('Sign out')))),
  ] };
}

async function showSecret(m) {
  if (!await confirmSheet({ title: t('Show your secret key?'), text: t('Anyone who has it can read everything and write as you. Make sure no one’s looking.'), ok: t('Show key') })) return;
  sheet(h('div', { class: 'stack' }, h('p', { class: 'secret mono' }, m.me.nsec),
    h('button', { class: 'btn primary wide', onclick: () => copyText(m.me.nsec, t('Secret key copied')) }, icon('copy'), t('Copy')),
    h('p', { class: 'muted small' }, t('A password manager is the best place for it. Never send it to anyone, not even an app’s support team.'))), { title: t('Your secret key') });
}

function logout(ctx) {
  const { m } = ctx;
  const s = sheet(h('div', { class: 'stack' },
    h('p', {}, m.devices ? t('Contacts and history are deleted from this device. With your secret key you can get them back, as far as they’re still on the servers or your other devices. Without it, everything is lost forever.')
      : t('Contacts, history and notes exist only on this device, and they’re deleted here. Only a backup brings them back, the secret key alone isn’t enough.')),
    !m.devices && h('button', { class: 'btn primary wide', onclick: () => { s.close(); openBackup(ctx); } }, icon('download'), t('Back up everything first')),
    m.devices && h('button', { class: 'btn primary wide', onclick: () => { s.close(); showSecret(m); } }, icon('key'), t('Back up key first')),
    h('button', { class: 'btn danger wide', onclick: async () => {
      s.close();
      if (!await confirmSheet({ title: t('Really sign out?'), text: m.devices ? t('Have you backed up your secret key? This can’t be undone.') : t('Have you made a backup? This can’t be undone.'), ok: t('Yes, sign out and delete'), danger: true })) return;
      ctx.go('', { replace: true });
      await m.logout();
    } }, m.devices ? t('Key is backed up, sign out') : t('Everything is backed up, sign out'))), { title: t('Sign out') });
}
