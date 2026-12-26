// Nachrichtenstile: Jede Nachricht kann Schrift, Größe, Tinte und Papier tragen. Das Aussehen selbst steht in css/styles.css.
// Alle Werte können von fremden Absendern kommen, deshalb gilt nur, was in diesen Listen steht.

/** Schriftstile; ink und paper sind die Vorgaben des Stils. */
export const STYLES = [
  { id: 'klar', label: 'Klar', ink: 'normal', paper: 'blase' },
  { id: 'mittelerde', label: 'Mittelerde', ink: 'sepia', paper: 'pergament' },
  { id: 'ring', label: 'Ringschrift', ink: 'glut', paper: 'ring' },
  { id: 'ringlesbar', label: 'Ring lesbar', ink: 'glut', paper: 'ring' },
  { id: 'schwung', label: 'Schwung', ink: 'blau', paper: 'blase' },
  { id: 'suetterlin', label: 'Sütterlin', ink: 'blau', paper: 'schulheft' },
  { id: 'technik', label: 'Technik', ink: 'gruen', paper: 'terminal' },
  { id: 'herzlich', label: 'Herzlich', ink: 'beere', paper: 'rose' },
];
export const INKS = [
  { id: 'normal', label: 'Normal' }, { id: 'sepia', label: 'Sepia' }, { id: 'blau', label: 'Blau' }, { id: 'gruen', label: 'Grün' },
  { id: 'rot', label: 'Rot' }, { id: 'beere', label: 'Beere' }, { id: 'violett', label: 'Violett' }, { id: 'gold', label: 'Gold' },
  { id: 'glut', label: 'Glut' },
];
export const PAPERS = [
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

/** Prüft beliebige Eingaben. Liefert {id, size, ink, paper} oder null (= normale Nachricht). */
export function cleanStyle(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const base = byId(STYLES, raw.id);
  if (!base) return null;
  const size = Number.isFinite(raw.size) ? Math.min(SIZE.max, Math.max(SIZE.min, Math.round(raw.size))) : SIZE.standard;
  const ink = byId(INKS, raw.ink)?.id ?? base.ink, paper = byId(PAPERS, raw.paper)?.id ?? base.paper;
  if (base.id === 'klar' && size === SIZE.standard && ink === base.ink && paper === base.paper) return null;
  return { id: base.id, size, ink, paper };
}

/** ["style", id, "size=120", "ink=rot", "paper=pergament"] – nur Abweichungen vom Stil; null ohne Stil. */
export function styleToTag(style) {
  const s = cleanStyle(style);
  if (!s) return null;
  const base = byId(STYLES, s.id);
  return ['style', s.id, ...(s.size !== SIZE.standard ? [`size=${s.size}`] : []),
    ...(s.ink !== base.ink ? [`ink=${s.ink}`] : []), ...(s.paper !== base.paper ? [`paper=${s.paper}`] : [])];
}

export function styleFromTag(tag) {
  if (!Array.isArray(tag) || tag[0] !== 'style') return null;
  const raw = { id: tag[1] };
  for (const part of tag.slice(2, 8)) {
    const m = typeof part === 'string' && /^(size|ink|paper)=([a-z0-9]{1,20})$/.exec(part);
    if (m) raw[m[1]] = m[1] === 'size' ? (/^\d+$/.test(m[2]) ? Number(m[2]) : undefined) : m[2];
  }
  return cleanStyle(raw);
}
