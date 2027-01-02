// Small helpers for the UI. Text always ends up in the DOM as text nodes, never as HTML.
import { plainText } from '../core/markdown.js';
import { expenseLine, meetupLine, pollLine, taskLine } from './lines.js';
import { capital, date, list, num, t, tn } from './lang.js';

/** h('button', {class: 'btn', onclick: fn}, 'Text', node, null) */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'vars') for (const [name, val] of Object.entries(v)) el.style.setProperty(name, val);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter(c => c != null && c !== false));
  return el;
}

const ICONS = {
  back: 'M15 5l-7 7 7 7', select: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM8.4 12.3l2.5 2.5 4.7-5.2', jump: 'M7.5 16.5l9-9M9 7.5h7.5V15', close: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', check: 'M5 12.5l4.5 4.5L19 7', checks: 'M1.5 12.5L6 17l9.5-10M11 16l1 1 10-10.5',
  pulse: 'M3.5 12.5H8l2.2-6 4 11.5 2.3-5.5h4', live: 'M12 10.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zM8.3 8.3a5.2 5.2 0 0 0 0 7.4M15.7 8.3a5.2 5.2 0 0 1 0 7.4M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8',
  archive: 'M4 5h16v4H4zM5.5 9v8.5A1.5 1.5 0 0 0 7 19h10a1.5 1.5 0 0 0 1.5-1.5V9M10 12.5h4', pin: 'M9 3.5h6M10 3.5v6l-3 3.5v1.5h10V13l-3-3.5v-6M12 14.5V21',
  poll: 'M5 20V11h3.5v9zM10.2 20V4.5h3.6V20zM15.5 20v-6H19v6z', cards: 'M9.5 4.5h8A1.5 1.5 0 0 1 19 6v10a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 8 16V6a1.5 1.5 0 0 1 1.5-1.5zM8 7.5H6.5A1.5 1.5 0 0 0 5 9v10a1.5 1.5 0 0 0 1.5 1.5h8A1.5 1.5 0 0 0 16 19v-1.5M13.5 8l2.2 3-2.2 3-2.2-3z',
  tasks: 'M4 6.5l1.5 1.5L8.5 5M4 12.5L5.5 14l3-3M4 18.5L5.5 20l3-3M12 6.5h8M12 12.5h8M12 18.5h8',
  meetup: 'M5.5 6h13A1.5 1.5 0 0 1 20 7.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6zM8 3.5v4M16 3.5v4M8.8 13.4l2.4 2.4 4.4-4.9',
  expense: 'M6 3.5h12v17l-2.4-1.6-1.8 1.6-1.8-1.6-1.8 1.6-1.8-1.6L6 20.5zM9 8h6M9 11.5h6M9 15h3',
  flag: 'M6 21V4M6 4.5c4-2 7 2 12 0v9c-5 2-8-2-12 0',
  find: 'M12 21s6.5-6 6.5-11a6.5 6.5 0 0 0-13 0c0 5 6.5 11 6.5 11zM12 7.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z',
  compass: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM15.2 8.8l-1.9 4.5-4.5 1.9 1.9-4.5z', map: 'M4 6.5l5.3-2 5.4 2 5.3-2v13l-5.3 2-5.4-2-5.3 2zM9.3 4.5v13M14.7 6.5v13', minus: 'M5 12h14',
  near: 'M7 8l10 8-5 4.5v-17L17 8 7 16',
  game: 'M8 8h8a5 5 0 0 1 5 5v1.5a3 3 0 0 1-5.3 2L14.5 15h-5l-1.2 1.5a3 3 0 0 1-5.3-2V13a5 5 0 0 1 5-5zM8.5 10.5v3M7 12h3M15.5 11.5h.01M17.5 13h.01',
  send: 'M5 12l15-7-5 15-3.5-6.5L5 12z', mic: 'M12 4a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3zM6 11.5a6 6 0 0 0 12 0M12 17.5V21',
  camera: 'M4 8.5A1.5 1.5 0 0 1 5.5 7h2.3l1.4-2h5.6l1.4 2h2.3A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5zM12 16a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z',
  image: 'M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5zM4.5 17l4.5-5 3.5 3.5L15 13l4.5 4.5M15.5 9.2h.01',
  file: 'M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9.5A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5zM13.5 3.5V8H18',
  clip: 'M19 11.5l-7.2 7.2a4.5 4.5 0 0 1-6.4-6.4l7.6-7.6a3 3 0 0 1 4.3 4.3l-7.5 7.5a1.5 1.5 0 0 1-2.2-2.2l6.7-6.6',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1',
  search: 'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15.5 15.5L20 20', smile: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM8.8 14a4 4 0 0 0 6.4 0M9.3 9.8h.01M14.7 9.8h.01',
  style: 'M3.5 18L8.5 6l5 12M5.2 14h6.6M20.5 18v-6.5M20.5 14.7a2.8 3 0 1 1-5.6 0 2.8 3 0 0 1 5.6 0z',
  more: 'M12 5a.9.9 0 1 0 0 1.8.9.9 0 0 0 0-1.8zM12 11.1a.9.9 0 1 0 0 1.8.9.9 0 0 0 0-1.8zM12 17.2a.9.9 0 1 0 0 1.8.9.9 0 0 0 0-1.8z', forward: 'M14.5 7l5 5-5 5M19 12h-8.5a6 6 0 0 0-6 6v.5', reply: 'M9.5 7L4.5 12l5 5M5 12h8.5a6 6 0 0 1 6 6v.5', edit: 'M5 19l.8-3.8L16 5l3 3L8.8 18.2 5 19z',
  eye: 'M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12zM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z', eyeoff: 'M4.5 4.5l15 15M9.6 6.2A9 9 0 0 1 12 5.8c5.8 0 9.2 6.2 9.2 6.2a16 16 0 0 1-2.8 3.5M6.6 7.6A16 16 0 0 0 2.8 12S6.2 18.2 12 18.2a9 9 0 0 0 4.1-1',
  trash: 'M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7', copy: 'M9 9h10v10.5H9zM15 9V4.5H5V15h4', retry: 'M19 12a7 7 0 1 1-2-5l2 2M19 5v4h-4',
  work: 'M4 8.5h16V19H4zM9 8.5V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2.5M4 13h16M12 12v2.4', user: 'M12 4.5a3.7 3.7 0 1 0 0 7.4 3.7 3.7 0 0 0 0-7.4zM4.8 19.5a7.2 6 0 0 1 14.4 0', users: 'M9 5.5a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4zM3 19a6 5.2 0 0 1 12 0M16 6a3 3 0 0 1 0 5.8M17.5 14.3A5.3 5 0 0 1 21 19',
  grip: 'M5 9h14M5 15h14', sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  settings: 'M10.5 5.3L10.8 2.8L13.2 2.8L13.5 5.3A6.9 6.9 0 0 1 15.7 6.2L17.6 4.6L19.4 6.4L17.8 8.3A6.9 6.9 0 0 1 18.7 10.5L21.2 10.8L21.2 13.2L18.7 13.5A6.9 6.9 0 0 1 17.8 15.7L19.4 17.6L17.6 19.4L15.7 17.8A6.9 6.9 0 0 1 13.5 18.7L13.2 21.2L10.8 21.2L10.5 18.7A6.9 6.9 0 0 1 8.3 17.8L6.4 19.4L4.6 17.6L6.2 15.7A6.9 6.9 0 0 1 5.3 13.5L2.8 13.2L2.8 10.8L5.3 10.5A6.9 6.9 0 0 1 6.2 8.3L4.6 6.4L6.4 4.6L8.3 6.2A6.9 6.9 0 0 1 10.5 5.3ZM9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0', qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18v2M18 18h2v2h-2z',
  share: 'M12 15V4M8 7.5L12 3.5l4 4M6 11H5v9h14v-9h-1', download: 'M12 4v11M8 11.5l4 4 4-4M5 20h14', play: 'M8 5.5v13l10.5-6.5z', pause: 'M8.5 5.5v13M15.5 5.5v13',
  modules: 'M5 5h5.5v5.5H5zM13.5 5H19v5.5h-5.5zM5 13.5h5.5V19H5zM16.3 13.5V19M13.5 16.2H19', code: 'M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5l-3 14', list: 'M9.5 6.5H20M9.5 12H20M9.5 17.5H20M4.8 6.5h.01M4.8 12h.01M4.8 17.5h.01',
  hash: 'M9.5 4.5l-2 15M16.5 4.5l-2 15M4.5 9.5h15.5M4 14.5h15.5', down: 'M6 9.5l6 6 6-6', clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 7.5V12l3 2', warn: 'M12 4.5L21 19.5H3zM12 10v4.5M12 17h.01',
  logout: 'M10 4.5H5.5v15H10M14 8l4 4-4 4M18 12H9.5', next: 'M9 5l7 7-7 7', end: 'M6 5l7 7-7 7M17.5 5v14',
  bell: 'M6 16.5h12l-1.6-2.3V10a4.4 4.4 0 0 0-8.8 0v4.2zM10 19.3a2.2 2.2 0 0 0 4 0M12 4v1.6', mute: 'M7.6 9.2v5L6 16.5h9.5M9.2 6.6a4.4 4.4 0 0 1 7.2 3.4v3M10 19.3a2.2 2.2 0 0 0 4 0M4.5 4.5l15 15',
  star: 'M12 4l2.5 5.1 5.6.8-4 4 .9 5.6-5-2.7-5 2.7.9-5.6-4-4 5.6-.8z',
  todo: 'M6.5 5h11A1.5 1.5 0 0 1 19 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 17.5v-11A1.5 1.5 0 0 1 6.5 5zM8.5 12.2l2.5 2.5 4.7-5', up: 'M12 19V6M6.5 11.5L12 6l5.5 5.5',
  calendar: 'M5.5 6h13A1.5 1.5 0 0 1 20 7.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6zM8 3.5v4M16 3.5v4M4 11h16',
  diary: 'M7 4h10a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 17 20H7a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 7 4zM9 4v16M12 8.5h3.5M12 12h3.5',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4',
  moon: 'M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z',
  translate: 'M3.5 6.5h9.5M8.2 4.2v2.3M11.3 6.5c-.8 3.7-3.4 6.6-7.3 8.2M5.6 6.5c.9 2.9 2.8 5.2 5.7 6.9M12.2 20l4.2-9.5 4.2 9.5M13.7 16.8h5.4',
  globe: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM4 12h16M12 4c4.6 4.6 4.6 11.4 0 16M12 4c-4.6 4.6-4.6 11.4 0 16',
  info: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 11v5M12 8h.01', lock: 'M7 11h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  phone: 'M6.6 4h2.9l1.6 4.2-2 1.6a11.5 11.5 0 0 0 5.1 5.1l1.6-2 4.2 1.6v2.9a1.6 1.6 0 0 1-1.7 1.6A14.8 14.8 0 0 1 5 5.7 1.6 1.6 0 0 1 6.6 4z', hangup: 'M3.6 13.9c-.8-.9-.8-2.2.1-3a13 13 0 0 1 16.6 0c.9.8.9 2.1.1 3l-1.7 1.8-4-1.8v-2.6a11 11 0 0 0-5.4 0v2.6l-4 1.8z',
  screen: 'M4.5 5h15A1.5 1.5 0 0 1 21 6.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 15.5v-9A1.5 1.5 0 0 1 4.5 5zM8.5 20.5h7M12 14V8.5M9.5 10.8L12 8.3l2.5 2.5',
  video: 'M4 7.5A1.5 1.5 0 0 1 5.5 6h8A1.5 1.5 0 0 1 15 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 4 16.5zM15 10.8l5-3v8.4l-5-3', videoOff: 'M8 6h5.5A1.5 1.5 0 0 1 15 7.5V13M15 16.5a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 4 16.5v-9M15 10.8l5-3v8.4l-3-1.8M4 4l16 16',
  micOff: 'M9 9v3a3 3 0 0 0 4.5 2.6M15 11.5V7a3 3 0 0 0-5.7-1.3M6 11.5a6 6 0 0 0 9.5 4.9M18 11.5a6 6 0 0 1-.6 2.6M12 17.5V21M4 4l16 16', flip: 'M4.8 10a7.6 7.6 0 0 1 13-3.2l1.7 1.9M19.5 4.7v4h-4M19.2 14a7.6 7.6 0 0 1-13 3.2l-1.7-1.9M4.5 19.3v-4h4',
  block: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM6.5 6.5l11 11', key: 'M8 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM11 12l8-8M16 7l3 3',
};
export function icon(name, label) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'icon');
  if (label) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); } else svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name] ?? ICONS.more);
  svg.append(path);
  return svg;
}
export const iconBtn = (name, label, onclick, props = {}) => h('button', { type: 'button', class: 'icon-btn', 'aria-label': label, title: label, onclick, ...props }, icon(name));

