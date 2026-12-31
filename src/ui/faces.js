// Profile pictures: on avatars everywhere, one's own and those chosen per contact, plus exchanging them (messenger.js, “Profile pictures”).
import { openPicture } from '../core/picture.js';
import { PROJECT } from '../core/project.js';
import { cropFace } from './crop.js';
import { avatar, h, icon, iconBtn, menuSheet, sheet, showFaces, toast, useFaces } from './dom.js';
import { t } from './lang.js';
import { guard, live } from './parts.js';
import { myShotsRow, pickImage, shotsLabel, viewShots } from './shots.js';

const NONE = { data: '', url: '' }, urls = new Map(); // id → { data, url }
/** Object URL of the picture or ''. If it has changed, the old one is released as soon as nothing shows it any more. */
function urlOf(m, id) {
  const data = m.me ? m.picture(id) : '', old = urls.get(id) ?? NONE;
  if (data === old.data) return old.url;
  const found = openPicture(data), url = found ? URL.createObjectURL(new Blob([found.bytes], { type: found.mime })) : '';
  urls.set(id, { data, url }); if (old.url) setTimeout(() => URL.revokeObjectURL(old.url), 1000);
  return url;
}
/** now(): the profile on screen */
export const showFacesOf = now => useFaces(id => { const m = now()?.m; return m ? urlOf(m, id) : ''; }, id => { const m = now()?.m; return !!m?.me && m.shots(id).some(s => s.fresh); });
export function startFaces(ctx) {
  const { m } = ctx;
  live(ctx, ['pics', 'contacts', 'account'], showFaces);
  m.addEventListener('change', ({ detail: { type, conv } }) => { if (type === 'picwish' && !document.hidden && !location.hash.startsWith(`#/chat/${conv}`)) toast(t('{name} would like to swap pictures with you', { name: m.displayName(conv) })); });
}
/** For the contact and info page: status pictures and profile picture can be viewed large. */
export function bigAvatar(ctx, id, name, options) {
  const { m } = ctx, face = avatar(id, name, { ...options, ring: true }), url = urlOf(m, id), shots = m.shots(id);
  if (shots.length) return h('button', { type: 'button', class: 'face-open', 'aria-label': shotsLabel(shots, name), onclick: () => viewShots(ctx, id, { face: urlOf(m, id) }) }, face);
  return url ? h('button', { type: 'button', class: 'face-open', 'aria-label': t('View {name}’s picture', { name }), onclick: () => sheet(h('img', { class: 'face-big', src: urlOf(m, id), alt: t('Photo from {name}', { name }) }), { title: name }) }, face) : face;
}

// --- Choosing ---
/** Row for choosing, changing or removing a picture */
function pickRow({ platform }, { face, label, hint, has, title, remove, save }) {
  const start = () => pickImage(file => cropFace(platform, file, async bytes => { await save(bytes); toast(t('Picture saved')); }));
  return h('button', { type: 'button', class: 'row', onclick: () => has ? menuSheet([{ icon: 'image', label: t('Choose another picture'), run: start }, { icon: 'trash', label: remove, danger: true, run: guard(() => save(null)) }], { title }) : start() },
    face, h('span', { class: 'grow' }, label, h('span', { class: 'block muted small' }, hint)), icon(has ? 'edit' : 'plus'));
}

// --- Settings: my picture and who sees it ---
const others = m => m.contacts().filter(c => c.id !== PROJECT.pubkey);
const showToggle = (m, id, label, hint) => { const box = h('input', { type: 'checkbox', role: 'switch', checked: m.pictures(id).shown, onchange: guard(async () => { try { await m.showPicture(id, box.checked); } finally { box.checked = m.pictures(id).shown; } }) }); return h('label', { class: 'row toggle' }, label, hint, box); };
export function myFace(ctx) {
  const { m } = ctx, el = h('div', { class: 'rows' });
  const draw = () => {
    if (!m.me) return;
    const has = !!m.picture(m.me.pubkey), all = others(m), focus = [...el.children].indexOf(document.activeElement);
    el.replaceChildren(...[
      pickRow(ctx, { face: avatar(m.me.pubkey, m.me.name), label: t('My profile picture'), hint: has ? t('Change or remove') : t('None chosen yet'), has, title: t('My profile picture'), remove: t('Remove picture'), save: bytes => m.setPicture(bytes) }), m.uses('status') && myShotsRow(ctx),
      all.length > 0 && h('button', { type: 'button', class: 'row', onclick: viewers }, icon('users'), h('span', { class: 'grow' }, t('Who sees my pictures'), h('span', { class: 'block muted small' }, t('{n} of {all} contacts', { n: all.filter(c => m.pictures(c.id).shown).length, all: all.length }))), icon('next')),
    ].filter(Boolean));
    el.children[focus]?.focus({ preventScroll: true });
  };
  const viewers = () => sheet(h('div', { class: 'stack' }, h('p', { class: 'muted small' }, t('Everyone else only learns that there are pictures and can ask you for them.')), h('div', { class: 'rows' }, others(m).map(c => showToggle(m, c.id, avatar(c.id, m.displayName(c.id), { small: true }), h('span', { class: 'grow ellipsis' }, m.displayName(c.id)))))), { title: t('Who sees my pictures') });
  draw();
  return { el, draw };
}

