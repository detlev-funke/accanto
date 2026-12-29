// Einstellungen, „Schlüssel und Sicherung“: geheimer Schlüssel, Sicherungsdatei, mehrere Geräte, Abmelden.
import { openBackup } from './backup.js';
import { devicesSection } from './devices.js';
import { confirmSheet, copyText, h, icon, sheet } from './dom.js';
import { t } from './lang.js';
import { live, section } from './parts.js';

export function keysPage(ctx) {
  const { m } = ctx, devices = devicesSection(ctx, () => showSecret(m));
  return { off: live(ctx, ['settings', 'account', 'sync'], () => m.me && devices.draw()), body: [
    section(t('Mein Schlüssel'), h('p', { class: 'muted small' }, t('Der geheime Schlüssel ist dein Zugang. Ohne ihn kommst du nicht mehr hinein, und niemand kann ihn ersetzen.')),
      h('div', { class: 'rows' },
        h('button', { class: 'row', onclick: () => showSecret(m) }, icon('key'), h('span', { class: 'grow' }, t('Geheimen Schlüssel sichern'))))),
    section(t('Sicherung'), h('p', { class: 'muted small' }, t('Schlüssel, Kontakte, Verlauf und Einstellungen in einer Datei, mit einem Kennwort verschlüsselt. Bilder und Dateien sind nicht dabei.')),
      h('div', { class: 'rows' }, h('button', { class: 'row', onclick: () => openBackup(ctx) }, icon('download'), h('span', { class: 'grow' }, t('Alles in eine Datei sichern'))))),
    devices.el,
    h('div', { class: 'rows' }, h('button', { class: 'row danger', onclick: () => logout(ctx) }, icon('logout'), h('span', { class: 'grow' }, t('Abmelden')))),
  ] };
}

async function showSecret(m) {
  if (!await confirmSheet({ title: t('Geheimen Schlüssel zeigen?'), text: t('Wer ihn hat, kann alles lesen und in deinem Namen schreiben. Achte darauf, dass dir niemand zusieht.'), ok: t('Schlüssel zeigen') })) return;
  sheet(h('div', { class: 'stack' }, h('p', { class: 'secret mono' }, m.me.nsec),
    h('button', { class: 'btn primary wide', onclick: () => copyText(m.me.nsec, t('Geheimer Schlüssel kopiert')) }, icon('copy'), t('Kopieren')),
    h('p', { class: 'muted small' }, t('Am besten hebst du ihn in einem Passwort-Manager auf. Schick ihn niemandem, auch nicht dem Support einer App.'))), { title: t('Dein geheimer Schlüssel') });
}

function logout(ctx) {
  const { m } = ctx;
  const s = sheet(h('div', { class: 'stack' },
    h('p', {}, m.devices ? t('Kontakte und Verlauf werden von diesem Gerät gelöscht. Mit deinem geheimen Schlüssel holst du sie wieder, soweit sie noch auf den Servern oder deinen anderen Geräten liegen. Ohne ihn ist alles für immer verloren.')
      : t('Kontakte, Verlauf und Notizen gibt es nur auf diesem Gerät, und hier werden sie gelöscht. Nur mit einer Sicherung bekommst du sie wieder, der geheime Schlüssel allein reicht dafür nicht.')),
    !m.devices && h('button', { class: 'btn primary wide', onclick: () => { s.close(); openBackup(ctx); } }, icon('download'), t('Erst alles sichern')),
    m.devices && h('button', { class: 'btn primary wide', onclick: () => { s.close(); showSecret(m); } }, icon('key'), t('Erst Schlüssel sichern')),
    h('button', { class: 'btn danger wide', onclick: async () => {
      s.close();
      if (!await confirmSheet({ title: t('Wirklich abmelden?'), text: m.devices ? t('Hast du deinen geheimen Schlüssel gesichert? Das lässt sich nicht rückgängig machen.') : t('Hast du eine Sicherung angelegt? Das lässt sich nicht rückgängig machen.'), ok: t('Ja, abmelden und löschen'), danger: true })) return;
      ctx.go('', { replace: true });
      await m.logout();
    } }, m.devices ? t('Schlüssel ist gesichert, abmelden') : t('Alles ist gesichert, abmelden'))), { title: t('Abmelden') });
}
