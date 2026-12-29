// Bringt einen Nachrichtenstil auf ein Element: Blase (Schrift gilt dann nur für .msg-text darin), Textelement oder Eingabefeld.
import { cleanStyle, styleOf } from '../core/styles.js';
import { decorate } from './decos.js';

/** Schriften, die nicht jeder lesen kann: Hier gehört immer ein Weg zum Klartext dazu. */
export const isCryptic = style => ['suetterlin', 'ring'].includes(style?.id);
/** Schriften, die sich glühend schreiben. */
export const isGlowing = style => ['ring', 'ringlesbar'].includes(style?.id);

const OURS = /^(msg-style|mood|(s|ink|paper)-[a-z0-9]+)$/;

/** Setzt den Stil und entfernt einen vorherigen; null = ohne Stil. */
export function applyStyle(el, style) {
  el.classList.remove(...[...el.classList].filter(c => OURS.test(c)));
  el.style.removeProperty('--msg-scale');
  const s = cleanStyle(style);
  if (el.querySelector(':scope > .msg-text')) decorate(el, s);
  if (!s) return;
  el.classList.add('msg-style', `s-${s.id}`, `ink-${s.ink}`, `paper-${s.paper}`, ...(styleOf(s.id).mood === 'klassik' ? [] : ['mood']));
  el.style.setProperty('--msg-scale', s.size / 100);
}
