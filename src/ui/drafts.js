// Live typing: the other side's draft as a ghost bubble, plus switch and hint on one's own side.
import { confirmSheet, h, icon, toast } from './dom.js';
import { t } from './lang.js';
import { guard } from './parts.js';
import { moodWord } from './mood.js';
import { applyStyle } from './style.js';

/** Bubble below the history. draw() on every “typing” or “draft” event. */
export function createGhost({ m }, conv, tag) {
  const text = h('span', {}), mood = h('span', {}), box = h('div', { class: 'bubble other' }, h('div', { class: 'msg-text' }, mood, text, h('span', { class: 'caret' })));
  // Screen readers learn from the header that someone is typing; announcing every letter would help nobody.
  const msg = h('div', { class: 'msg other first last' }, h('div', { class: 'msg-line' }, box)), el = h('div', { class: 'ghost', hidden: true, 'aria-hidden': 'true' });
  let look = '';
  return { el, draw() {
    const d = m.draft(conv), show = !!d && (!tag || d.tag === tag), style = show && !m.settings.plainStyles ? d.style : null, sig = JSON.stringify(style);
    if (el.hidden === show) { el.hidden = !show; el.replaceChildren(...show ? [msg] : []); } text.textContent = show ? d.text : '';
    mood.replaceChildren(show && m.settings.plainStyles && moodWord(d.style) || '');
    if (sig !== look) { look = sig; applyStyle(box, style); }
  } };
}
/** Turn on and off from within the chat. Before turning on, it says what the other side will then see. */
export async function toggleLive({ m }, id) {
  const name = m.displayName(id);
  if (m.livesTo(id)) { await m.setLive(id, false); return toast(t('{name} is no longer reading along', { name })); }
  const text = [t('{name} sees what you type as you write, including what you delete again.', { name }), !m.settings.typing && t('Accanto will also turn on “Typing” for this, in all chats.')].filter(Boolean).join(' ');
  if (!await confirmSheet({ title: t('Turn on live typing?'), text, ok: t('Turn on') })) return;
  if (!m.settings.typing) await m.setSettings({ typing: true });
  await m.setLive(id, true);
}
/** Above the input field, so it is not forgotten while typing */
export function createLiveNote({ m }, id) {
  const text = h('span', { class: 'grow ellipsis' }), el = h('div', { class: 'live-note small', hidden: true }, icon('live'), text, h('button', { type: 'button', class: 'btn plain', onclick: guard(() => m.setLive(id, false)) }, t('Turn off')));
  return { el, draw() { el.hidden = !m.livesTo(id); if (!el.hidden) text.textContent = t('{name} is reading along live', { name: m.displayName(id) }); } };
}
