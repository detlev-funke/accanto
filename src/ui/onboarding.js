// Erster Start: neues Konto oder vorhandener Schlüssel. Nach der Anmeldung zeigt app.js die Adresse, mit der man kam.
import { privacySheet } from './about.js';
import { openRestore } from './backup.js';
import { h, icon, sheet } from './dom.js';
import { appButton, offerApp } from './in-app.js';
import { introPages, pager, seen, sawIt } from './intro.js';
import { t } from './lang.js';
import { readNews } from './news.js';
import { guard, langName, logo, pickLang } from './parts.js';

export function render(root, _params, ctx) {
  const { m, platform } = ctx;
  const invited = location.hash.startsWith('#/add/');
  const name = h('input', { class: 'input', name: 'name', required: true, maxLength: 60, autocomplete: 'nickname', placeholder: t('Wie sollen dich andere sehen?') });
  const intro = introPages(platform.native), title = h('h1', { tabIndex: -1 }, 'Accanto');
  // Die Namenseingabe ist die letzte Seite der Einführung. Eingeladene und alle, die sie schon kennen, fangen gleich dort an.
  const page = h('div', { class: 'welcome-page' },
    h('div', { class: 'wordmark' }, logo(), title),
    h('p', { class: 'lead' }, invited ? t('Du bist eingeladen. Sag kurz, wie du heißt. Das sieht nur, wen du als Kontakt hast.') : t('Schreib den Menschen, die dir nah sind – privat und in der Schrift, die zu dir passt.')),
    h('form', { class: 'stack', onsubmit: guard(() => name.value.trim() && m.createAccount(name.value)) },
      h('label', { class: 'field' }, h('span', {}, t('Dein Name')), name),
      h('button', { class: 'btn primary wide' }, t('Loslegen'))),
    h('button', { class: 'btn plain wide', onclick: () => importKey(m) }, t('Ich habe schon einen Accanto-Schlüssel')),
    h('button', { class: 'btn plain wide', onclick: () => openRestore({ m }) }, t('Aus Sicherung wiederherstellen')),
    appButton(ctx),
    h('div', { class: 'welcome-more' },
      h('button', { class: 'btn plain small', onclick: () => view.go(0) }, t('Einführung')),
      h('button', { class: 'btn plain small', onclick: () => privacySheet(platform) }, t('Datenschutz')),
      h('button', { class: 'btn plain small lang-btn', onclick: pickLang }, icon('globe', t('Sprache')), langName())));
  const view = pager([...intro.pages, { el: page, bare: true, title, seen: sawIt }], { start: invited || seen() ? intro.pages.length : 0 });
  readNews(); root.append(view.el); view.begin(); offerApp(ctx);
  return () => { view.destroy(); intro.destroy(); };
}

function importKey(m) {
  const key = h('input', { class: 'input mono', type: 'password', name: 'nsec', required: true, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', placeholder: 'nsec1…' });
  const error = h('p', { class: 'danger small', role: 'alert' });
  const submit = h('button', { class: 'btn primary wide' }, t('Anmelden'));
  sheet(h('form', {
    class: 'stack', onsubmit: async e => {
      e.preventDefault();
      error.textContent = ''; submit.disabled = true; submit.textContent = t('Suche deine Daten …');
      try {
        await m.importAccount(key.value);
        if (!m.me.name) askName(m);
      } catch (err) { error.textContent = t(err.message); submit.disabled = false; submit.textContent = t('Anmelden'); }
    },
  }, h('p', { class: 'muted' }, t('Schalte auf deinem anderen Gerät in den Einstellungen „Mehrere Geräte“ ein. Dort findest du auch den geheimen Schlüssel. Name, Kontakte und Gruppen kommen dann von selbst.')),
  h('label', { class: 'field' }, h('span', {}, t('Geheimer Schlüssel')), key), error, submit), { title: t('Mit Schlüssel anmelden') });
}

function askName(m) {
  const name = h('input', { class: 'input', required: true, maxLength: 60, autocomplete: 'nickname' });
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { if (name.value.trim()) { await m.setName(name.value); s.close(); } }) },
    h('p', { class: 'muted' }, t('Auf den Servern liegt noch nichts zu diesem Schlüssel. Nutzt du ihn schon auf einem anderen Gerät, schalte dort „Mehrere Geräte“ ein, dann kommt alles hierher. Oder fang hier neu an.')),
    h('label', { class: 'field' }, h('span', {}, t('Dein Name')), name), h('button', { class: 'btn primary wide' }, t('Fertig'))), { title: t('Wie heißt du?'), onclose: () => m.removeEventListener('change', came) });
  const came = ({ detail }) => { if (detail.type === 'account' && m.me?.name) s.close(); }; // das andere Gerät hat inzwischen geliefert
  m.addEventListener('change', came);
}
