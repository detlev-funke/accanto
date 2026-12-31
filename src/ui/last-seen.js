// Online and last seen: on for all contacts unless turned off, only mutual (messenger.js, present).
import { fmtDay, fmtTime, h, icon } from './dom.js';
import { ago, t } from './lang.js';
import { guard } from './parts.js';

const JUST = 5 * 60, HOUR = 3600;
/** “Online”, “Last seen just now”, “Last seen: 12 minutes ago”, “Last seen: Today, 14:20” or empty */
export function seenText(m, id) {
  const ts = m.lastSeen(id), gone = Date.now() / 1000 - ts;
  if (!ts) return '';
  if (m.online(id)) return t('Online');
  if (gone < JUST) return t('Last seen just now');
  return t('Last seen: {when}', { when: gone < HOUR ? ago(Math.floor(gone / 60), 'minute') : `${fmtDay(ts)}, ${fmtTime(ts)}` });
}

/** Row on the contact page */
export function seenRow({ m }, id, name) {
  const mine = m.sharesSeen(id), theirs = m.offersSeen(id);
  const box = h('input', { type: 'checkbox', role: 'switch', checked: mine, onchange: guard(async () => { try { await m.shareSeen(id, box.checked); } finally { box.checked = m.sharesSeen(id); } }) });
  const note = mine && !theirs ? t('{name} hasn’t turned this on for you yet. Until then, neither of you sees anything.', { name })
    : theirs && !mine ? t('{name} has turned this on for you. If you do too, you’ll both see it.', { name })
      : t('{name} sees when you’re using Accanto and when you last did, and you see it from them. This only works if you both have it turned on.', { name });
  return h('label', { class: 'row toggle' }, icon('clock'), h('span', { class: 'grow' }, t('Show when you’re online'), h('span', { class: 'block muted small' }, note)), box);
}
