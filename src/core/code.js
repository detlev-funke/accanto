// Colours for source code: one pass, one pattern per family of languages. Good enough to read by, not a parser.
const C = ['c', 'h', 'cpp', 'c++', 'cc', 'hpp', 'cs', 'c#', 'csharp', 'java', 'kotlin', 'kt', 'swift', 'go', 'rust', 'rs', 'php', 'dart', 'scala', 'js', 'javascript', 'mjs', 'jsx', 'ts', 'typescript', 'tsx', 'json', 'groovy', 'solidity'];
const HASH = ['python', 'py', 'ruby', 'rb', 'sh', 'bash', 'zsh', 'shell', 'console', 'yaml', 'yml', 'toml', 'ini', 'dockerfile', 'docker', 'makefile', 'make', 'r', 'perl', 'pl', 'powershell', 'ps1', 'elixir', 'ex', 'nix', 'env', 'conf'];
const words = s => new Set(s.split(' '));
const KEYS = {
  c: words('abstract as async await base bool boolean break byte case catch chan char checked class const constexpr continue data debugger def default defer delete do double dyn else enum export extends extern false final finally fixed float fn for foreach from func function get go goto guard if impl implements import in inline instanceof int interface internal is let lock long loop map match mod module move mut mutable namespace native new nil null nullptr object of operator out override package private protected protocol pub public range readonly record ref register return sealed select self set short signed sizeof static std string struct super switch template this throw throws trait transient true try type typedef typeof undefined union unsafe unsigned use using val var virtual void volatile when where while with yield echo'),
  hash: words('and as assert async await begin break case class continue declare def del do done elif else elsif end ensure esac except export exec False false fi finally for from function global if import in is lambda local match module next nil None nonlocal not null or pass raise require rescue return self set then True true try unless until while with yield echo cd sudo apt npm git docker FROM RUN COPY CMD ENV ADD WORKDIR EXPOSE ENTRYPOINT ARG yes no on off'),
  sql: words('select from where and or not null is in like between join inner left right full outer cross on using group by order having limit offset insert into values update set delete create alter drop table view index unique primary key foreign references default check constraint as distinct union all exists case when then else end begin commit rollback count sum avg min max coalesce cast int integer bigint text varchar char boolean date timestamp numeric decimal with returning asc desc true false'),
  css: new Set(),
};
const STR = '"(?:\\\\.|[^"\\\\\\n])*"?|\'(?:\\\\.|[^\'\\\\\\n])*\'?', NUM = '(?<![\\w$])(?:0[xXbBoO][\\da-fA-F_]+|\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\w{0,3}', WORD = '[\\p{L}_$][\\p{L}\\p{N}_$]*';
const make = (...parts) => new RegExp(parts.join('|'), 'gu');
const PATTERNS = {
  c: make('(?<note>//[^\\n]*|/\\*[\\s\\S]*?(?:\\*/|$))', `(?<str>\`(?:\\\\.|[^\`\\\\])*\`?|${STR})`, `(?<num>${NUM})`, `(?<word>[@#]?${WORD})(?<call>\\s*\\()?`),
  hash: make('(?<note>(?<![\\w$&{])#[^\\n]*)', `(?<str>"""[\\s\\S]*?(?:"""|$)|'''[\\s\\S]*?(?:'''|$)|${STR})`, `(?<num>${NUM})`, `(?<word>[@$]?${WORD})(?<call>\\()?`),
  sql: make('(?<note>--[^\\n]*|/\\*[\\s\\S]*?(?:\\*/|$))', "(?<str>'(?:''|[^'])*'?|\"[^\"\\n]*\"?)", `(?<num>${NUM})`, `(?<word>${WORD})(?<call>\\()?`),
  css: make('(?<note>/\\*[\\s\\S]*?(?:\\*/|$))', `(?<str>${STR})`, '(?<num>#[\\da-fA-F]{3,8}\\b|(?<![\\w-])-?\\d*\\.?\\d+(?:%|[a-z]{1,4}\\b)?)', '(?<key>@[\\w-]+|--[\\w-]+|[\\w-]+(?=\\s*:[^:{}]*[;}\\n]))'),
  html: make('(?<note><!--[\\s\\S]*?(?:-->|$))', '(?<key></?[\\w:-]+|/?>)', '(?<fn>[\\w:@-]+(?==["\'{]))', `(?<str>(?<==)(?:${STR}))`),
  diff: make('(?<num>^@@[^\\n]*)', '(?<add>^\\+[^\\n]*)', '(?<gone>^-[^\\n]*)'),
};
PATTERNS.diff = new RegExp(PATTERNS.diff.source, 'gmu');
export const familyOf = lang => C.includes(lang) ? 'c' : HASH.includes(lang) ? 'hash' : ['sql', 'mysql', 'postgres', 'postgresql', 'sqlite', 'plsql'].includes(lang) ? 'sql' : ['css', 'scss', 'less', 'sass'].includes(lang) ? 'css' : ['html', 'xml', 'svg', 'vue', 'svelte', 'xhtml'].includes(lang) ? 'html' : ['diff', 'patch'].includes(lang) ? 'diff' : null;
const LONGEST = 30_000;
/** → [[text, kind | '']], together again exactly the text. kind: note, str, num, key, fn, add, gone */
export function colour(text, lang) {
  const family = familyOf(lang); if (!family || text.length > LONGEST) return [[text, '']];
  const out = []; let pos = 0;
  const push = (s, kind) => { if (!s) return; if (out.at(-1)?.[1] === kind) out.at(-1)[0] += s; else out.push([s, kind]); };
  for (const m of text.matchAll(PATTERNS[family])) {
    if (!m[0]) continue;
    push(text.slice(pos, m.index), ''); pos = m.index + m[0].length; const g = m.groups;
    if (g.word === undefined) { push(m[0], Object.keys(g).find(k => g[k] !== undefined) ?? ''); continue; }
    const known = KEYS[family].has(family === 'sql' ? g.word.toLowerCase() : g.word) || /^@/.test(g.word);
    push(g.word, known ? 'key' : g.call ? 'fn' : ''); push(g.call ?? '', '');
  }
  push(text.slice(pos), ''); return out;
}
