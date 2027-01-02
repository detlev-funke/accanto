// Text logic: links, hashtags, emoticons, search.

const TLDS = 'de|at|ch|eu|com|org|net|io|app|dev|info|social|me|tv|it|fr|es|nl|uk|us|be|dk|se|no|fi|pl|cz|gov|edu|xyz|shop|blog|online|cloud|ai|gg|to|ly|berlin|hamburg|koeln|bayern|wien';
const LINK = `https?://[^\\s<>"]+|(?<![\\p{L}\\p{N}@._/-])(?:www\\.|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:${TLDS})(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}]|@))[^\\s<>"]*`;
const PART = '[\\p{L}\\p{M}\\p{N}_-]', DEEPER = `/(?=${PART})`; // “#politik/china”: the slash makes a subtopic, at the end it is not part of it
const TAG = `(?<![\\p{L}\\p{N}_&/#])#(?=(?:[\\p{N}_-]|${DEEPER})*\\p{L})${PART}(?:${PART}|${DEEPER}){0,49}`;
const TOKEN = new RegExp(`(?<link>${LINK})|(?<tag>${TAG})`, 'giu');

// Punctuation at the end is not part of the link; a closing bracket only if it was opened inside the link.
function trimLink(raw) {
  let end = raw.length, open = 0, hasBracket = raw.includes('[');
  for (const c of raw) open += c === '(' ? 1 : c === ')' ? -1 : 0;
  for (; end; end--) {
    const last = raw[end - 1];
    if (last === ')' && open < 0) open++;
    else if (!/[.,;:!?'"»“”’…*_]/.test(last) && !(last === ']' && !hasBracket)) break;
  }
  return raw.slice(0, end);
}

export function tokenize(text) {
  const out = []; let pos = 0;
  const push = (type, value, extra) => value && out.push({ type, value, ...extra });
  for (const m of text.matchAll(TOKEN)) {
    let token;
    if (m.groups.link) {
      const value = trimLink(m[0]);
      const href = URL.parse?.(/^https?:/i.test(value) ? value : `https://${value}`) ?? tryUrl(value);
      if (!href?.hostname.includes('.') && href?.hostname !== 'localhost') continue;
      token = { type: 'link', value, href: href.href };
    } else token = { type: 'tag', value: m[0] };
    push('text', text.slice(pos, m.index));
    out.push(token);
    pos = m.index + token.value.length;
  }
  push('text', text.slice(pos));
  return out;
}
function tryUrl(value) { try { return new URL(/^https?:/i.test(value) ? value : `https://${value}`); } catch { return null; } }

export const cleanTag = s => s.replace(/^#/, '').normalize('NFC').toLowerCase().slice(0, 50).replace(/\/$/, '');
export const isTag = s => s.length <= 50 && /^(?=[\p{N}_/-]*\p{L})[\p{L}\p{M}\p{N}_-]+(?:\/[\p{L}\p{M}\p{N}_-]+)*$/u.test(s);
export const extractTags = text => [...new Set(tokenize(text).filter(t => t.type === 'tag').map(t => cleanTag(t.value)))];
/** The thread “politik” also includes everything under “politik/…”. */
export const inThread = (tags, thread) => tags.some(x => x === thread || x.startsWith(`${thread}/`));
/**
 * Hashtags of the messages as a tree: [{ tag, name, n: messages including subtopics, ts: newest, convs: Map(chat → n), sub }].
 * A topic consisting of just a single subtopic is merged with it. under: only what lies under this tag
 */
export function tagTree(messages, under = '') {
  const all = new Map(), top = { tag: '', sub: [] };
  const node = tag => {
    if (!tag) return top;
    let x = all.get(tag);
    if (!x) { all.set(tag, x = { tag, name: '', n: 0, ts: 0, own: false, convs: new Map(), sub: [] }); node(tag.slice(0, Math.max(0, tag.lastIndexOf('/')))).sub.push(x); }
    return x;
  };
  for (const m of messages) {
    const hit = new Set();
    for (const tag of m.tags) { node(tag).own = true; for (let s = tag; s; s = s.slice(0, Math.max(0, s.lastIndexOf('/')))) hit.add(s); }
    for (const tag of hit) { const x = node(tag); x.n++; x.ts = Math.max(x.ts, m.ts); x.convs.set(m.conv, (x.convs.get(m.conv) ?? 0) + 1); }
  }
  const tidy = (x, above) => {
    while (!x.own && x.sub.length === 1) x = x.sub[0];
    const { own, ...rest } = x; // eslint-disable-line no-unused-vars
    return { ...rest, name: x.tag.slice(above ? above.length + 1 : 0), sub: x.sub.map(y => tidy(y, x.tag)) };
  };
  return (under ? all.get(under)?.sub ?? [] : top.sub).map(x => tidy(x, under));
}
export const extractLinks = text => [...new Set(tokenize(text).filter(t => t.type === 'link').map(t => t.href))];

const EMOTICONS = {
  ':)': '🙂', ':-)': '🙂', '=)': '🙂', ':D': '😃', ':-D': '😃', '=D': '😃', ';)': '😉', ';-)': '😉', ':(': '🙁', ':-(': '🙁', ":'(": '😢', ':’(': '😢',
  ':P': '😛', ':-P': '😛', ':p': '😛', ':-p': '😛', ';P': '😜', ';p': '😜', ':o': '😮', ':O': '😮', ':-o': '😮', ':-O': '😮', ':*': '😘', ':-*': '😘', ':|': '😐', ':-|': '😐',
  ':/': '😕', ':-/': '😕', ':$': '😳', '8-)': '😎', 'xD': '😆', 'XD': '😆', '<3': '❤️', '</3': '💔', '>:(': '😠', ':3': '😺', '^^': '😊', 'o_O': '🤨', 'O_o': '🤨', '\\o/': '🙌', '-.-': '😑',
};
const EMOTICON = new RegExp(`(?<=^|\\s)(?:${Object.keys(EMOTICONS).sort((a, b) => b.length - a.length).map(k => k.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')).join('|')})(?=$|\\s|[.,!?](?:\\s|$))`, 'g');
/** Only free-standing emoticons, so that times and links, for example, stay intact. */
export const replaceEmoticons = text => text.replace(EMOTICON, s => EMOTICONS[s]);

export const isEmojiOnly = text => /^(?:\s*(?:\p{RI}\p{RI}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\p{EMod})?(?:[\u{E0020}-\u{E007F}]+)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{EMod})?)*)){1,6}\s*$/u.test(text);

const foldChar = c => c.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/ß/g, 'ss');
export const normalize = text => foldChar(text);
export const words = query => normalize(query).split(/\s+/).filter(Boolean);

/** Matches of all search words in the original text, merged. */
export function matchRanges(text, query) {
  let folded = ''; const map = [];
  let i = 0;
  for (const c of text) { const f = foldChar(c); for (let k = 0; k < f.length; k++) map.push([i, i + c.length]); folded += f; i += c.length; }
  const ranges = [];
  for (const w of words(query)) for (let p = folded.indexOf(w); p >= 0; p = folded.indexOf(w, p + w.length)) ranges.push([map[p][0], map[p + w.length - 1][1]]);
  ranges.sort((a, b) => a[0] - b[0]);
  return ranges.reduce((out, r) => { const last = out.at(-1); if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else out.push([...r]); return out; }, []);
}

/** Without control characters and without characters that twist the writing direction */
export const printable = s => typeof s === 'string' ? s.replace(/[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu, '').trim() : '';
/** Table for Excel and the like. What looks like a formula stays text. */
export const csv = (rows, sign = ';') => `\uFEFF${rows.map(r => r.map(x => { const s = String(x ?? ''); return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; }).join(sign)).join('\r\n')}\r\n`;
