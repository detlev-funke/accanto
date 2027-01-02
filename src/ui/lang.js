// Language of the UI. The source is English: the English phrase is in the code and is also the key in src/lang/<id>.js.
// New language and tone: docs/SPRACHEN.md. `node dev/lang.mjs` shows what is still missing.
// Same text, different meaning: a suffix after a bar, such as t('Queen|Chess'). It is never shown.
// t() only works after loadLang(), so do not call it while a module is loading; there tk() merely records the phrase.

/** Languages with their own names, offered in this order. */
export const LANGS = [
  { id: 'ca', name: 'Català' },
  { id: 'cs', name: 'Čeština' },
  { id: 'da', name: 'Dansk' },
  { id: 'de', name: 'Deutsch' },
  { id: 'et', name: 'Eesti' },
  { id: 'en', name: 'English' },
  { id: 'es', name: 'Español' },
  { id: 'fr', name: 'Français' },
  { id: 'hr', name: 'Hrvatski' },
  { id: 'it', name: 'Italiano' },
  { id: 'lv', name: 'Latviešu' },
  { id: 'lt', name: 'Lietuvių' },
  { id: 'hu', name: 'Magyar' },
  { id: 'nl', name: 'Nederlands' },
  { id: 'nb', name: 'Norsk bokmål' },
  { id: 'pl', name: 'Polski' },
  { id: 'pt', name: 'Português' },
  { id: 'ro', name: 'Română' },
  { id: 'sq', name: 'Shqip' },
  { id: 'sk', name: 'Slovenčina' },
  { id: 'sl', name: 'Slovenščina' },
  { id: 'fi', name: 'Suomi' },
  { id: 'sv', name: 'Svenska' },
  { id: 'tr', name: 'Türkçe' },
  { id: 'el', name: 'Ελληνικά' },
  { id: 'be', name: 'Беларуская' },
  { id: 'bg', name: 'Български' },
  { id: 'mk', name: 'Македонски' },
  { id: 'ru', name: 'Русский' },
  { id: 'uk', name: 'Українська' },
];
const SOURCE = 'en', FALLBACK = SOURCE, KEY = 'accanto-sprache';
const RTL = /^(ar|fa|he|ur)\b/;

let now = SOURCE, region = SOURCE, dict = {}, patterns = [], rules = new Intl.PluralRules(SOURCE), cache = new Map();
export const lang = () => now;
/** ID for Intl, with the device's region: date and time should look as people are used to. */
export const locale = () => region;

// --- Which language? The choice only applies on this device. ---
const nameOf = id => LANGS.find(l => l.id === id)?.name;
/** Language chosen by the user, or null (same as the device) */
export const chosenLang = () => { try { const id = localStorage.getItem(KEY); return nameOf(id) ? id : null; } catch { return null; } };
const parts = tag => { try { const { language, script, region: land } = new Intl.Locale(tag).maximize(); return { language: { nb: 'no', nn: 'no' }[language] ?? language, script, land }; } catch { return {}; } };
/** Best language for the device's preferences, in order. */
export function deviceLang(wishes = globalThis.navigator?.languages ?? [], langs = LANGS) {
  for (const tag of wishes) {
    const a = parts(tag), same = langs.filter(l => parts(l.id).language === a.language);
    const hit = same.find(l => l.id === tag) ?? same.find(l => parts(l.id).script === a.script && parts(l.id).land === a.land) ?? same.find(l => parts(l.id).script === a.script) ?? same[0];
    if (hit) return hit.id;
  }
  return FALLBACK;
}
/** Remembers the choice (null = same as the device) and reloads the app if anything changes. */
export function setLang(id) {
  try { id ? localStorage.setItem(KEY, id) : localStorage.removeItem(KEY); } catch { /* private mode */ }
  if ((id ?? deviceLang()) !== now) location.reload();
}

/** Loads the dictionary of a language; if none is given, the chosen one or the device's. */
export async function loadLang(id = chosenLang() ?? deviceLang()) {
  dict = id === SOURCE ? {} : (await import(`../lang/${id}.js`)).default;
  now = id; rules = new Intl.PluralRules(id); cache = new Map();
  region = regional(id);
  patterns = Object.keys(dict).filter(k => k.includes('{1}')).sort((a, b) => b.length - a.length)
    .map(key => ({ key, re: new RegExp(`^${key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '(.+?)')}$`, 's') }));
  if (globalThis.document) Object.assign(document.documentElement, { lang: id, dir: RTL.test(id) ? 'rtl' : 'ltr' });
}
/** Many people in Europe have their computer in English. The browser then says “en-US” but does not tell how they set the clock: nobody there expects “10:48 PM” or the month before the day. */
const moved = tag => { try { return parts(tag).land === 'US' && Intl.DateTimeFormat().resolvedOptions().timeZone.startsWith('Europe/'); } catch { return false; } };
export function regional(id, tags = globalThis.navigator?.languages ?? []) {
  const same = tags.find(t => parts(t).language === parts(id).language && parts(t).script === parts(id).script);
  if (moved(same ?? tags[0] ?? '')) return id === SOURCE ? 'en-GB' : id;
  const land = tags[0] && parts(tags[0]).land;
  try { return same ?? (land && !/-[A-Z]{2}$/.test(id) ? new Intl.Locale(id, { region: land }).toString() : id); } catch { return id; }
}

