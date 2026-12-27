// Statusbilder: eigene hinzufügen und pflegen, die von Kontakten nacheinander ansehen (messenger.js, „Statusbilder“).
import { MAX_CAPTION, MAX_SHOTS, openPicture } from '../core/picture.js';
import { fmtDay, fmtTime, h, icon, menuSheet, sheet, toast } from './dom.js';
import { t, tn } from './lang.js';
import { guard, live } from './parts.js';
import { openViewer } from './viewer.js';

let input = null, picked = null;
/** Ein Bild vom Gerät aussuchen. Das Feld liegt fest im Dokument: Die Seite darunter zeichnet sich vielleicht neu, während jemand aussucht. */
export function pickImage(run) {
  picked = run;
  if (!input) document.body.append(input = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { const [file] = input.files; input.value = ''; if (file) picked(file).catch(e => toast(t(e.message))); } }));
  input.click();
}

const loaded = new Map(), LIMIT = 20; // Kennung → Promise<Objekt-URL>, nur solange die App offen ist
const drop = id => { loaded.get(id)?.then(url => setTimeout(() => URL.revokeObjectURL(url), 60_000), () => {}); loaded.delete(id); };
const keep = (id, job) => { loaded.set(id, job); job.catch(() => loaded.delete(id)); if (loaded.size > LIMIT) drop(loaded.keys().next().value); return job; };
const link = ({ bytes, mime }) => URL.createObjectURL(new Blob([bytes], { type: mime }));
const shotUrl = (m, who, x) => loaded.get(x) ?? keep(x, m.fetchShot(who, x).then(link));

/** Nacheinander im Vollbild, ab dem ersten neuen; face: das Profilbild steht dann am Ende. */
export function viewShots(ctx, who, { face, at } = {}) {
  const { m } = ctx, list = m.shots(who), name = m.displayName(who), own = who === m.me.pubkey, previews = new Map();
  const items = [...list, ...(face ? [{ id: 'face', face }] : [])], first = at ? list.findIndex(s => s.x === at) : list.findIndex(s => s.fresh);
  const gone = () => new Error(own ? t('Dieses Bild liegt nicht mehr auf dem Server. Füg es noch einmal hinzu, wenn du es weiter zeigen möchtest.') : t('Dieses Bild liegt nicht mehr auf dem Server. Frag {name} danach, wenn du es sehen möchtest.', { name }));
  openViewer(ctx, items, Math.max(0, first), {
    load: s => s.face ?? shotUrl(m, who, s.x).catch(e => { throw e.missing ? gone() : e; }),
    preview: s => { const found = s.thumb && !previews.has(s.id) && openPicture(s.thumb); if (found) previews.set(s.id, link(found)); return previews.get(s.id); },
    title: () => own ? t('Du') : name, when: s => s.face ? t('Profilbild') : `${fmtDay(s.ts)}, ${fmtTime(s.ts)}`, note: s => s.text,
    shown: s => { if (!s.face) m.seeShot(who, s.x); }, closed: () => { previews.forEach(url => URL.revokeObjectURL(url)); if (document.activeElement === document.body) document.querySelector('.chat-face, .face-open')?.focus({ preventScroll: true }); }, // der Knopf hat sich inzwischen neu gezeichnet
  });
}
export const shotsLabel = (list, name) => list.some(s => s.fresh) ? t('Neue Statusbilder von {name} ansehen', { name }) : t('Statusbilder von {name} ansehen', { name });
/** Zeile auf der Kontaktseite */
export function shotsRow(ctx, id) {
  const list = ctx.m.shots(id), fresh = list.filter(s => s.fresh).length;
  return list.length > 0 && h('button', { type: 'button', class: 'row', onclick: () => viewShots(ctx, id) }, icon('image'), h('span', { class: 'grow' }, t('Statusbilder'), h('span', { class: 'block muted small' }, [tn(list.length, '{n} Bild', '{n} Bilder'), fresh > 0 && tn(fresh, '{n} neues', '{n} neue')].filter(Boolean).join(' · '))), icon('next'));
}

