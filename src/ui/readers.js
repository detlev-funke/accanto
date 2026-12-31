// How far everyone in a group has read: small pictures below the last message each of them has seen.
import { avatar, fmtDay, fmtTime, h, sheet } from './dom.js';
import { list, num, t } from './lang.js';

const SHOWN = 6;
/** → Map: index in all → [members who have read up to there]. Whoever has written something has read up to there as well. */
export function readTo(m, conv, all) {
  const at = new Map(), stands = Object.entries(m.readers(conv));
  for (const [who, ts] of stands) {
    const i = all.findLastIndex(x => x.type !== 'love' && (x.ts <= ts || x.from === who));
    if (i >= 0) at.set(i, [...(at.get(i) ?? []), who]);
  }
  return at;
}

/** state(): { all, at } when the sheet opens, as things may have moved on; jump(id) */
export function readRow(m, who, conv, state, jump) {
  const names = list(who.map(p => m.displayName(p)));
  return h('button', { type: 'button', class: 'read-by', 'aria-label': t('Read up to here: {names}', { names }), title: names, onclick: () => overview(m, conv, state(), jump) },
    who.slice(0, SHOWN).map(p => avatar(p, m.displayName(p), { small: true })), who.length > SHOWN && h('span', {}, `+${num(who.length - SHOWN)}`));
}

function overview(m, conv, { all, at }, jump) {
  const where = new Map([...at].flatMap(([i, who]) => who.map(p => [p, i]))), last = all.findLastIndex(x => x.type !== 'love');
  const place = p => where.get(p) ?? -1, peers = (m.conversation(conv)?.peers ?? []).toSorted((a, b) => place(b) - place(a));
  const when = ({ ts }) => `${fmtDay(ts)}, ${fmtTime(ts)}`;
  const s = sheet(h('div', { class: 'rows' }, peers.map(p => {
    const i = place(p), told = i < 0 ? t('Not known') : i === last ? t('Has read everything') : t('Up to {when}', { when: when(all[i]) });
    return h(i < 0 ? 'div' : 'button', { class: 'row', onclick: i >= 0 && (() => { s.close(); jump(all[i].id); }) }, avatar(p, m.displayName(p), { small: true }), h('span', { class: 'grow ellipsis' }, m.displayName(p)), h('span', { class: 'muted small' }, told));
  }), peers.some(p => place(p) < 0) && h('p', { class: 'muted small' }, t('You only see this from people who have read receipts turned on and have read something since you joined.'))), { title: t('Who has read how far?') });
}
