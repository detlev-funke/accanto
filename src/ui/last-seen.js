// Zuletzt gesehen: je Kontakt einschaltbar und nur gegenseitig (messenger.js, shareSeen).
import { fmtDay, fmtTime, fmtWhen, h, icon } from './dom.js';
import { t } from './lang.js';
import { guard } from './parts.js';

/** „Zuletzt gesehen: Heute, 14:20“ oder leer */
export function seenText(m, id) {
  const ts = m.lastSeen(id);
  return ts ? t('Last seen: {when}', { when: `${fmtDay(ts)}, ${fmtTime(ts)}` }) : '';
}

/** Für den Chatkopf: Uhr und Zeit, der ganze Satz hätte neben den Knöpfen keinen Platz. */
export const seenBadge = (m, id) => h('span', { class: 'small muted seen-badge', role: 'img', 'aria-label': seenText(m, id), title: seenText(m, id) }, icon('clock'), h('span', { class: 'ellipsis' }, fmtWhen(m.lastSeen(id))));

/** Zeile auf der Kontaktseite */
export function seenRow({ m }, id, name) {
  const mine = m.sharesSeen(id), theirs = m.offersSeen(id);
  const box = h('input', { type: 'checkbox', role: 'switch', checked: mine, onchange: guard(async () => { try { await m.shareSeen(id, box.checked); } finally { box.checked = m.sharesSeen(id); } }) });
  const note = mine && !theirs ? t('{name} hasn’t turned this on for you yet. Until then, neither of you sees anything.', { name })
    : theirs && !mine ? t('{name} has turned this on for you. If you do too, you’ll both see it.', { name })
      : t('{name} sees when you last had Accanto open, and you see it from them. This only works if you both turn it on.', { name });
  return h('label', { class: 'row toggle' }, icon('clock'), h('span', { class: 'grow' }, t('Share last seen'), h('span', { class: 'block muted small' }, note)), box);
}
