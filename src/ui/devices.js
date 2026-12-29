// Einstellung „Mehrere Geräte“: Ablage auf den Servern an oder aus, dazu der Weg zum nächsten Gerät.
import { confirmSheet, h, icon, sheet, toast } from './dom.js';
import { t, tn } from './lang.js';
import { section } from './parts.js';

/** showKey(): geheimen Schlüssel zeigen → { el, draw } */
export function devicesSection({ m }, showKey) {
  const box = h('input', { type: 'checkbox', role: 'switch', onchange: change }), hint = h('span', { class: 'block muted small' }), rest = h('p', { class: 'muted small', role: 'status' });
  const add = h('button', { class: 'row', onclick: next }, icon('plus'), h('span', { class: 'grow' }, t('Sign in another device')));
  async function change() {
    const on = box.checked; box.disabled = true;
    try {
      if (on || await confirmSheet({ title: t('Use on one device only?'), text: t('Accanto deletes your storage from the servers. Each of your devices keeps what it has and carries on by itself from then on.'), ok: t('Turn off') })) await m.setDevices(on);
    } catch (e) { toast(t(e.message)); }
    box.disabled = false; draw();
  }
  function next() {
    const s = sheet(h('div', { class: 'stack' }, h('ol', { class: 'steps' }, [t('Open Accanto on the other device.'), t('Tap “I already have an Accanto key” there.'), t('Enter your secret key. The rest arrives by itself as long as a server can be reached.')].map(x => h('li', {}, x))),
      h('button', { class: 'btn primary wide', onclick: () => { s.close(); showKey(); } }, icon('key'), t('Show secret key'))), { title: t('Sign in another device') });
  }
  const log = h('span', { class: 'block muted small' }), sync = h('a', { class: 'row', href: '#/sync' }, icon('clock'), h('span', { class: 'grow' }, t('Sync'), log), icon('next'));
  function draw() {
    box.checked = m.devices; add.hidden = sync.hidden = !m.devices;
    if (m.devices) log.textContent = m.sync?.view().waiting ? t('Waiting for another device') : t('Up to date');
    hint.textContent = m.devices ? t('Contacts, groups, lists, to-dos, diary and notes are stored encrypted on your servers so your devices can stay in sync.')
      : t('Contacts, groups, lists, to-dos, diary and notes stay on this device. Turn it on if you want to add a second one.');
    const n = m.devices ? 0 : m.leftovers.length;
    rest.hidden = !n; rest.textContent = n ? tn(n, 'There’s still something on {n} server. Accanto deletes it as soon as it responds.', 'There’s still something on {n} servers. Accanto deletes it as soon as they respond.') : '';
  }
  draw();
  return { draw, el: section(t('Multiple devices'), h('div', { class: 'rows' }, h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Use on multiple devices'), hint), box), add, sync,
    h('a', { class: 'row', href: '#/privacy/geraete' }, icon('lock'), h('span', { class: 'grow' }, t('How your data travels')), icon('next'))), rest) };
}
