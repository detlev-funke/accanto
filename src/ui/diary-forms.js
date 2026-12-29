// Vorlagen fürs Tagebuch: ein paar Fragen statt einer leeren Seite. Gespeichert wird die Kennung und wie lang jede Antwort ist (core/jots.js).
// Kennungen und die Reihenfolge der Fragen bleiben, sonst stünden alte Antworten unter falschen Fragen.
import { tk } from './lang.js';

export const MOODS = [['😄', tk('Very good')], ['🙂', tk('Good')], ['😐', tk('So-so')], ['🙁', tk('Not good')], ['😢', tk('Bad')]];
export const FORMS = [
  { id: 'dank', name: tk('Three good things'), parts: [tk('This did me good'), tk('I managed this'), tk('I’m grateful for this')] },
  { id: 'rueck', name: tk('Looking back'), parts: [tk('What was nice?'), tk('What was hard?'), tk('What do I take from it?')] },
  { id: 'stimmung', name: tk('Mood'), mood: true, parts: [tk('How are you?'), tk('What contributed to it?'), tk('What would do you good?')] },
  { id: 'morgen', name: tk('Looking ahead'), parts: [tk('What are you looking forward to?'), tk('What matters to you?'), tk('What can wait?')] },
  { id: 'menschen', name: tk('Encounters'), parts: [tk('Who did you meet?'), tk('What touched you?'), tk('Who would you like to get in touch with?')] },
  { id: 'satz', name: tk('One sentence'), parts: [tk('The day in one sentence')] },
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
