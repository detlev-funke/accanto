// Gesprächseinstiege für den leeren Chat, solange noch keine Liste da ist (sonst chat-start.js): Etwas Gemeinsames antippen, schon steht ein erster Satz im Eingabefeld. Noch einmal tippen: ein anderer Satz.
import { normalize } from '../core/text.js';
import { h } from './dom.js';
import { t, tk } from './lang.js';
import { interestName } from './names.js';

const SHARED = [tk('I like {topic} too! How did you get into it?'), tk('What do you like best about “{topic}”?'), tk('We both like {topic}. What’s your best memory of it?')];
const DARE = [tk('Convince me: what’s so great about “{topic}”?'), tk('I never really got into “{topic}”. What am I missing?')];
const ANY = [tk('Hi {name}! What do you like doing most when you have time?'), tk('Hi {name}! What was the best part of your day?')];

/** [{ label, lines, vars }] */
export function ideas(m, conv) {
  const spark = m.contact(conv.id)?.spark, seen = new Set(), all = [];
  const add = (label, lines) => { const same = normalize(label ?? ''); if (same && !seen.has(same)) { seen.add(same); all.push({ label, lines, vars: { topic: label } }); } };
  for (const x of (spark?.warm ?? []).slice(0, 3)) add(interestName(x), SHARED);
  for (const x of (spark?.cold ?? []).slice(0, 2)) add(interestName(x), DARE);
  all.splice(4);
  all.push({ label: t('Just say hi'), lines: ANY, vars: { name: conv.name } });
  return all;
}

export function starters(m, conv, use) {
  return h('div', { class: 'starters' }, h('p', { class: 'small' }, t('How would you like to start?')), h('div', { class: 'tags' }, ideas(m, conv).map(({ label, lines, vars }) => {
    let turn = Math.floor(Math.random() * lines.length);
    return h('button', { type: 'button', class: 'chip', onclick: () => use(t(lines[turn++ % lines.length], vars)) }, h('span', { class: 'ellipsis' }, label));
  })));
}
