// Kurz antippen: eine kleine Leiste an der Nachricht, um sofort zu reagieren. Trägt sie ein Gefühl, steht es darüber.
import { isPlain } from './bubble.js';
import { h, icon, sheet, toast } from './dom.js';
import { emojiPanel } from './emoji-picker.js';
import { t } from './lang.js';
import { moodName } from './mood.js';

const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

/** Die Emojis zum Antippen; done(): vorher schließen, was offen ist */
export function quickRow(m, msg, done) {
  const mine = msg.reactions[m.me.pubkey];
  const react = emoji => { done(); m.react(msg.id, emoji === mine ? null : emoji).catch(e => toast(t(e.message))); };
  const more = () => { done(); const s = sheet(emojiPanel(e => { s.close(); react(e); }), { title: t('React') }); };
  return h('div', { class: 'quick', role: 'group', 'aria-label': t('React') },
    QUICK.map(e => h('button', { type: 'button', 'aria-label': t('React with {emoji}', { emoji: e }), 'aria-pressed': String(e === mine), onclick: () => react(e) }, e)),
    h('button', { type: 'button', class: 'quick-more', 'aria-label': t('Choose another emoji'), onclick: more }, icon('plus')));
}

/** may(): darf gerade reagiert werden? */
export function attachQuickBar(view, timeline, scroller, may) {
  let bar = null, of = '';
  const close = () => { bar?.remove(); bar = null; of = ''; };
  function onClick(e) {
    if (bar?.contains(e.target)) return;
    const row = e.target.closest('.msg[data-id]'), box = e.target.closest('.bubble'), id = row?.dataset.id, was = of;
    close();
    // Was selbst etwas tut, behält seinen Klick; markierter Text soll markiert bleiben.
    if (!box || id === was || e.target.closest('a, button, input, select, textarea, audio, video, canvas, label') || !getSelection().isCollapsed || !may()) return;
    const msg = view.m.message(id);
    if (!msg || msg.deleted || msg.type === 'love') return;
    const mood = msg.type === 'text' && !isPlain(view, msg) && moodName(msg.style);
    of = id; bar = h('div', { class: 'quick-bar' }, mood && h('p', { class: 'quick-mood' }, mood), quickRow(view.m, msg, close));
    row.append(bar);
    if (box.getBoundingClientRect().top - bar.offsetHeight < scroller.getBoundingClientRect().top) bar.classList.add('below');
    const line = box.parentElement; bar.style.setProperty(bar.classList.contains('below') ? 'top' : 'bottom', bar.classList.contains('below') ? `${line.offsetTop + line.offsetHeight + 4}px` : `${row.offsetHeight - line.offsetTop + 4}px`);
  }
  const outside = e => { if (bar && !timeline.contains(e.target)) close(); }, onKey = e => { if (bar && e.key === 'Escape') close(); };
  timeline.addEventListener('click', onClick); document.addEventListener('pointerdown', outside); document.addEventListener('keydown', onKey);
  return { close, destroy() { close(); document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', onKey); } };
}
