// Erster Start: neues Konto oder vorhandener Schlüssel. Nach der Anmeldung zeigt app.js die Adresse, mit der man kam.
import { h, sheet } from './dom.js';
import { guard, logo } from './parts.js';

export function render(root, _params, { m }) {
  const invited = location.hash.startsWith('#/add/');
  const name = h('input', { class: 'input', name: 'name', required: true, maxLength: 60, autocomplete: 'nickname', placeholder: 'Wie sollen dich andere sehen?' });
  root.append(h('div', { class: 'scroll' }, h('div', { class: 'welcome-page' },
    h('div', { class: 'wordmark' }, logo(), h('h1', {}, 'Accanto')),
    h('p', { class: 'lead' }, invited ? 'Du bist eingeladen. Sag kurz, wie du heißt. Das sieht nur, wen du als Kontakt hast.' : 'Schreib den Menschen, die dir nah sind – privat und in der Schrift, die zu dir passt.'),
    h('form', { class: 'stack', onsubmit: guard(() => name.value.trim() && m.createAccount(name.value)) },
      h('label', { class: 'field' }, h('span', {}, 'Dein Name'), name),
      h('button', { class: 'btn primary wide' }, 'Loslegen')),
    h('button', { class: 'btn plain wide', onclick: () => importKey(m) }, 'Ich habe schon ein Accanto-Konto'))));
}

function importKey(m) {
  const key = h('input', { class: 'input mono', type: 'password', name: 'nsec', required: true, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', placeholder: 'nsec1…' });
  const error = h('p', { class: 'danger small', role: 'alert' });
  const submit = h('button', { class: 'btn primary wide' }, 'Anmelden');
  sheet(h('form', {
    class: 'stack', onsubmit: async e => {
      e.preventDefault();
      error.textContent = ''; submit.disabled = true; submit.textContent = 'Suche dein Konto …';
      try {
        await m.importAccount(key.value);
        if (!m.me.name) askName(m);
      } catch (err) { error.textContent = err.message; submit.disabled = false; submit.textContent = 'Anmelden'; }
    },
  }, h('p', { class: 'muted' }, 'Du findest den geheimen Schlüssel auf deinem anderen Gerät in den Einstellungen. Name, Kontakte und Gruppen kommen damit von selbst.'),
  h('label', { class: 'field' }, h('span', {}, 'Geheimer Schlüssel'), key), error, submit), { title: 'Mit Schlüssel anmelden' });
}

function askName(m) {
  const name = h('input', { class: 'input', required: true, maxLength: 60, autocomplete: 'nickname' });
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { if (name.value.trim()) { await m.setName(name.value); s.close(); } }) },
    h('p', { class: 'muted' }, 'Zu diesem Schlüssel liegt noch kein Accanto-Konto auf den Servern. Du fängst also neu an.'),
    h('label', { class: 'field' }, h('span', {}, 'Dein Name'), name), h('button', { class: 'btn primary wide' }, 'Fertig')), { title: 'Wie heißt du?' });
}
