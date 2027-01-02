// The app lock in the settings (“Privacy”) and on the page of a chat. Unlocking itself is in lock.js.
import { AFTER, DIARY, HEALTH, isPin, MAX_PIN } from '../core/lock.js';
import { h, icon, menuSheet, sheet, toast } from './dom.js';
import { t } from './lang.js';
import { gaps, lock, phoneLock, turnOff, turnOn, unit, unlock } from './lock.js';
import { guard, section } from './parts.js';
import { profileName } from './profiles.js';

const pause = s => !s ? t('At once') : s < 3600 ? unit(s / 60, 'minute') : unit(s / 3600, 'hour');
/** Nobody changes anything about the lock while it is locked; that can happen as long as only some chats are. */
const change = (fn, done) => guard(async () => { try { if (await unlock()) await fn(); } finally { done(); } });

/** Choose a PIN, twice. → whether there is one now */
function newPin() {
  return new Promise(resolve => {
    let set = false; const field = label => h('input', { class: 'input pin', type: 'password', inputmode: 'numeric', autocomplete: 'off', maxLength: MAX_PIN, required: true, 'aria-label': label }), one = field(t('New PIN')), two = field(t('Repeat PIN'));
    const error = h('p', { class: 'danger small', role: 'alert' }), go = h('button', { class: 'btn primary wide' }, t('Save'));
    const s = sheet(h('form', { class: 'stack', onsubmit: async e => {
      e.preventDefault(); error.textContent = ''; const pin = one.value;
      if (!isPin(pin)) { error.textContent = t('A PIN has 4 to 12 digits.'); return one.focus(); }
      if (pin !== two.value) { error.textContent = t('The two PINs don’t match.'); return two.focus(); }
      go.disabled = true; try { await lock.setPin(pin); set = true; s.close(); } catch (err) { error.textContent = t(err.message); go.disabled = false; }
    } }, h('label', { class: 'field' }, h('span', {}, t('New PIN')), one), h('label', { class: 'field' }, h('span', {}, t('Repeat PIN')), two),
    h('p', { class: 'muted small' }, t('If you ever forget it, your secret key or a backup lets you back in.')), error, go), { title: t('PIN'), onclose: () => resolve(set) });
    one.focus();
  });
}

export function lockSection(ctx) {
  const box = h('div', { class: 'stack' }); let able = false;
  const row = (sign, label, hint, run) => h('button', { type: 'button', class: 'row', onclick: run }, icon(sign), h('span', { class: 'grow' }, label, hint && h('span', { class: 'block muted small' }, hint)));
  const toggle = (label, hint, on, run) => { const el = h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: () => change(() => run(el.checked), draw)() }); return h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, label, hint && h('span', { class: 'block muted small' }, hint)), el); };
  const scope = (whole, label) => h('label', { class: 'row pick' }, h('span', { class: 'grow' }, label), h('input', { type: 'radio', name: 'lock-scope', checked: lock.state.whole === whole, onchange: change(() => lock.set({ whole }), draw) }), h('span', { class: 'tick' }, icon('check')));
  /** With the phone's own lock if there is one: it is there already, and nobody can forget it */
  const start = async () => { if (able) { if (!await phoneLock.ask()) return; await lock.set({ device: true }); } else if (!lock.state.pin && !await newPin()) return; await turnOn(); };
  function draw() {
    const { on, whole, device, pin, after, profiles } = lock.state, { id } = ctx.profile, all = ctx.all.filter(c => c.m?.me), had = document.activeElement?.closest('label, button'), at = had && box.contains(had) ? [...box.querySelectorAll('label, button')].indexOf(had) : -1;
    const often = row('clock', t('Lock again in the background'), pause(after), () => unlock().then(ok => ok && menuSheet(AFTER.map(s => ({ icon: s === after ? 'check' : 'clock', label: pause(s), run: change(() => lock.set({ after: s }), draw) })), { title: t('Lock again in the background') })));
    box.replaceChildren(h('div', { class: 'rows' }, toggle(t('App lock'), t('Opens only after unlocking. Messages and calls still arrive.'), on, async want => { await (want ? start() : turnOff()); }),
      on && often,
      on && able && toggle(t('Use the phone’s lock'), t('Fingerprint, face or the code of your phone'), device, async want => { if (want && !await phoneLock.ask() || !want && !pin && !await newPin()) return; await lock.set({ device: want }); }),
      on && row('key', pin ? t('Change PIN') : t('New PIN'), !pin && t('In case the phone’s lock doesn’t work'), change(async () => { if (await newPin()) toast(t('Saved')); }, draw))),
    ...!on ? [] : [h('div', { class: 'rows', role: 'radiogroup', 'aria-label': t('What should be locked?') }, scope(true, t('The whole app')), scope(false, t('Only what I choose'))),
      !whole && h('div', { class: 'rows' },
        all.length > 1 && all.map(c => toggle(profileName(c.profile), t('Profile'), profiles.includes(c.profile.id), want => lock.chooseProfile(c.profile.id, want))),
        !profiles.includes(id) && [ctx.m.uses('diary') && toggle(t('Diary'), '', lock.chosen(id, DIARY), want => lock.choose(id, DIARY, want)), ctx.m.uses('health') && toggle(t('Health diary'), '', lock.chosen(id, HEALTH), want => lock.choose(id, HEALTH, want))]),
      !whole && h('p', { class: 'muted small' }, t('You lock a chat on its info page.'))].filter(Boolean));
    if (at >= 0) { const next = [...box.querySelectorAll('label, button')][at]; (next?.querySelector('input') ?? next)?.focus({ preventScroll: true }); }
  }
  draw(); const look = () => phoneLock.able().then(x => { if (x !== able) { able = x; draw(); } }); look();
  document.addEventListener('lock', draw);
  return { el: section(null, box), off: () => document.removeEventListener('lock', draw) };
}

/** On the page of a chat, as soon as the lock is on and it is up to me what it covers */
export function lockRow(ctx, id, done) {
  if (!lock?.on || lock.shuts(ctx.profile.id)) return false;
  const box = h('input', { type: 'checkbox', role: 'switch', checked: lock.chosen(ctx.profile.id, id), onchange: () => change(() => lock.choose(ctx.profile.id, id, box.checked).then(() => document.dispatchEvent(new Event('lock'))), done)() });
  return h('label', { class: 'row toggle' }, icon('lock'), h('span', { class: 'grow' }, t('Lock this chat'), h('span', { class: 'block muted small' }, t('Its texts then don’t appear in the list, in notifications or in the search.'))), box);
}

/** Under lists of everything: something is missing here, and how to get it */
export const gapNote = (ctx, path) => gaps(ctx) && /^(search|tags|pins|tasks|games|media\/\w+)$/.test(path) && h('button', { type: 'button', class: 'gap-note', onclick: () => { unlock(); } }, icon('lock'), h('span', { class: 'grow' }, t('What’s locked isn’t shown here.')), h('b', {}, t('Unlock')));
