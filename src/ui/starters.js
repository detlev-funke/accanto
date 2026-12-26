// Gesprächseinstiege für den leeren Chat: Etwas Gemeinsames antippen, schon steht ein erster Satz im Eingabefeld. Noch einmal tippen: ein anderer Satz.
import { normalize } from '../core/text.js';
import { h } from './dom.js';
import { t, tk } from './lang.js';
import { interestName } from './names.js';

const SHARED = [tk('{topic} mag ich auch! Wie bist du dazu gekommen?'), tk('Was gefällt dir an „{topic}“ am besten?'), tk('Wir mögen beide {topic}. Was war dein schönstes Erlebnis damit?')];
const THEIRS = [tk('Erzähl mir von „{topic}“! Was macht es für dich besonders?'), tk('Ich bin neugierig: Wie kam es zu „{topic}“?')];
const DARE = [tk('Überzeug mich: Was ist so toll an „{topic}“?'), tk('Mit „{topic}“ konnte ich bisher wenig anfangen. Was entgeht mir da?')];
const ANY = [tk('Hallo {name}! Was machst du am liebsten, wenn du Zeit hast?'), tk('Hallo {name}! Was war heute das Beste an deinem Tag?')];

/** [{ label, lines, vars }] */
export function ideas(m, conv) {
  const spark = m.contact(conv.id)?.spark, likes = m.theirFavorites(conv.id), mine = new Set(m.topics().map(x => x.id)), seen = new Set(), all = [];
  const add = (label, lines) => { const same = normalize(label ?? ''); if (same && !seen.has(same)) { seen.add(same); all.push({ label, lines, vars: { topic: label } }); } };
  for (const x of [...(spark?.warm ?? []), ...m.topics(likes).filter(x => mine.has(x.id))].slice(0, 3)) add(interestName(x), SHARED);
  for (const x of likes.toSorted((a, b) => mine.has(b.topic.id) - mine.has(a.topic.id)).slice(0, 2)) add(x.title, THEIRS);
  for (const x of (spark?.cold ?? []).slice(0, 2)) add(interestName(x), DARE);
  all.splice(4);
  all.push({ label: t('Einfach Hallo'), lines: ANY, vars: { name: conv.name } });
  return all;
}

export function starters(m, conv, use) {
  return h('div', { class: 'starters' }, h('p', { class: 'small' }, t('Womit möchtest du anfangen?')), h('div', { class: 'tags' }, ideas(m, conv).map(({ label, lines, vars }) => {
    let turn = Math.floor(Math.random() * lines.length);
    return h('button', { type: 'button', class: 'chip', onclick: () => use(t(lines[turn++ % lines.length], vars)) }, h('span', { class: 'ellipsis' }, label));
  })));
}
