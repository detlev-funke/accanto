// Check dictionaries: node dev/lang.mjs [language]   with --neu as a template for a new language: node dev/lang.mjs fr --neu > src/lang/fr.js
// Collects all phrases that the UI translates and reports for each language what is missing, left over or does not fit.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { CATALOG, LANGUAGES } from '../src/core/interests.js';
import { COLORS, INKS, PAPERS, STYLES, MOODS, DECOS } from '../src/core/styles.js';
import { GAMES } from '../src/games/index.js';
import { QUALITIES } from '../src/platform/image.js';
import { LANGS } from '../src/ui/lang.js';

const root = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8');
const files = dir => readdirSync(new URL(dir, root)).filter(f => f.endsWith('.js')).map(f => `${dir}${f}`);

const inside = (dir, end) => readdirSync(new URL(dir, root), { recursive: true }).filter(f => f.endsWith(end)).map(f => `${dir}${f.replaceAll('\\', '/')}`);

// --- Reading the source ---
/** All strings of a file: [{ start, end, value }]. Comments and regular expressions do not count. In templates ${…} becomes {1}, {2} …; strings inside follow separately. */
export function literals(code) {
  const out = [];
  const scan = (i, stop) => {
    let last = '';
    while (i < code.length) {
      const c = code[i];
      if (stop && c === '}') return i;
      if (code.startsWith('//', i)) i = (code.indexOf('\n', i) + 1 || code.length + 1) - 1;
      else if (code.startsWith('/*', i)) i = code.indexOf('*/', i) + 2;
      else if (c === "'" || c === '"') {
        const start = i++;
        while (code[i] !== c) i += code[i] === '\\' ? 2 : 1;
        out.push({ start, end: ++i, value: Function(`return ${code.slice(start, i)}`)() }); last = c;
      } else if (c === '`') {
        const item = { start: i++, value: '' }; let n = 0; out.push(item);
        for (let from = i; ; ) {
          if (code[i] === '\\') { i += 2; continue; }
          if (code[i] !== '`' && !code.startsWith('${', i)) { i++; continue; }
          item.value += Function(`return \`${code.slice(from, i)}\``)();
          if (code[i] === '`') break;
          item.value += `{${++n}}`; from = i = scan(i + 2, true) + 1;
        }
        item.end = ++i; last = c;
      } else if (c === '/' && (!last || '(,=:[!&|?{};+-*%<>~^'.includes(last) || /\breturn\s*$/.test(code.slice(Math.max(0, i - 9), i)))) {
        for (let set = false, open = true; open;) { i++; if (code[i] === '\\') i++; else if (code[i] === '[') set = true; else if (code[i] === ']') set = false; else if (code[i] === '/' && !set) open = false; }
        i++; last = '/';
      } else if (stop && c === '{') i = scan(i + 1, true) + 1;
      else { if (!/\s/.test(c)) last = c; i++; }
    }
    return i;
  };
  scan(0);
  return out;
}
/** Arguments of a call from the position after the parenthesis: [{ start, end }] */
function args(code, from, texts) {
  const inside = new Map(texts.map(x => [x.start, x.end])), out = []; let depth = 0, start = from;
  for (let i = from; ; i++) {
    if (inside.has(i)) { i = inside.get(i) - 1; continue; }
    if ('([{'.includes(code[i])) depth++;
    const end = !depth && code[i] === ')';
    if (end || (!depth && code[i] === ',')) { out.push({ start, end: i }); start = i + 1; if (end) return out; }
    if (')]}'.includes(code[i])) depth--;
  }
}

