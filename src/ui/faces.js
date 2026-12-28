// Profilbilder: überall am Kürzel, die eigenen und je Kontakt ausgesuchten, dazu das Tauschen (messenger.js, „Profilbilder“).
import { openPicture } from '../core/picture.js';
import { PROJECT } from '../core/project.js';
import { avatar, h, icon, iconBtn, menuSheet, sheet, showFaces, toast, useFaces } from './dom.js';
import { t } from './lang.js';
import { guard, live } from './parts.js';
import { myShotsRow, pickImage, shotsLabel, shotsRow, viewShots } from './shots.js';

const NONE = { data: '', url: '' }, urls = new Map(); // id → { data, url }
/** Objekt-URL des Bildes oder ''. Hat es sich geändert, wird das alte freigegeben, sobald es niemand mehr zeigt. */
function urlOf(m, id) {
  const data = m.me ? m.picture(id) : '', old = urls.get(id) ?? NONE;
  if (data === old.data) return old.url;
  const found = openPicture(data), url = found ? URL.createObjectURL(new Blob([found.bytes], { type: found.mime })) : '';
  urls.set(id, { data, url }); if (old.url) setTimeout(() => URL.revokeObjectURL(old.url), 1000);
  return url;
}
export function startFaces(ctx) {
  const { m } = ctx;
  useFaces(id => urlOf(m, id), id => !!m.me && m.shots(id).some(s => s.fresh));
  live(ctx, ['pics', 'contacts', 'account'], showFaces);
  m.addEventListener('change', ({ detail: { type, conv } }) => { if (type === 'picwish' && !document.hidden && !location.hash.startsWith(`#/chat/${conv}`)) toast(t('{name} möchte Bilder mit dir tauschen', { name: m.displayName(conv) })); });
}
/** Für die Kontakt- und Infoseite: Statusbilder und Profilbild lassen sich groß ansehen. */
export function bigAvatar(ctx, id, name, options) {
  const { m } = ctx, face = avatar(id, name, { ...options, ring: true }), url = urlOf(m, id), shots = m.shots(id);
  if (shots.length) return h('button', { type: 'button', class: 'face-open', 'aria-label': shotsLabel(shots, name), onclick: () => viewShots(ctx, id, { face: urlOf(m, id) }) }, face);
  return url ? h('button', { type: 'button', class: 'face-open', 'aria-label': t('Bild von {name} ansehen', { name }), onclick: () => sheet(h('img', { class: 'face-big', src: urlOf(m, id), alt: t('Bild von {name}', { name }) }), { title: name }) }, face) : face;
}

