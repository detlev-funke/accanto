// Nachrichtentext → DOM: Links und Hashtags anklickbar, Suchtreffer markiert.
import { cleanTag, matchRanges, tokenize } from '../core/text.js';
import { h } from './dom.js';

export function highlight(text, query) {
  if (!query) return [document.createTextNode(text)];
  const out = []; let pos = 0;
  for (const [a, b] of matchRanges(text, query)) { out.push(text.slice(pos, a), h('mark', {}, text.slice(a, b))); pos = b; }
  out.push(text.slice(pos));
  return out.filter(Boolean);
}

/** onTag(tag) macht Hashtags zu Schaltflächen. */
export function richText(text, { query, onTag } = {}) {
  return tokenize(text).flatMap(t => {
    const inner = highlight(t.value, query);
    if (t.type === 'link') return h('a', { class: 'msg-link', href: t.href, target: '_blank', rel: 'noopener noreferrer' }, inner);
    if (t.type === 'tag' && onTag) return h('button', { type: 'button', class: 'msg-tag', onclick: e => { e.stopPropagation(); onTag(cleanTag(t.value)); } }, inner);
    return inner;
  });
}

/** Ausschnitt rund um den ersten Treffer, für die Ergebnisliste. */
export function snippet(text, query, length = 140) {
  const flat = text.replace(/\s+/g, ' '), first = matchRanges(flat, query)[0]?.[0] ?? 0;
  const start = first > 40 ? flat.indexOf(' ', first - 40) + 1 : 0;
  return highlight(`${start ? '…' : ''}${flat.slice(start, start + length)}${start + length < flat.length ? '…' : ''}`, query);
}
