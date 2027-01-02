// Pinned messages and decisions: a strip below the chat header, the page with all of them, and what the message menu offers.
import { confirmSheet, fmtWhen, h, icon, iconBtn, toast } from './dom.js';
import { signOf, todoText } from './bubble.js';
import { t } from './lang.js';
import { guard, live, page, section, topBar } from './parts.js';

const byWhom = (m, x) => x.by === m.me.pubkey ? t('You') : m.displayName(x.by);
export const canPin = msg => !msg.deleted && !msg.took && ['text', 'image', 'audio', 'file', 'poll', 'task', 'meetup', 'expense'].includes(msg.type);
const set = (m, msg, what, said) => () => m.pin(msg.id, what).then(() => toast(said), e => toast(t(e.message)));
/** For the message menu */
export const pinItems = (m, msg) => !canPin(msg) || !(m.uses('pins') || msg.pin) ? [] : [
  msg.pin !== 'pin' && { icon: 'pin', label: t('Pin'), run: set(m, msg, 'pin', t('Pinned for everyone in this chat')) },
  msg.pin !== 'decision' && { icon: 'flag', label: t('Record as a decision'), run: set(m, msg, 'decision', t('Recorded as a decision')) },
  msg.pin && { icon: 'close', label: msg.pin === 'pin' ? t('Unpin') : t('No longer a decision'), run: set(m, msg, '', t('Removed from the list')) }];

/** Below the header: the newest pinned message, tapping leads to all of them */
export function pinStrip(ctx, id) {
  const { m } = ctx, el = h('a', { class: 'pin-strip', href: `#/pins/${id}`, hidden: true });
  let turn = 0;
  async function draw() {
    const mine = ++turn, all = (await m.pinned(id)).filter(x => x.what === 'pin'), x = all[0];
    if (mine !== turn) return;
    el.hidden = !x; if (!x) return;
    el.replaceChildren(icon('pin', t('Pinned')), h('span', { class: 'grow ellipsis' }, x.msg.type !== 'text' && icon(signOf(x.msg)), todoText(x.msg, m)), ...all.length > 1 ? [h('span', { class: 'muted small' }, String(all.length))] : []);
  }
  return { el, draw };
}

/** All of them, of one chat or of the whole profile */
export function render(root, { id }, ctx) {
  const { m } = ctx, box = h('div', { class: 'stack' });
  root.append(topBar(ctx, t('Pins and decisions')), page(box));
  let turn = 0;
  const row = ({ msg, what, by, ts }) => h('div', { class: 'row pin-row' }, h('a', { class: 'grow', href: `#/chat/${msg.conv}/m/${msg.id}` },
    h('span', { class: 'block pin-text' }, msg.type !== 'text' && icon(signOf(msg)), todoText(msg, m)),
    h('span', { class: 'block muted small' }, [m.author(msg), !id && m.conversation(msg.conv)?.name, what === 'decision' ? t('recorded by {name}, {when}', { name: byWhom(m, { by }), when: fmtWhen(ts) }) : t('pinned by {name}, {when}', { name: byWhom(m, { by }), when: fmtWhen(ts) })].filter(Boolean).join(' · '))),
  iconBtn('close', t('Remove from the list'), guard(async () => { if (await confirmSheet({ title: t('Remove from the list?'), text: t('It disappears from the list for everyone in this chat. The message stays.'), ok: t('Remove') })) await m.pin(msg.id, ''); })));
  async function draw() {
    const mine = ++turn, all = await m.pinned(id); if (mine !== turn) return;
    const part = (title, what) => { const list = all.filter(x => x.what === what); return list.length > 0 && section(title, h('div', { class: 'rows' }, list.map(row))); };
    box.replaceChildren(...[part(t('Decisions'), 'decision'), part(t('Pinned'), 'pin'), !all.length && h('div', { class: 'empty' }, h('p', {}, t('Nothing here yet. Press and hold a message to pin it or record it as a decision. Everyone in the chat sees it.')))].filter(Boolean));
  }
  draw(); const off = live(ctx, ['message', 'conversations'], draw, 200); return () => { turn = -1; off(); };
}
