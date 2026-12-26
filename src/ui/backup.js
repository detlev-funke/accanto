// Sicherung: alles in eine Datei mit Kennwort, und beim ersten Start wieder zurück.
import { fmtSize, h, icon, sheet } from './dom.js';
import { MIN_PASSWORD } from '../core/backup.js';
import { t } from './lang.js';

const MAX = 1e9;
const password = (label, more) => { const input = h('input', { class: 'input', type: 'password', required: true, maxLength: 200, autocapitalize: 'off', spellcheck: 'false', ...more }); return { input, el: h('label', { class: 'field' }, h('span', {}, label), input) }; };
const alertLine = () => h('p', { class: 'danger small', role: 'alert' });
const today = () => { const d = new Date(), two = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

export function openBackup({ m, platform }) {
  const one = password(t('Kennwort'), { name: 'kennwort', autocomplete: 'new-password' }), two = password(t('Kennwort wiederholen'), { name: 'kennwort2', autocomplete: 'new-password' });
  const error = alertLine(), go = h('button', { class: 'btn primary wide' }, t('Datei erstellen'));
  const s = sheet(h('form', {
    class: 'stack', onsubmit: async e => {
      e.preventDefault(); error.textContent = '';
      if (one.input.value.length < MIN_PASSWORD) { error.textContent = t('Das Kennwort braucht mindestens 10 Zeichen.'); return one.input.focus(); }
      if (one.input.value !== two.input.value) { error.textContent = t('Die beiden Kennwörter sind verschieden.'); return two.input.focus(); }
      go.disabled = true; go.textContent = t('Sichere …');
      try {
        const bytes = await m.backup(one.input.value), name = `Accanto-Sicherung ${today()}.accanto`;
        if (await platform.saveManually(name, bytes, 'application/octet-stream')) { s.close(); return done(platform, name, bytes.length); }
      } catch (err) { console.error('Sicherung', err); error.textContent = t(err.message); }
      go.disabled = false; go.textContent = t('Datei erstellen');
    },
  }, h('p', { class: 'muted' }, t('Mit dem Kennwort öffnest du die Datei auf einem anderen Gerät. Es lässt sich nicht zurücksetzen.')), one.el, two.el, h('p', { class: 'muted small' }, t('Mindestens 10 Zeichen, zum Beispiel ein paar Wörter hintereinander.')), error, go), { title: t('Alles sichern') });
}
function done({ native }, name, size) {
  const s = sheet(h('div', { class: 'stack' }, h('p', { class: 'state-ok' }, icon('check'), t('Die Sicherung ist fertig.')),
    h('p', { class: 'address' }, name, h('span', { class: 'block muted small' }, fmtSize(size))),
    h('p', { class: 'muted' }, !native ? t('Du findest die Datei bei deinen Downloads.') : native.staysAwake ? t('Du findest die Datei unter „Downloads“ im Ordner „Accanto“.') : t('Du findest die Datei in der App „Dateien“ im Ordner „Accanto“.'), ' ', t('Leg sie auch an einem anderen Ort ab, dann hast du sie, wenn dieses Gerät fehlt.')),
    h('button', { class: 'btn primary wide', onclick: () => s.close() }, t('Fertig'))), { title: t('Gesichert') });
}

/** restore(bytes, kennwort), text: für locked.js, sonst kommt alles aus der Datei. */
export function openRestore({ m, restore = (bytes, pass) => m.restore(bytes, pass), text = t('Kontakte, Verlauf und Einstellungen kommen zurück. Bilder und Dateien lädt Accanto nach, solange sie noch auf den Servern liegen.') }) {
  let file = null;
  const pick = h('input', { type: 'file', hidden: true, 'aria-label': t('Sicherungsdatei auswählen'), onchange: () => { file = pick.files[0] ?? file; pick.value = ''; draw(); } });
  const chosen = h('span', { class: 'grow address' }), choose = h('button', { type: 'button', class: 'btn wide', onclick: () => pick.click() }, icon('file'), chosen);
  const pass = password(t('Kennwort der Sicherung'), { name: 'kennwort', autocomplete: 'off' }), error = alertLine(), go = h('button', { class: 'btn primary wide' });
  let busy = false;
  function draw() { chosen.textContent = file ? file.name : t('Datei auswählen'); go.disabled = !file || busy; choose.disabled = pass.input.disabled = busy; go.textContent = busy ? t('Stelle wieder her …') : t('Wiederherstellen'); }
  sheet(h('form', {
    class: 'stack', onsubmit: async e => {
      e.preventDefault(); if (!file || busy) return;
      error.textContent = ''; busy = true; draw();
      try {
        if (file.size > MAX) throw new Error(t('Das ist keine Sicherung von Accanto.'));
        let bytes; try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { throw new Error(t('Die Datei ließ sich nicht lesen. Wähle sie noch einmal aus.')); }
        await restore(bytes, pass.input.value); // danach zeigt app.js die App und schließt das Blatt
      } catch (err) { console.warn('Sicherung', err.message); error.textContent = t(err.message); busy = false; draw(); }
    },
  }, h('p', { class: 'muted' }, text), choose, pick, pass.el, error, go), { title: t('Aus Sicherung wiederherstellen') });
  draw();
}
