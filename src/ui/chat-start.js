// Anfang des Verlaufs: zusammen spielen und wofür die andere Person brennt. Steht immer über der ersten Nachricht; wer noch wenig geschrieben hat, sieht es also sofort.
import { h, icon } from './dom.js';
import { gameTiles } from './game.js';
import { t } from './lang.js';
import { interestName } from './names.js';

const FEW = 3;
/** Gemeinsames zuerst */
function picks(m, id) { const mine = new Set(m.topics().map(x => x.id)); return m.theirFavorites(id).toSorted((a, b) => mine.has(b.topic.id) - mine.has(a.topic.id)); }
/** Ändert sich das, wird neu gezeichnet */
export const startSig = (m, conv) => JSON.stringify([conv.name, m.theirFavorites(conv.id).length, picks(m, conv.id).slice(0, FEW)]);

const love = (x, talk) => h('li', {}, h('button', { type: 'button', class: 'start-love', onclick: () => talk(x) }, icon('star'), h('span', { class: 'grow' }, x.title), h('span', { class: 'small muted ellipsis' }, interestName(x.topic))));
/** Zeile im Verlauf: Neues in der Liste der anderen Person */
export const loveNews = (msg, name, talk) => h('section', { class: 'love-news', 'data-id': msg.id }, h('p', { class: 'small muted' }, t('{name} brennt jetzt auch für', { name })),
  h('ul', { class: 'start-loves' }, msg.loves.slice(0, FEW).map(x => love(x, talk))),
  h('a', { class: 'btn plain small', href: `#/info/${msg.conv}` }, t('Ganze Liste ansehen')));

/** talk(Eintrag): an die nächste Nachricht hängen; played(): nach dem Einladen */
export function startCard(ctx, conv, { talk, played }) {
  const { m } = ctx, all = picks(m, conv.id), { name } = conv;
  return h('section', { class: 'chat-start', 'aria-label': t('Womit möchtest du anfangen?') },
    h('h3', {}, t('Zusammen spielen')), gameTiles(m, conv.id, played),
    all.length > 0 && [h('h3', {}, t('Dafür brennt {name}', { name })), h('p', { class: 'muted small' }, t('Tipp etwas an, um darüber zu reden.')),
      h('ul', { class: 'start-loves' }, all.slice(0, FEW).map(x => love(x, talk))),
      all.length > FEW && h('a', { class: 'btn plain small', href: `#/info/${conv.id}` }, t('Alle {n} ansehen', { n: all.length }))]);
}
