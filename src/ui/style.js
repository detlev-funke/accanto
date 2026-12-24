// Bringt einen Nachrichtenstil auf ein Element: Blase (Schrift gilt dann nur für .msg-text darin), Textelement oder Eingabefeld.
import { cleanStyle } from '../core/styles.js';

/** Schriften, die nicht jeder lesen kann: Hier gehört immer ein Weg zum Klartext dazu. */
export const isCryptic = style => ['suetterlin', 'ring'].includes(style?.id);
/** Schriften, die sich glühend schreiben. */
export const isGlowing = style => ['ring', 'ringlesbar'].includes(style?.id);

const OURS = /^(msg-style|(s|ink|paper)-[a-z]+)$/;

/** Setzt den Stil und entfernt einen vorherigen; null = ohne Stil. */
export function applyStyle(el, style) {
  el.classList.remove(...[...el.classList].filter(c => OURS.test(c)));
  el.style.removeProperty('--msg-scale');
  const s = cleanStyle(style);
  if (!s) return;
  el.classList.add('msg-style', `s-${s.id}`, `ink-${s.ink}`, `paper-${s.paper}`);
  el.style.setProperty('--msg-scale', s.size / 100);
}
