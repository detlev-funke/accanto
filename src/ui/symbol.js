// Das Symbol der App in acht Farben. Gilt nur auf diesem Gerät. Farben und Dateien erzeugt dev/symbole.mjs, die Hüllen wechseln das Symbol auf dem Startbildschirm.
import { h, toast } from './dom.js';
import { t, tk } from './lang.js';
import { logo } from './parts.js';

const KEY = 'accanto-symbol';
export const SYMBOLS = { pflaume: tk('Pflaume'), petrol: tk('Petrol'), wald: tk('Waldgrün'), nacht: tk('Nachtblau'), terrakotta: tk('Terrakotta'), rose: tk('Rosé'), schwarz: tk('Schwarz-Weiß'), hell: tk('Hell') };
const chosen = () => { const id = document.documentElement.dataset.symbol; return Object.hasOwn(SYMBOLS, id ?? '') ? id : 'pflaume'; };
/** Nach jedem Start noch einmal, falls die Hülle nicht dazu kam. Sie tut nichts, wenn es schon stimmt. */
export const tellSymbol = native => native?.symbol(chosen()).catch(e => console.warn('Symbol', e.message));

/** Die acht Farben in einer Reihe, sofort wirksam */
export function symbolPicker({ native }) {
  const buttons = Object.entries(SYMBOLS).map(([id, name]) => h('button', { type: 'button', title: t(name), 'aria-label': t(name), 'data-symbol': id, onclick: () => pick(id) }, logo('0 0 48 48')));
  const draw = () => buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.symbol === chosen())));
  function pick(id) {
    if (id === chosen()) return;
    try { id === 'pflaume' ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, id); } catch { /* privater Modus: gilt bis zum Neuladen */ }
    globalThis.accantoSymbol(id); draw();
    native?.symbol(id).catch(e => toast(t(e.message)));
  }
  draw();
  return h('div', { class: 'symbol-pick', role: 'group', 'aria-label': t('Farbe des Symbols') }, buttons);
}
