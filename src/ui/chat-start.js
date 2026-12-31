// Start of the history: playing together and what the other person loves. Always above the first message, so anyone who has not written much yet sees it at once.
import { bridgeCard } from './bridge.js';
import { h, icon } from './dom.js';
import { lovesTitle } from './favorites.js';
import { gameTiles } from './game.js';
import { t } from './lang.js';
import { interestName } from './names.js';

const FEW = 3;
/** Shared things first */
function picks(m, id) { const mine = new Set(m.topics().map(x => x.id)); return m.theirFavorites(id).toSorted((a, b) => mine.has(b.topic.id) - mine.has(a.topic.id)); }
/** When this changes, it is redrawn */
export const startSig = (m, conv) => JSON.stringify([conv.name, !!m.bridge(conv.id), m.theirFavorites(conv.id).length, picks(m, conv.id).slice(0, FEW)]);

const love = (x, talk) => h('li', {}, h('button', { type: 'button', class: 'start-love', onclick: () => talk(x) }, icon('star'), h('span', { class: 'grow' }, x.title), h('span', { class: 'small muted ellipsis' }, interestName(x.topic))));
/** Row in the history: something new in the other person's list */
export const loveNews = (msg, name, talk, work) => h('section', { class: 'love-news', 'data-id': msg.id }, h('p', { class: 'small muted' }, work ? t('You can now also ask {name} about', { name }) : t('{name} now also loves', { name })),
  h('ul', { class: 'start-loves' }, msg.loves.slice(0, FEW).map(x => love(x, talk))),
  h('a', { class: 'btn plain small', href: `#/info/${msg.conv}` }, t('See the whole list')));

/** talk(entry): attach to the next message; played(): after inviting */
export function startCard(ctx, conv, { talk, played }) {
  if (ctx.m.bridge(conv.id)) return bridgeCard(ctx.m, conv.id);
  const { m } = ctx, all = m.uses('interests') ? picks(m, conv.id) : [], { name } = conv;
  return h('section', { class: 'chat-start', 'aria-label': t('How would you like to start?') },
    m.uses('play') && [h('h3', {}, t('Play together')), gameTiles(m, conv.id, played)],
    all.length > 0 && [h('h3', {}, lovesTitle(ctx, name)), h('p', { class: 'muted small' }, t('Tap something to talk about it.')),
      h('ul', { class: 'start-loves' }, all.slice(0, FEW).map(x => love(x, talk))),
      all.length > FEW && h('a', { class: 'btn plain small', href: `#/info/${conv.id}` }, t('See all {n}', { n: all.length }))]);
}
