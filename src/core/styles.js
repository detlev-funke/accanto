// Nachrichtenstile: Jede Nachricht kann Schrift, Größe, Tinte, Papier und Dekorationen tragen. Das Aussehen steht in css/styles.css, css/moods.css und css/decos.css.
// Alle Werte können von fremden Absendern kommen, deshalb gilt nur, was in diesen Listen steht.

const CLASSICS = [
  { id: 'klar', label: 'Klar', ink: 'normal', paper: 'blase' },
  { id: 'mittelerde', label: 'Mittelerde', ink: 'sepia', paper: 'pergament' },
  { id: 'ring', label: 'Ringschrift', ink: 'glut', paper: 'ring' },
  { id: 'ringlesbar', label: 'Ring lesbar', ink: 'glut', paper: 'ring' },
  { id: 'schwung', label: 'Schwung', ink: 'blau', paper: 'blase' },
  { id: 'suetterlin', label: 'Sütterlin', ink: 'blau', paper: 'schulheft' },
  { id: 'technik', label: 'Technik', ink: 'gruen', paper: 'terminal' },
  { id: 'herzlich', label: 'Herzlich', ink: 'beere', paper: 'rose' },
];
/** Gefühle mit ihren Schriften, die hellen zuerst; die erste Schrift ist der Vorschlag. Kürzel → [Name der Schrift, was mit den Buchstaben geschieht (letters.js)]. Kürzel stehen in Nachrichten und bleiben. */
const FEELINGS = [
  { id: 'froh', label: 'Fröhlich', fonts: { froh1: ['Pacifico'], froh2: ['Gochi Hand', 'huepfen'], froh3: ['Luckiest Guy', 'welle'] } },
  { id: 'jube', label: 'Jubelnd', fonts: { jube4: ['Knewave', 'laut'], jube2: ['Shrikhand'], jube3: ['Monoton'] } },
  { id: 'albe', label: 'Albern', fonts: { albe1: ['Cherry Bomb One', 'welle'], albe3: ['DynaPuff', 'welle'], albe4: ['Chewy', 'zittern'] } },
  { id: 'zart', label: 'Zärtlich', fonts: { zart1: ['Parisienne'], zart4: ['Sacramento'] } },
  { id: 'traeum', label: 'Verträumt', fonts: { traeum1: ['Macondo Swash Caps'], traeum2: ['Delius Swash Caps', 'welle'], traeum3: ['Life Savers'] } },
  { id: 'blum', label: 'Blumig', fonts: { blum1: ['Fleur De Leah'], blum2: ['Emilys Candy'], blum3: ['Princess Sofia'] } },
  { id: 'fest', label: 'Feierlich', fonts: { fest2: ['Limelight'], fest1: ['Mountains of Christmas'], fest3: ['Berkshire Swash'], fest4: ['Cinzel Decorative'] } },
  { id: 'iron', label: 'Ironisch', fonts: { iron1: ['DM Serif Display', 'kippen'], iron3: ['Special Elite'], iron5: ['Abril Fatface', 'schnipsel'] } },
  { id: 'nerv', label: 'Genervt', fonts: { nerv4: ['Caveat Brush', 'zittern'], nerv3: ['Londrina Sketch'] } },
  { id: 'trau', label: 'Traurig', fonts: { trau2: ['Waiting for the Sunrise', 'sinken'], trau3: ['La Belle Aurore'], trau4: ['Rubik Wet Paint'] } },
  { id: 'wut', label: 'Wütend', fonts: { wut4: ['Bungee', 'laut'], wut1: ['Protest Revolution'], wut3: ['Permanent Marker', 'zittern'] } },
  { id: 'grus', label: 'Gruselig', fonts: { grus1: ['Creepster'], grus2: ['Eater'], grus4: ['Nosifer'] } },
];
/** Schriftstile; ink und paper sind die Vorgaben des Stils. name statt label: Eigennamen werden nicht übersetzt. */
export const STYLES = [...CLASSICS.map(s => ({ ...s, mood: 'klassik' })),
  ...FEELINGS.flatMap(({ id: mood, fonts }) => Object.entries(fonts).map(([id, [name, fx]]) => ({ id, name, mood, ink: 'stil', paper: 'stil', ...(fx && { fx }) })))];