// --- Contact page ---
/** My own picture for the person or group, right by “Your name for them” */
export const faceForRow = (ctx, id, name) => { const { m } = ctx, { own } = m.pictures(id); return pickRow(ctx, { face: icon('image'), label: t('Picture on your side'), hint: own ? t('Chosen by you. Only you can see it.') : t('Pick one for {name} yourself. Only you can see it.', { name }), has: own, title: t('Picture on your side'), remove: t('Remove picture'), save: bytes => m.setPictureFor(id, bytes) }); };
const ask = (m, id, name) => guard(async () => { await m.askPicture(id); toast(m.picture(m.me.pubkey) || m.shots(m.me.pubkey).length ? t('{name} will get your request', { name }) : t('{name} will get your request. You can set a picture of your own in your profile.', { name }), 4500); });
/** Exchange and share */
export function faceRows(ctx, id, name) {
  if (id === PROJECT.pubkey) return [];
  const { m } = ctx, { wants, has, asked } = m.pictures(id), row = (label, hint, button, run, primary) => h('div', { class: 'row face-row' }, icon('user'), h('span', { class: 'grow' }, label, hint && h('span', { class: 'block muted small' }, hint)), h('button', { type: 'button', class: `btn ${primary ? 'primary' : ''}`, onclick: run }, button));
  return [
    wants ? row(t('{name} would like to swap pictures with you', { name }), '', t('Swap'), guard(() => m.showPicture(id, true)), true)
      : asked ? row(t('Asked to swap pictures'), t('As soon as {name} agrees, you’ll see each other’s pictures.', { name }), t('Never mind'), guard(() => m.askPicture(id, false)))
        : has && row(t('There are pictures from {name}', { name }), '', t('Swap pictures'), ask(m, id, name)),
    showToggle(m, id, icon('image'), h('span', { class: 'grow' }, t('Show my pictures'), h('span', { class: 'block muted small' }, m.picture(m.me.pubkey) || m.shots(m.me.pubkey).length ? t('{name} sees your pictures, new ones too.', { name }) : t('You don’t have any yet. Once you add some, {name} will get them.', { name })))),
  ];
}

/** Narrow bar in the chat: hint about a picture or a request, both can be dismissed. */
export function createFaceStrip({ m }, id, quiet) {
  const el = h('div', { class: 'face-strip', hidden: true }); let sig = '';
  function draw() {
    const conv = m.conversation(id), { wants, has, asked, hushed } = m.pictures(id), name = conv?.name, kind = quiet || !conv?.accepted || !m.isContact(id) || id === PROJECT.pubkey ? '' : wants && hushed < 2 ? 'wants' : has && !asked && !wants && !hushed ? 'has' : '';
    if (sig === `${kind} ${name}`) return;
    sig = `${kind} ${name}`; el.hidden = !kind; el.classList.toggle('asked', kind === 'wants');
    const button = (label, run, primary) => h('button', { type: 'button', class: `btn ${primary ? 'primary' : 'plain'}`, onclick: run }, label), hush = guard(() => m.hushPicture(id));
    el.replaceChildren(...kind === 'wants' ? [h('p', { role: 'status' }, t('{name} would like to swap pictures with you', { name })), h('div', {}, button(t('Not now'), hush), button(t('Swap'), guard(() => m.showPicture(id, true)), true))]
      : kind ? [h('p', {}, t('There are pictures from {name}', { name })), h('div', {}, button(t('Swap pictures'), ask(m, id, name)), iconBtn('close', t('Hide'), hush))] : []);
  }
  draw();
  return { el, draw };
}