/** Returns { keys: Map(phrase → location), plurals: Map(second phrase → { one, at }), problems: [text] } */
export function collect() {
  const keys = new Map(), plurals = new Map(), problems = [], add = (key, at) => keys.has(key) || keys.set(key, at);
  for (const file of files('src/ui/').filter(f => !/\/(trail|nap)\.js$/.test(f))) { // these two only write to the event log
    const code = read(file), texts = literals(code), used = new Set(), at = i => `${file}:${code.slice(0, i).split('\n').length}`;
    const single = ({ start, end }) => { const x = texts.find(x => x.start >= start && x.end <= end); return x && code.slice(start, x.start).trim() === '' && code.slice(x.end, end).trim() === '' ? x : null; };
    for (const m of code.matchAll(/(?<![\w.$])(tk|tx|tnx|tn|t|plural)\(/g)) {
      if (texts.some(x => x.start < m.index && x.end > m.index && code[x.start] !== '`') || /(function|=)\s*$/.test(code.slice(0, m.index)) && file.endsWith('/lang.js')) continue;
      const list = args(code, m.index + m[0].length, texts);
      if (['tn', 'tnx', 'plural'].includes(m[1])) {
        const [one, many] = list.slice(1, 3).map(single);
        if (!one || !many || code[many.start] === '`') { if (!/parts\.js$|lang\.js$/.test(file)) problems.push(`${at(m.index)}: ${m[1]} needs two fixed phrases`); continue; }
        const full = s => m[1] === 'plural' ? `{n} ${s}` : s, key = full(many.value), known = plurals.get(key);
        if (known && known.one !== full(one.value)) problems.push(`${at(m.index)}: “${key}” has two different singulars`);
        plurals.set(key, { one: full(one.value), at: at(m.index) }); used.add(one).add(many);
      } else {
        const x = single(list[0]);
        if (x) { used.add(x); add(x.value, at(m.index)); if (code[x.start] === '`') problems.push(`${at(m.index)}: ${m[1]} needs a fixed phrase with {placeholder}`); } else if (/\?.*:/s.test(code.slice(list[0].start, list[0].end)) && /'/.test(code.slice(list[0].start, list[0].end)) && !/tk\(/.test(code.slice(list[0].start, list[0].end))) problems.push(`${at(m.index)}: make the choice outside of ${m[1]}(…)`);
      }
    }
    // Forgotten ones: strings that look like phrases but are translated nowhere
    if (!file.endsWith('/lang.js')) for (const x of texts) if (!used.has(x) && looksLikeText(x.value) && !/(console\.\w+|\blog)\([^\n;]*$/.test(code.slice(0, x.start))) problems.push(`${at(x.start)}: not translated: “${x.value.slice(0, 60)}”`);
    for (const m of code.matchAll(/(?<!\bt\()\b(?:e|err|error)\.message\b/g)) if (!/console\.\w+\([^\n;]*$/.test(code.slice(0, m.index))) problems.push(`${at(m.index)}: error text without t(…)`);
  }
  // Errors from core, platform and the games. A single word belongs to the log and appears nowhere.
  for (const file of ['src/core/', 'src/platform/', 'src/games/'].flatMap(files)) {
    const code = read(file), texts = literals(code), at = i => `${file}:${code.slice(0, i).split('\n').length}`;
    for (const m of code.matchAll(/\bError\(/g)) {
      const [first] = args(code, m.index + m[0].length, texts), arg = code.slice(first.start, first.end);
      const found = texts.filter(x => x.start >= first.start && x.end <= first.end);
      // If the text is in a constant, look there
      for (const [name] of arg.replace(/'[^']*'/g, '').matchAll(/(?<![.\w$'`])[A-Za-z_]\w*(?![\w(.])/g)) found.push(...texts.filter(x => new RegExp(`(?<![\\w.])${name} = $`).test(code.slice(Math.max(0, x.start - 40), x.start))));
      for (const x of found) if (/\p{L}{2,}/u.test(x.value.replace(/\{\d\}/g, '')) && /\s/.test(x.value.trim())) add(x.value, at(x.start));
    }
    for (const x of texts) if (/(reason: |draw\()$/.test(code.slice(0, x.start)) || (file.includes('/games/') && /^\p{Lu}.*\p{Ll}/u.test(x.value) && !/Error\($/.test(code.slice(0, x.start)))) add(x.value, at(x.start));
  }
  // Messages of the Android and iPhone shells: whole sentences are visible to people, lower-case ones only appear in the log
  for (const file of [...inside('android/java/', '.java'), ...inside('ios/App/', '.swift')]) for (const m of read(file).matchAll(/\b[Ff]ail\((?:"\w+"|\w+), "(\p{Lu}[^"\\]*)"/gu)) add(m[1], file);
  for (const x of [...STYLES, ...MOODS, ...DECOS, ...COLORS, ...INKS, ...PAPERS, ...QUALITIES]) for (const s of [x.label, x.hint]) if (s) add(s, 'catalogues');
  for (const g of Object.values(GAMES)) add(g.title, 'src/games');
  for (const c of CATALOG) { add(c.group, 'src/core/interests.js'); add(c.text, 'src/core/interests.js'); }
  for (const { g } of JSON.parse(read('src/data/emoji-en.json'))) add(g, 'src/data/emoji-en.json');
  for (const { text } of LANGUAGES) add(text, 'src/core/interests.js');
  for (const key of keys.keys()) if (plurals.has(key)) problems.push(`“${key}” exists with and without a plural`);
  return { keys, plurals, problems };
}
const looksLikeText = s => /[äöüßÄÖÜ„“’]/.test(s) || (/^\p{Lu}\p{Ll}{2,}([ .,!?:–-]|$)/u.test(s) && !/^(Accanto|Google Maps|Enter|Escape|Tab|Files|Status|Backspace|Arrow\w+|Home|End|Delete)\b/.test(s)) || /\b(the|and|not|your|with|this|you)\b [a-z]/.test(s);

// --- Checking a dictionary ---
/** Digits in the phrase, without thousands separators and decimal places */
const digits = s => String(s).replace(/\{\w+\}/g, ' ').replace(/(\d)[.,\u00a0\u202f ’](?=\d)/g, '$1').match(/\d+/g) ?? [];
const holes = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
/** Not needed: pure symbols such as “{n} MB” and language names that the device knows itself */
const optional = key => !/\p{Ll}/u.test(key.replace(/\{\w+\}/g, '')) || (spoken.has(key) && key !== 'German Sign Language');
const spoken = new Set(LANGUAGES.map(l => l.text));

/** → { missing, extra, wrong } for a dictionary */
export function check(id, dict, { keys, plurals } = collect()) {
  const missing = [], extra = [], wrong = [], rules = new Intl.PluralRules(id), all = new Set(rules.resolvedOptions().pluralCategories);
  const needed = new Set(['other', ...Array.from({ length: 200 }, (_, n) => rules.select(n))]);
  const fits = (key, text, loose) => {
    if (typeof text !== 'string' || !text.trim()) return wrong.push(`“${key}”: no text`);
    if (text !== text.trim()) wrong.push(`“${key}”: space at the edge`);
    const a = holes(key), b = holes(text);
    const lost = digits(key).filter(n => !digits(text).includes(n)); if (lost.length) wrong.push(`“${key}”: number ${lost.join(', ')} is missing`);
    if (a.some(x => !b.includes(x) && !(loose && x === 'n')) || b.some(x => !a.includes(x))) wrong.push(`“${key}”: placeholders {${a.join('}, {')}} expected, {${b.join('}, {')}} found`);
  };
  for (const key of keys.keys()) if (!Object.hasOwn(dict, key)) { if (!optional(key)) missing.push(key); } else fits(key, dict[key]);
  for (const key of plurals.keys()) {
    const forms = dict[key];
    if (!forms) { missing.push(key); continue; }
    if (typeof forms !== 'object') { wrong.push(`“${key}”: needs plural forms { ${[...needed].join(', ')} }`); continue; }
    for (const f of needed) if (!Object.hasOwn(forms, f)) wrong.push(`“${key}”: form “${f}” is missing`);
    for (const [f, text] of Object.entries(forms)) { if (!all.has(f)) wrong.push(`“${key}”: form “${f}” does not exist in ${id}`); fits(key, text, f !== 'other' && f !== 'many'); }
  }
  for (const key of Object.keys(dict)) if (!keys.has(key) && !plurals.has(key) && !spoken.has(key) && !/^\{n\} [KM]?B$/.test(key)) extra.push(key);
  // Two interests with the same name could not be told apart while typing.
  const names = new Map();
  for (const { text } of CATALOG) { const name = String(dict[text] ?? '').toLowerCase(); if (name && names.has(name)) wrong.push(`interests “${names.get(name)}” and “${text}” are both called “${dict[text]}”`); if ([...name].length > 40) wrong.push(`interest “${text}”: at most 40 characters`); names.set(name, text); }
  return { missing, extra, wrong };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const found = collect(), [only] = process.argv.slice(2).filter(a => !a.startsWith('--')), quote = s => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  if (process.argv.includes('--neu')) {
    const forms = [...new Set(Array.from({ length: 200 }, (_, n) => new Intl.PluralRules(only).select(n)))];
    console.log('export default {');
    for (const key of found.keys.keys()) if (!optional(key)) console.log(`  ${quote(key)}: '',`);
    for (const key of found.plurals.keys()) console.log(`  ${quote(key)}: { ${forms.map(f => `${f}: ''`).join(', ')} },`);
    console.log('};');
  } else {
    console.log(`${found.keys.size + found.plurals.size} phrases, ${found.plurals.size} of them with a plural`);
    for (const p of found.problems) console.log(`  Code: ${p}`);
    for (const { id, name } of LANGS) {
      if (id === 'en' || (only && id !== only)) continue;
      const file = new URL(`src/lang/${id}.js`, root);
      if (!existsSync(file)) { console.log(`${name}: src/lang/${id}.js is missing`); continue; }
      const r = check(id, (await import(file)).default, found);
      console.log(`${name}: ${r.missing.length} missing, ${r.extra.length} extra, ${r.wrong.length} wrong`);
      for (const [label, items] of [['missing', r.missing], ['extra', r.extra], ['wrong', r.wrong]]) for (const s of items) console.log(`  ${label}: ${s}`);
    }
  }
}