export const MOODS = [{ id: 'klassik', label: 'Klassiker' }, ...FEELINGS.map(({ id, label }) => ({ id, label }))];
export const styleOf = id => STYLES.find(s => s.id === id) ?? STYLES[0];
export const stylesOf = mood => STYLES.filter(s => s.mood === mood);
/** Ränder und Muster der Nachrichtenbox, frei kombinierbar */
export const DECOS = [
  { id: 'doppelt', label: 'Doppellinie', edge: true }, { id: 'naht', label: 'Genäht', edge: true }, { id: 'zacken', label: 'Gezackt', edge: true }, { id: 'wellen', label: 'Gewellt', edge: true },
  { id: 'leuchten', label: 'Leuchtend', edge: true }, { id: 'schnoerkel', label: 'Schnörkel', edge: true }, { id: 'ranken', label: 'Blütenranken', edge: true }, { id: 'tropfen', label: 'Tropfend', edge: true },
  { id: 'punkte', label: 'Punkte' }, { id: 'streifen', label: 'Streifen' }, { id: 'karo', label: 'Karo' }, { id: 'herzen', label: 'Herzen' }, { id: 'blumen', label: 'Blumen' }, { id: 'sterne', label: 'Sterne' },
  { id: 'konfetti', label: 'Konfetti' }, { id: 'flammen', label: 'Flammen' }, { id: 'blitze', label: 'Blitze' }, { id: 'regen', label: 'Regen' }, { id: 'wolken', label: 'Wolken' }, { id: 'netz', label: 'Spinnennetz' },
];
export const MAX_DECOS = 5;
/** „stil“ sind die Farben, die zur Schrift eines Gefühls gehören. */
export const INKS = [
  { id: 'stil', label: 'Passend zur Schrift' },
  { id: 'normal', label: 'Normal' }, { id: 'sepia', label: 'Sepia' }, { id: 'blau', label: 'Blau' }, { id: 'gruen', label: 'Grün' },
  { id: 'rot', label: 'Rot' }, { id: 'beere', label: 'Beere' }, { id: 'violett', label: 'Violett' }, { id: 'gold', label: 'Gold' },
  { id: 'glut', label: 'Glut' },
];
export const PAPERS = [
  { id: 'stil', label: 'Passend zur Schrift' },
  { id: 'blase', label: 'Blase' }, { id: 'pergament', label: 'Pergament' }, { id: 'schulheft', label: 'Schulheft' },
  { id: 'terminal', label: 'Terminal' }, { id: 'rose', label: 'Rosé' }, { id: 'nacht', label: 'Nacht' },
  { id: 'ring', label: 'Ring' },
];
/** Chatfarben: hue ist der Farbton für Blasen und Kürzel */
export const COLORS = [
  { id: 'rot', label: 'Rot', hue: 4 }, { id: 'orange', label: 'Orange', hue: 26 }, { id: 'gold', label: 'Gold', hue: 44 }, { id: 'gruen', label: 'Grün', hue: 130 },
  { id: 'petrol', label: 'Petrol', hue: 182 }, { id: 'blau', label: 'Blau', hue: 214 }, { id: 'violett', label: 'Violett', hue: 264 }, { id: 'beere', label: 'Beere', hue: 318 },
];
export const isColor = id => COLORS.some(c => c.id === id);
/** Schriftgröße in Prozent */
export const SIZE = { min: 80, max: 160, step: 10, standard: 100 };

const byId = (list, id) => typeof id === 'string' ? list.find(x => x.id === id) : undefined;

/** Prüft beliebige Eingaben. Liefert {id, size, ink, paper, deco?} oder null (= normale Nachricht). */
export function cleanStyle(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const base = byId(STYLES, raw.id);
  if (!base) return null;
  const size = Number.isFinite(raw.size) ? Math.min(SIZE.max, Math.max(SIZE.min, Math.round(raw.size))) : SIZE.standard, own = base.paper === 'stil';
  const pick = (list, id, fallback) => { const x = byId(list, id)?.id; return !x || x === 'stil' && !own ? fallback : x; };
  const paper = pick(PAPERS, raw.paper, base.paper), wish = pick(INKS, raw.ink, base.ink), ink = wish === 'stil' && paper !== 'stil' ? 'normal' : wish; // die eigene Tinte ist nur auf dem eigenen Papier sicher lesbar
  const deco = Array.isArray(raw.deco) ? DECOS.filter(d => raw.deco.includes(d.id)).slice(0, MAX_DECOS).map(d => d.id) : [];
  if (base.id === 'klar' && size === SIZE.standard && ink === base.ink && paper === base.paper && !deco.length) return null;
  return { id: base.id, size, ink, paper, ...(deco.length && { deco }) };
}

/** ["style", id, "size=120", "ink=rot", "paper=pergament", "deco=naht.blumen"] – nur Abweichungen vom Stil; null ohne Stil. */
export function styleToTag(style) {
  const s = cleanStyle(style);
  if (!s) return null;
  const base = byId(STYLES, s.id);
  return ['style', s.id, ...(s.size !== SIZE.standard ? [`size=${s.size}`] : []),
    ...(s.ink !== base.ink ? [`ink=${s.ink}`] : []), ...(s.paper !== base.paper ? [`paper=${s.paper}`] : []), ...(s.deco ? [`deco=${s.deco.join('.')}`] : [])];
}

export function styleFromTag(tag) {
  if (!Array.isArray(tag) || tag[0] !== 'style') return null;
  const raw = { id: tag[1] };
  for (const part of tag.slice(2, 8)) {
    const m = typeof part === 'string' && /^(size|ink|paper|deco)=([a-z0-9.]{1,100})$/.exec(part);
    if (m) raw[m[1]] = m[1] === 'size' ? (/^\d+$/.test(m[2]) ? Number(m[2]) : undefined) : m[1] === 'deco' ? m[2].split('.') : m[2];
  }
  return cleanStyle(raw);
}
