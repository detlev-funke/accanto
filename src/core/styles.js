// Nachrichtenstile: Jede Nachricht kann Schrift, Größe, Tinte, Papier und Dekorationen tragen. Das Aussehen steht in css/styles.css, css/moods.css und css/decos.css.
// Alle Werte können von fremden Absendern kommen, deshalb gilt nur, was in diesen Listen steht.

const CLASSICS = [
  { id: 'klar', label: 'Plain', ink: 'normal', paper: 'blase' },
  { id: 'mittelerde', label: 'Middle-earth', ink: 'sepia', paper: 'pergament' },
  { id: 'ring', label: 'Ring script', ink: 'glut', paper: 'ring' },
  { id: 'ringlesbar', label: 'Ring, legible', ink: 'glut', paper: 'ring' },
  { id: 'schwung', label: 'Flourish', ink: 'blau', paper: 'blase' },
  { id: 'suetterlin', label: 'Sütterlin', ink: 'blau', paper: 'schulheft' },
  { id: 'technik', label: 'Tech', ink: 'gruen', paper: 'terminal' },
  { id: 'herzlich', label: 'Heartfelt', ink: 'beere', paper: 'rose' },
];
/** Gefühle mit ihren Schriften, die hellen zuerst; die erste Schrift ist der Vorschlag. Kürzel → [Name der Schrift, was mit den Buchstaben geschieht (letters.js)]. Kürzel stehen in Nachrichten und bleiben. */
const FEELINGS = [
  { id: 'froh', label: 'Cheerful', fonts: { froh1: ['Pacifico'], froh2: ['Gochi Hand', 'huepfen'], froh3: ['Luckiest Guy', 'welle'] } },
  { id: 'jube', label: 'Overjoyed', fonts: { jube4: ['Knewave', 'laut'], jube2: ['Shrikhand'], jube3: ['Monoton'] } },
  { id: 'albe', label: 'Silly', fonts: { albe1: ['Cherry Bomb One', 'welle'], albe3: ['DynaPuff', 'welle'], albe4: ['Chewy', 'zittern'] } },
  { id: 'zart', label: 'Tender', fonts: { zart1: ['Parisienne'], zart4: ['Sacramento'] } },
  { id: 'traeum', label: 'Dreamy', fonts: { traeum1: ['Macondo Swash Caps'], traeum2: ['Delius Swash Caps', 'welle'], traeum3: ['Life Savers'] } },
  { id: 'blum', label: 'Flowery', fonts: { blum1: ['Fleur De Leah'], blum2: ['Emilys Candy'], blum3: ['Princess Sofia'] } },
  { id: 'fest', label: 'Festive', fonts: { fest2: ['Limelight'], fest1: ['Mountains of Christmas'], fest3: ['Berkshire Swash'], fest4: ['Cinzel Decorative'] } },
  { id: 'iron', label: 'Ironic', fonts: { iron1: ['DM Serif Display', 'kippen'], iron3: ['Special Elite'], iron5: ['Abril Fatface', 'schnipsel'] } },
  { id: 'nerv', label: 'Annoyed', fonts: { nerv4: ['Caveat Brush', 'zittern'], nerv3: ['Londrina Sketch'] } },
  { id: 'trau', label: 'Sad', fonts: { trau2: ['Waiting for the Sunrise', 'sinken'], trau3: ['La Belle Aurore'], trau4: ['Rubik Wet Paint'] } },
  { id: 'wut', label: 'Angry', fonts: { wut4: ['Bungee', 'laut'], wut1: ['Protest Revolution'], wut3: ['Permanent Marker', 'zittern'] } },
  { id: 'grus', label: 'Creepy', fonts: { grus1: ['Creepster'], grus2: ['Eater'], grus4: ['Nosifer'] } },
];
/** Schriftstile; ink und paper sind die Vorgaben des Stils. name statt label: Eigennamen werden nicht übersetzt. */
export const STYLES = [...CLASSICS.map(s => ({ ...s, mood: 'klassik' })),
  ...FEELINGS.flatMap(({ id: mood, fonts }) => Object.entries(fonts).map(([id, [name, fx]]) => ({ id, name, mood, ink: 'stil', paper: 'stil', ...(fx && { fx }) })))];
export const MOODS = [{ id: 'klassik', label: 'Classics' }, ...FEELINGS.map(({ id, label }) => ({ id, label }))];
export const styleOf = id => STYLES.find(s => s.id === id) ?? STYLES[0];
export const stylesOf = mood => STYLES.filter(s => s.mood === mood);
/** Ränder und Muster der Nachrichtenbox, frei kombinierbar */
export const DECOS = [
  { id: 'doppelt', label: 'Double line', edge: true }, { id: 'naht', label: 'Stitched', edge: true }, { id: 'zacken', label: 'Jagged', edge: true }, { id: 'wellen', label: 'Scalloped', edge: true },
  { id: 'leuchten', label: 'Glowing', edge: true }, { id: 'schnoerkel', label: 'Flourishes', edge: true }, { id: 'ranken', label: 'Flower vines', edge: true }, { id: 'tropfen', label: 'Dripping', edge: true },
  { id: 'punkte', label: 'Dots' }, { id: 'streifen', label: 'Stripes' }, { id: 'karo', label: 'Checks' }, { id: 'herzen', label: 'Hearts' }, { id: 'blumen', label: 'Flowers' }, { id: 'sterne', label: 'Stars' },
  { id: 'konfetti', label: 'Confetti' }, { id: 'flammen', label: 'Flames' }, { id: 'blitze', label: 'Lightning' }, { id: 'regen', label: 'Rain' }, { id: 'wolken', label: 'Clouds' }, { id: 'netz', label: 'Cobweb' },
];
export const MAX_DECOS = 5;
/** „stil“ sind die Farben, die zur Schrift eines Gefühls gehören. */
export const INKS = [
  { id: 'stil', label: 'Matches the font' },
  { id: 'normal', label: 'Normal' }, { id: 'sepia', label: 'Sepia' }, { id: 'blau', label: 'Blue' }, { id: 'gruen', label: 'Green' },
  { id: 'rot', label: 'Red' }, { id: 'beere', label: 'Berry' }, { id: 'violett', label: 'Violet' }, { id: 'gold', label: 'Gold' },
  { id: 'glut', label: 'Ember' },
];
export const PAPERS = [
  { id: 'stil', label: 'Matches the font' },
  { id: 'blase', label: 'Bubble' }, { id: 'pergament', label: 'Parchment' }, { id: 'schulheft', label: 'Notebook' },
  { id: 'terminal', label: 'Terminal' }, { id: 'rose', label: 'Rosé' }, { id: 'nacht', label: 'Night' },
  { id: 'ring', label: 'Ring' },
];
/** Chatfarben: hue ist der Farbton für Blasen und Kürzel */
export const COLORS = [
  { id: 'rot', label: 'Red', hue: 4 }, { id: 'orange', label: 'Orange', hue: 26 }, { id: 'gold', label: 'Gold', hue: 44 }, { id: 'gruen', label: 'Green', hue: 130 },
  { id: 'petrol', label: 'Teal', hue: 182 }, { id: 'blau', label: 'Blue', hue: 214 }, { id: 'violett', label: 'Violet', hue: 264 }, { id: 'beere', label: 'Berry', hue: 318 },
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
