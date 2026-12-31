// Message text → DOM: links and hashtags clickable, search hits highlighted.
import { mentionRanges } from '../core/mention.js';
import { cleanTag, matchRanges, tokenize } from '../core/text.js';
import { h } from './dom.js';

export function highlight(text, query) {
  if (!query) return [document.createTextNode(text)];
  const out = []; let pos = 0;
  for (const [a, b] of matchRanges(text, query)) { out.push(text.slice(pos, a), h('mark', {}, text.slice(a, b))); pos = b; }
  out.push(text.slice(pos));
  return out.filter(Boolean);
}

/** Names of people who are mentioned stand out */
function named(text, query, people) {
  const out = []; let pos = 0;
  for (const [a, b] of mentionRanges(text, people)) { out.push(...highlight(text.slice(pos, a), query), h('strong', { class: 'msg-at' }, highlight(text.slice(a, b), query))); pos = b; }
  return [...out, ...highlight(text.slice(pos), query)];
}

/** onTag(tag) turns hashtags into buttons; people: who is mentioned */
export function richText(text, { query, onTag, people } = {}) {
  return tokenize(text).flatMap(t => {
    if (people?.length && t.type === 'text') return named(t.value, query, people);
    const inner = highlight(t.value, query);
    if (t.type === 'link') return h('a', { class: 'msg-link', href: t.href, target: '_blank', rel: 'noopener noreferrer' }, inner);
    if (t.type === 'tag' && onTag) return h('button', { type: 'button', class: 'msg-tag', onclick: e => { e.stopPropagation(); onTag(cleanTag(t.value)); } }, inner);
    return inner;
  });
}

/** Excerpt around the first hit, for the result list. */
export function snippet(text, query, length = 140) {
  const flat = text.replace(/\s+/g, ' '), first = matchRanges(flat, query)[0]?.[0] ?? 0;
  const start = first > 40 ? flat.indexOf(' ', first - 40) + 1 : 0;
  return highlight(`${start ? '…' : ''}${flat.slice(start, start + length)}${start + length < flat.length ? '…' : ''}`, query);
}
