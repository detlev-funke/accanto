// Accanto for Windows (windows/, platform/desk.js): what the page sets up there, and its settings.
import { isPath } from '../core/profiles.js';
import { h, icon, toast } from './dom.js';
import { EXE } from './in-app.js';
import { t } from './lang.js';
import { guard } from './parts.js';
import { startNotices } from './notices.js';
import { keysOf } from '../platform/desk.js';


/** Once after starting. show(path): go there, in the right profile; open(): the conversation on screen, as { tag } or null */
export function startDesk(desk, { show, open }) {
  const up = desk.ready(), dark = matchMedia('(prefers-color-scheme: dark)'), look = () => { const own = document.documentElement.dataset.look; return desk.look(own ? own === 'dark' : dark.matches).catch(() => {}); };
  desk.on('open', ({ path }) => { if (isPath(path)) show(path); });
  const clear = () => { const at = desk.visible && open(); if (at) desk.clear(at).catch(() => {}); };
  desk.on('visible', clear); addEventListener('hashchange', clear); document.addEventListener('lock', clear);
  dark.addEventListener('change', look); addEventListener('look', look); look();
  desk.words({ open: t('Open'), autostart: t('Start with the computer'), quit: t('Quit') }).catch(() => {});
  return up;
}
export const wireDesk = (ctx, desk, up) => startNotices(ctx, desk, up);

// --- Settings ---
const NAMES = { Ctrl: () => t('Ctrl|Key'), Shift: () => t('Shift|Key'), Space: () => t('Space|Key') };
const said = keys => keys ? keys.split('+').map(k => NAMES[k]?.() ?? k).join(' + ') : t('None|Shortcut');
export const deskNow = ({ platform: { desk } }) => desk.old ? t('A new version is available') : desk.settings?.autostart ? t('Starts with the computer') : t('Version {version}', { version: desk.version });
export function deskPage({ platform: { desk } }) {
  const box = h('div', { class: 'stack' }); let typing = '';
  const set = async x => { await desk.set(x); draw(); };
  const toggle = (key, label, hint) => { const el = h('input', { type: 'checkbox', role: 'switch', checked: desk.settings[key], onchange: () => set({ [key]: el.checked }).catch(e => { el.checked = !el.checked; toast(t(e.message)); }) }); return h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, label, h('span', { class: 'block muted small' }, hint)), el); };
  const shortcut = (name, label) => {
    const { keys, taken } = desk.settings, on = typing === name;
    return h('div', { class: 'row' }, h('span', { class: 'grow' }, label, h('span', { class: `block small ${!on && taken[name] ? 'danger' : 'muted'}`, role: 'status' }, on ? t('Press the new keys now') : taken[name] ? t('{keys} is already used by another program', { keys: said(keys[name]) }) : said(keys[name]))),
      on ? h('button', { type: 'button', class: 'btn', onclick: guard(() => stop({ name, keys: '' })) }, t('None|Shortcut')) : h('button', { type: 'button', class: 'btn', onclick: guard(async () => { typing = name; await set({ pause: true }); }) }, t('Change')));
  };
  const stop = async x => { typing = ''; await set({ ...x, resume: true }); };
  const press = e => {
    if (!typing) return; e.preventDefault(); e.stopPropagation(); if (e.repeat) return;
    if (e.key === 'Escape') return void stop({}).catch(() => {});
    const keys = keysOf(e); if (keys === null) return toast(t('Use Ctrl, Alt or Win together with a letter, a digit or an F key.')); if (keys) stop({ name: typing, keys }).catch(err => toast(t(err.message)));
  };
  function draw() {
    if (!desk.settings) return;
    box.replaceChildren(...[desk.old && h('p', {}, t('There’s a new version of the Windows app. Download it and open it, everything stays as it is.')), desk.old && h('a', { class: 'btn primary wide', href: EXE, target: '_blank', rel: 'noopener noreferrer' }, icon('download'), t('Download')),
      h('div', { class: 'rows' }, desk.settings.installed && toggle('autostart', t('Start with the computer'), t('Accanto then waits next to the clock and tells you about new messages.')),
        toggle('stay', t('Keep running when closed'), t('The window goes away, but messages and calls still reach you. You can quit Accanto with a right click on its symbol next to the clock.'))),
      h('h2', {}, t('Keyboard shortcuts')), h('p', { class: 'muted small' }, t('They work everywhere, even while another program is open.')),
      h('div', { class: 'rows' }, shortcut('show', t('Show or hide Accanto')), shortcut('mic', t('Mute or unmute the microphone during a call'))),
      h('p', { class: 'muted small' }, t('Version {version}', { version: desk.version }))].filter(Boolean));
  }
  addEventListener('keydown', press, true); document.addEventListener('desk', draw); draw(); if (!desk.settings) desk.ready().then(draw, () => {});
  return { body: [box], off() { removeEventListener('keydown', press, true); document.removeEventListener('desk', draw); if (typing) stop({}).catch(() => {}); } };
}

/** Settings → Install the app, on a Windows computer */
export const deskOffer = m => [h('p', { class: 'muted small' }, t('The Windows app stays reachable when you close its window, can start with the computer and tells you about messages and calls.')),
  h('a', { class: 'btn wide', href: EXE }, icon('download'), t('Windows app')),
  h('p', { class: 'muted small' }, t('Windows may warn you about it because the program isn’t signed. Choose “More info” and then “Run anyway”.')),
  m.me && h('p', { class: 'muted small' }, t('Contacts and history from this browser don’t come along by themselves. Make a backup in the settings first and restore it in the app.'))].filter(Boolean);
