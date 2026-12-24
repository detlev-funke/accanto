// Erster Start: neues Konto oder vorhandener Schlüssel. Nach der Anmeldung zeigt app.js die Adresse, mit der man kam.
import { h, sheet } from './dom.js';
import { guard, logo } from './parts.js';

export function render(root, _params, { m }) {
  const invited = location.hash.startsWith('#/add/');
  const name = h('input', { class: 'input', name: 'name', required: true, maxLength: 60, autocomplete: 'nickname', placeholder: 'Wie sollen dich andere sehen?' });
  root.append(h('div', { class: 'scroll' }, h('div', { class: 'welcome-page' },
    h('div', { class: 'wordmark' }, logo(), h('h1', {}, 'Accanto')),
    h('p', { class: 'lead' }, invited ? 'Jemand möchte dir hier schreiben. Sag kurz, wie du heißt.' : 'Schreib den Menschen, die dir nah sind – privat und in der Schrift, die zu dir passt.'),
    h('form', { class: 'stack', onsubmit: guard(() => name.value.trim() && m.createAccount(name.value)) },
      h('label', { class: 'field' }, h('span', {}, 'Dein Name'), name),
      h('button', { class: 'btn primary wide' }, 'Loslegen')),
    h('button', { class: 'btn plain wide', onclick: () => importKey(m) }, 'Ich habe schon einen Nostr-Schlüssel'))));
}

function importKey(m) {
  const key = h('input', { class: 'input mono', type: 'password', name: 'nsec', required: true, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', placeholder: 'nsec1…' });
  const error = h('p', { class: 'danger small', role: 'alert' });
  const submit = h('button', { class: 'btn primary wide' }, 'Anmelden');
  sheet(h('form', {
    class: 'stack', onsubmit: async e => {
      e.preventDefault();
      error.textContent = ''; submit.disabled = true; submit.textContent = 'Suche dein Profil …';
      try {
        await m.importAccount(key.value);
        if (!m.me.name) askName(m);
      } catch (err) { error.textContent = err.message; submit.disabled = false; submit.textContent = 'Anmelden'; }
    },
  }, h('p', { class: 'muted' }, 'Dein geheimer Schlüssel bleibt auf diesem Gerät. Gib ihn nur in Apps ein, denen du vertraust.'),
  h('label', { class: 'field' }, h('span', {}, 'Geheimer Schlüssel'), key), error, submit), { title: 'Mit Schlüssel anmelden' });
}

function askName(m) {
  const name = h('input', { class: 'input', required: true, maxLength: 60, autocomplete: 'nickname' });
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { if (name.value.trim()) { await m.setName(name.value); s.close(); } }) },
    h('p', { class: 'muted' }, 'Zu diesem Schlüssel gibt es noch keinen Namen.'),
    h('label', { class: 'field' }, h('span', {}, 'Dein Name'), name), h('button', { class: 'btn primary wide' }, 'Fertig')), { title: 'Wie heißt du?' });
}
