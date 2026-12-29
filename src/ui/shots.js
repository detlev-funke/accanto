// Statusbilder: eigene hinzufügen und pflegen, die von Kontakten nacheinander ansehen (messenger.js, „Statusbilder“).
import { MAX_CAPTION, MAX_SHOTS, openPicture } from '../core/picture.js';
import { fmtDay, fmtTime, h, icon, menuSheet, sheet, toast } from './dom.js';
import { t, tn } from './lang.js';
import { guard, live, page, topBar } from './parts.js';
import { sortable } from './reorder.js';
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
  const gone = () => new Error(own ? t('This photo is no longer on the server. Add it again if you’d like to keep showing it.') : t('This photo is no longer on the server. Ask {name} for it if you’d like to see it.', { name }));
  openViewer(ctx, items, Math.max(0, first), {
    load: s => s.face ?? shotUrl(m, who, s.x).catch(e => { throw e.missing ? gone() : e; }),
    preview: s => { const found = s.thumb && !previews.has(s.id) && openPicture(s.thumb); if (found) previews.set(s.id, link(found)); return previews.get(s.id); },
    title: () => own ? t('You') : name, when: s => s.face ? t('Profile photo') : `${fmtDay(s.ts)}, ${fmtTime(s.ts)}`, note: s => s.text,
    shown: s => { if (!s.face) m.seeShot(who, s.x); }, closed: () => { previews.forEach(url => URL.revokeObjectURL(url)); if (document.activeElement === document.body) document.querySelector('.chat-face, .face-open')?.focus({ preventScroll: true }); }, // der Knopf hat sich inzwischen neu gezeichnet
  });
}
export const shotsLabel = (list, name) => list.some(s => s.fresh) ? t('View new status photos from {name}', { name }) : t('View status photos from {name}', { name });
const tiny = new Map(), TINY = 60; // Kennung → Objekt-URL der winzigen Vorschau aus der Liste
/** Kleines Bild: sofort die winzige Vorschau, scharf, sobald `job` das Bild selbst bringt */
function thumb(s, job) {
  const found = !tiny.has(s.x) && openPicture(s.thumb);
  if (found) { tiny.set(s.x, link(found)); if (tiny.size > TINY) { const [old, url] = tiny.entries().next().value; tiny.delete(old); URL.revokeObjectURL(url); } }
  const some = tiny.has(s.x), img = h('img', { class: 'shot-thumb', src: tiny.get(s.x), alt: '', draggable: false, hidden: !some }), none = some ? '' : h('span', { class: 'shot-thumb' }, icon('image'));
  job?.then(url => { img.src = url; img.hidden = false; none.remove?.(); }, () => {}); // ohne Netz bleibt die Vorschau
  return [img, none];
}
/** Auf der Kontaktseite: alle nebeneinander. Geladen wird dafür nichts, scharf ist nur, was schon angesehen ist. */
export function shotsRow(ctx, id) {
  const list = ctx.m.shots(id), fresh = list.filter(s => s.fresh).length;
  return list.length > 0 && h('section', { class: 'shot-row' }, h('h3', {}, t('Status photos'), h('span', { class: 'muted small' }, [tn(list.length, '{n} photo', '{n} photos'), fresh > 0 && tn(fresh, '{n} new', '{n} new')].filter(Boolean).join(' · '))),
    h('div', { class: 'shot-strip' }, list.map((s, i) => h('button', { type: 'button', class: s.fresh ? 'fresh' : '', title: s.text, 'aria-label': [s.text || t('Status photo'), t('{n} of {all}', { n: i + 1, all: list.length }), s.fresh && t('New')].filter(Boolean).join(', '), onclick: () => viewShots(ctx, id, { at: s.x }) }, thumb(s, loaded.get(s.x))))));
}

