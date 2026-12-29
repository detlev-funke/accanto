// Sicherung: alles in eine Datei mit Kennwort, und beim ersten Start wieder zurück.
import { fmtSize, h, icon, sheet } from './dom.js';
import { MIN_PASSWORD } from '../core/backup.js';
import { t } from './lang.js';

const MAX = 1e9;
const password = (label, more) => { const input = h('input', { class: 'input', type: 'password', required: true, maxLength: 200, autocapitalize: 'off', spellcheck: 'false', ...more }); return { input, el: h('label', { class: 'field' }, h('span', {}, label), input) }; };
const alertLine = () => h('p', { class: 'danger small', role: 'alert' });
const today = () => { const d = new Date(), two = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

export function openBackup({ m, platform }) {
  const one = password(t('Password'), { name: 'kennwort', autocomplete: 'new-password' }), two = password(t('Repeat password'), { name: 'kennwort2', autocomplete: 'new-password' });
  const error = alertLine(), go = h('button', { class: 'btn primary wide' }, t('Create file'));
  const s = sheet(h('form', {
    class: 'stack', onsubmit: async e => {
      e.preventDefault(); error.textContent = '';
      if (one.input.value.length < MIN_PASSWORD) { error.textContent = t('The password needs at least 10 characters.'); return one.input.focus(); }
      if (one.input.value !== two.input.value) { error.textContent = t('The two passwords don’t match.'); return two.input.focus(); }
      go.disabled = true; go.textContent = t('Backing up …');
      try {
        const bytes = await m.backup(one.input.value), name = `Accanto-Sicherung ${today()}.accanto`;
        if (await platform.saveManually(name, bytes, 'application/octet-stream')) { s.close(); return done(platform, name, bytes.length); }
      } catch (err) { console.error('Sicherung', err); error.textContent = t(err.message); }
      go.disabled = false; go.textContent = t('Create file');
    },
  }, h('p', { class: 'muted' }, t('You open the file on another device with this password. It can’t be reset.')), one.el, two.el, h('p', { class: 'muted small' }, t('At least 10 characters, for example a few words in a row.')), error, go), { title: t('Back up everything') });
}
function done({ native }, name, size) {
  const s = sheet(h('div', { class: 'stack' }, h('p', { class: 'state-ok' }, icon('check'), t('The backup is ready.')),
    h('p', { class: 'address' }, name, h('span', { class: 'block muted small' }, fmtSize(size))),
    h('p', { class: 'muted' }, !native ? t('You’ll find the file in your downloads.') : native.staysAwake ? t('You’ll find the file under “Downloads” in the “Accanto” folder.') : t('You’ll find the file in the “Files” app in the “Accanto” folder.'), ' ', t('Keep a copy somewhere else too, so you still have it if this device is gone.')),
    h('button', { class: 'btn primary wide', onclick: () => s.close() }, t('Done'))), { title: t('Backed up') });
}

/** restore(bytes, kennwort), text: für locked.js, sonst kommt alles aus der Datei. */
export function openRestore({ m, restore = (bytes, pass) => m.restore(bytes, pass), text = t('Contacts, history and settings come back. Accanto downloads photos and files again as long as they are still on the servers.') }) {
  let file = null;
  const pick = h('input', { type: 'file', hidden: true, 'aria-label': t('Choose backup file'), onchange: () => { file = pick.files[0] ?? file; pick.value = ''; draw(); } });
  const chosen = h('span', { class: 'grow address' }), choose = h('button', { type: 'button', class: 'btn wide', onclick: () => pick.click() }, icon('file'), chosen);
  const pass = password(t('Backup password'), { name: 'kennwort', autocomplete: 'off' }), error = alertLine(), go = h('button', { class: 'btn primary wide' });
  let busy = false;
  function draw() { chosen.textContent = file ? file.name : t('Choose file'); go.disabled = !file || busy; choose.disabled = pass.input.disabled = busy; go.textContent = busy ? t('Restoring …') : t('Restore'); }
  sheet(h('form', {
    class: 'stack', onsubmit: async e => {
      e.preventDefault(); if (!file || busy) return;
      error.textContent = ''; busy = true; draw();
      try {
        if (file.size > MAX) throw new Error(t('This isn’t an Accanto backup.'));
        let bytes; try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { throw new Error(t('Couldn’t read the file. Please choose it again.')); }
        await restore(bytes, pass.input.value); // danach zeigt app.js die App und schließt das Blatt
      } catch (err) { console.warn('Sicherung', err.message); error.textContent = t(err.message); busy = false; draw(); }
    },
  }, h('p', { class: 'muted' }, text), choose, pick, pass.el, error, go), { title: t('Restore from a backup') });
  draw();
}