// --- Einstellungen: meine ---
export function myShotsRow(ctx) {
  const n = ctx.m.shots(ctx.m.me.pubkey).length;
  return h('button', { type: 'button', class: 'row', onclick: () => manage(ctx) }, icon('image'), h('span', { class: 'grow' }, t('Meine Statusbilder'), h('span', { class: 'block muted small' }, n ? tn(n, '{n} Bild', '{n} Bilder') : t('Noch keins ausgesucht'))), icon('next'));
}
function manage(ctx) {
  const { m, platform } = ctx, rows = h('div', { class: 'rows' }), add = h('button', { class: 'btn primary wide', onclick: () => pickImage(async file => compose(await platform.encodeShot(file))) }, icon('plus'), t('Bild hinzufügen')), full = h('p', { class: 'muted small' }, t('Zehn Bilder sind das Höchste. Entferne eins, dann passt ein neues dazu.'));
  const field = value => h('input', { class: 'input', maxLength: MAX_CAPTION, autocomplete: 'off', value, placeholder: t('Untertitel, wenn du magst'), 'aria-label': t('Untertitel') });
  const compose = shot => {
    const blob = link({ bytes: shot.bytes, mime: 'image/jpeg' }), text = field(''); let kept = false;
    const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { const x = await m.addShot({ ...shot, text: text.value }); kept = true; keep(x, Promise.resolve(blob)); s.close(); toast(t('Statusbild hinzugefügt')); }) },
      h('img', { class: 'shot-new', src: blob, alt: t('Vorschau') }), text, h('button', { class: 'btn primary wide' }, t('Hinzufügen'))), { title: t('Neues Statusbild'), onclose: () => { if (!kept) URL.revokeObjectURL(blob); } });
  };
  const rename = shot => {
    const text = field(shot.text), s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { await m.captionShot(shot.x, text.value); s.close(); }) }, text, h('button', { class: 'btn primary wide' }, t('Speichern'))), { title: t('Untertitel ändern') });
    text.focus();
  };
  const urls = new Map(), thumb = s => { const found = !urls.has(s.x) && openPicture(s.thumb); if (found) urls.set(s.x, link(found)); return urls.has(s.x) ? h('img', { class: 'shot-thumb', src: urls.get(s.x), alt: '' }) : h('span', { class: 'shot-thumb' }, icon('image')); };
  const menu = s => menuSheet([{ icon: 'image', label: t('Ansehen'), run: () => viewShots(ctx, m.me.pubkey, { at: s.x }) }, { icon: 'edit', label: t('Untertitel ändern'), run: () => rename(s) },
    { icon: 'trash', label: t('Bild entfernen'), danger: true, run: guard(async () => { await m.removeShot(s.x); drop(s.x); }) }], { title: s.text || t('Statusbild') });
  const draw = () => {
    if (!m.me) return;
    const list = m.shots(m.me.pubkey).toReversed(), focus = [...rows.children].indexOf(document.activeElement); add.hidden = list.length >= MAX_SHOTS; full.hidden = !add.hidden;
    rows.replaceChildren(...list.map(s => h('button', { type: 'button', class: 'row', onclick: () => menu(s) }, thumb(s), h('span', { class: 'grow name' }, s.text || t('Ohne Untertitel'), h('span', { class: 'block muted small' }, s.waiting ? t('Wartet noch auf den Datei-Server') : `${fmtDay(s.ts)}, ${fmtTime(s.ts)}`)), icon('more'))));
    rows.children[focus]?.focus({ preventScroll: true });
  };
  draw();
  const off = live(ctx, ['pics', 'account', 'contacts'], draw);
  sheet(h('div', { class: 'stack' }, h('p', { class: 'muted small' }, t('Deine Statusbilder sehen dieselben Leute wie dein Profilbild. Sie bleiben, bis du sie entfernst.')), rows, add, full), { title: t('Meine Statusbilder'), onclose: () => { off(); urls.forEach(url => URL.revokeObjectURL(url)); } });
}
