// Updates of the Android app: check GitHub once a day, download on request and hand over to Android (Update.java). The browser keeps itself up to date.
import { REPO } from '../core/project.js';
import { h, icon, iconBtn, sheet, toast } from './dom.js';
import { t, tk } from './lang.js';

const DAY = 86_400_000, RETRY = 3_600_000, KEY = 'accanto-update';
const WHY = { net: tk('GitHub can’t be reached right now. Try again later.'), fake: tk('The downloaded file is damaged or not genuine. Accanto has deleted it.') };
const why = e => WHY[e.code] ? t(WHY[e.code]) : t(e.message);
const state = { found: null, busy: false }; // found: newer version
const watchers = new Set(), changed = () => watchers.forEach(fn => fn());
export const watchUpdates = fn => { watchers.add(fn); return () => watchers.delete(fn); };
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
const write = patch => { try { localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch })); } catch { /* full */ } };
const code = version => Number(/\.(\d+)$/.exec(version ?? '')?.[1] ?? 0);

async function check(native) {
  if (state.busy) return;
  state.busy = true; changed();
  try { state.found = (await native.update.check()) ?? null; write({ next: Date.now() + DAY, found: state.found }); }
  catch (e) { write({ next: Date.now() + RETRY }); throw e; }
  finally { state.busy = false; changed(); }
}

/** After the start and on return, if the last check was a day ago. Never while invisible. */
export function startUpdates({ m }, native) { // m: the first profile, it decides for the whole app
  changed(); // Only now does the page know whether updates exist
  if (!native.updates) return;
  const { found } = read();
  if (code(found) > code(native.version)) state.found = found;
  changed();
  const look = () => {
    const { next = 0 } = read();
    if (m.me && m.settings.updates && native.visible && (Date.now() >= next || next > Date.now() + DAY)) check(native).catch(e => console.info('Update', e.message)); // next far ahead: the clock was wrong
  };
  look(); native.on('visible', e => { if (e.on) look(); });
}

/** A row on the home screen, can be dismissed once per version */
export function updateRow({ platform: { native } }) {
  const name = h('span', { class: 'grow' }), el = h('div', { class: 'notice news-row', hidden: true }, h('button', { onclick: () => open(native) }, icon('download'), name),
    iconBtn('close', t('Close'), () => { write({ hidden: state.found }); draw(); }));
  function draw() { el.hidden = !state.found || read().hidden === state.found; if (!el.hidden) name.textContent = t('Accanto {version} is here', { version: state.found }); }
  draw();
  return { el, off: watchUpdates(draw) };
}

export const updateState = native => state.found ? t('Accanto {version} is here', { version: state.found }) : t('Version {version}', { version: native.version });
/** For the settings */
export function updateButton({ platform: { native } }) {
  const label = h('span', { class: 'block' }), hint = h('span', { class: 'block muted small', role: 'status' });
  let fresh = false;
  const el = h('button', { class: 'row', onclick: async () => {
    if (state.found) return open(native);
    try { await check(native); fresh = !state.found; draw(); if (state.found) open(native); } catch (e) { toast(why(e), 5000); }
  } }, icon('download'), h('span', { class: 'grow' }, label, hint));
  function draw() {
    el.disabled = state.busy;
    label.textContent = state.found ? t('Accanto {version} is here', { version: state.found }) : t('Check now');
    hint.textContent = state.busy ? t('Checking …') : state.found ? t('View and install') : fresh ? t('You have the latest version.') : t('Version {version}', { version: native.version });
  }
  draw();
  return { el, off: watchUpdates(draw) };
}

function open(native) {
  const version = state.found, bar = h('div', { class: 'progress', role: 'progressbar', 'aria-label': t('Downloading …'), 'aria-valuemin': '0', 'aria-valuemax': '100', hidden: true });
  const at = p => { bar.hidden = p === null; bar.style.setProperty('--p', p ?? 0); bar.setAttribute('aria-valuenow', String(Math.round((p ?? 0) * 100))); };
  const go = h('button', { class: 'btn primary wide', onclick: async () => {
    go.disabled = true; at(0);
    try { await native.update.install(version); } catch (e) { toast(why(e), 6000); rest(); }
  } }, t('Update'));
  const rest = () => { go.disabled = false; at(null); };
  const off = native.update.watch(({ step, part }) => {
    if (step === 'load') return at(part);
    rest(); // Android is now asking, was cancelled or refuses: another attempt remains possible
    if (step === 'failed') toast(t('Android didn’t install the update.'), 6000);
  });
  sheet(h('div', { class: 'stack' },
    h('p', {}, t('Accanto downloads the new version from GitHub and checks that it’s genuine. Android then asks whether you want to install it. The first time, you need to allow apps from this source.')),
    h('p', {}, t('Your chats stay as they are. Open Accanto once afterwards: until then, no messages arrive in the background.')),
    bar, go, h('a', { class: 'btn wide', href: `${REPO}/releases/tag/v${version}`, target: '_blank', rel: 'noopener noreferrer' }, t('What’s new?'))),
  { title: t('Accanto {version} is here', { version }), onclose: off });
}
