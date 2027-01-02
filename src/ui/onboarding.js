// First start: new account or existing key. After signing in, app.js shows the address the user came with.
import { privacySheet } from './about.js';
import { openRestore } from './backup.js';
import { h, sheet } from './dom.js';
import { appButton, offerApp } from './in-app.js';
import { introPages, pager, seen, sawIt } from './intro.js';
import { t } from './lang.js';
import { readNews } from './news.js';
import { guard, langSelect, logo } from './parts.js';
import { seekSheet } from './rescue.js';

export function render(root, _params, ctx) {
  const { m, platform } = ctx;
  const invited = location.hash.startsWith('#/add/');
  const name = h('input', { class: 'input', name: 'name', required: true, maxLength: 60, autocomplete: 'nickname', placeholder: t('What should people call you?') });
  const intro = introPages(platform.native), title = h('h1', { tabIndex: -1 }, 'Accanto');
  // Entering the name is the last page of the introduction. Those invited and all who already know it start right there.
  const page = h('div', { class: 'welcome-page' },
    h('div', { class: 'wordmark' }, logo(), title),
    h('p', { class: 'lead' }, invited ? t('You’re invited. Just tell us your name. Only your contacts will see it.') : t('Write to the people close to you – privately, and in a style that’s all yours.')),
    h('form', { class: 'stack', onsubmit: guard(() => name.value.trim() && m.createAccount(name.value)) },
      h('label', { class: 'field' }, h('span', {}, t('Your name')), name),
      h('button', { class: 'btn primary wide' }, t('Get started'))),
    h('button', { class: 'btn plain wide', onclick: () => importKey(ctx) }, t('I already have an Accanto key')),
    h('button', { class: 'btn plain wide', onclick: () => openRestore({ m }) }, t('Restore from a backup')),
    appButton(ctx),
    h('div', { class: 'welcome-more' },
      h('button', { class: 'btn plain small', onclick: () => view.go(0) }, t('Intro')),
      h('button', { class: 'btn plain small', onclick: () => privacySheet(platform) }, t('Privacy'))),
    langSelect());
  const view = pager([...intro.pages, { el: page, bare: true, title, seen: sawIt }], { start: invited || seen() ? intro.pages.length : 0 });
  readNews(); root.append(view.el); view.begin(); offerApp(ctx);
  return () => { view.destroy(); intro.destroy(); };
}

export function importKey({ m, platform }) {
  const key = h('input', { class: 'input mono', type: 'password', name: 'nsec', required: true, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', placeholder: 'nsec1…' });
  const error = h('p', { class: 'danger small', role: 'alert' });
  const submit = h('button', { class: 'btn primary wide' }, t('Sign in'));
  const s = sheet(h('form', {
    class: 'stack', onsubmit: async e => {
      e.preventDefault();
      error.textContent = ''; submit.disabled = true; submit.textContent = t('Looking for your data…');
      try {
        await m.importAccount(key.value);
        if (!m.me.name) askName(m);
      } catch (err) { error.textContent = t(err.message); submit.disabled = false; submit.textContent = t('Sign in'); }
    },
  }, h('p', { class: 'muted' }, t('Turn on “Multiple devices” in the settings on your other device. You’ll find the secret key there too. Your name, contacts and groups then arrive by themselves.')),
  h('label', { class: 'field' }, h('span', {}, t('Secret key')), key), error, submit,
  h('button', { type: 'button', class: 'btn plain wide', onclick: guard(async () => { await seekSheet({ m, platform }, () => { if (!m.me.name) askName(m); }); s.close(); }) }, t('Lost your key? Friends can help'))), { title: t('Sign in with your key') });
}

function askName(m) {
  const name = h('input', { class: 'input', required: true, maxLength: 60, autocomplete: 'nickname' });
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { if (name.value.trim()) { await m.setName(name.value); s.close(); } }) },
    h('p', { class: 'muted' }, t('There’s nothing on the servers for this key yet. If you already use it on another device, turn on “Multiple devices” there and everything will come here. Or start fresh here.')),
    h('label', { class: 'field' }, h('span', {}, t('Your name')), name), h('button', { class: 'btn primary wide' }, t('Done'))), { title: t('What’s your name?'), onclose: () => m.removeEventListener('change', came) });
  const came = ({ detail }) => { if (detail.type === 'account' && m.me?.name) s.close(); }; // the other device has delivered in the meantime
  m.addEventListener('change', came);
}