/** Opens a sheet from below; returns {el, close}. onclose runs in any case. */
export function sheet(content, { title, onclose } = {}) {
  const el = h('dialog', { class: 'sheet' });
  const close = () => el.close();
  el.append(title ? h('div', { class: 'sheet-head' }, h('h2', {}, title), iconBtn('close', t('Close'), close)) : '', content);
  el.addEventListener('click', e => { if (e.target === el) close(); });
  el.addEventListener('close', () => { el.remove(); onclose?.(); });
  document.body.append(el);
  el.showModal();
  return { el, close };
}

/** Confirmation prompt; returns true/false. */
export function confirmSheet({ title, text, extra, ok = 'OK', danger = false }) {
  return new Promise(resolve => {
    let result = false;
    const s = sheet(h('div', { class: 'stack' }, text && h('p', { class: 'muted' }, text), extra,
      h('button', { class: `btn wide ${danger ? 'danger' : 'primary'}`, onclick: () => { result = true; s.close(); } }, ok),
      h('button', { class: 'btn wide', onclick: () => s.close() }, t('Cancel'))), { title, onclose: () => resolve(result) });
  });
}

/** Menu from [{icon, label, danger, run}] */
export function menuSheet(items, { title, head } = {}) {
  const s = sheet(h('div', {}, head, items.filter(Boolean).map(it =>
    h('button', { class: `row ${it.danger ? 'danger' : ''}`, onclick: () => { s.close(); it.run(); } }, icon(it.icon), h('span', { class: 'grow' }, it.label)))), { title });
  return s;
}