// --- Aussuchen und zuschneiden ---
const VIEW = 560, ZOOM = 4; // Kantenlänge der Vorschau in Bildpunkten
async function crop(platform, file, save) {
  const image = await platform.openFace(file), short = Math.min(image.width, image.height), at = { zoom: 1, x: image.width / 2, y: image.height / 2 };
  const canvas = h('canvas', { class: 'crop', width: VIEW, height: VIEW, tabindex: '0', role: 'img', 'aria-label': t('Ausschnitt. Verschieben mit den Pfeiltasten.') }), pen = canvas.getContext('2d'), fingers = new Map();
  const zoom = h('input', { type: 'range', min: '1', max: String(ZOOM), step: '0.01', value: '1', 'aria-label': t('Vergrößern'), oninput: () => { at.zoom = Number(zoom.value); draw(); } });
  const side = () => short / at.zoom;
  const draw = () => {
    const s = side(); at.x = Math.min(image.width - s / 2, Math.max(s / 2, at.x)); at.y = Math.min(image.height - s / 2, Math.max(s / 2, at.y));
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, VIEW, VIEW); pen.drawImage(image, at.x - s / 2, at.y - s / 2, s, s, 0, 0, VIEW, VIEW);
  };
  const setZoom = z => { at.zoom = Math.min(ZOOM, Math.max(1, z)); zoom.value = String(at.zoom); draw(); };
  const span = () => { const [a, b] = fingers.values(); return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  const release = e => { fingers.delete(e.pointerId); };
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  canvas.addEventListener('pointermove', e => {
    const old = fingers.get(e.pointerId);
    if (!old) return;
    const before = fingers.size === 2 && span(), scale = side() / canvas.clientWidth / fingers.size;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); at.x -= (e.clientX - old.x) * scale; at.y -= (e.clientY - old.y) * scale;
    if (before) setZoom(at.zoom * span() / before); else draw();
  });
  canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', e => { e.preventDefault(); setZoom(at.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
  canvas.addEventListener('keydown', e => { const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? []; if (x === undefined) return; e.preventDefault(); at.x += x * side() / 20; at.y += y * side() / 20; draw(); });
  draw();
  const s = sheet(h('div', { class: 'stack' }, h('div', { class: 'crop-frame' }, canvas), h('label', { class: 'crop-zoom' }, icon('search'), zoom),
    h('button', { class: 'btn primary wide', onclick: guard(async () => { const size = side(); await save(await platform.encodeFace(image, at.x - size / 2, at.y - size / 2, size)); s.close(); }) }, t('Übernehmen')),
    h('button', { class: 'btn wide', onclick: () => s.close() }, t('Abbrechen'))), { title: t('Ausschnitt wählen'), onclose: () => { image.width = image.height = 0; } });
}
/** Zeile, über die man ein Bild aussucht, wechselt oder entfernt */
function pickRow({ platform }, { face, label, hint, has, title, remove, save }) {
  const start = () => pickImage(file => crop(platform, file, async bytes => { await save(bytes); toast(t('Bild gespeichert')); }));
  return h('button', { type: 'button', class: 'row', onclick: () => has ? menuSheet([{ icon: 'image', label: t('Anderes Bild wählen'), run: start }, { icon: 'trash', label: remove, danger: true, run: guard(() => save(null)) }], { title }) : start() },
    face, h('span', { class: 'grow' }, label, h('span', { class: 'block muted small' }, hint)), icon(has ? 'edit' : 'plus'));
}

// --- Einstellungen: mein Bild und wer es sieht ---
const others = m => m.contacts().filter(c => c.id !== PROJECT.pubkey);
const showToggle = (m, id, label, hint) => { const box = h('input', { type: 'checkbox', role: 'switch', checked: m.pictures(id).shown, onchange: guard(async () => { try { await m.showPicture(id, box.checked); } finally { box.checked = m.pictures(id).shown; } }) }); return h('label', { class: 'row toggle' }, label, hint, box); };
export function myFace(ctx) {
  const { m } = ctx, el = h('div', { class: 'rows' });
  const draw = () => {
    if (!m.me) return;
    const has = !!m.picture(m.me.pubkey), all = others(m), focus = [...el.children].indexOf(document.activeElement);
    el.replaceChildren(...[
      pickRow(ctx, { face: avatar(m.me.pubkey, m.me.name), label: t('Mein Profilbild'), hint: has ? t('Ändern oder entfernen') : t('Noch keins ausgesucht'), has, title: t('Mein Profilbild'), remove: t('Bild entfernen'), save: bytes => m.setPicture(bytes) }), myShotsRow(ctx),
      all.length > 0 && h('button', { type: 'button', class: 'row', onclick: viewers }, icon('users'), h('span', { class: 'grow' }, t('Wer meine Bilder sieht'), h('span', { class: 'block muted small' }, t('{n} von {all} Kontakten', { n: all.filter(c => m.pictures(c.id).shown).length, all: all.length }))), icon('next')),
    ].filter(Boolean));
    el.children[focus]?.focus({ preventScroll: true });
  };
  const viewers = () => sheet(h('div', { class: 'stack' }, h('p', { class: 'muted small' }, t('Alle anderen erfahren nur, dass es Bilder gibt, und können dich darum bitten.')), h('div', { class: 'rows' }, others(m).map(c => showToggle(m, c.id, avatar(c.id, m.displayName(c.id), { small: true }), h('span', { class: 'grow ellipsis' }, m.displayName(c.id)))))), { title: t('Wer meine Bilder sieht') });
  draw();
  return { el, draw };
}

