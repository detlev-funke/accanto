// Das Gefühl einer Nachricht in Worten: als Hinweis an der gestalteten Blase, kursiv vor dem Text, wenn sie ohne Stil gezeigt wird.
import { MOODS, styleOf } from '../core/styles.js';
import { h } from './dom.js';
import { t } from './lang.js';

/** Name des Gefühls oder ''; die Klassiker stehen für keins. */
export function moodName(style) {
  const { mood } = styleOf(style?.id);
  return mood === 'klassik' ? '' : t(MOODS.find(x => x.id === mood).label);
}
/** „Wütend:“ vor dem Text, null ohne Gefühl */
export function moodWord(style) {
  const name = moodName(style);
  return name ? h('em', { class: 'mood-word' }, `${t('{mood}:', { mood: name })} `) : null;
}
/** Mit der Maus zeigt sich das Gefühl beim Darüberfahren, sonst beim Antippen; tap false: das übernimmt im Chat die Leiste (quick.js). */
export function moodTip(box, style, { tap = true } = {}) {
  const name = moodName(style);
  if (!name) return;
  let tip = null, timer = 0;
  const away = () => { clearTimeout(timer); tip?.remove(); tip = null; };
  const text = box.querySelector(':scope > .msg-text');
  text.title = name;
  if (!tap) return;
  text.addEventListener('click', e => {
    if (e.target.closest('a, button')) return;
    if (tip) return away();
    box.append(tip = h('span', { class: 'mood-tip', 'aria-hidden': 'true' }, name)); timer = setTimeout(away, 2500);
  });
}
