// Last seen: can be turned on per contact and only mutually (messenger.js, shareSeen).
import { fmtDay, fmtTime, fmtWhen, h, icon } from './dom.js';
import { t } from './lang.js';
import { guard } from './parts.js';

/** “Last seen: Today, 14:20” or empty */
export function seenText(m, id) {
  const ts = m.lastSeen(id);
  return ts ? t('Last seen: {when}', { when: `${fmtDay(ts)}, ${fmtTime(ts)}` }) : '';
}

/** For the chat header: clock and time, the whole sentence would not fit next to the buttons. */
export const seenBadge = (m, id) => h('span', { class: 'small muted seen-badge', role: 'img', 'aria-label': seenText(m, id), title: seenText(m, id) }, icon('clock'), h('span', { class: 'ellipsis' }, fmtWhen(m.lastSeen(id))));

/** Row on the contact page */
export function seenRow({ m }, id, name) {
  const mine = m.sharesSeen(id), theirs = m.offersSeen(id);
  const box = h('input', { type: 'checkbox', role: 'switch', checked: mine, onchange: guard(async () => { try { await m.shareSeen(id, box.checked); } finally { box.checked = m.sharesSeen(id); } }) });
  const note = mine && !theirs ? t('{name} hasn’t turned this on for you yet. Until then, neither of you sees anything.', { name })
    : theirs && !mine ? t('{name} has turned this on for you. If you do too, you’ll both see it.', { name })
      : t('{name} sees when you last had Accanto open, and you see it from them. This only works if you both turn it on.', { name });
  return h('label', { class: 'row toggle' }, icon('clock'), h('span', { class: 'grow' }, t('Share last seen'), h('span', { class: 'block muted small' }, note)), box);
}
