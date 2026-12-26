// Das Konto ist da, aber der Schlüsselbund gibt den Schlüssel nicht heraus (core/sealed.js). Hier wird nichts gelöscht und nichts neu angelegt: noch einmal versuchen oder den Schlüssel selbst mitbringen.
import { openRestore } from './backup.js';
import { secretOf } from '../core/backup.js';
import { decodeSecret } from '../core/nostr.js';
import { h, sheet } from './dom.js';
import { t } from './lang.js';
import { logo } from './parts.js';

const AGAIN = 15_000;

export function render(root, store, { gone }) {
  const said = h('p', { class: 'muted small', role: 'status' }), retry = h('button', { class: 'btn primary wide', onclick: () => attempt(true) }, t('Erneut versuchen'));
  let busy = false;
  async function attempt(asked) {
    if (busy) return;
    busy = true; retry.disabled = true; if (asked) said.textContent = t('Einen Moment …');
    try { await store.unlock(); return location.reload(); } catch (e) { if (asked) said.textContent = t('Es klappt noch nicht. Oft hilft es, das Handy neu zu starten.'); console.warn('Schlüsselbund', e.cause?.message ?? e.message); }
    busy = false; retry.disabled = false;
  }
  // Oft ist es gleich wieder gut. Auch im Hintergrund, sonst käme bis zum nächsten Öffnen nichts mehr an
  setInterval(() => { if (!document.querySelector('dialog[open]')) attempt(false); }, AGAIN);
  const rescue = async sk => { busy = true; try { await store.rescue(sk); location.reload(); } finally { busy = false; } };
  root.replaceChildren(h('div', { class: 'locked' }, h('div', { class: 'stack' }, h('div', { class: 'wordmark' }, logo(), h('h1', { tabIndex: -1 }, t('Dein Konto ist gerade verschlossen'))),
    h('p', {}, gone ? t('Der Schlüsselbund deines Handys kennt den Schlüssel zu deinem Konto nicht mehr. Bring ihn einmal selbst mit, dann geht alles weiter wie vorher.') : t('Der Schlüsselbund deines Handys antwortet nicht. Meist ist das gleich vorbei.')),
    h('p', { class: 'muted' }, t('Deine Kontakte und dein Verlauf sind noch auf diesem Gerät.')),
    retry, said,
    h('button', { class: 'btn wide', onclick: () => enterKey(rescue) }, t('Schlüssel eingeben')),
    h('button', { class: 'btn wide', onclick: () => openRestore({ restore: async (bytes, password) => rescue(await secretOf(bytes, password)), text: t('Accanto holt daraus nur deinen Schlüssel. Kontakte und Verlauf bleiben, wie sie auf diesem Gerät sind.') }) }, t('Aus Sicherung wiederherstellen')))));
}

function enterKey(rescue) {
  const key = h('input', { class: 'input mono', type: 'password', name: 'nsec', required: true, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', placeholder: 'nsec1…' });
  const error = h('p', { class: 'danger small', role: 'alert' }), go = h('button', { class: 'btn primary wide' }, t('Fertig'));
  sheet(h('form', { class: 'stack', onsubmit: async e => {
    e.preventDefault(); error.textContent = ''; go.disabled = true;
    try { await rescue(decodeSecret(key.value)); } catch (err) { error.textContent = t(err.message); }
    go.disabled = false;
  } }, h('p', { class: 'muted' }, t('Du findest ihn dort, wo du ihn aufgehoben hast, oder auf einem anderen Gerät in den Einstellungen.')),
  h('label', { class: 'field' }, h('span', {}, t('Geheimer Schlüssel')), key), error, go), { title: t('Schlüssel eingeben') });
}
