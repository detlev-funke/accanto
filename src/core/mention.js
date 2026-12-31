// “@Ben” in groups: who is meant. The names are the ones people gave themselves; “@everyone” in the sender's language means the whole group.
const PART = /[\p{L}\p{M}\p{N}_]/u, MOST = 20;
/** [[from, to, person]] for “@name” in the text, the longest name first: “@Ben Olsen” is not “@Ben” */
export function mentionRanges(text, people) {
  const low = text.toLowerCase(), out = [], taken = (a, b) => out.some(([x, y]) => a < y && b > x);
  for (const p of people.filter(p => p.name).sort((a, b) => b.name.length - a.name.length)) {
    const key = `@${p.name.toLowerCase()}`;
    for (let i = -1; (i = low.indexOf(key, i + 1)) >= 0;) { const end = i + key.length; if (!PART.test(text[i - 1] ?? ' ') && !PART.test(text.slice(end, end + 2)[0] ?? ' ') && !taken(i, end)) out.push([i, end, p]); }
  }
  return out.sort((a, b) => a[0] - b[0]);
}
/** people: [{ id, name }] → those who are mentioned; anyone with the same name too */
export function mentions(text, people) {
  const names = new Set(mentionRanges(text, people).map(([,, p]) => p.name.toLowerCase()));
  return people.filter(p => names.has(p.name?.toLowerCase())).slice(0, MOST);
}
export const cleanMentions = tags => tags.filter(t => t[0] === 'at' && (t[1] === 'all' || /^[0-9a-f]{64}$/.test(t[1])) && typeof t[2] === 'string' && t[2] && t[2].length <= 60).slice(0, MOST).map(([, id, name]) => ({ id, name }));