// --- Meine: eigene Seite unter dem Profil ---
export function myShotsRow(ctx) {
  const n = ctx.m.shots(ctx.m.me.pubkey).length;
  return h('a', { class: 'row', href: '#/status' }, icon('image'), h('span', { class: 'grow' }, t('My status photos'), h('span', { class: 'block muted small' }, n ? tn(n, '{n} photo', '{n} photos') : t('None chosen yet'))), icon('next'));
}
export function render(root, _params, ctx) {
  const { m, platform } = ctx, mine = () => m.me ? m.shots(m.me.pubkey) : [], rows = h('ul', { class: 'shot-list' }), said = h('p', { class: 'visually-hidden', role: 'status' });
  const add = h('button', { class: 'btn primary wide', onclick: () => pickImage(async file => compose(await platform.encodeShot(file))) }, icon('plus'), t('Add photo')), full = h('p', { class: 'muted small' }, t('15 photos is the most. Remove one to make room for a new one.'));
  const order = h('p', { class: 'muted small' }, t('Your contacts see them in this order. Drag the handle to change it.')), empty = h('div', { class: 'empty' }, icon('image'), h('p', {}, t('Show what’s on your mind: a photo and, if you like, a short caption.')));
  const preview = h('button', { type: 'button', class: 'btn wide', onclick: () => viewShots(ctx, m.me.pubkey, { at: mine()[0].x }) }, icon('play'), t('View as your contacts do'));
  const field = value => h('input', { class: 'input', maxLength: MAX_CAPTION, autocomplete: 'off', value, placeholder: t('Caption, if you like'), 'aria-label': t('Caption') });
  const compose = shot => {
    const blob = link({ bytes: shot.bytes, mime: 'image/jpeg' }), text = field(''); let kept = false;
    const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { const x = await m.addShot({ ...shot, text: text.value }); kept = true; keep(x, Promise.resolve(blob)); s.close(); }) },
      h('img', { class: 'shot-new', src: blob, alt: t('Preview') }), text, h('button', { class: 'btn primary wide' }, t('Add'))), { title: t('New status photo'), onclose: () => { if (!kept) URL.revokeObjectURL(blob); } });
  };
  const rename = shot => {
    const text = field(shot.text), s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { await m.captionShot(shot.x, text.value); s.close(); }) }, text, h('button', { class: 'btn primary wide' }, t('Save'))), { title: t('Change caption') });
    text.focus();
  };
  const move = (from, to) => {
    const { x } = mine()[from], n = mine().length;
    m.moveShot(x, to).then(() => { said.textContent = t('Now {n} of {max}', { n: to + 1, max: n }); }).catch(e => { toast(t(e.message)); draw(); });
  };
  const menu = (s, i, n) => menuSheet([{ icon: 'image', label: t('View'), run: () => viewShots(ctx, m.me.pubkey, { at: s.x }) }, { icon: 'edit', label: t('Change caption'), run: () => rename(s) },
    i > 0 && { icon: 'up', label: t('Move up'), run: () => move(i, i - 1) }, i < n - 1 && { icon: 'down', label: t('Move down'), run: () => move(i, i + 1) },
    { icon: 'trash', label: t('Remove picture'), danger: true, run: guard(async () => { await m.removeShot(s.x); drop(s.x); }) }].filter(Boolean), { title: s.text || t('Status photo') });
  const { busy } = sortable(rows, move);
  function draw() {
    if (busy()) return;
    const list = mine(), at = document.activeElement, id = at?.closest('[data-shot]')?.dataset.shot, kind = at?.className;
    add.hidden = list.length >= MAX_SHOTS; full.hidden = !add.hidden; order.hidden = list.length < 2; empty.hidden = list.length > 0; preview.hidden = !list.length;
    rows.replaceChildren(...list.map((s, i) => h('li', { 'data-shot': s.x }, h('button', { type: 'button', class: 'row', onclick: () => menu(s, i, list.length) }, thumb(s, shotUrl(m, m.me.pubkey, s.x)), h('span', { class: 'grow name' }, s.text || t('No caption'), h('span', { class: 'block muted small' }, s.waiting ? t('Still waiting for the file server') : `${fmtDay(s.ts)}, ${fmtTime(s.ts)}`))),
      list.length > 1 && h('button', { type: 'button', class: 'icon-btn grip', title: t('Move'), 'aria-label': t('Move {title}, {n} of {max}', { title: s.text || t('Status photo'), n: i + 1, max: list.length }) }, icon('grip')))));
    if (id) [...rows.children].find(r => r.dataset.shot === id)?.querySelector(kind.includes('grip') ? '.grip' : '.row')?.focus({ preventScroll: true });
  }
  root.append(topBar(ctx, t('My status photos')), page(h('p', { class: 'muted small' }, t('The people who see your profile photo also see your status photos. They stay until you remove them.')), empty, order, rows, add, full, preview, said));
  draw();
  return live(ctx, ['pics', 'account', 'contacts'], draw);
}
