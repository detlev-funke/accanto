// What can be done with a whole chat: in the menu of its row in the list and in its info.
import { menuSheet, toast } from './dom.js';
import { t } from './lang.js';
import { muteItem } from './notices.js';
import { guard } from './parts.js';

/** conv: from m.conversation → [{ icon, label, hint, run }]; done: afterwards */
export function chatItems(ctx, conv, done) {
  const { m } = ctx, { id, top, archived } = conv, back = t('Comes back as soon as something new arrives.');
  return [
    { icon: 'pin', label: top ? t('Unpin') : t('Pin'), run: guard(async () => { await m.keepOnTop(id, !top); done?.(); }) },
    { icon: 'archive', label: archived ? t('Back to the list') : t('Archive'), hint: !archived && !conv.muted && back, run: guard(async () => { await m.archive(id, !archived); done?.(); if (!archived && !conv.muted) toast(back); }) },
    !conv.notes && !conv.out && muteItem(ctx, id, done),
  ].filter(Boolean);
}
export const chatMenu = (ctx, conv) => menuSheet(chatItems(ctx, conv), { title: conv.name });