export function toast(text, ms = 3200) {
  let box = document.getElementById('toasts');
  if (!box) document.body.append(box = h('div', { id: 'toasts', role: 'status', popover: 'manual' }));
  const el = h('div', { class: 'toast' }, text);
  box.append(el);
  if (box.matches(':popover-open')) box.hidePopover();
  box.showPopover(); // opened anew, it also lies above open dialogs
  setTimeout(() => { el.remove(); if (!box.children.length) box.hidePopover(); }, ms);
}

let tintOf = () => undefined, faceOf = () => '', isFresh = () => false;
/** Chat colours the user chose take precedence, otherwise the key decides. */
export const useTints = f => { tintOf = f; };
export const hueVar = id => ({ '--h': tintOf(id) ?? parseInt(id.slice(0, 6), 16) % 360 });
/** Where profile pictures come from (faces.js): id → object URL or ''. Never an address on the network, that would reveal the user's own. */
/** Address of the profile picture or '' */
export const faceUrl = id => faceOf(id);
export const useFaces = (f, fresh) => { faceOf = f; isFresh = fresh; }; // fresh(id): there are new status pictures
/** Pictures have changed: update all avatars shown */
export const showFaces = () => { for (const el of document.querySelectorAll('.avatar[data-face]')) paintFace(el); };
function paintFace(el) {
  const { face, letters } = el.dataset, url = faceOf(face), img = el.querySelector('img');
  if ('ring' in el.dataset) {
    const fresh = isFresh(face); el.classList.toggle('fresh', fresh);
    for (const [k, v] of Object.entries(fresh ? { role: 'img', 'aria-label': t('New status photos') } : { 'aria-hidden': 'true' })) el.setAttribute(k, v);
    for (const k of fresh ? ['aria-hidden'] : ['role', 'aria-label']) el.removeAttribute(k);
  }
  if ((img?.src ?? '') === url && el.childNodes.length) return;
  el.replaceChildren(url ? h('img', { src: url, alt: '', draggable: false, onerror: () => el.replaceChildren(letters) }) : letters);
}
export function initialsOf(name) {
  const words = (name || '?').trim().split(/\s+/);
  return ([...words[0]][0] + (words.length > 1 ? [...words.at(-1)][0] : '')).toUpperCase();
}
/** Notebook with bookmark and pen: the picture for “Notes to self”; colours in css/base.css and shortcuts.js */
export const NOTEBOOK = [['cover', 'M13 9.5h19a3 3 0 0 1 3 3v23a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3v-23a3 3 0 0 1 3-3z'], ['back', 'M13 9.5h2.6v29H13a3 3 0 0 1-3-3v-23a3 3 0 0 1 3-3z'],
  ['lines', 'M20 24h9.5M20 29h6M20 34h4'], ['mark', 'M26.5 9.5h5v9.2l-2.5-2-2.5 2z'], ['pen', 'M37.2 20.8l3.6 3.6-10.6 10.6-4.9 1.3 1.3-4.9z'], ['tip', 'M26 33.8l1.8 1.8-2.5.7z']];
