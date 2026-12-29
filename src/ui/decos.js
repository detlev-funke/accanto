// Borders and patterns on the message box: one element per decoration behind the text, drawn in css/decos.css.
import { DECOS } from '../core/styles.js';
import { h } from './dom.js';

/** box: bubble; style validated or null. A second call replaces the first. */
export function decorate(box, style) {
  box.querySelectorAll(':scope > .deco').forEach(x => x.remove());
  const on = DECOS.filter(d => style?.deco?.includes(d.id)), patterns = on.filter(d => !d.edge).length;
  if (patterns > 1) box.style.setProperty('--deco', patterns > 2 ? '.1' : '.13'); else box.style.removeProperty('--deco'); // the more patterns, the paler: it has to stay readable
  box.append(...on.map(d => h('span', { class: `deco d-${d.id} ${d.edge ? 'edge' : 'pat'}`, 'aria-hidden': 'true' })));
}
