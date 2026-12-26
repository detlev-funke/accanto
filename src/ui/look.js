// Hell oder dunkel: wie das Gerät oder selbst gewählt. Gilt nur auf diesem Gerät. Alle Farben hängen an color-scheme (css/base.css).
import { h, icon, sheet } from './dom.js';
import { t, tk } from './lang.js';

const KEY = 'accanto-ansicht', MODES = { auto: tk('Wie das Gerät'), light: tk('Hell'), dark: tk('Dunkel') };
export const look = () => { try { const mode = localStorage.getItem(KEY); return mode in MODES ? mode : 'auto'; } catch { return 'auto'; } };
export const lookName = (mode = look()) => t(MODES[mode]);
/** Die Hülle merkt es sich für ihren Startbildschirm und die Leisten; nach jedem Start noch einmal, falls eine Seite nicht dazu kam. */
export const tellLook = native => native?.look(look()).catch(() => {});

export function pickLook({ platform: { native } }, then) {
  const choose = mode => {
    try { mode === 'auto' ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, mode); } catch { /* privater Modus: gilt bis zum Neuladen */ }
    globalThis.accantoLook(mode); tellLook(native); s.close(); then();
  };
  const s = sheet(h('div', { class: 'rows' }, Object.keys(MODES).map(mode => h('button', { type: 'button', class: 'row', 'aria-pressed': String(look() === mode), onclick: () => choose(mode) }, h('span', { class: 'grow' }, lookName(mode)), look() === mode && icon('check')))), { title: t('Hell oder dunkel') });
}
