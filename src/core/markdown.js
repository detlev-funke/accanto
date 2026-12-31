// Markdown as far as a chat needs it, as a tree without DOM. Only messages marked as formatted are read this way, so stars and lines in ordinary texts stay what they are.
const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)[^`]*$/, HEAD = /^(#{1,3})\s+(.+?)\s*#*$/, ITEM = /^(\s*)([-*+]|\d{1,4}[.)])\s+(.*)$/, TASK = /^\[([ xX])\]\s+/, RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const ROW = /^\s*\|?.*\|.*$/, DASHES = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const MAX_DEPTH = 5, MAX_CELLS = 12;
const cells = line => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).slice(0, MAX_CELLS).map(x => x.trim().replace(/\\\|/g, '|'));

/** → [{ type: 'p'|'head'|'code'|'quote'|'list'|'rule'|'table', … }] */
export function blocks(text, depth = 0) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n'), out = []; let para = [];
  const flush = () => { while (para.length && !para[0].trim()) para.shift(); while (para.length && !para.at(-1).trim()) para.pop(); if (para.length) out.push({ type: 'p', text: para.join('\n') }); para = []; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]; let m;
    if ((m = FENCE.exec(line))) {
      flush(); const code = [], end = new RegExp(`^ {0,3}${m[1][0]}{${m[1].length},}\\s*$`);
      while (++i < lines.length && !end.test(lines[i])) code.push(lines[i]);
      out.push({ type: 'code', lang: m[2].toLowerCase(), text: code.join('\n') });
    } else if ((m = HEAD.exec(line))) { flush(); out.push({ type: 'head', level: m[1].length, text: m[2] });
    } else if (RULE.test(line)) { flush(); out.push({ type: 'rule' });
    } else if (/^\s{0,3}>/.test(line) && depth < MAX_DEPTH) {
      flush(); const inner = []; for (; i < lines.length && /^\s{0,3}>/.test(lines[i]); i++) inner.push(lines[i].replace(/^\s{0,3}>\s?/, '')); i--;
      out.push({ type: 'quote', blocks: blocks(inner.join('\n'), depth + 1) });
    } else if (ITEM.test(line)) {
      flush(); const all = []; for (; i < lines.length && (ITEM.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && all.length)); i++) { const x = ITEM.exec(lines[i]); if (x) all.push({ indent: x[1].replace(/\t/g, '    ').length, n: /\d/.test(x[2]) ? parseInt(x[2], 10) : null, text: x[3] }); else all.at(-1).text += `\n${lines[i].trim()}`; } i--;
      out.push(...nest(all, 0));
    } else if (ROW.test(line) && line.includes('|') && DASHES.test(lines[i + 1] ?? '') && lines[i + 1].includes('|')) {
      flush(); const head = cells(line), rows = []; for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) rows.push(head.map((_, n) => cells(lines[i])[n] ?? '')); i--;
      out.push({ type: 'table', head, rows });
    } else if (!line.trim()) { flush(); } else para.push(line);
  }
  flush(); return out;
}
/** Flat lines with an indent → lists within lists; bullets and numbers do not mix */
function nest(all, depth) {
  const lists = [];
  for (let i = 0; i < all.length;) {
    const { indent, n, text } = all[i], task = TASK.exec(text), item = { text: task ? text.slice(task[0].length) : text, ...(task && { done: task[1] !== ' ' }) };
    let end = i + 1; while (end < all.length && all[end].indent > indent + 1) end++;
    if (depth < MAX_DEPTH) { if (end > i + 1) item.sub = nest(all.slice(i + 1, end), depth + 1); } else end = i + 1;
    if (lists.at(-1)?.numbered !== (n !== null)) lists.push({ type: 'list', numbered: n !== null, start: n ?? 1, items: [] });
    lists.at(-1).items.push(item); i = end;
  }
  return lists;
}

const W = '[\\p{L}\\p{N}]';
const INLINE = new RegExp([
  '(?<tick>`+)(?<code>[^\\n]*?[^`\\n])\\k<tick>(?!`)', '\\\\(?<esc>[\\\\`*_~\\[\\]#>|-])', '\\[(?<label>[^\\[\\]\\n]{1,300})\\]\\((?<href>https?://[^\\s()<>]*(?:\\([^\\s()<>]*\\)[^\\s()<>]*)*)\\)', '(?<url>https?://[^\\s<>"]+)',
  '\\*\\*(?<bold>(?=\\S)(?:[^\\n]*?[^\\s\\\\]))\\*\\*(?!\\*)', `(?<!${W})__(?<bold2>(?=\\S)[^\\n]*?\\S)__(?!${W})`, '~~(?<strike>(?=\\S)[^\\n]*?\\S)~~', `(?<![\\p{L}\\p{N}*])\\*(?<it>(?=[^\\s*])[^\\n*]*?[^\\s*])\\*(?![\\p{L}\\p{N}*])`, `(?<!${W}|_)_(?<it2>(?=[^\\s_])[^\\n]*?[^\\s_])_(?!${W}|_)`,
].join('|'), 'gu');
/** → [{ type: 'text'|'code'|'link', text, href } | { type: 'bold'|'italic'|'strike', sub }] */
export function inline(text, depth = 0) {
  const out = []; let pos = 0, plain = '';
  const push = x => { if (plain) out.push({ type: 'text', text: plain }); plain = ''; if (x) out.push(x); };
  for (const m of text.matchAll(INLINE)) {
    plain += text.slice(pos, m.index); pos = m.index + m[0].length; const g = m.groups, sub = x => depth < MAX_DEPTH ? inline(x, depth + 1) : [{ type: 'text', text: x }];
    if (g.code !== undefined) push({ type: 'code', text: g.code.replace(/^ (.*[^ ].*) $/, '$1') });
    else if (g.esc) plain += g.esc; else if (g.url) plain += g.url;
    else if (g.label) push({ type: 'link', text: g.label, href: g.href });
    else if (g.bold ?? g.bold2) push({ type: 'bold', sub: sub(g.bold ?? g.bold2) }); else if (g.strike) push({ type: 'strike', sub: sub(g.strike) }); else push({ type: 'italic', sub: sub(g.it ?? g.it2) });
  }
  plain += text.slice(pos); push(); return out;
}

/** Is there anything in it at all that would look different? */
export const hasMarkup = text => { const all = blocks(text); return all.some(x => x.type !== 'p') || all.some(x => inline(x.text).some(y => y.type !== 'text') || /\\[\\`*_~[\]#>|-]/.test(x.text)); };
const flat = list => list.map(x => x.sub ? flat(x.sub) : x.text).join('');
const lines = list => list.flatMap(x => x.type === 'code' ? [x.text] : x.type === 'quote' ? lines(x.blocks) : x.type === 'rule' ? [] : x.type === 'table' ? [x.head, ...x.rows].map(r => r.map(c => flat(inline(c))).join(' · '))
  : x.type === 'list' ? x.items.flatMap((y, i) => [`${x.numbered ? `${x.start + i}.` : y.done === undefined ? '•' : y.done ? '☑' : '☐'} ${flat(inline(y.text))}`, ...lines(y.sub ?? [])]) : [flat(inline(x.text))]);
/** Without the signs, for previews, notices and quotes */
export const plainText = text => lines(blocks(text)).join('\n');
/** Everything outside code: only there do hashtags and links count. */
export function withoutCode(text) {
  let end = null;
  return text.split('\n').map(line => {
    const m = FENCE.exec(line);
    if (end) { if (end.test(line)) end = null; return ''; }
    if (m) { end = new RegExp(`^ {0,3}${m[1][0]}{${m[1].length},}\\s*$`); return ''; }
    return line.replace(/(`+)[^\n]*?[^`\n]\1(?!`)/g, ' ');
  }).join('\n');
}
