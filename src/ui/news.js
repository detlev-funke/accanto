// Neuigkeiten: was in den letzten Fassungen dazukam, neueste oben. Nur was man selbst bemerkt, der Rest steht im Release und in Git.
import { version } from './about.js';
import { h, icon, iconBtn } from './dom.js';
import { t, tk } from './lang.js';
import { page, section, topBar } from './parts.js';

// Vor einem Release hier oben ergänzen; id zählt hoch. Punkt: [Symbol, Titel, Text, Adresse?, nur in der App?]
const NEWS = [
  { id: 5, title: tk('Schreib mit Gefühl'), items: [
    ['style', tk('Neue Schriften nach Gefühl'), tk('Such im Stil-Bereich einer Nachricht erst ein Gefühl aus, dann die Schrift dazu. Zur Wahl stehen 35 neue, von fröhlich bis gruselig.')],
    ['star', tk('Ränder und Muster'), tk('Schmück deine Nachricht mit Blütenranken, Konfetti, Flammen und mehr. Bis zu fünf Dekorationen lassen sich kombinieren.')],
    ['info', tk('Gefühle in Worten'), tk('Ein Tipp auf die Nachricht zeigt, welches Gefühl gemeint ist. Liest du alles in klarer Schrift, steht es kursiv davor.'), 'settings/look'],
    ['settings', tk('Aufgeräumte Einstellungen'), tk('Sie sind jetzt in kleine Seiten geteilt. Dein Profil und „Über Accanto“ haben oben auf dem Startbildschirm eigene Knöpfe.'), 'settings'],
  ] },
  { id: 4, title: tk('Später senden und Tagebuch'), items: [
    ['pulse', tk('Gesundheitstagebuch'), tk('Halte Migräne und anderes mit einem Tippen fest, dazu, was du genommen hast und ob es half. Die Auswertung kannst du zum Arzttermin mitnehmen.'), 'health'],
    ['clock', tk('Nachrichten planen'), tk('Halte den Senden-Knopf gedrückt und such eine Zeit aus. In deinen Notizen wird daraus eine Erinnerung.')],
    ['mute', tk('Lautlos senden'), tk('Auch das steckt hinter dem gedrückten Senden-Knopf: Die Nachricht kommt ohne Ton an, auch Bilder und Aufnahmen.')],
    ['diary', tk('Fragen fürs Tagebuch'), tk('Statt frei zu schreiben, kannst du ein paar Fragen beantworten, etwa nach drei guten Dingen. Auf Wunsch erinnert dich Accanto jeden Tag daran.'), 'diary'],
    ['live', tk('Live mittippen'), tk('Der Schalter dafür steht jetzt direkt unter dem Eingabefeld. Dein Kontakt sieht dann schon beim Schreiben, was du tippst.')],
    ['download', tk('Neue Versionen ohne Umweg'), tk('Gibt es eine neue Version, steht das auf dem Startbildschirm. Zwei Tipps, und sie ist installiert. Abschalten kannst du das in den Einstellungen.'), 'settings', true],
  ] },
  { id: 3, title: tk('Teilen und flüssigere Bilder'), items: [
    ['share', tk('Aus anderen Apps teilen'), tk('Tippe in einer anderen App auf „Teilen“, wähle Accanto und dann den Chat. Das geht mit Text, Links, Bildern und Dateien. In den Einstellungen kannst du deine letzten Chats gleich mit anbieten.'), 'settings', true],
    ['search', tk('Suche nach Zeit'), tk('Heute, diese Woche oder ein eigener Zeitraum, auch ohne Suchwort. Treffer lassen sich zum Kopieren auswählen.'), 'search'],
    ['mic', tk('Sprachnachrichten'), tk('Beim Aufnehmen gibt es eine Pause. Auch lange Aufnahmen werden jetzt vollständig zu Text, wo dein Gerät das kann.')],
    ['image', tk('Bilder ohne Ruckeln'), tk('Große Fotos halten Chat und Vollbildansicht nicht mehr auf.')],
  ] },
  { id: 2, title: tk('Farben, Tags und Wegspur'), items: [
    ['user', tk('Dein Symbol, deine Farben'), tk('Zwei Menschen Schulter an Schulter, in zwölf Farbkombinationen. Du findest sie in den Einstellungen unter „Aussehen und Sprache“.'), 'settings'],
    ['find', tk('Wegspur beim Live-Standort'), tk('Auf der Karte siehst du jetzt auch, welchen Weg ihr genommen habt, solange ihr teilt.')],
    ['calendar', tk('Verlauf nach Monaten'), tk('Im Menü eines Chats siehst du, wann ihr wie viel geschrieben habt. Ein Tipp springt dorthin.')],
    ['hash', tk('Tags mit Unterthemen'), tk('#politik/china ordnet sich unter #politik ein. Die Kachel „Tags“ zeigt alle auf einen Blick.'), 'tags'],
    ['flip', tk('Kamera wechseln für alle'), tk('Im Videoanruf kann jetzt auch die angerufene Person zwischen vorderer und hinterer Kamera wechseln.')],
    ['check', tk('Weniger Akku im Hintergrund'), tk('Accanto hält weniger Verbindungen offen und schläft nach einer Nachricht schneller wieder ein.'), null, true],
  ] },
  { id: 1, title: tk('Anrufe und Live-Standort'), items: [
    ['phone', tk('Sprach- und Videoanrufe'), tk('Zu zweit und in Gruppen bis fünf Personen, direkt von Gerät zu Gerät.')],
    ['map', tk('Live-Standort'), tk('Seht auf einer Karte, wo ihr gerade seid, so lange und so oft, wie du es einstellst.')],
    ['trash', tk('Nachrichten zurücknehmen'), tk('Beim Löschen kannst du sie verschwinden lassen, ohne dass ein Hinweis stehen bleibt.')],
    ['image', tk('Profil- und Statusbilder'), tk('Kontakte sehen sie erst, wenn du es ihnen erlaubst.'), 'settings'],
    ['game', tk('Pong und Vier gewinnt'), tk('Pong läuft in Echtzeit. Alle Spiele stehen unter der Kachel „Spiele“.'), 'games'],
    ['share', tk('Mehrere Geräte'), tk('Auf Wunsch gleichen sich deine Geräte ab, auch nach langer Pause.'), 'settings'],
  ] },
];
const KEY = 'accanto-neues';
/** Wer gerade erst anfängt, kennt nichts Altes: Für diese Person ist alles gelesen. */
export const readNews = () => { try { localStorage.setItem(KEY, String(NEWS[0].id)); } catch { /* privater Modus */ } };
const unread = () => { try { return !(Number(localStorage.getItem(KEY)) >= NEWS[0].id); } catch { return false; } };

/** Einmal nach einem Update auf dem Startbildschirm; Ansehen und Schließen erledigen es. */
export function newsRow() {
  const el = h('div', { class: 'notice news-row', hidden: !unread() }, h('a', { href: '#/news' }, icon('star'), h('span', { class: 'grow' }, t('Neu in Accanto'), h('span', { class: 'block small' }, t(NEWS[0].title)))),
    iconBtn('close', t('Schließen'), () => { readNews(); el.hidden = true; }));
  return { el, draw: () => { el.hidden = !unread(); } };
}

export function render(root, _params, ctx) {
  const { native } = ctx.platform;
  readNews();
  const row = ([sign, title, text, path, app]) => (!app || native) && h(path ? 'a' : 'div', { class: 'row news-item', ...(path && { href: `#/${path}` }) }, icon(sign), h('span', { class: 'grow' }, h('b', { class: 'block' }, t(title)), h('span', { class: 'block muted small' }, t(text))), path && icon('next'));
  root.append(topBar(ctx, t('Neuigkeiten')), page(NEWS.map(n => section(t(n.title), h('div', { class: 'rows' }, n.items.map(row).filter(Boolean)))), h('p', { class: 'muted small' }, version(ctx))));
}
