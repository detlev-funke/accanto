// Wörterbücher prüfen: node dev/lang.mjs [sprache]   mit --neu als Vorlage für eine neue Sprache: node dev/lang.mjs fr --neu > src/lang/fr.js
// Sammelt alle Sätze, die die Oberfläche übersetzt, und meldet je Sprache, was fehlt, übrig ist oder nicht passt.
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

// --- Quelltext lesen ---
/** Alle Texte einer Datei: [{ start, end, value }]. Kommentare und reguläre Ausdrücke zählen nicht. In Schablonen wird ${…} zu {1}, {2} …; Texte darin folgen einzeln. */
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
/** Argumente eines Aufrufs ab der Stelle hinter der Klammer: [{ start, end }] */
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

/** Liefert { keys: Map(Satz → Fundort), plurals: Map(zweiter Satz → { one, at }), problems: [Text] } */
export function collect() {
  const keys = new Map(), plurals = new Map(), problems = [], add = (key, at) => keys.has(key) || keys.set(key, at);
  for (const file of files('src/ui/').filter(f => !/\/(trail|nap)\.js$/.test(f))) { // die beiden schreiben nur ins Ablaufprotokoll
    const code = read(file), texts = literals(code), used = new Set(), at = i => `${file}:${code.slice(0, i).split('\n').length}`;
    const single = ({ start, end }) => { const x = texts.find(x => x.start >= start && x.end <= end); return x && code.slice(start, x.start).trim() === '' && code.slice(x.end, end).trim() === '' ? x : null; };
    for (const m of code.matchAll(/(?<![\w.$])(tk|tx|tnx|tn|t|plural)\(/g)) {
      if (texts.some(x => x.start < m.index && x.end > m.index && code[x.start] !== '`') || /(function|=)\s*$/.test(code.slice(0, m.index)) && file.endsWith('/lang.js')) continue;
      const list = args(code, m.index + m[0].length, texts);
      if (['tn', 'tnx', 'plural'].includes(m[1])) {
        const [one, many] = list.slice(1, 3).map(single);
        if (!one || !many || code[many.start] === '`') { if (!/parts\.js$|lang\.js$/.test(file)) problems.push(`${at(m.index)}: ${m[1]} braucht zwei feste Sätze`); continue; }
        const full = s => m[1] === 'plural' ? `{n} ${s}` : s, key = full(many.value), known = plurals.get(key);
        if (known && known.one !== full(one.value)) problems.push(`${at(m.index)}: „${key}“ hat zwei verschiedene Einzahlen`);
        plurals.set(key, { one: full(one.value), at: at(m.index) }); used.add(one).add(many);
      } else {
        const x = single(list[0]);
        if (x) { used.add(x); add(x.value, at(m.index)); if (code[x.start] === '`') problems.push(`${at(m.index)}: ${m[1]} braucht einen festen Satz mit {platzhalter}`); } else if (/\?.*:/s.test(code.slice(list[0].start, list[0].end)) && /'/.test(code.slice(list[0].start, list[0].end)) && !/tk\(/.test(code.slice(list[0].start, list[0].end))) problems.push(`${at(m.index)}: Auswahl außerhalb von ${m[1]}(…) treffen`);
      }
    }
    // Vergessenes: Texte, die nach Sätzen aussehen, aber nirgends übersetzt werden
    if (!file.endsWith('/lang.js')) for (const x of texts) if (!used.has(x) && looksLikeText(x.value) && !/(console\.\w+|\blog)\([^\n;]*$/.test(code.slice(0, x.start))) problems.push(`${at(x.start)}: nicht übersetzt: „${x.value.slice(0, 60)}“`);
    for (const m of code.matchAll(/(?<!\bt\()\b(?:e|err|error)\.message\b/g)) if (!/console\.\w+\([^\n;]*$/.test(code.slice(0, m.index))) problems.push(`${at(m.index)}: Fehlertext ohne t(…)`);
  }
  // Fehler aus core, platform und den Spielen. Ein einzelnes Wort gehört zum Protokoll und erscheint nirgends.
  for (const file of ['src/core/', 'src/platform/', 'src/games/'].flatMap(files)) {
    const code = read(file), texts = literals(code), at = i => `${file}:${code.slice(0, i).split('\n').length}`;
    for (const m of code.matchAll(/\bError\(/g)) {
      const [first] = args(code, m.index + m[0].length, texts), arg = code.slice(first.start, first.end);
      const found = texts.filter(x => x.start >= first.start && x.end <= first.end);
      // Steht der Text in einer Konstanten, dort nachsehen
      for (const [name] of arg.replace(/'[^']*'/g, '').matchAll(/(?<![.\w$'`])[A-Za-z_]\w*(?![\w(.])/g)) found.push(...texts.filter(x => new RegExp(`(?<![\\w.])${name} = $`).test(code.slice(Math.max(0, x.start - 40), x.start))));
      for (const x of found) if (/\p{L}{2,}/u.test(x.value.replace(/\{\d\}/g, '')) && /\s/.test(x.value.trim())) add(x.value, at(x.start));
    }
    for (const x of texts) if (/(reason: |draw\()$/.test(code.slice(0, x.start)) || (file.includes('/games/') && /^\p{Lu}.*\p{Ll}/u.test(x.value) && !/Error\($/.test(code.slice(0, x.start)))) add(x.value, at(x.start));
  }
  // Meldungen der Android- und der iPhone-Hülle: ganze Sätze sieht man, Kleingeschriebenes steht nur im Protokoll
  for (const file of [...inside('android/java/', '.java'), ...inside('ios/App/', '.swift')]) for (const m of read(file).matchAll(/\b[Ff]ail\((?:"\w+"|\w+), "(\p{Lu}[^"\\]*)"/gu)) add(m[1], file);
  for (const x of [...STYLES, ...MOODS, ...DECOS, ...COLORS, ...INKS, ...PAPERS, ...QUALITIES]) for (const s of [x.label, x.hint]) if (s) add(s, 'Kataloge');
  for (const g of Object.values(GAMES)) add(g.title, 'src/games');
  for (const c of CATALOG) { add(c.group, 'src/core/interests.js'); add(c.text, 'src/core/interests.js'); }
  for (const { g } of JSON.parse(read('src/data/emoji-en.json'))) add(g, 'src/data/emoji-en.json');
  for (const { text } of LANGUAGES) add(text, 'src/core/interests.js');
  for (const key of keys.keys()) if (plurals.has(key)) problems.push(`„${key}“ gibt es mit und ohne Mehrzahl`);
  return { keys, plurals, problems };
}
const looksLikeText = s => /[äöüßÄÖÜ„“’]/.test(s) || (/^\p{Lu}\p{Ll}{2,}([ .,!?:–-]|$)/u.test(s) && !/^(Accanto|Enter|Escape|Tab|Files|Status|Backspace|Arrow\w+|Home|End|Delete)\b/.test(s)) || /\b(the|and|not|your|with|this|you)\b [a-z]/.test(s);

// --- Wörterbuch prüfen ---
/** Ziffern im Satz, ohne Trenner für Tausender und Nachkommastellen */
const digits = s => String(s).replace(/\{\w+\}/g, ' ').replace(/(\d)[.,\u00a0\u202f ’](?=\d)/g, '$1').match(/\d+/g) ?? [];
const holes = s => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
/** Nicht nötig: reine Zeichen wie „{n} MB“ und Sprachnamen, die das Gerät selbst kennt */
const optional = key => !/\p{Ll}/u.test(key.replace(/\{\w+\}/g, '')) || (spoken.has(key) && key !== 'German Sign Language');
const spoken = new Set(LANGUAGES.map(l => l.text));

/** → { missing, extra, wrong } für ein Wörterbuch */
export function check(id, dict, { keys, plurals } = collect()) {
  const missing = [], extra = [], wrong = [], rules = new Intl.PluralRules(id), all = new Set(rules.resolvedOptions().pluralCategories);
  const needed = new Set(['other', ...Array.from({ length: 200 }, (_, n) => rules.select(n))]);
  const fits = (key, text, loose) => {
    if (typeof text !== 'string' || !text.trim()) return wrong.push(`„${key}“: kein Text`);
    if (text !== text.trim()) wrong.push(`„${key}“: Leerzeichen am Rand`);
    const a = holes(key), b = holes(text);
    const lost = digits(key).filter(n => !digits(text).includes(n)); if (lost.length) wrong.push(`„${key}“: Zahl ${lost.join(', ')} fehlt`);
    if (a.some(x => !b.includes(x) && !(loose && x === 'n')) || b.some(x => !a.includes(x))) wrong.push(`„${key}“: Platzhalter {${a.join('}, {')}} erwartet, {${b.join('}, {')}} gefunden`);
  };
  for (const key of keys.keys()) if (!Object.hasOwn(dict, key)) { if (!optional(key)) missing.push(key); } else fits(key, dict[key]);
  for (const key of plurals.keys()) {
    const forms = dict[key];
    if (!forms) { missing.push(key); continue; }
    if (typeof forms !== 'object') { wrong.push(`„${key}“: braucht Mehrzahlformen { ${[...needed].join(', ')} }`); continue; }
    for (const f of needed) if (!Object.hasOwn(forms, f)) wrong.push(`„${key}“: Form „${f}“ fehlt`);
    for (const [f, text] of Object.entries(forms)) { if (!all.has(f)) wrong.push(`„${key}“: Form „${f}“ gibt es in ${id} nicht`); fits(key, text, f !== 'other' && f !== 'many'); }
  }
  for (const key of Object.keys(dict)) if (!keys.has(key) && !plurals.has(key) && !spoken.has(key) && !/^\{n\} [KM]?B$/.test(key)) extra.push(key);
  // Zwei Interessen mit gleichem Namen ließen sich beim Eintippen nicht unterscheiden.
  const names = new Map();
  for (const { text } of CATALOG) { const name = String(dict[text] ?? '').toLowerCase(); if (name && names.has(name)) wrong.push(`Interessen „${names.get(name)}“ und „${text}“ heißen beide „${dict[text]}“`); if ([...name].length > 40) wrong.push(`Interesse „${text}“: höchstens 40 Zeichen`); names.set(name, text); }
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
    console.log(`${found.keys.size + found.plurals.size} Sätze, davon ${found.plurals.size} mit Mehrzahl`);
    for (const p of found.problems) console.log(`  Code: ${p}`);
    for (const { id, name } of LANGS) {
      if (id === 'en' || (only && id !== only)) continue;
      const file = new URL(`src/lang/${id}.js`, root);
      if (!existsSync(file)) { console.log(`${name}: src/lang/${id}.js fehlt`); continue; }
      const r = check(id, (await import(file)).default, found);
      console.log(`${name}: ${r.missing.length} fehlen, ${r.extra.length} überzählig, ${r.wrong.length} fehlerhaft`);
      for (const [label, items] of [['fehlt', r.missing], ['überzählig', r.extra], ['falsch', r.wrong]]) for (const s of items) console.log(`  ${label}: ${s}`);
    }
  }
}
