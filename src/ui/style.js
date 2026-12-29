// Applies a message style to an element: bubble (the font then only applies to .msg-text inside it), text element or input field.
import { cleanStyle, styleOf } from '../core/styles.js';
import { decorate } from './decos.js';

/** Fonts that not everyone can read: these always need a way to the plain text. */
export const isCryptic = style => ['suetterlin', 'ring'].includes(style?.id);
/** Fonts that write themselves glowing. */
export const isGlowing = style => ['ring', 'ringlesbar'].includes(style?.id);

const OURS = /^(msg-style|mood|(s|ink|paper)-[a-z0-9]+)$/;

/** Sets the style and removes a previous one; null = no style. */
export function applyStyle(el, style) {
  el.classList.remove(...[...el.classList].filter(c => OURS.test(c)));
  el.style.removeProperty('--msg-scale');
  const s = cleanStyle(style);
  if (el.querySelector(':scope > .msg-text')) decorate(el, s);
  if (!s) return;
  el.classList.add('msg-style', `s-${s.id}`, `ink-${s.ink}`, `paper-${s.paper}`, ...(styleOf(s.id).mood === 'klassik' ? [] : ['mood']));
  el.style.setProperty('--msg-scale', s.size / 100);
}
