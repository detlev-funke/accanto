// Namen, die nicht aus der Oberfläche kommen, in der eigenen Sprache: Ersatznamen, Interessen, Gesprächssprachen.
// Gespeichert und verglichen wird immer die id bzw. der deutsche Katalogtext, übersetzt wird erst beim Anzeigen.
import { CATALOG, LANGUAGES } from '../core/interests.js';
import { Messenger } from '../core/messenger.js';
import { capital, displayLang, lang, t } from './lang.js';

/** Messenger mit übersetzten Ersatznamen für alles, was selbst keinen Namen hat. */
export class NamedMessenger extends Messenger {
  displayName(pubkey) {
    const mine = pubkey === this.me?.pubkey;
    return (mine ? this.me.name : this.contact(pubkey)?.name || this.theirName(pubkey)) || (mine ? t('Ich') : t('Ohne Namen'));
  }
  conversation(id) {
    const conv = super.conversation(id);
    if (conv && id === this.me.pubkey) conv.name = t('Notizen an mich');
    else if (conv?.group && !this.rows.groups.get(id)?.name) conv.name = t('Gruppe');
    return conv;
  }
}

const topics = new Map(CATALOG.map(c => [c.id, c.text])), topicTexts = new Set(topics.values()), spoken = new Map(LANGUAGES.map(l => [l.id, l.text]));
/** Der ganze Katalog in der eigenen Sprache, zum Stöbern und Vorschlagen */
export const catalog = () => CATALOG.map(c => ({ id: c.id, text: t(c.text), group: t(c.group) }));
/** Eintrag { id, text } oder nur sein gespeicherter Text (nach dem Funken) */
export const interestName = x => typeof x === 'string' ? topicTexts.has(x) ? t(x) : x : topics.has(x.id) ? t(topics.get(x.id)) : x.text;
/** So wird ein Eintrag gespeichert: Katalogeinträge immer mit ihrem deutschen Text */
export const storedInterest = x => ({ id: x.id, text: topics.get(x.id) ?? x.text });
/** Name einer Sprache mitten im Satz; undefined, wenn wir sie nicht kennen. Das Wörterbuch geht vor, sonst weiß es das Gerät. */
export function languageName(id) {
  const text = spoken.get(id), own = text && t(text);
  return !text || lang() === 'de' || own !== text ? own : displayLang(id) ?? own;
}
export const languages = () => LANGUAGES.map(({ id }) => ({ id, text: capital(languageName(id)) }));
