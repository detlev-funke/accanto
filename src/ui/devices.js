// Einstellung „Mehrere Geräte“: Ablage auf den Servern an oder aus, dazu der Weg zum nächsten Gerät.
import { confirmSheet, h, icon, sheet, toast } from './dom.js';
import { t, tn } from './lang.js';
import { section } from './parts.js';

/** showKey(): geheimen Schlüssel zeigen → { el, draw } */
export function devicesSection({ m }, showKey) {
  const box = h('input', { type: 'checkbox', role: 'switch', onchange: change }), hint = h('span', { class: 'block muted small' }), rest = h('p', { class: 'muted small', role: 'status' });
  const add = h('button', { class: 'row', onclick: next }, icon('plus'), h('span', { class: 'grow' }, t('Weiteres Gerät anmelden')));
  async function change() {
    const on = box.checked; box.disabled = true;
    try {
      if (on || await confirmSheet({ title: t('Nur noch einzeln nutzen?'), text: t('Accanto löscht deine Ablage von den Servern. Jedes deiner Geräte behält, was es hat, und macht ab dann für sich weiter.'), ok: t('Ausschalten') })) await m.setDevices(on);
    } catch (e) { toast(t(e.message)); }
    box.disabled = false; draw();
  }
  function next() {
    const s = sheet(h('div', { class: 'stack' }, h('ol', { class: 'steps' }, [t('Öffne Accanto auf dem anderen Gerät.'), t('Tippe dort auf „Ich habe schon einen Accanto-Schlüssel“.'), t('Gib deinen geheimen Schlüssel ein. Der Rest kommt von selbst, solange ein Server erreichbar ist.')].map(x => h('li', {}, x))),
      h('button', { class: 'btn primary wide', onclick: () => { s.close(); showKey(); } }, icon('key'), t('Geheimen Schlüssel zeigen'))), { title: t('Weiteres Gerät anmelden') });
  }
  const log = h('span', { class: 'block muted small' }), sync = h('a', { class: 'row', href: '#/sync' }, icon('clock'), h('span', { class: 'grow' }, t('Abgleich'), log), icon('next'));
  function draw() {
    box.checked = m.devices; add.hidden = sync.hidden = !m.devices;
    if (m.devices) log.textContent = m.sync?.view().waiting ? t('Wartet auf ein anderes Gerät') : t('Auf Stand');
    hint.textContent = m.devices ? t('Kontakte, Gruppen, Listen, To-dos, Tagebuch und Notizen liegen verschlüsselt auf deinen Servern, damit sich deine Geräte abgleichen können.')
      : t('Kontakte, Gruppen, Listen, To-dos, Tagebuch und Notizen bleiben auf diesem Gerät. Schalte es ein, wenn du ein zweites dazunehmen willst.');
    const n = m.devices ? 0 : m.leftovers.length;
    rest.hidden = !n; rest.textContent = n ? tn(n, 'Auf {n} Server liegt noch etwas. Accanto löscht es, sobald er antwortet.', 'Auf {n} Servern liegt noch etwas. Accanto löscht es, sobald sie antworten.') : '';
  }
  draw();
  return { draw, el: section(t('Mehrere Geräte'), h('div', { class: 'rows' }, h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Auf mehreren Geräten nutzen'), hint), box), add, sync,
    h('a', { class: 'row', href: '#/privacy/geraete' }, icon('lock'), h('span', { class: 'grow' }, t('So reisen deine Daten')), icon('next'))), rest) };
}
