// The app lock on screen: covers what is locked, asks for the phone's lock or the PIN, and locks again in the background. What is locked is decided in core/lock.js.
// It keeps people from looking, nothing more: everything goes on underneath. While it covers the app the page counts as hidden, so nothing is marked as read and notifications still come.
import { DIARY, HEALTH, KEYS, Lock, MAX_PIN, roomOf, stale } from '../core/lock.js';
import { secretOf } from '../core/backup.js';
import { getPublicKey } from '../core/nostr.js';
import { openRestore } from './backup.js';
import { h, icon, sheet, toast } from './dom.js';
import { num, t, tk } from './lang.js';
import { enterKey } from './locked.js';
import { logo, topBar } from './parts.js';
import { profileName } from './profiles.js';

const LEFT = 'accanto-left', PICKING = 300; // seconds someone may take to choose a picture or to take one: the app itself sent them there
const OVERVIEW = /^(search|media|tags|pins|tasks|games)\b/; // show things from every chat
export const unit = (n, name) => num(n, { style: 'unit', unit: name, unitDisplay: 'long' });

export let lock = null; // Lock, once the app has started
let app = null, settled = false, was = false, away = null, left = null, lent = false, grace = false, timer = 0;
let cover = null, missed = false, screen = null, asked = null, asking = false, failed = false, sheets = [];
const told = () => document.dispatchEvent(new Event('lock'));
const here = () => location.hash.replace(/^#\/?/, ''), keep = ts => { try { if (ts) localStorage.setItem(LEFT, ts); else localStorage.removeItem(LEFT); } catch { /* private mode: locked after every start */ } };
/** Whether the page really cannot be seen; document.hidden is also true while the lock covers it */
export const unseen = () => away ? away() : document.hidden;
/** Someone is looking at the lock instead of the app */
export const covered = () => !!cover;
/** Chosen to be hidden: nothing from it belongs in a notification or a menu outside */
export const secret = (ctx, room) => !!lock?.secret(ctx.profile.id, room);
export const hides = (ctx, room) => !!lock?.hides(ctx.profile.id, room);
export const gaps = ctx => !!lock?.gaps(ctx.profile.id);

/** parts: { all, now(), route(), go(path), show(id) } of app.js */
export async function startLock(store, platform, parts) {
  lock = await new Lock(store).load(); app = { ...parts, native: platform.native };
  const own = name => { const x = Object.getOwnPropertyDescriptor(document, name) ?? Object.getOwnPropertyDescriptor(Document.prototype, name); return () => x.get.call(document); }, state = own('visibilityState');
  away = own('hidden'); was = away();
  for (const [name, get] of [['hidden', () => !!cover || away()], ['visibilityState', () => cover ? 'hidden' : state()]]) Object.defineProperty(document, name, { get, configurable: true });
  try { left = Number(localStorage.getItem(LEFT)) || null; } catch { /* as if it had been long ago */ }
  if (lock.on && !stale(left, lock.state.after)) lock.open = true;
  platform.native?.on('visible', e => { if (!e.on) lent = !!e.busy; }); // comes before the page learns that nobody is looking
  document.addEventListener('visibilitychange', moved);
  conceal();
}
/** Keeps what is open out of the overview of recent apps */
const conceal = () => app.native?.lock.cover(lock.on).catch(e => console.warn('Lock', e.message));
/** From now on it is clear whether anyone is looking; a page that was started in the background does not count as a visit. */
export function settleLock() { if (settled) return; settled = true; if (away()) gone(); else came(); }

const span = () => grace ? Math.max(lock.state.after, PICKING) : lock.state.after;
function moved() { if (away() === was) return; was = away(); if (was) gone(); else if (settled) came(); }
function gone() {
  left ??= Date.now(); grace = lent || asking; lent = false;
  for (const x of document.querySelectorAll('input.pin')) x.value = '';
  if (!lock.on || !lock.open) return;
  if (!span()) return relock();
  keep(left); clearTimeout(timer); timer = setTimeout(relock, span() * 1000);
}
function came() {
  clearTimeout(timer); if (lock.on && lock.open && left && stale(left, span())) relock();
  left = null; keep(null); grace = false; if (cover || screen) prompt(true);
}
function relock() {
  if (!lock.on || !lock.open) return;
  lock.close(); keep(null); const shut = covers(app.now(), here()); if (shut) raise(shut); else if (OVERVIEW.test(here())) app.route();
  told();
}

// --- What is covered ---
/** 'all': the whole profile, 'room': only what this address shows, false: free */
function covers(ctx, path) {
  if (!lock || lock.open || ctx.shut || !ctx.m?.me) return false;
  const { id } = ctx.profile; if (lock.shuts(id)) return 'all';
  return lock.hides(id, roomOf(path, x => ctx.m.game(x)?.conv ?? ctx.m.message(x)?.conv ?? KEYS)) && 'room';
}
/** What is on screen right now is locked */
export const shielded = () => !!app && !!covers(app.now(), here());
/** For app.js before it shows an address. 'all': show nothing, the lock is there and the address waits; 'room': show lockScreen in its place */
export function admit(ctx, path) { const what = covers(ctx, path); if (what === 'all') { missed = true; raise(what); } return what; }

/** In place of a locked chat, diary or the key; the rest of the app stays usable. */
export function lockScreen(root, ctx, path) {
  const p = panel(); root.append(topBar(ctx, titleOf(ctx, path)), h('div', { class: 'locked' }, p.el)); screen = p; p.focus(); prompt(true);
  return () => { p.off(); if (screen === p) screen = null; };
}
function titleOf({ m }, path) { const room = roomOf(path, x => m.game(x)?.conv ?? m.message(x)?.conv); return room === DIARY ? t('Diary') : room === HEALTH ? t('Health diary') : room === KEYS ? t('Key and backup') : m.conversation(room)?.name ?? t('Locked'); }
const free = () => app.all.find(c => c.m?.me && !lock.shuts(c.profile.id));
function raise(what) {
  const ctx = app.now(); if (cover?.what === what && cover.ctx === ctx) return;
  cover?.off(); cover?.el.remove();
  const out = what === 'room' ? () => app.go('') : free() && (() => app.show(free().profile.id)), p = panel(), bars = [...document.querySelectorAll('#call-bar')];
  const bar = out && topBar({ back: out }, what === 'room' ? titleOf(ctx, here()) : profileName(ctx.profile));
  const el = h('dialog', { class: 'lock', 'aria-label': t('Locked') }, bars, bar, h('div', { class: 'locked' }, p.el));
  const call = document.querySelector('dialog.call[open]'), under = () => { for (const d of document.querySelectorAll('dialog[open]:not(.call, .lock)')) if (!sheets.some(s => s.el === d)) d.dataset.under = ''; }; // Android's Back must not close these, see Shell.java
  // What opens by itself in the meantime goes under it too. A call may lie on top, and with it its sheets
  const eye = new MutationObserver(list => { if (document.querySelector('dialog.call[open]') || !list.some(x => [...x.addedNodes].some(d => d.matches?.('dialog[open]:not(.call, .lock)') && !sheets.some(s => s.el === d)))) return; under(); el.close(); el.showModal(); });
  el.addEventListener('cancel', e => { if (e.target !== el) return; e.preventDefault(); if (out) out(); else app.native?.lock.leave?.(); });
  el.addEventListener('close', () => { if (cover?.el === el && !el.open) el.showModal(); }); // browsers let a second Escape through
  cover = { el, what, ctx, off() { p.off(); eye.disconnect(); document.body.prepend(...bars); } };
  under(); document.body.prepend(el); el.showModal(); if (call) { call.close(); call.showModal(); }
  eye.observe(document.body, { childList: true }); p.focus(); document.dispatchEvent(new Event('visibilitychange')); prompt(true);
}
/** The app is there again, as it was left. */
export function reveal() {
  missed = false; if (!cover) return;
  const { el, off } = cover; cover = null; off(); el.close(); el.remove(); closeMine();
  for (const d of document.querySelectorAll('dialog[data-under]')) delete d.dataset.under;
  document.dispatchEvent(new Event('visibilitychange'));
}
const closeMine = () => { for (const s of sheets.splice(0)) s.close(); };
/** Unlocked: everything is, until it locks again. */
function opened() {
  if (away()) left = Date.now(); // Android's own screen for the code still lies on top
  closeMine(); asked?.close(); if (missed || screen || OVERVIEW.test(here())) app.route(); else reveal(); told();
}

// --- Unlocking ---
/** Ask the phone. byItself: only if nothing else is going on */
async function prompt(byItself) {
  const { lock: phone } = app.native ?? {};
  if (asking || lock.open || !phone || !lock.state.device || byItself && (!settled || away() || document.querySelector('dialog.call[open], #call-bar:not([hidden])'))) return;
  asking = true; failed = false;
  try {
    if (!await phone.able()) { // turned off in the phone's settings, for which the code was needed
      if (lock.state.pin) { await lock.set({ device: false }); return redraw(); }
      await lock.turn(false); conceal(); opened(); return toast(t('Your phone no longer has a lock of its own, so Accanto doesn’t lock either.'), 6000);
    }
    if (await phone.ask(t('Unlock Accanto'))) { await lock.unlock(); opened(); }
  } catch (e) { console.warn('Lock', e.message); failed = true; redraw(); } finally { asking = false; }
}
const panels = new Set(), redraw = () => { for (const p of panels) p.draw(); };
/** bare: in a sheet that already says so */
function panel(bare = false) {
  const el = h('div', { class: 'stack lock-panel' }), error = h('p', { class: 'danger small', role: 'alert', id: `pin-${Math.random().toString(36).slice(2)}` }); let field = null, clock = 0;
  function draw() {
    const { pin, device } = lock.state, go = h('button', { class: 'btn primary wide' }, t('Unlock')); field = null; clearTimeout(clock); error.textContent = '';
    const parts = bare ? [] : [h('h1', { class: 'lock-title', tabIndex: -1 }, logo(), t('Locked'))];
    if (pin) {
      field = h('input', { class: 'input pin', type: 'password', inputmode: 'numeric', autocomplete: 'off', maxLength: MAX_PIN, required: true, 'aria-describedby': error.id });
      const pause = () => {
        clearTimeout(clock); const s = Math.ceil(lock.wait / 1000); go.disabled = s > 0; if (!s) { error.textContent = ''; return; }
        error.textContent = t('Too many tries. Please wait: {time}', { time: s < 60 ? unit(s, 'second') : unit(Math.ceil(s / 60), 'minute') }); clock = setTimeout(pause, s < 60 ? lock.wait : 30_000);
      };
      parts.push(h('form', { class: 'stack', onsubmit: async e => {
        e.preventDefault(); if (go.disabled) return;
        go.disabled = true; error.textContent = ''; const ok = await lock.tryPin(field.value).catch(err => { console.warn('Lock', err.message); return false; });
        if (ok) return opened();
        field.value = ''; go.disabled = false; if (lock.wait) pause(); else error.textContent = t('That’s not the right PIN.'); field.focus();
      } }, h('label', { class: 'field' }, h('span', {}, t('PIN')), field), error, go)); pause();
    }
    if (device) parts.push(h('button', { type: 'button', class: `btn wide ${pin ? '' : 'primary'}`, onclick: () => prompt() }, pin ? t('Use the phone’s lock') : t('Unlock')));
    if (!device || failed) parts.push(h('button', { type: 'button', class: 'btn plain', onclick: rescue }, pin && !device ? t('Forgot your PIN?') : t('Another way in')));
    el.replaceChildren(...parts);
  }
  const p = { el, draw, focus: () => (field ?? el.querySelector(lock.state.device ? 'button' : 'h1')).focus(), off: () => { clearTimeout(clock); panels.delete(p); } };
  panels.add(p); draw(); return p;
}
/** For what needs it open although the app is not covered: settings, showing what the search left out. → whether it is open now */
export async function unlock() {
  if (!lock || lock.open) return true;
  if (!lock.state.pin && !failed) { await prompt(); if (lock.open || !failed) return lock.open; }
  return new Promise(resolve => { const p = panel(true); asked = sheet(p.el, { title: t('Locked'), onclose: () => { p.off(); asked = null; resolve(lock.open); } }); p.focus(); prompt(true); });
}

/** Whoever has the secret key can read everything anyway: it, or a backup that contains it, takes the place of the PIN. Nothing is deleted. */
function rescue() {
  const mine = fn => () => { fn(); const el = document.body.lastElementChild; sheets.push({ el, close: () => el.close() }); };
  const accept = async sk => {
    const pub = getPublicKey(sk), ids = lock.keepers(app.all.filter(c => c.m?.me?.pubkey === pub).map(c => c.profile.id)); if (!ids.length) throw new Error(tk('This is a different key from the one used here before.'));
    await turnOff(); opened(); toast(t('The app lock is off now.'), 5000);
  };
  const s = sheet(h('div', { class: 'stack' }, h('p', {}, t('Your secret key or a backup opens Accanto too. Nothing is lost. The app lock is off afterwards, and you can turn it on again with a new PIN.')),
    h('button', { class: 'btn primary wide', onclick: mine(() => enterKey(accept)) }, icon('key'), t('Enter key')),
    h('button', { class: 'btn wide', onclick: mine(() => openRestore({ restore: async (bytes, password) => accept(await secretOf(bytes, password)), text: t('Accanto takes only your key from it. Contacts and history stay as they are on this device.') })) }, icon('file'), t('Restore from a backup'))), { title: t('Another way in') });
  sheets.push(s);
}

// --- Settings, see lock-settings.js ---
export async function turnOn() { await lock.turn(true); conceal(); told(); }
export async function turnOff() { await lock.turn(false); conceal(); told(); }
export const phoneLock = { able: async () => !!await app.native?.lock.able().catch(() => false), ask: async () => { asking = true; try { return await app.native.lock.ask(t('Unlock Accanto')); } finally { asking = false; } } };

/** What every profile needs for it */
export function watchLock({ m, profile: { id } }) {
  m.veiled = room => lock.hides(id, room);
  m.addEventListener('change', ({ detail: e }) => {
    const warn = err => console.warn('Lock', err.message);
    if (e.type === 'moved') lock.move(id, e.from, e.to).catch(warn); else if (m.me && ['contacts', 'groups', 'conversations'].includes(e.type)) lock.tidy(id, room => !!m.conversation(room) || !!m.movedTo(room)).catch(warn);
  });
}
/** A profile is gone; last: and with it the app is empty */
export const dropLock = async (id, last) => { await lock.drop(id, last); if (last) conceal(); };
