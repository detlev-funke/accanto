// The account is there, but the keychain will not release the key (core/sealed.js). Nothing is deleted or newly created here: try again or bring the key yourself.
import { openRestore } from './backup.js';
import { secretOf } from '../core/backup.js';
import { decodeSecret } from '../core/nostr.js';
import { h, sheet } from './dom.js';
import { t } from './lang.js';
import { logo } from './parts.js';

const AGAIN = 15_000;

export function render(root, store, { gone }) {
  const said = h('p', { class: 'muted small', role: 'status' }), retry = h('button', { class: 'btn primary wide', onclick: () => attempt(true) }, t('Try again'));
  let busy = false;
  async function attempt(asked) {
    if (busy) return;
    busy = true; retry.disabled = true; if (asked) said.textContent = t('One moment …');
    try { await store.unlock(); return location.reload(); } catch (e) { if (asked) said.textContent = t('It is not working yet. Restarting the phone often helps.'); console.warn('Keychain', e.cause?.message ?? e.message); }
    busy = false; retry.disabled = false;
  }
  // Often it is fine again right away. In the background too, otherwise nothing more would arrive until the app is next opened
  setInterval(() => { if (!document.querySelector('dialog[open]')) attempt(false); }, AGAIN);
  const rescue = async sk => { busy = true; try { await store.rescue(sk); location.reload(); } finally { busy = false; } };
  root.replaceChildren(h('div', { class: 'locked' }, h('div', { class: 'stack' }, h('div', { class: 'wordmark' }, logo(), h('h1', { tabIndex: -1 }, t('Accanto is locked right now'))),
    h('p', {}, gone ? t('Your phone’s keychain no longer knows your Accanto key. Enter it yourself once, then everything goes on as before.') : t('Your phone’s keystore is not answering. This usually passes quickly.')),
    h('p', { class: 'muted' }, t('Your contacts and your history are still on this device.')),
    retry, said,
    h('button', { class: 'btn wide', onclick: () => enterKey(rescue) }, t('Enter key')),
    h('button', { class: 'btn wide', onclick: () => openRestore({ restore: async (bytes, password) => rescue(await secretOf(bytes, password)), text: t('Accanto takes only your key from it. Contacts and history stay as they are on this device.') }) }, t('Restore from a backup')))));
}

/** rescue(key) fails if it is the wrong one. Also for lock.js */
export function enterKey(rescue) {
  const key = h('input', { class: 'input mono', type: 'password', name: 'nsec', required: true, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', placeholder: 'nsec1…' });
  const error = h('p', { class: 'danger small', role: 'alert' }), go = h('button', { class: 'btn primary wide' }, t('Done'));
  sheet(h('form', { class: 'stack', onsubmit: async e => {
    e.preventDefault(); error.textContent = ''; go.disabled = true;
    try { await rescue(decodeSecret(key.value)); } catch (err) { error.textContent = t(err.message); }
    go.disabled = false;
  } }, h('p', { class: 'muted' }, t('You will find it where you put it away, or on another device in the settings.')),
  h('label', { class: 'field' }, h('span', {}, t('Secret key')), key), error, go), { title: t('Enter key') });
}
