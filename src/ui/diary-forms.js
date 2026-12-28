// Vorlagen fürs Tagebuch: ein paar Fragen statt einer leeren Seite. Gespeichert wird die Kennung und wie lang jede Antwort ist (core/jots.js).
// Kennungen und die Reihenfolge der Fragen bleiben, sonst stünden alte Antworten unter falschen Fragen.
import { tk } from './lang.js';

export const MOODS = [['😄', tk('Sehr gut')], ['🙂', tk('Gut')], ['😐', tk('Mittel')], ['🙁', tk('Nicht gut')], ['😢', tk('Schlecht')]];
export const FORMS = [
  { id: 'dank', name: tk('Drei gute Dinge'), parts: [tk('Das hat gutgetan'), tk('Das ist mir gelungen'), tk('Dafür bin ich dankbar')] },
  { id: 'rueck', name: tk('Rückblick'), parts: [tk('Was war schön?'), tk('Was war schwer?'), tk('Was nehme ich mit?')] },
  { id: 'stimmung', name: tk('Stimmung'), mood: true, parts: [tk('Wie geht es dir?'), tk('Was hat dazu beigetragen?'), tk('Was würde dir guttun?')] },
  { id: 'morgen', name: tk('Blick nach vorn'), parts: [tk('Worauf freust du dich?'), tk('Was ist dir wichtig?'), tk('Was darf liegen bleiben?')] },
  { id: 'menschen', name: tk('Begegnungen'), parts: [tk('Wem bist du begegnet?'), tk('Was hat dich berührt?'), tk('Bei wem möchtest du dich melden?')] },
  { id: 'satz', name: tk('Ein Satz'), parts: [tk('Der Tag in einem Satz')] },
];
export const formOf = id => FORMS.find(f => f.id === id) ?? null;
const isMood = x => MOODS.some(([sign]) => sign === x);

/** Beim Wechsel der Vorlage geht nichts verloren: Antworten wandern der Reihe nach, was übrig ist, in das letzte Feld. form null: freier Eintrag */
export function reshape(parts, form) {
  const full = parts.filter(Boolean);
  if (!form) return [full.join('\n\n')];
  const mood = form.mood ? full.find(isMood) ?? '' : null, rest = mood ? full.filter(x => x !== mood) : full, n = form.parts.length - (form.mood ? 1 : 0);
  const out = Array.from({ length: n }, (_, i) => i < n - 1 ? rest[i] ?? '' : rest.slice(n - 1).join('\n\n'));
  return form.mood ? [mood, ...out] : out;
}
