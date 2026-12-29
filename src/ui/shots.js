// Status pictures: add and manage your own, view those of contacts one after the other (messenger.js, “Status pictures”).
import { MAX_CAPTION, MAX_SHOTS, MAX_TITLE, openPicture, SHOT_SIDE } from '../core/picture.js';
import { crop, cropFace } from './crop.js';
import { fmtDay, fmtTime, h, icon, menuSheet, sheet, toast } from './dom.js';
import { date, t, tn } from './lang.js';
import { dressLetters } from './letters.js';
import { moodTip, moodWord } from './mood.js';
import { guard, live, page, topBar } from './parts.js';
import { sortable } from './reorder.js';
import { applyStyle } from './style.js';
import { createStyleBar } from './style-bar.js';
import { openViewer } from './viewer.js';

let input = null, picked = null;
/** Choose a picture from the device. The field has a fixed place in the document: the page below may redraw while someone is choosing. */
export function pickImage(run) {
  picked = run;
  if (!input) document.body.append(input = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { const [file] = input.files; input.value = ''; if (file) picked(file).catch(e => toast(t(e.message))); } }));
  input.click();
}

const loaded = new Map(), LIMIT = 20; // ID → Promise<object URL>, only while the app is open
const drop = id => { loaded.get(id)?.then(url => setTimeout(() => URL.revokeObjectURL(url), 60_000), () => {}); loaded.delete(id); };
const keep = (id, job) => { loaded.set(id, job); job.catch(() => loaded.delete(id)); if (loaded.size > LIMIT) drop(loaded.keys().next().value); return job; };
const link = ({ bytes, mime }) => URL.createObjectURL(new Blob([bytes], { type: mime }));
const shotUrl = (m, who, x) => loaded.get(x) ?? keep(x, m.fetchShot(who, x).then(link));

const nameOf = s => s.title || s.text.split('\n')[0];
/** Title and description, as a bubble in the style; null without either */
function words(m, s) {
  const plain = m.settings.plainStyles || !s.style, parts = [s.title && h('strong', { class: 'shot-title' }, s.title), s.text && h('span', { class: 'shot-text' }, s.text)].filter(Boolean);
  if (!parts.length) return null;
  if (plain) return h('div', { class: 'shot-words' }, moodWord(s.style), parts);
  const text = h('div', { class: 'msg-text' }, parts), box = h('div', { class: 'bubble sample shot-words' }, text);
  applyStyle(box, s.style); dressLetters(text, s.style); moodTip(box, s.style);
  return box;
}
/** One after the other in full screen, starting with the first new one; face: the profile picture then comes at the end. */
export function viewShots(ctx, who, { face, at } = {}) {
  const { m } = ctx, list = m.shots(who).filter(s => !(s.hidden || s.over) || s.x === at), name = m.displayName(who), own = who === m.me.pubkey, previews = new Map();
  const items = [...list, ...(face ? [{ id: 'face', face }] : [])], first = at ? list.findIndex(s => s.x === at) : list.findIndex(s => s.fresh);
  const gone = () => new Error(own ? t('This photo is no longer on the server. Add it again if you’d like to keep showing it.') : t('This photo is no longer on the server. Ask {name} for it if you’d like to see it.', { name }));
  openViewer(ctx, items, Math.max(0, first), {
    load: s => s.face ?? shotUrl(m, who, s.x).catch(e => { throw e.missing ? gone() : e; }),
    preview: s => { const found = s.thumb && !previews.has(s.id) && openPicture(s.thumb); if (found) previews.set(s.id, link(found)); return previews.get(s.id); },
    title: () => own ? t('You') : name, when: s => s.face ? t('Profile photo') : `${fmtDay(s.ts)}, ${fmtTime(s.ts)}`, note: s => s.face ? '' : nameOf(s), words: s => s.face ? null : words(m, s),
    shown: s => { if (!s.face) m.seeShot(who, s.x); }, closed: () => { previews.forEach(url => URL.revokeObjectURL(url)); if (document.activeElement === document.body) document.querySelector('.chat-face, .face-open')?.focus({ preventScroll: true }); }, // the button has been redrawn in the meantime
  });
}
export const shotsLabel = (list, name) => list.some(s => s.fresh) ? t('View new status photos from {name}', { name }) : t('View status photos from {name}', { name });
const tiny = new Map(), TINY = 60; // ID → object URL of the tiny preview from the list
/** Small picture: the tiny preview at once, sharp as soon as `job` delivers the picture itself */
function thumb(s, job) {
  const found = !tiny.has(s.x) && openPicture(s.thumb);
  if (found) { tiny.set(s.x, link(found)); if (tiny.size > TINY) { const [old, url] = tiny.entries().next().value; tiny.delete(old); URL.revokeObjectURL(url); } }
  const some = tiny.has(s.x), img = h('img', { class: 'shot-thumb', src: tiny.get(s.x), alt: '', draggable: false, hidden: !some }), none = some ? '' : h('span', { class: 'shot-thumb' }, icon('image'));
  job?.then(url => { img.src = url; img.hidden = false; none.remove?.(); }, () => {}); // without a network the preview stays
  return [img, none];
}
/** On the contact page: all side by side. Nothing is loaded for this, only what has already been viewed is sharp. */
export function shotsRow(ctx, id) {
  const list = ctx.m.shots(id), fresh = list.filter(s => s.fresh).length;
  return list.length > 0 && h('section', { class: 'shot-row' }, h('h3', {}, t('Status photos'), h('span', { class: 'muted small' }, [tn(list.length, '{n} photo', '{n} photos'), fresh > 0 && tn(fresh, '{n} new', '{n} new')].filter(Boolean).join(' · '))),
    h('div', { class: 'shot-strip' }, list.map((s, i) => h('button', { type: 'button', class: s.fresh ? 'fresh' : '', title: nameOf(s), 'aria-label': [nameOf(s) || t('Status photo'), t('{n} of {all}', { n: i + 1, all: list.length }), s.fresh && t('New')].filter(Boolean).join(', '), onclick: () => viewShots(ctx, id, { at: s.x }) }, thumb(s, loaded.get(s.x))))));
}

