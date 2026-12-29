// The mood of a message in words: as a hint on the styled bubble, in italics before the text when it is shown without a style.
import { MOODS, styleOf } from '../core/styles.js';
import { h } from './dom.js';
import { t } from './lang.js';

/** Name of the mood or ''; the classics stand for none. */
export function moodName(style) {
  const { mood } = styleOf(style?.id);
  return mood === 'klassik' ? '' : t(MOODS.find(x => x.id === mood).label);
}
/** “Angry:” before the text, null without a mood */
export function moodWord(style) {
  const name = moodName(style);
  return name ? h('em', { class: 'mood-word' }, `${t('{mood}:', { mood: name })} `) : null;
}
/** With the mouse the mood shows on hover, otherwise on tap; tap false: in the chat the bar takes care of that (quick.js). */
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