/** Country of the device; '' if it only says that its language is American English although it is in Europe */
export const homeLand = ([tag = ''] = globalThis.navigator?.languages ?? []) => moved(tag) ? '' : parts(tag).land ?? '';

const regions = {};
/** Name of a country in this language, '' if unknown */
export const landName = id => { try { const name = (regions[now] ??= new Intl.DisplayNames([now], { type: 'region' })).of(id); return name === id ? '' : name; } catch { return ''; } };
/** “12 minutes ago” */
export const ago = (n, unit, how) => new Intl.RelativeTimeFormat(now, how).format(-n, unit);

// --- Texts ---
/** Records a phrase that is only translated later with t(…), e.g. in tables at the top of a module. */
export const tk = key => key;
const plain = key => key.replace(/\|\p{Lu}\p{Ll}+$/u, '');
/** Fills in {name}. Numbers are written as the language requires, nodes stay nodes. */
const fill = (text, vars) => text.split(/\{(\w+)\}/).map((part, i) => {
  if (i % 2 === 0) return part;
  const value = Object.hasOwn(vars, part) ? vars[part] : `{${part}}`;
  return typeof value === 'number' ? num(value) : value ?? '';
}).filter(part => part !== '');

/** Translates an English phrase. Also for error texts from core and platform: t(e.message). */
export const t = (key, vars = {}) => tx(key, vars).join('');
/** Like t, but returns parts for the DOM: tx('You and {name} …', { name: h('strong', {}, name) }) */
export function tx(key, vars = {}) {
  key = String(key ?? '');
  if (Object.hasOwn(dict, key)) return fill(dict[key], vars);
  for (const { key: known, re } of patterns) {
    const found = key.match(re);
    // Inserted values can themselves contain messages: “Upload failed (a.de: unreachable; …)”
    if (found) return fill(dict[known], Object.fromEntries(found.slice(1).map((s, i) => [i + 1, s.split(/(; |: )/).map(p => t(p)).join('')])));
  }
  return fill(plain(key), vars);
}
/** Plural: tn(3, 'one message', '{n} messages'). In the dictionary the second phrase has one entry per form: { one, few, many, other }. */
export const tn = (n, one, many, vars = {}) => tnx(n, one, many, vars).join('');
export function tnx(n, one, many, vars = {}) {
  const form = rules.select(n), known = Object.hasOwn(dict, many) && dict[many];
  return fill(known ? known[form] ?? known.other : plain(n === 1 ? one : many), { n, ...vars });
}

// --- Numbers, dates, lists ---
const intl = (kind, opts = {}) => { const key = kind + JSON.stringify(opts); if (!cache.has(key)) cache.set(key, new Intl[kind](region, opts)); return cache.get(key); };
export const num = (n, opts) => intl('NumberFormat', opts).format(n);
/** Timestamp in seconds → text; opts as for Intl.DateTimeFormat */
export const date = (ts, opts) => intl('DateTimeFormat', opts).format(ts * 1000);
/** Both days included; what they share appears only once: “21–27 Dec” */
export const dateRange = (from, to, opts) => intl('DateTimeFormat', opts).formatRange(from * 1000, to * 1000);
/** 1 Monday … 7 Sunday, as is usual on the device */
export const firstDay = () => { try { const own = globalThis.navigator?.language, l = new Intl.Locale(own && !moved(own) ? own : region); return (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1; } catch { return 1; } };
/** “a, b and c” */
export const list = items => intl('ListFormat').format(items);
export const compare = (a, b) => intl('Collator').compare(a, b);
export const capital = s => s && s[0].toLocaleUpperCase(region) + s.slice(1);
/** Name of a language in the user's own; undefined if the device does not know it */
export const displayLang = id => { try { return intl('DisplayNames', { type: 'language', fallback: 'none' }).of(id); } catch { return undefined; } };
