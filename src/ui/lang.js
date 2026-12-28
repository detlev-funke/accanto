// Sprache der Oberfläche. Quelle ist Deutsch: Der deutsche Satz steht im Code und ist zugleich der Schlüssel in src/lang/<id>.js.
// Neue Sprache: Datei in src/lang (Kopf von en.js lesen), Zeile in LANGS, Eintrag in sw.js. `node dev/lang.mjs` zeigt, was noch fehlt.
// Gleicher Text, andere Bedeutung: Zusatz hinter einem Strich, etwa t('Dame|Figur'). Er wird nie angezeigt.
// t() gilt erst nach loadLang(), also nicht beim Laden eines Moduls aufrufen; dort hält tk() den Satz nur fest.

/** Sprachen mit ihrem eigenen Namen, in dieser Reihenfolge zur Auswahl. */
export const LANGS = [
  { id: 'de', name: 'Deutsch' },
  { id: 'en', name: 'English' },
  { id: 'es', name: 'Español' },
  { id: 'fr', name: 'Français' },
  { id: 'it', name: 'Italiano' },
  { id: 'nl', name: 'Nederlands' },
  { id: 'pl', name: 'Polski' },
  { id: 'pt', name: 'Português' },
  { id: 'tr', name: 'Türkçe' },
  { id: 'uk', name: 'Українська' },
];
const SOURCE = 'de', FALLBACK = 'en', KEY = 'accanto-sprache';
const RTL = /^(ar|fa|he|ur)\b/;

let now = SOURCE, region = SOURCE, dict = {}, patterns = [], rules = new Intl.PluralRules(SOURCE), cache = new Map();
export const lang = () => now;
/** Kennung für Intl, mit der Region des Geräts: Datum und Uhrzeit sollen aussehen wie gewohnt. */
export const locale = () => region;

// --- Welche Sprache? Die Wahl gilt nur auf diesem Gerät. ---
const nameOf = id => LANGS.find(l => l.id === id)?.name;
/** Selbst gewählte Sprache oder null (wie das Gerät) */
export const chosenLang = () => { try { const id = localStorage.getItem(KEY); return nameOf(id) ? id : null; } catch { return null; } };
const parts = tag => { try { const { language, script, region: land } = new Intl.Locale(tag).maximize(); return { language: { nb: 'no', nn: 'no' }[language] ?? language, script, land }; } catch { return {}; } };
/** Beste Sprache für die Wünsche des Geräts, der Reihe nach. */
export function deviceLang(wishes = globalThis.navigator?.languages ?? [], langs = LANGS) {
  for (const tag of wishes) {
    const a = parts(tag), same = langs.filter(l => parts(l.id).language === a.language);
    const hit = same.find(l => l.id === tag) ?? same.find(l => parts(l.id).script === a.script && parts(l.id).land === a.land) ?? same.find(l => parts(l.id).script === a.script) ?? same[0];
    if (hit) return hit.id;
  }
  return FALLBACK;
}
/** Merkt sich die Wahl (null = wie das Gerät) und lädt die App neu, falls sich etwas ändert. */
export function setLang(id) {
  try { id ? localStorage.setItem(KEY, id) : localStorage.removeItem(KEY); } catch { /* privater Modus */ }
  if ((id ?? deviceLang()) !== now) location.reload();
}

/** Lädt das Wörterbuch einer Sprache; ohne Angabe die gewählte oder die des Geräts. */
export async function loadLang(id = chosenLang() ?? deviceLang()) {
  dict = id === SOURCE ? {} : (await import(`../lang/${id}.js`)).default;
  now = id; rules = new Intl.PluralRules(id); cache = new Map();
  region = id === SOURCE ? id : regional(id);
  patterns = Object.keys(dict).filter(k => k.includes('{1}')).sort((a, b) => b.length - a.length)
    .map(key => ({ key, re: new RegExp(`^${key.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '(.+?)')}$`, 's') }));
  if (globalThis.document) Object.assign(document.documentElement, { lang: id, dir: RTL.test(id) ? 'rtl' : 'ltr' });
}
function regional(id) {
  const tags = globalThis.navigator?.languages ?? [], same = tags.find(t => parts(t).language === parts(id).language && parts(t).script === parts(id).script);
  const land = tags[0] && parts(tags[0]).land;
  try { return same ?? (land && !/-[A-Z]{2}$/.test(id) ? new Intl.Locale(id, { region: land }).toString() : id); } catch { return id; }
}