// --- Mine: a page of its own below the profile ---
export function myShotsRow(ctx) {
  const n = ctx.m.shots(ctx.m.me.pubkey).length;
  return h('a', { class: 'row', href: '#/status' }, icon('image'), h('span', { class: 'grow' }, t('My status photos'), h('span', { class: 'block muted small' }, n ? tn(n, '{n} photo', '{n} photos') : t('None chosen yet'))), icon('next'));
}
const DAY = 86400, soon = s => Math.floor(Date.now() / 1000) + s, moment = ts => `${fmtDay(ts)}, ${fmtTime(ts)}`, untilWhen = ts => t('until {day}', { day: date(ts, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) });
/** Title, description, style and how long it can be seen. save(details) */
function editor(ctx, { shot = { text: '' }, image, title, button, again, save, onclose }) {
  const { m } = ctx, field = (tag, value, label, more) => h(tag, { class: 'input', autocomplete: 'off', placeholder: label, 'aria-label': label, value, ...more });
  const head = field('input', shot.title ?? '', t('Title, if you like'), { maxLength: MAX_TITLE }), text = field('textarea', shot.text, t('Description, if you like'), { maxLength: MAX_CAPTION, rows: 3 });
  let style = shot.style ?? null, until = again ? DAY : shot.until ?? 0; // less than a year: duration from the time of saving
  const bar = createStyleBar({ m, label: t('Style of this entry'), text: () => [head.value, text.value].filter(Boolean).join('\n'), onChange: s => { style = s; applyStyle(head, s); applyStyle(text, s); } });
  head.oninput = text.oninput = () => bar.refresh();
  const times = [[0, t('No limit')], [DAY, tn(24, '{n} hour', '{n} hours')], [7 * DAY, t('1 week')], !again && shot.until && [shot.until, shot.over ? t('Expired') : untilWhen(shot.until)]].filter(Boolean);
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': t('Visible to your contacts') }, times.map(([value, label]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(value === until), onclick: e => { until = value; for (const x of chips.children) x.setAttribute('aria-pressed', String(x === e.currentTarget)); } }, label)));
  const s = sheet(h('form', { class: 'stack shot-form', onsubmit: guard(async () => { await save({ title: head.value, text: text.value, style, until: until && until <= 7 * DAY ? soon(until) : until, ...(again && { off: false }) }); s.close(); }) },
    image, head, text, bar.el, h('h3', {}, t('Visible to your contacts')), chips, h('button', { class: 'btn primary wide' }, button)), { title, onclose });
  bar.set(style); chips.querySelector('[aria-pressed=true]').scrollIntoView({ block: 'nearest', inline: 'center' }); s.el.scrollTop = 0;
}
export function render(root, _params, ctx) {
  const { m, platform } = ctx, mine = () => m.me ? m.shots(m.me.pubkey) : [], rows = h('ul', { class: 'shot-list' }), said = h('p', { class: 'visually-hidden', role: 'status' });
  /** Choose, crop, then next(finished picture) */
  const pick = next => pickImage(file => crop(platform, file, async (image, ...area) => { const shot = await platform.encodeShot(image, ...area); await next(shot); }, { free: true, side: SHOT_SIDE * 2 }));
  const add = h('button', { class: 'btn primary wide', onclick: () => pick(compose) }, icon('plus'), t('Add photo')), full = h('p', { class: 'muted small' }, t('15 photos is the most. Remove one to make room for a new one.'));
  const order = h('p', { class: 'muted small' }, t('Your contacts see them in this order. Drag the handle to change it.')), empty = h('div', { class: 'empty' }, icon('image'), h('p', {}, t('Show what’s on your mind: a photo and, if you like, a few words.')));
  const seen = () => mine().filter(s => !s.hidden && !s.over), preview = h('button', { type: 'button', class: 'btn wide', onclick: () => viewShots(ctx, m.me.pubkey, { at: seen()[0].x }) }, icon('play'), t('View as your contacts do'));
  const blobOf = shot => link({ bytes: shot.bytes, mime: 'image/jpeg' });
  const compose = shot => {
    const blob = blobOf(shot); let kept = false;
    editor(ctx, { image: h('img', { class: 'shot-new', src: blob, alt: t('Preview') }), title: t('New status photo'), button: t('Add'), save: async info => { const x = await m.addShot({ ...shot, ...info }); kept = true; keep(x, Promise.resolve(blob)); }, onclose: () => { if (!kept) URL.revokeObjectURL(blob); } });
  };
  const edit = (shot, again = false) => editor(ctx, { shot, again, title: nameOf(shot) || t('Status photo'), button: again ? t('Show again') : t('Save'), save: info => m.changeShot(shot.x, info) });
  const swap = old => pick(async shot => { const x = await m.replaceShot(old.x, shot); drop(old.x); keep(x, Promise.resolve(blobOf(shot))); });
  const asFace = guard(async shot => { const { bytes, mime } = await m.fetchShot(m.me.pubkey, shot.x); await cropFace(platform, new Blob([bytes], { type: mime }), async face => { await m.setPicture(face); toast(t('Picture saved')); }); });
  const move = (from, to) => {
    const { x } = mine()[from], n = mine().length;
    m.moveShot(x, to).then(() => { said.textContent = t('Now {n} of {max}', { n: to + 1, max: n }); }).catch(e => { toast(t(e.message)); draw(); });
  };
  const menu = (s, i, n) => menuSheet([{ icon: 'image', label: t('View'), run: () => viewShots(ctx, m.me.pubkey, { at: s.x }) }, { icon: 'edit', label: t('Edit'), run: () => edit(s) },
    s.over ? { icon: 'clock', label: t('Show again'), run: () => edit(s, true) } : s.hidden ? { icon: 'eye', label: t('Show again'), run: guard(() => m.changeShot(s.x, { off: false })) } : { icon: 'eyeoff', label: t('Hide'), run: guard(() => m.changeShot(s.x, { off: true })) },
    { icon: 'retry', label: t('Choose another picture'), run: () => swap(s) }, { icon: 'user', label: t('Use as profile picture'), run: () => asFace(s) },
    i > 0 && { icon: 'up', label: t('Move up'), run: () => move(i, i - 1) }, i < n - 1 && { icon: 'down', label: t('Move down'), run: () => move(i, i + 1) },
    { icon: 'trash', label: t('Remove picture'), danger: true, run: guard(async () => { await m.removeShot(s.x); drop(s.x); }) }].filter(Boolean), { title: nameOf(s) || t('Status photo') });
  const { busy } = sortable(rows, move);
  const state = s => s.hidden ? t('Hidden') : s.over ? t('Expired') : s.waiting ? t('Still waiting for the file server') : s.until ? untilWhen(s.until) : moment(s.ts);
  function draw() {
    if (busy()) return;
    const list = mine(), at = document.activeElement, id = at?.closest('[data-shot]')?.dataset.shot, kind = at?.className;
    add.hidden = list.length >= MAX_SHOTS; full.hidden = !add.hidden; order.hidden = list.length < 2; empty.hidden = list.length > 0; preview.hidden = !seen().length;
    rows.replaceChildren(...list.map((s, i) => h('li', { 'data-shot': s.x, class: s.hidden || s.over ? 'off' : '' }, h('button', { type: 'button', class: 'row', onclick: () => menu(s, i, list.length) }, thumb(s, shotUrl(m, m.me.pubkey, s.x)), h('span', { class: 'grow name' }, nameOf(s) || t('No title'), h('span', { class: 'block muted small' }, state(s)))),
      list.length > 1 && h('button', { type: 'button', class: 'icon-btn grip', title: t('Move'), 'aria-label': t('Move {title}, {n} of {max}', { title: nameOf(s) || t('Status photo'), n: i + 1, max: list.length }) }, icon('grip')))));
    if (id) [...rows.children].find(r => r.dataset.shot === id)?.querySelector(kind.includes('grip') ? '.grip' : '.row')?.focus({ preventScroll: true });
  }
  root.append(topBar(ctx, t('My status photos')), page(h('p', { class: 'muted small' }, t('The people who see your profile photo also see your status photos.')), empty, order, rows, add, full, preview, said));
  draw();
  return live(ctx, ['pics', 'account', 'contacts'], draw);
}