function notebook() {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  for (const [part, d] of NOTEBOOK) {
    const path = document.createElementNS(ns, 'path'); path.setAttribute('class', part); path.setAttribute('d', d); svg.append(path);
  }
  return svg;
}
/** Profile picture or initials; their colour follows the key. ring: indicates when there are new status pictures. */
export function avatar(id, name, { group = false, small = false, ring = false, notes = false } = {}) {
  if (notes) return h('span', { class: `avatar notes ${small ? 'sm' : ''}`, 'aria-hidden': 'true' }, notebook());
  const el = h('span', { class: `avatar ${group ? 'group' : ''} ${small ? 'sm' : ''}`, vars: hueVar(id), 'data-face': id, 'data-letters': initialsOf(name), 'data-ring': ring && '', 'aria-hidden': 'true' });
  paintFace(el);
  return el;
}

const fmt = opts => ts => date(ts, opts);
export const fmtTime = fmt({ timeStyle: 'short' });
const fmtWeekday = ts => capital(date(ts, { weekday: 'long' })), fmtDate = fmt({ day: 'numeric', month: 'long', year: 'numeric' }), fmtShort = fmt({ day: '2-digit', month: '2-digit', year: '2-digit' });
export const dayDiff = ts => Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ts * 1000).setHours(0, 0, 0, 0)) / 864e5);
export const fmtMonth = fmt({ month: 'long', year: 'numeric' }), fmtShortMonth = fmt({ month: 'short' });
export const fmtDay = ts => { const d = dayDiff(ts); return d <= 0 ? t('Today') : d === 1 ? t('Yesterday') : d < 7 ? fmtWeekday(ts) : fmtDate(ts); };
/** For lists: time if today, otherwise the day. */
export const fmtWhen = ts => { const d = dayDiff(ts); return d <= 0 ? fmtTime(ts) : d === 1 ? t('Yesterday') : d < 7 ? fmtWeekday(ts) : fmtShort(ts); };
export const fmtSize = b => b < 1000 ? t('{n} B', { n: b }) : b < 1e6 ? t('{n} KB', { n: Math.round(b / 1000) }) : t('{n} MB', { n: num(b / 1e6, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }) });
export const fmtDuration = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** How is the game going? */
export function gameStatus(m, g) {
  const other = m.displayName(g.players[1 - g.me]).split(' ')[0];
  if (g.engine.live) return liveStatus(m, g, other);
  if (g.engine.free) return freeStatus(g, other);
  if (g.over) return g.over.winner === null ? t('Draw') : g.over.winner === g.me ? t('You won') : t('{name} won', { name: other });
  if (g.state.phase === 'zeig') return t('Final check in progress');
  return g.turn ? t('Your turn') : t('{name}’s turn', { name: other });
}

