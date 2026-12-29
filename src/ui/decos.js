// Ränder und Muster an der Nachrichtenbox: je Dekoration ein Element hinter dem Text, gezeichnet in css/decos.css.
import { DECOS } from '../core/styles.js';
import { h } from './dom.js';

/** box: Blase; style geprüft oder null. Ein zweiter Aufruf ersetzt den ersten. */
export function decorate(box, style) {
  box.querySelectorAll(':scope > .deco').forEach(x => x.remove());
  const on = DECOS.filter(d => style?.deco?.includes(d.id)), patterns = on.filter(d => !d.edge).length;
  if (patterns > 1) box.style.setProperty('--deco', patterns > 2 ? '.1' : '.13'); else box.style.removeProperty('--deco'); // je mehr Muster, desto blasser: Lesbar muss es bleiben
  box.append(...on.map(d => h('span', { class: `deco d-${d.id} ${d.edge ? 'edge' : 'pat'}`, 'aria-hidden': 'true' })));
}
