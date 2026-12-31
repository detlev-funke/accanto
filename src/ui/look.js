// Light or dark: same as the device or chosen by the user. Only applies on this device. All colours depend on color-scheme (css/base.css).
import { h, icon, sheet } from './dom.js';
import { t, tk } from './lang.js';

const KEY = 'accanto-ansicht', MODES = { auto: tk('Same as device'), light: tk('Light'), dark: tk('Dark') };
export const look = () => { try { const mode = localStorage.getItem(KEY); return mode in MODES ? mode : 'auto'; } catch { return 'auto'; } };
export const lookName = (mode = look()) => t(MODES[mode]);
/** The native shell remembers it for its splash screen and the bars; once more after every start, in case a page did not get round to it. */
export const tellLook = native => native?.look(look()).catch(() => {});

export function pickLook({ platform: { native } }, then) {
  const choose = mode => {
    try { mode === 'auto' ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, mode); } catch { /* private mode: applies until reload */ }
    globalThis.accantoLook(mode); tellLook(native); globalThis.dispatchEvent(new Event('look')); s.close(); then();
  };
  const s = sheet(h('div', { class: 'rows' }, Object.keys(MODES).map(mode => h('button', { type: 'button', class: 'row', 'aria-pressed': String(look() === mode), onclick: () => choose(mode) }, h('span', { class: 'grow' }, lookName(mode)), look() === mode && icon('check')))), { title: t('Light or dark') });
}