/** Questions: what is next? There is no winner and no score. */
function freeStatus({ over, turn, state: { asked }, me }, name) {
  if (over) return t('Finished');
  if (turn) return t('Your turn');
  if (asked.some(q => q.stage === 'open')) return t('{name}’s turn', { name });
  const last = asked.findLast(q => q.stage !== 'skipped');
  return !last ? t('Pick a question') : last.stage === 'done' || last.by === me ? t('Both answers are here') : t('{name}’s answer is on its way', { name });
}

/** What the history shows for a call: { title, note, missed } */
export function callText(msg, m) {
  const { how = '', video, secs = 0, people } = msg.call ?? {}, title = video ? t('Video call') : t('Call'), now = m?.phone.view(), live = now?.id === msg.id && now.state !== 'over';
  if (m?.groupCreator(msg.conv)) {
    const inside = m.phone.inside(msg.id), names = ids => list([...ids.filter(id => id !== m.me.pubkey).map(id => m.displayName(id).split(' ')[0]), ...(ids.includes(m.me.pubkey) ? [t('you')] : [])]), missed = !msg.mine && !people?.includes(m.me.pubkey) && how !== 'no' && how !== 'same';
    if (live && now.state === 'call' && !inside.length) return { title, note: t('Ringing…') };
    if (inside.length || (live && now.state !== 'ring')) return { title, live: true, note: `${t('In progress')} · ${names([...inside, ...(live && now.state !== 'ring' ? [m.me.pubkey] : [])])}` };
    if (live) return { title, note: t('Ringing…') };
    if (how === 'same') return { title, note: t('You called each other at the same time') };
    const note = people?.length > 1 ? [secs && fmtDuration(secs), names(people), msg.data && fmtSize(msg.data.up + msg.data.down)].filter(Boolean).join(' · ') : how === 'no' ? t('Declined') : msg.mine ? t('No answer') : '';
    return missed ? { title: video ? t('Missed video call') : t('Missed call'), note, missed: true } : { title, note };
  }
  if (live) return { title, note: now.state === 'ring' || now.state === 'call' ? t('Ringing…') : t('In progress') };
  if (how === 'end') return { title, note: [fmtDuration(secs), msg.data && fmtSize(msg.data.up + msg.data.down)].filter(Boolean).join(' · ') };
  if (how === 'same') return { title, note: t('You called each other at the same time') };
  if (how === 'lost') return { title, note: t('No connection') };
  if (how === 'no') return { title, note: t('Declined') };
  if (how === 'on') return { title, note: t('Answered') };
  if (msg.mine) return { title, note: how === 'busy' ? t('Busy') : t('No answer') };
  return { title: video ? t('Missed video call') : t('Missed call'), note: how === 'busy' && t('You were on another call'), missed: true };
}
/** Score from one player's point of view */
export const points = (score, player) => `${score[player]}\u2009:\u2009${score[1 - player]}`;
function liveStatus(m, g, name) {
  const { over, state: { score } } = g, stand = text => over.score ? `${text} · ${points(over.score, over.winner)}` : text;
  if (over) return over.winner === null ? t(over.reason) : stand(over.winner === g.me ? t('You won') : t('{name} won', { name }));
  if (score) return g.turn ? t('{name} reports {score}. Is that right?', { name, score: points(score, 1 - g.me) }) : t('{name} still has to confirm {score}', { name, score: points(score, g.me) });
  return m.awaits(g.id) ? t('{name} is on the court', { name }) : t('Not played yet');
}

