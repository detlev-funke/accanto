// Names that do not come from the UI, in the user's own language: fallback names, interests, conversation languages.
// What is stored and compared is always the id or the English catalogue text, translation only happens on display.
import { CATALOG, LANGUAGES } from '../core/interests.js';
import { Messenger } from '../core/messenger.js';
import { capital, date, displayLang, lang, t } from './lang.js';
import { placeName } from './lines.js';

/** Messenger with translated fallback names for everything that has no name of its own. */
export class NamedMessenger extends Messenger {
  /** “@everyone” in the language of the app */
  get everyone() { return t('everyone'); }
  /** “Cinema · Sat, 3 Jan, 18:00 · Odeon”: no “today”, it may be read another day */
  meetupLine({ title, when: [{ at }], place }) { return [title, date(at, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), placeName(place)].filter(Boolean).join(' · '); }
  displayName(pubkey) {
    const mine = pubkey === this.me?.pubkey;
    return (mine ? this.me.name : this.contact(pubkey)?.name || this.theirName(pubkey)) || (mine ? t('Me') : t('Unnamed'));
  }
  conversation(id) {
    const conv = super.conversation(id);
    if (conv && id === this.me.pubkey) conv.name = t('Notes to self');
    else if (conv?.group && !this.rows.groups.get(id)?.name) conv.name = t('Group');
    return conv;
  }
}

const topics = new Map(CATALOG.map(c => [c.id, c.text])), topicTexts = new Set(topics.values()), spoken = new Map(LANGUAGES.map(l => [l.id, l.text]));
/** The whole catalogue in the user's own language, for browsing and suggesting */
export const catalog = () => CATALOG.map(c => ({ id: c.id, text: t(c.text), group: t(c.group) }));
/** Entry { id, text } or just its stored text (after the spark) */
export const interestName = x => typeof x === 'string' ? topicTexts.has(x) ? t(x) : x : topics.has(x.id) ? t(topics.get(x.id)) : x.text;
/** How an entry is stored: catalogue entries always with their English text */
export const storedInterest = x => ({ id: x.id, text: topics.get(x.id) ?? x.text });
/** Name of a language in mid-sentence; undefined if we do not know it. The dictionary takes precedence, otherwise the device knows. */
export function languageName(id) {
  const text = spoken.get(id), own = text && t(text);
  return !text || lang() === 'en' || own !== text ? own : displayLang(id) ?? own;
}
export const languages = () => LANGUAGES.map(({ id }) => ({ id, text: capital(languageName(id)) }));