// --- Kontaktseite ---
/** Mein eigenes Bild für die Person oder Gruppe, gleich beim „Name bei dir“ */
export const faceForRow = (ctx, id, name) => { const { m } = ctx, { own } = m.pictures(id); return pickRow(ctx, { face: icon('image'), label: t('Bild bei dir'), hint: own ? t('Selbst ausgesucht. Siehst nur du.') : t('Such dir selbst eins für {name} aus. Siehst nur du.', { name }), has: own, title: t('Bild bei dir'), remove: t('Bild entfernen'), save: bytes => m.setPictureFor(id, bytes) }); };
const ask = (m, id, name) => guard(async () => { await m.askPicture(id); toast(m.picture(m.me.pubkey) || m.shots(m.me.pubkey).length ? t('{name} bekommt deine Anfrage', { name }) : t('{name} bekommt deine Anfrage. Ein eigenes Bild legst du in den Einstellungen fest.', { name }), 4500); });
/** Tauschen und freigeben */
export function faceRows(ctx, id, name) {
  if (id === PROJECT.pubkey) return [];
  const { m } = ctx, { wants, has, asked } = m.pictures(id), row = (label, hint, button, run, primary) => h('div', { class: 'row face-row' }, icon('user'), h('span', { class: 'grow' }, label, hint && h('span', { class: 'block muted small' }, hint)), h('button', { type: 'button', class: `btn ${primary ? 'primary' : ''}`, onclick: run }, button));
  return [
    shotsRow(ctx, id),
    wants ? row(t('{name} möchte Bilder mit dir tauschen', { name }), '', t('Tauschen'), guard(() => m.showPicture(id, true)), true)
      : asked ? row(t('Bildertausch angefragt'), t('Sobald {name} zustimmt, seht ihr eure Bilder.', { name }), t('Doch nicht'), guard(() => m.askPicture(id, false)))
        : has && row(t('Von {name} gibt es Bilder', { name }), '', t('Bilder tauschen'), ask(m, id, name)),
    showToggle(m, id, icon('image'), h('span', { class: 'grow' }, t('Meine Bilder zeigen'), h('span', { class: 'block muted small' }, m.picture(m.me.pubkey) || m.shots(m.me.pubkey).length ? t('{name} sieht deine Bilder, auch neue.', { name }) : t('Du hast noch keine. Legst du welche fest, bekommt {name} sie.', { name })))),
  ];
}

/** Schmale Leiste im Chat: Hinweis auf ein Bild oder eine Anfrage, beides lässt sich wegklicken. */
export function createFaceStrip({ m }, id, quiet) {
  const el = h('div', { class: 'face-strip', hidden: true }); let sig = '';
  function draw() {
    const conv = m.conversation(id), { wants, has, asked, hushed } = m.pictures(id), name = conv?.name, kind = quiet || !conv?.accepted || !m.isContact(id) || id === PROJECT.pubkey ? '' : wants && hushed < 2 ? 'wants' : has && !asked && !wants && !hushed ? 'has' : '';
    if (sig === `${kind} ${name}`) return;
    sig = `${kind} ${name}`; el.hidden = !kind; el.classList.toggle('asked', kind === 'wants');
    const button = (label, run, primary) => h('button', { type: 'button', class: `btn ${primary ? 'primary' : 'plain'}`, onclick: run }, label), hush = guard(() => m.hushPicture(id));
    el.replaceChildren(...kind === 'wants' ? [h('p', { role: 'status' }, t('{name} möchte Bilder mit dir tauschen', { name })), h('div', {}, button(t('Nicht jetzt'), hush), button(t('Tauschen'), guard(() => m.showPicture(id, true)), true))]
      : kind ? [h('p', {}, t('Von {name} gibt es Bilder', { name })), h('div', {}, button(t('Bilder tauschen'), ask(m, id, name)), iconBtn('close', t('Ausblenden'), hush))] : []);
  }
  draw();
  return { el, draw };
}