/** Lines Accanto writes into the history itself; nobody sent them */
export const isNote = msg => msg.type === 'love' || msg.type === 'crew';
/** How much of the history new members of a group get */
export const pastText = days => ({ 0: t('No earlier messages'), 1: t('The last day'), 7: t('The last 7 days'), 30: t('The last 30 days') })[days] ?? t('Everything');
/** “Anna added Ben”: a change in a group */
export function crewText({ crew: { what, by, who, past, files } }, m) {
  const me = m.me.pubkey, mine = by === me, hit = who.length === 1 && who[0].pubkey === me, called = p => p.pubkey === me ? m.me.name : m.contact(p.pubkey)?.name || m.theirName(p.pubkey) || p.name || t('Unnamed'), people = list(who.map(called)), name = m.displayName(by);
  switch (what) {
    case 'add': return hit ? t('{name} added you', { name }) : mine ? t('You added {people}', { people }) : t('{name} added {people}', { name, people });
    case 'remove': return hit ? t('{name} removed you', { name }) : mine ? t('You removed {people}', { people }) : t('{name} removed {people}', { name, people });
    case 'leave': return t('{name} left the group', { name: people });
    case 'raise': return hit ? t('You’re now an admin') : t('Now an admin: {people}', { people });
    case 'lower': return hit ? t('You’re no longer an admin') : t('No longer an admin: {people}', { people });
    case 'closed': return t('The work profile of {people} has been deleted', { people });
    case 'files': return files?.length ? t('Files of the team now go to {server}', { server: list(files) }) : t('The team no longer has its own file server');
    default: return t('New members now get: {range}', { range: pastText(past ?? 0) });
  }
}