// --- Texte ---
/** Hält einen Satz fest, der erst später mit t(…) übersetzt wird, z. B. in Tabellen am Anfang eines Moduls. */
export const tk = key => key;
const plain = key => key.replace(/\|\p{Lu}\p{Ll}+$/u, '');
/** Setzt {name} ein. Zahlen werden sprachgerecht geschrieben, Knoten bleiben Knoten. */
const fill = (text, vars) => text.split(/\{(\w+)\}/).map((part, i) => {
  if (i % 2 === 0) return part;
  const value = Object.hasOwn(vars, part) ? vars[part] : `{${part}}`;
  return typeof value === 'number' ? num(value) : value ?? '';
}).filter(part => part !== '');

/** Übersetzt einen deutschen Satz. Auch für Fehlertexte aus core und platform: t(e.message). */
export const t = (key, vars = {}) => tx(key, vars).join('');
/** Wie t, liefert aber Teile fürs DOM: tx('Du und {name} habt …', { name: h('strong', {}, name) }) */
export function tx(key, vars = {}) {
  key = String(key ?? '');
  if (Object.hasOwn(dict, key)) return fill(dict[key], vars);
  for (const { key: known, re } of patterns) {
    const found = key.match(re);
    // Eingesetztes kann selbst wieder Meldungen enthalten: „Hochladen fehlgeschlagen (a.de: nicht erreichbar; …)“
    if (found) return fill(dict[known], Object.fromEntries(found.slice(1).map((s, i) => [i + 1, s.split(/(; |: )/).map(p => t(p)).join('')])));
  }
  return fill(plain(key), vars);
}
/** Mehrzahl: tn(3, 'eine Nachricht', '{n} Nachrichten'). Im Wörterbuch steht unter dem zweiten Satz je Form einer: { one, few, many, other }. */
export const tn = (n, one, many, vars = {}) => tnx(n, one, many, vars).join('');
export function tnx(n, one, many, vars = {}) {
  const form = rules.select(n), known = Object.hasOwn(dict, many) && dict[many];
  return fill(known ? known[form] ?? known.other : plain(n === 1 ? one : many), { n, ...vars });
}

// --- Zahlen, Daten, Listen ---
const intl = (kind, opts = {}) => { const key = kind + JSON.stringify(opts); if (!cache.has(key)) cache.set(key, new Intl[kind](region, opts)); return cache.get(key); };
export const num = (n, opts) => intl('NumberFormat', opts).format(n);
/** Zeitstempel in Sekunden → Text; opts wie bei Intl.DateTimeFormat */
export const date = (ts, opts) => intl('DateTimeFormat', opts).format(ts * 1000);
/** Beide Tage eingeschlossen; Gemeinsames steht nur einmal da: „21.–27. Dez.“ */
export const dateRange = (from, to, opts) => intl('DateTimeFormat', opts).formatRange(from * 1000, to * 1000);
/** 1 Montag … 7 Sonntag, wie es am Gerät üblich ist */
export const firstDay = () => { try { const l = new Intl.Locale(globalThis.navigator?.language ?? region); return (l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1; } catch { return 1; } };
/** „a, b und c“ */
export const list = items => intl('ListFormat').format(items);
export const compare = (a, b) => intl('Collator').compare(a, b);
export const capital = s => s && s[0].toLocaleUpperCase(region) + s.slice(1);
/** Name einer Sprache in der eigenen; undefined, wenn das Gerät ihn nicht kennt */
export const displayLang = id => { try { return intl('DisplayNames', { type: 'language', fallback: 'none' }).of(id); } catch { return undefined; } };