/** Line of text for a message (list, notification). n: how many pictures were sent together */
export function preview(msg, m, n = 1) {
  if (!msg) return '';
  if (msg.deleted) return t('Message deleted');
  if (msg.type === 'game') { const g = m?.game(msg.id); return `🎲 ${g ? `${t(g.engine.title)}: ${gameStatus(m, g)}` : t('Game')}`; }
  if (msg.type === 'love') return `⭐ ${t('Now also loves {topics}', { topics: msg.loves.map(x => x.title).join(', ') })}`;
  if (msg.type === 'crew') return crewText(msg, m);
  if (msg.type === 'poll') return `📊 ${pollLine(msg)}`;
  if (msg.type === 'task') return `☑️ ${taskLine(msg, m)}`;
  if (msg.type === 'meetup') return `📅 ${meetupLine(msg, m)}`;
  if (msg.type === 'expense') return `🧾 ${expenseLine(msg, m)}`;
  if (msg.type === 'find') return `📍 ${t('Live location')}`;
  if (msg.type === 'call') { const { title, note } = callText(msg, m); return `📞 ${title}${note ? ` · ${note}` : ''}`; }
  return { image: `📷 ${n > 1 ? tn(n, '{n} photo', '{n} photos') : t('Photo')}`, audio: `🎤 ${t('Voice message')}`, file: `📎 ${msg.file?.name || t('File')}` }[msg.type] ?? (msg.md ? plainText(msg.text) : msg.text).replace(/\s+/g, ' ');
}

export async function copyText(text, what = t('Copied')) {
  try { await navigator.clipboard.writeText(text); toast(what); } catch { toast(t('Couldn’t copy that')); }
}
