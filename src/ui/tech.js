// „Technikdetails“: wie Accanto arbeitet und warum. Was mit den Daten geschieht, steht kurz auf der Datenschutzseite (about.js).
// Jede Aussage ist am Code belegt; Fundstellen in docs/ARCHITEKTUR.md unter „Technikseite“, Zahlen hält test/privacy.test.mjs fest.
import { REPO } from '../core/project.js';
import { box, way } from './data-map.js';
import { h, icon, sheet } from './dom.js';
import { t } from './lang.js';
import { page, topBar } from './parts.js';

const text = (...list) => list.map(x => h('p', {}, x));
/** Drei nebeneinander: [Zeichen, Name] */
const three = (kind, items) => h('div', { class: 'map-pair three' }, items.map(([sign, name]) => box(kind, sign, name)));
const list = (...items) => h('ul', { class: 'facts' }, items.map(x => h('li', {}, x)));
const more = (title, ...items) => h('details', { class: 'topic exact' }, h('summary', {}, h('span', { class: 'grow' }, title), icon('down')), h('ul', {}, items.map(x => h('li', {}, x))));
const why = (...texts) => [h('h3', {}, t('Warum so?')), ...text(...texts)];
const limits = (...texts) => [h('h3', {}, t('Wo die Grenze liegt')), ...text(...texts)];

// --- Schaubilder: echter Text, die Linien dazwischen sind nur Schmuck ---
const figure = (caption, ...parts) => h('figure', { class: 'data-map' }, parts, h('figcaption', { class: 'muted small' }, caption));
/** Ablauf von oben nach unten: [[wer oder was, was geschieht, andere Seite?]] */
const course = steps => h('ol', { class: 'course' }, steps.map(([who, what, other]) => h('li', { class: other ? 'other' : '' }, h('strong', {}, who), h('span', {}, what))));
/** Kasten, in dem ein zweiter steckt */
const nested = (outer, inner) => { outer.append(inner); return outer; };

/** Steht immer da, auch wenn alles zugeklappt ist */
const overview = () => [
  h('div', { class: 'key-point' }, icon('lock'), h('div', {}, h('strong', {}, t('Auf den Relays liegt nur Verschlüsseltes')), h('p', {}, t('Dein Gerät verschlüsselt alles, bevor es hinausgeht: Nachrichten, Namen, Listen und die Verweise auf Bilder. Kein Relay bekommt den Inhalt je zu sehen.')))),
  figure(t('Eine Nachricht nimmt mehrere Wege zugleich'),
    box('here', 'phone', t('Dein Gerät'), null, t('Verschließt die Nachricht.')), way('split3', t('Derselbe Umschlag geht an mehrere Server')),
    three('net', ['A', 'B', 'C'].map(name => ['globe', t('Server {name}', { name })])),
    way('join3', t('Einer, der ihn annimmt, genügt')), box('them', 'users', t('Gerät deines Kontakts'), null, t('Öffnet den Umschlag und prüft die Unterschrift.'))),
];

/** [Kennung, Zeichen, Titel, das Wichtigste in einem Satz, Inhalt] */
const CHAPTERS = [
  ['nostr', 'globe', () => t('Was Nostr ist'), () => t('Viele unabhängige Server reichen verschlossene Umschläge weiter. Keiner davon gehört zu Accanto.'), () => [
    ...text(t('Nostr ist kein Dienst, sondern eine gemeinsame Sprache für viele unabhängige Server. Sie heißen Relays, nehmen kleine Datenpakete an, heben sie auf und geben sie weiter.')),
    ...why(t('Bei den meisten Messengern gehören die Server einer Firma. Fällt sie aus oder ändert sie die Regeln, trifft das alle. Bei Nostr kannst du die Server wechseln, und deine Kontakte erkennen dich weiter: Dein Accanto-Schlüssel liegt auf deinem Gerät und nicht bei ihnen.'),
      t('Accanto nutzt von Nostr nur den Briefkasten. Es veröffentlicht weder ein Profil noch eine Kontaktliste, und auf keinem Relay steht, wessen Schlüssel zu welchem Chat gehört.')),
    ...limits(t('Andere Nostr-Apps können in Accanto-Chats nicht mitschreiben. Accanto beschriftet seine Umschläge anders, damit weder dein öffentlicher Schlüssel noch der deiner Kontakte darauf steht.')),
    more(t('Pakete und Relays genauer'),
      t('Ein Paket heißt bei Nostr Event. Es besteht aus Art, Zeit, Inhalt, Merkzetteln (Tags), Absenderschlüssel und Unterschrift. Seine Kennung ist der SHA-256-Wert von alldem außer der Unterschrift, jede Änderung fiele also auf.'),
      t('Voreingestellt sind drei Relays, deinen Kontakten nennt Accanto bis zu sechs. Wechselst du sie, liest es die alten noch 30 Tage mit, damit nichts verloren geht.'),
      t('Verlangt ein Relay eine Anmeldung, bekommt es einen Wegwerfschlüssel und nie deinen Accanto-Schlüssel.')),
  ]],
  ['schluessel', 'key', () => t('Schlüssel statt Konto'), () => t('Kein Konto, keine Telefonnummer. Dein Schlüssel entsteht bei dir und bleibt auf deinen Geräten.'), () => [
    ...text(t('Dein Accanto-Schlüssel ist ein Paar, das dein Gerät selbst erzeugt. Mit dem geheimen Teil unterschreibst du, am öffentlichen erkennen dich deine Kontakte.')),
    figure(t('Aus dem geheimen Schlüssel lassen sich die anderen berechnen, umgekehrt geht es nicht'),
      box('here', 'key', t('Geheimer Schlüssel'), null, t('Bleibt auf deinen Geräten')),
      h('ul', { class: 'branches' }, [
        [t('Öffentlicher Schlüssel'), t('Ihn kennen deine Kontakte, deine Gruppen und wer eine Einladung von dir hat.')],
        [t('Schlüssel deiner Ablage'), t('Nur für deine eigenen Geräte, falls du „Mehrere Geräte“ nutzt.')],
        [t('Schlüssel für Notizen an dich'), t('Damit bekommen sie einen eigenen Briefkasten.')],
        [t('Ein Schlüssel je Datei'), t('Damit weist sich dein Gerät beim Datei-Server aus, ohne deinen Accanto-Schlüssel zu nennen.')]].map(([a, b]) => h('li', {}, h('strong', {}, a), h('span', {}, b))))),
    ...text(t('Die Schlüssel deiner Chats gehören nicht dazu. Jeder entsteht für sich, mehr dazu bei „Einladung und gemeinsamer Schlüssel“.')),
    ...why(t('Ein Konto mit Telefonnummer oder E-Mail-Adresse braucht jemanden, der es verwaltet und dich darüber kennt. Ein Schlüssel braucht das nicht: Es gibt so viele mögliche, dass ihn praktisch niemand errät oder zufällig noch einmal erzeugt.')),
    ...limits(t('Einen verlorenen Schlüssel kann dir niemand zurückgeben. Deshalb lohnt sich eine Sicherung oder ein zweites Gerät. Und wer deinen geheimen Schlüssel hat, kann sich als du ausgeben.')),
    more(t('Die Mathematik der Schlüssel'),
      t('Der geheime Teil ist eine Zufallszahl mit 256 Bit, der öffentliche ein Punkt auf der Kurve secp256k1. Zum Aufschreiben beginnt der geheime mit „nsec“ und trägt eine Prüfsumme gegen Tippfehler.'),
      t('Abgeleitete Schlüssel entstehen mit HMAC-SHA256 aus dem geheimen Schlüssel und einem festen Zweck, etwa „accanto/ablage“. Wer einen davon kennt, kommt weder an den geheimen Schlüssel noch an die anderen.'),
      t('In den Apps verschließt der Schlüsselbund des Handys den geheimen Schlüssel, wenn das Handy es zulässt. Im Browser gibt es dafür keinen Ort, der mehr schützt als das Gerät selbst.')),
  ]],
  ['nachricht', 'send', () => t('Der Weg einer Nachricht'), () => t('Unterschreiben, verschlüsseln, einpacken, verschicken. Außen auf dem Umschlag steht fast nichts.'), () => [
    ...text(t('Dein Gerät unterschreibt die Nachricht, verschlüsselt sie und steckt sie in einen Umschlag, auf dem fast nichts steht. Öffnen kann ihn nur, wer den Schlüssel eures Chats hat.')),
    figure(t('Außen steht nur, was ein Server zum Weitergeben braucht'), nested(
      box('net', 'globe', t('Der Umschlag: Das sieht ein Server'), [
        ['send', t('Absender'), t('Ein Wegwerfschlüssel, nur für diesen Umschlag')], ['find', t('Empfänger'), t('Eine Adresse, die nur ihr eurem Chat zuordnen könnt')],
        ['clock', t('Zeit'), t('Zufällig bis zu zwei Tage zurückgestellt')], ['trash', t('Ablaufdatum'), t('Bis dahin soll der Server ihn aufheben')]]),
      box('here', 'lock', t('Darin verschlossen: Das seht nur ihr'), [['edit', t('Text, Schriftstil und Hashtags')], ['user', t('Dein öffentlicher Schlüssel als Absender und die genaue Uhrzeit')], ['check', t('Deine Unterschrift')]]))),
    h('h3', {}, t('Schritt für Schritt')),
    h('ol', { class: 'steps' }, [
      t('Unterschreiben: Dein geheimer Schlüssel setzt eine Unterschrift unter die Nachricht. Ändert unterwegs jemand auch nur ein Zeichen, passt sie nicht mehr.'),
      t('Verschlüsseln: Mit dem Schlüssel eures Chats wird daraus eine unlesbare Zeichenfolge. Kurze Texte füllt Accanto auf, damit die Länge weniger verrät.'),
      t('Einpacken: Für jeden Umschlag entsteht ein neuer Absenderschlüssel, der danach verschwindet. An ihm ist nicht zu erkennen, dass zwei Umschläge von dir sind.'),
      t('Verschicken: Der Umschlag geht an die Relays der anderen und an deine. Hat für jede Person mindestens eines ihn angenommen, gilt die Nachricht als gesendet.'),
      t('Öffnen: Das andere Gerät fragt nach der Adresse eures Chats, öffnet den Umschlag und prüft die Unterschrift. Meist schickt es auf demselben Weg eine Quittung zurück.')].map(x => h('li', {}, x))),
    h('h3', {}, t('Wie lange ein Umschlag liegt')),
    ...text(t('Jeder Umschlag trägt ein Ablaufdatum, voreingestellt sind zwei Wochen. Du kannst auch eine Woche, einen Monat, drei Monate oder keine Grenze wählen. Danach sollen die Server ihn löschen, auf euren Geräten bleibt die Nachricht.')),
    figure(t('Auch das Ablaufdatum verrät nicht, wann genau du geschrieben hast'), course([
      [t('Zeit auf dem Umschlag'), t('Zufällig, bis zu zwei Tage vor dem Verschicken')],
      [t('Wirklich verschickt'), t('Steht nirgends auf dem Umschlag')],
      [t('Ablaufdatum'), t('Zeit auf dem Umschlag plus zwei Tage plus die eingestellte Frist')]])),
    ...text(t('Kam seit einer Nachricht weder eine Quittung noch etwas Neues zurück, verschickt dein Gerät sie vor dem Ablauf noch einmal. Einladungen und Gruppenschlüssel laufen mindestens 90 Tage, damit sie auch jemand bekommt, der länger weg war.')),
    ...limits(t('Das Ablaufdatum ist eine Bitte. Accanto kann nicht erzwingen, dass ein Server danach löscht, und er darf auch früher löschen.')),
    more(t('Vom Text zum Umschlag, ganz genau'),
      t('Innen steckt ein Event mit Schnorr-Unterschrift. Es nennt den Chat, zu dem es gehört, sonst ließe es sich in einen anderen verpflanzen.'),
      t('Außen ist es ein Event der Art 1059, verschlüsselt nach NIP-44. Das Ablaufdatum steht nach NIP-40 im Tag „expiration“.'),
      t('Nachgeschickt wird etwa einen Tag vor dem Ablauf, spätestens nach 29 Tagen, und insgesamt bis zu 90 Tage lang. Es ist dieselbe Nachricht in einem neuen Umschlag. Wer sie schon hat, bekommt sie nicht doppelt zu sehen.'),
      t('Dein grober Ort läuft schon nach höchstens einer Woche ab, auch wenn du keine Grenze gewählt hast.'),
      t('Vorbild ist der „Gift Wrap“ aus NIP-59. Dort steht außen der öffentliche Schlüssel des Empfängers, bei Accanto nur eine Adresse, die aus dem Schlüssel des Chats berechnet ist.'),
      t('„Tippt gerade“, „Live mittippen“ und das Verbinden bei Anrufen nutzen flüchtige Umschläge der Art 21059. Relays sollen sie nur durchreichen, nicht aufheben.'),
      t('Das Relay, das einen Umschlag annimmt, merkt natürlich, wann er kommt. Die verschobene Zeit hilft gegen alle, die später nachsehen.')),
  ]],
  ['einladung', 'link', () => t('Einladung und gemeinsamer Schlüssel'), () => t('Aus einem Link berechnen beide Geräte denselben Schlüssel, ohne ihn zu verschicken.'), () => [
    ...text(t('Eine Einladung ist ein Link oder QR-Code mit deinem öffentlichen Schlüssel und einem zufälligen Geheimnis. Daraus berechnen beide Geräte denselben Schlüssel für euren Chat, ohne ihn je zu verschicken.')),
    figure(t('Zwei Rechnungen, ein Ergebnis'),
      h('div', { class: 'map-pair' },
        box('here', 'user', t('Du'), [['key', t('Dein geheimer Schlüssel')], ['link', t('Geheimnis der Einladung')], ['globe', t('Öffentlicher Wegwerfschlüssel der anderen Person')]]),
        box('them', 'user', t('Die andere Person'), [['key', t('Ihr geheimer Wegwerfschlüssel')], ['link', t('Geheimnis der Einladung')], ['globe', t('Dein öffentlicher Schlüssel')]])),
      way('join', t('Jedes Gerät rechnet für sich')),
      box('here', 'lock', t('Derselbe Schlüssel für euren Chat'), null, t('Aus ihm entstehen die Adresse auf den Relays und der Schlüssel für die Inhalte.'))),
    ...why(t('Würde der fertige Schlüssel verschickt, könnte jeder mitlesen, der ihn unterwegs abfängt. So reist nur, was allein nicht reicht. Und weil das Ergebnis sofort feststeht, kann die eingeladene Person schon schreiben, während du offline bist.'),
      t('Der wichtige Teil des Links steht hinter dem Zeichen #. Diesen Teil behält der Browser für sich, der Server der Webseite bekommt ihn nicht.')),
    ...limits(t('Wer den Link hat, kann dir schreiben, bis du die Einladung zurückziehst. Deine anderen Chats lassen sich damit nicht mitlesen: Jede Annahme ergibt einen eigenen Schlüssel.')),
    more(t('Die Rechnung dahinter'),
      t('Beide Geräte verrechnen einen geheimen mit einem öffentlichen Schlüssel (Diffie-Hellman auf secp256k1) und kommen auf dieselbe Zahl. HMAC-SHA256 mischt das Geheimnis der Einladung und beide öffentlichen Schlüssel dazu.'),
      t('Im Code der Einladung stehen eine Versionsnummer, dein öffentlicher Schlüssel, 16 Byte Geheimnis und deine Relays, falls es nicht die üblichen sind. Dein Name hängt als Vorschlag daran.'),
      t('Bastelt jemand einen Link mit deinem öffentlichen Schlüssel, kann er damit nicht mitlesen. Für die Rechnung fehlt der geheime Teil, und den hat nur dein Gerät.')),
  ]],
  ['gruppen', 'users', () => t('Gruppen'), () => t('Ein gemeinsamer Schlüssel für alle Mitglieder und je Nachricht nur ein Umschlag.'), () => [
    ...text(t('Beim Gründen einer Gruppe entsteht auf dem Gerät ein neuer zufälliger Schlüssel. Jedes Mitglied bekommt ihn einzeln, in einem verschlüsselten Umschlag im Einzelchat. Mit diesem Schlüssel verschließt und öffnet dann jedes Gerät die Nachrichten der Gruppe.')),
    figure(t('Ein Umschlag für die ganze Gruppe'),
      box('here', 'lock', t('Dein Gerät'), null, t('Unterschreibt die Nachricht und verschließt sie mit dem Schlüssel der Gruppe.')), way('one', t('Ein einziger Umschlag')),
      box('net', 'globe', t('Relay'), null, t('Für wie viele er bestimmt ist, steht nicht darauf.')), way('split3', t('Alle holen denselben ab')),
      three('them', [t('Anna'), t('Ben'), t('Cem')].map(name => ['key', name]))),
    ...why(t('Würde jede Nachricht für jedes Mitglied einzeln verschlossen, gingen bei 50 Leuten 49 Umschläge hinaus. So genügt einer, auch für deine eigenen anderen Geräte.'),
      t('Wer etwas geschrieben hat, zeigt die Unterschrift im Umschlag. Den Schlüssel der Gruppe haben zwar alle, aber niemand kann damit im Namen einer anderen Person schreiben.')),
    ...limits(t('Die Mitglieder stehen beim Gründen fest. Verlässt du eine Gruppe, löscht Accanto ihren Schlüssel auf deinen Geräten, für die anderen bleibt er gleich. Soll jemand nicht mehr mitlesen, gründet ihr eine neue Gruppe.')),
    more(t('Gruppen genauer'),
      t('Der Schlüssel besteht aus 32 zufälligen Byte. Wie im Einzelchat entstehen aus ihm die Adresse auf den Relays und der Schlüssel für die Inhalte.'),
      t('Mit dem Schlüssel kommen der Name der Gruppe und die Liste der Mitglieder: ihre öffentlichen Schlüssel, die Namen, die sie sich selbst geben, und ihre Relays, falls es nicht die üblichen sind.'),
      t('Die Kennung der Gruppe ist eine Prüfsumme aus dem öffentlichen Schlüssel der Person, die sie gegründet hat, und einer Zufallszahl. So kann niemand eine fremde Gruppe unter ihrem Namen neu anlegen.'),
      t('Jede Nachricht nennt innen ihre Gruppe. Sie zählt nur, wenn ein Mitglied sie unterschrieben hat.'),
      t('Verschickt wird an Relays aller Mitglieder. Als gesendet gilt eine Nachricht, wenn für jede Person mindestens eines sie angenommen hat.'),
      t('Eine Gruppe hat höchstens 100 Mitglieder. Sind es mehr als 20, gibt es keine Häkchen für „angekommen“ und „gelesen“.')),
  ]],
  ['dateien', 'image', () => t('Bilder und Dateien'), () => t('Die Datei liegt verschlossen auf einem Datei-Server, ihr Schlüssel reist getrennt davon.'), () => [
    ...text(t('Dein Gerät verschließt jede Datei mit einem eigenen Schlüssel und legt sie auf einen Datei-Server. Der Schlüssel reist getrennt davon in einem Umschlag.')),
    figure(t('Datei und Schlüssel gehen getrennte Wege'),
      box('here', 'image', t('Dein Gerät'), null, t('Verschließt das Bild mit einem neuen Schlüssel.')), way('split'),
      h('div', { class: 'map-pair' }, box('net', 'send', t('Relay'), null, t('Umschlag, darin Fundort und Schlüssel der Datei')), box('net', 'file', t('Datei-Server'), null, t('Verschlossene Datei, ohne Namen und Art'))),
      way('join'), box('them', 'users', t('Gerät deines Kontakts'), null, t('Öffnet den Umschlag, holt die Datei, prüft sie und schließt sie auf.'))),
    ...why(t('In einen Umschlag passen höchstens 40 000 Byte, ein Foto ist meist viel größer. Dafür gibt es Blossom, ein Verfahren aus der Nostr-Welt: Eine Datei liegt unter ihrer Prüfsumme, und das andere Gerät merkt sofort, wenn sie verändert wurde.'),
      t('In den Apps liegen Bilder in der Galerie deines Handys. Accanto merkt sich nur, wo, und braucht dafür nicht doppelt Platz.')),
    ...limits(t('Dateien haben kein Ablaufdatum. Löschst du eine für alle, bittet Accanto den Server darum. Sonst entscheidet der Betreiber, wie lange sie liegt.')),
    more(t('Dateien genauer'),
      t('Verschlüsselt wird mit AES-256-GCM, Schlüssel und Startwert sind für jede Datei neu und zufällig. Geht die Prüfung schief, öffnet Accanto die Datei nicht.'),
      t('Beim Hochladen verlangen Datei-Server eine Unterschrift. Accanto nimmt dafür je Datei einen anderen Schlüssel. An ihm ist nicht zu erkennen, welche Dateien von derselben Person kommen.'),
      t('Voreingestellt sind drei Datei-Server. Die Datei landet auf dem ersten, der sie annimmt.'),
      t('Statusbilder sind höchstens 1280 Pixel lang und ohne Metadaten. Jedes wird einmal hochgeladen, Fundort und Schlüssel bekommen nur Kontakte, denen du deine Bilder zeigst. Kennt ihr euch nur über Bluetooth, kommt die Datei direkt von deinem Gerät.'),
      t('Dein Profilbild ist höchstens 16 Kilobyte groß und passt in den Umschlag. Zeigst du jemandem deine Bilder nicht mehr, löscht seine App Profilbild, Fundorte und Schlüssel. Was die Person vorher selbst gesichert hat, behält sie.')),
  ]],
  ['geraete', 'sliders', () => t('Mehrere Geräte'), () => t('Auf Wunsch gleichen sich deine Geräte ab und helfen sich mit älteren Nachrichten aus.'), () => [
    ...text(t('Schaltest du „Mehrere Geräte“ ein, liegen Kontakte, Listen, To-dos und Tagebuch verschlüsselt auf deinen Servern. Mit älteren Nachrichten helfen sich deine Geräte gegenseitig aus.')),
    figure(t('Frage und Antwort reisen in verschlüsselten Umschlägen an dich selbst'), course([
      [t('Neues Gerät'), t('Holt zuerst alles, was noch auf den Servern liegt.')],
      [t('Neues Gerät'), t('Fragt: Was habt ihr aus diesem Zeitraum? Das hier habe ich schon.')],
      [t('Anderes Gerät von dir'), t('Vergleicht und packt nur zusammen, was fehlt.'), true],
      [t('Anderes Gerät von dir'), t('Schickt Kleines direkt im Umschlag, Größeres als verschlüsselte Datei.'), true],
      [t('Neues Gerät'), t('Sortiert alles ein. Die Datei wird danach vom Datei-Server gelöscht.')]])),
    ...text(t('Das läuft von selbst, wenn ein Gerät neu ist oder länger weg war. Eine kurze Meldung zeigt Beginn und Ende, und in den Einstellungen steht unter „Mehrere Geräte“ ein Protokoll.')),
    ...why(t('Umschläge auf den Servern laufen ab, die Nachrichten auf deinen Geräten nicht. Weil ein Gerät das andere fragen kann, muss dein Verlauf nicht auf Dauer bei fremden Servern liegen, nur damit ein neues Handy ihn findet.')),
    ...limits(t('Ältere Nachrichten kann nur ein Gerät liefern, das sie noch hat und online ist. Bilder selbst sind nicht dabei, nur ihr Verweis: Liegt eines nicht mehr auf dem Datei-Server, fehlt es auf dem neuen Gerät.')),
    more(t('Ablage und Abgleich genauer'),
      t('Als länger weg gilt ein Gerät nach sechs Tagen, knapp unter der kürzesten Frist. Welche Nachrichten es schon hat, nennt es mit den ersten sechs Byte ihrer Kennungen. Dazu kommt je ein Byte, ob sie gelesen und angekommen sind.'),
      t('Eine Antwort bis 20 000 Byte passt direkt in den Umschlag, sonst wird sie eine Datei. Wer antwortet, sagt vorher Bescheid, damit nicht zwei Geräte dasselbe schicken. Nach 90 Tagen ohne Antwort hört das Gerät auf zu fragen.'),
      t('Chats, die es nur über Bluetooth gibt, sind beim Abgleich nicht dabei.'),
      t('In der Ablage trägt jedes Feld eines Eintrags seine eigene Zeit, das jüngere gewinnt. Änderst du auf einem Gerät den Namen eines Kontakts und auf dem anderen seine Farbe, bleibt beides erhalten.'),
      t('Die Ablage hat kein Ablaufdatum, denn sie soll bleiben, solange „Mehrere Geräte“ an ist. Schaltest du es aus, löscht Accanto sie von den Servern, bis auf einen verschlüsselten Hinweis für deine anderen Geräte.')),
  ]],
  ['bluetooth', 'near', () => t('Bluetooth'), () => t('Dieselben Umschläge, direkt von Handy zu Handy und ohne Internet.'), () => [
    ...text(t('Seid ihr nah beieinander, schicken sich eure Handys die Umschläge direkt über Bluetooth, auch ohne Internet. Das können nur die Apps, nicht der Browser.')),
    figure(t('So erkennen sich zwei Handys'), course([
      [t('Kennung'), t('Beide Handys senden eine Zufallszahl, die etwa alle 15 Minuten wechselt.')],
      [t('Handschlag'), t('Sie bauen mit neuen Wegwerfschlüsseln eine verschlüsselte Verbindung auf. Noch weiß keines, wer das andere ist.')],
      [t('Marken'), t('Beide zeigen gleich viele Zahlen, mindestens 128. Darunter steht für jeden Kontakt eine echte Marke, der Rest ist Zufall.')],
      [t('Erkannt'), t('Nur wer den Schlüssel desselben Chats hat, findet seine Marke. Dann gehen Umschläge hin und her.')]])),
    ...why(t('Mit einer festen Kennung ließe sich verfolgen, wo dein Handy auftaucht. Deshalb wechselt sie, und die Frage „Kennen wir uns?“ kommt erst in der verschlüsselten Verbindung.'),
      t('Über Bluetooth reisen dieselben Umschläge wie über die Relays. Sobald Internet da ist, gehen sie auch dorthin, damit alle eure Geräte sie bekommen. Was doppelt kommt, zeigt Accanto nur einmal.')),
    ...limits(t('Wer danach sucht, merkt, dass hier jemand Accanto nutzt, aber nicht, wer. Und auf dem iPhone geht Bluetooth nur, solange Accanto offen ist.')),
    more(t('Handschlag und Marken genauer'),
      t('Aus den Wegwerfschlüsseln beider Seiten entsteht je Richtung ein eigener Schlüssel für ChaCha20-Poly1305. Wer die Verbindung aufbaut, legt sich vorher mit einer Prüfsumme auf seinen Schlüssel fest.'),
      t('Eine Marke ist ein HMAC aus dem Schlüssel des Chats, dieser einen Verbindung, der Richtung und dem öffentlichen Schlüssel. Beim nächsten Treffen sieht sie anders aus.'),
      t('Beim Wiedersehen nennen beide die Anfänge der Kennungen ihrer eigenen Nachrichten aus den letzten sieben Tagen. Was fehlt, fordert die andere Seite an.'),
      t('Verbindet ihr euch über Bluetooth neu, zeigen beide Handys einen sechsstelligen Code. Säße jemand dazwischen, wären die Codes so gut wie sicher verschieden.')),
  ]],
  ['naehe', 'find', () => t('Neue Leute in der Nähe'), () => t('Die Handys vergleichen geheim, was ihr gemeinsam habt. Namen gibt es erst, wenn beide winken.'), () => [
    ...text(t('Zeigst du dich Leuten in der Nähe, vergleichen die Handys geheim, was ihr gemeinsam habt. Namen gibt es erst, wenn ihr euch beide zugewunken habt.')),
    figure(t('Verglichen werden nur Bereiche und Sprachen, keine einzelnen Kategorien'),
      h('div', { class: 'map-pair' },
        box('here', 'user', t('Du'), [['star', t('Musik und Tanz')], ['star', t('Natur, Tiere und Garten')], ['more', t('Aufgefüllt mit Zufall'), null, true]]),
        box('them', 'user', t('Die andere Person'), [['star', t('Sport und Bewegung')], ['star', t('Musik und Tanz')], ['more', t('Aufgefüllt mit Zufall'), null, true]])),
      way('join', t('Geheimer Vergleich'), 'lock'),
      box('here', 'check', t('Gemeinsam: Musik und Tanz'), null, t('Vom Rest der anderen Liste erfährt keine Seite etwas.'))),
    h('table', { class: 'outcome' }, h('caption', { class: 'muted small' }, t('Was das Zuwinken verrät')), h('tbody', {}, [
      [t('Beide winken'), t('Beide erfahren es und tauschen Namen und Kategorien aus.')],
      [t('Nur eine Seite winkt'), t('Niemand erfährt es.')],
      [t('Niemand winkt'), t('Es sieht für beide genauso aus.')]].map(([a, b]) => h('tr', {}, h('th', { scope: 'row' }, a), h('td', {}, b))))),
    ...why(t('Eine offene Liste wäre einfacher, doch dann könnte sie jeder im Raum lesen. Und beim Zuwinken soll niemand eine Absage bekommen oder merken, wann die andere Person getippt hat. Deshalb fragen die Handys immer im gleichen Takt nach.'),
      t('Habt ihr euch gefunden, schreibt ihr euch zuerst nur über Bluetooth. Eure Nostr-Kontakte tauscht ihr aus, wenn ihr es beide wollt. Dann geht es auch übers Internet weiter.')),
    ...limits(t('Eine veränderte App kann nach allen zwölf Bereichen und nach Sprachen fragen und so herausfinden, was auf dich zutrifft. Winkt sie allen zu, erfährt sie die Namen derer, die auch winken. Deine einzelnen Kategorien sieht sie vorher nicht, außer du zeigst sie offen.')),
    more(t('Wie der geheime Vergleich rechnet'),
      t('Jeder Begriff wird zu einem Punkt auf einer Kurve, und jede Seite multipliziert ihn mit einer eigenen geheimen Zahl. Die Reihenfolge spielt dabei keine Rolle: Haben beide denselben Begriff, landen sie beim selben Punkt.'),
      t('Jede Liste hat 20 Einträge, gemischt und mit Zufall aufgefüllt. So bleibt auch verborgen, wie viele echt sind.'),
      t('Beim Zuwinken rechnen beide mit demselben Punkt, wenn sie winken, sonst mit einem zufälligen. Nur wenn beide denselben hatten, geht die Probe auf.'),
      t('Mehr als drei Vergleiche in der Minute beantwortet dein Handy einer Gegenseite nicht.')),
  ]],
  ['anrufe', 'phone', () => t('Anrufe'), () => t('Ton und Bild gehen direkt von Gerät zu Gerät.'), () => [
    ...text(t('Bei einem Anruf gehen Ton und Bild direkt von Gerät zu Gerät. Server helfen nur beim Klingeln und dabei, dass sich die Geräte finden.')),
    figure(t('Wer bei einem Anruf welche Aufgabe hat'),
      box('here', 'phone', t('Dein Gerät')), way('one', t('Ton und Bild, verschlüsselt'), 'lock'), box('them', 'phone', t('Gerät deines Kontakts')),
      h('p', { class: 'map-aside small muted' }, t('Nur zum Verbinden')),
      h('div', { class: 'map-pair' }, box('net', 'send', t('Relay'), null, t('Reicht Klingeln und Verbindungsdaten in Umschlägen weiter.')), box('net', 'globe', t('STUN-Server'), null, t('Sagt deinem Gerät, unter welcher Adresse es im Netz zu sehen ist.')))),
    ...why(t('Ein Server in der Mitte müsste alles weiterleiten und wüsste, wer wie lange spricht. Direkt ist der Weg kürzer. Die Technik dafür heißt WebRTC und steckt in jedem heutigen Browser.'),
      t('In Gruppen verbindet sich jedes Gerät mit jedem anderen und schickt sein Bild an alle einzeln. Deshalb ist bei fünf Personen Schluss.')),
    ...limits(t('Direkt heißt auch: Alle, mit denen du sprichst, sehen deine IP-Adresse. Und mindestens eine Person muss im WLAN sein, denn zwischen zwei Handys im Mobilfunk kommt meist keine direkte Verbindung zustande. Dann hilft nur ein TURN-Server, den du selbst einträgst. Er leitet weiter, was er nicht öffnen kann.')),
    more(t('Vom Klingeln zur Verbindung'),
      t('Eine Einladung zum Anruf klingelt höchstens 45 Sekunden. Vor dem Annehmen entsteht keine Verbindung, und dein Gerät gibt keine Adresse weiter.'),
      t('Ton und Bild verschlüsselt WebRTC mit DTLS und SRTP. Der Fingerabdruck dieser Schlüssel reist in einem unterschriebenen Umschlag, ein Relay kann ihn deshalb nicht austauschen.'),
      t('Voreingestellt ist der STUN-Server von Cloudflare, du kannst ihn in den Einstellungen ändern. Ein TURN-Server ist nicht eingetragen.')),
  ]],
  ['standort', 'map', () => t('Live-Standort'), () => t('Dein Ort geht nur an die, die gerade teilen oder zusehen, für jede Person einzeln verschlüsselt.'), () => [
    ...text(t('Dein Gerät schickt deinen Ort in dem Takt, den du einstellst, in flüchtigen Umschlägen. Relays reichen sie nur weiter und heben sie nicht auf. Wer die Karte öffnet, meldet sich damit bei den anderen und bekommt erst dann einen Ort.')),
    ...why(t('So siehst du immer, wer zusieht. Der Takt ist fest, egal ob du dich bewegst oder stehst, und jeder Umschlag ist gleich groß. Von außen lässt sich daran nichts ablesen.'),
      t('Die Karte zeichnet Accanto selbst und lädt dafür nur grobe Felder von OpenFreeMap, die in Mitteleuropa etwa eineinhalb Kilometer breit sind. Der Server sieht so nur ungefähr, um welche Gegend es geht, und nichts darüber, wer dort ist.')),
    ...limits(t('Wer deinen Ort gesehen hat, kann ihn sich merken. Weiter teilt nur die Android-App, wenn du Accanto verlässt. Im Browser und auf dem iPhone muss es offen bleiben.')),
  ]],
  ['grenzen', 'search', () => t('Was Server sehen und wo die Technik endet'), () => t('Server sehen deine IP-Adresse und wann etwas kommt, aber nie den Inhalt.'), () => [
    ...text(t('Verschlüsselung schützt, was ihr schreibt. Unsichtbar macht sie dich nicht, denn irgendwohin muss dein Gerät die Umschläge bringen.')),
    figure(t('Der Blick von außen'), h('div', { class: 'map-pair' },
      box('net', 'search', t('Das sehen Server'), [['globe', t('Deine IP-Adresse und wann du verbunden bist')], ['file', t('Wie groß etwas ist und wann es ankommt')], ['find', t('Welche Adressen eine Verbindung abfragt und wer noch danach fragt')]]),
      box('here', 'lock', t('Das sehen sie nicht'), [['edit', t('Was ihr schreibt und schickt')], ['user', t('Eure Namen und Accanto-Schlüssel')], ['users', t('Wer in welcher Gruppe ist')]]))),
    h('h3', {}, t('Was die Technik nicht leistet')),
    list(
      t('Kein Schutz im Nachhinein: Der Schlüssel eines Chats bleibt gleich, bis ihr euch neu verbindet. Wer ihn erbeutet, kann auch ältere Umschläge öffnen. Verfahren mit „Forward Secrecy“ verhindern das, weil sie den Schlüssel ständig wechseln. Accanto tut das nicht. Dafür können alle deine Geräte denselben Umschlag lesen, auch nach einer langen Pause.'),
      t('Keine Tarnkappe: Jeder Server, mit dem du verbunden bist, kennt deine IP-Adresse. Wer das nicht möchte, braucht zusätzlich ein VPN oder etwas Ähnliches.'),
      t('Kein Archiv: Relays und Datei-Server dürfen jederzeit löschen. Verlass dich nur auf das, was auf deinen Geräten oder in deiner Sicherung liegt.'),
      t('Kein Zurückholen: Wer deine Nachricht gelesen hat, kann sie abschreiben oder fotografieren. Weil sie unterschrieben ist, ließe sich auch belegen, dass sie von dir kam.'),
      t('Kein Ersatz für ein sicheres Gerät: Wer dein entsperrtes Handy in der Hand hat, liest mit.')),
  ]],
  ['verfahren', 'lock', () => t('Alle Verfahren auf einen Blick'), () => t('Welche Verschlüsselung wo steckt.'), () => [
    list(
      t('Umschläge: NIP-44, also ChaCha20 mit HMAC-SHA256. Die Uhrzeit darauf liegt zufällig bis zu zwei Tage zurück.'),
      t('Unterschrift: Schnorr auf secp256k1, erst nach dem Öffnen des Umschlags zu sehen.'),
      t('Gemeinsamer Schlüssel: Diffie-Hellman auf secp256k1, dazu HMAC-SHA256.'),
      t('Dateien: AES-256-GCM.'),
      t('Ablage: jeder Eintrag für sich mit NIP-44. Die Server sehen, wie viele es sind und wann sich einer ändert, aber nicht, was darin steht oder wie er heißt.'),
      t('Bluetooth: ChaCha20-Poly1305 mit neuen Schlüsseln für jede Verbindung.'),
      t('Anrufe: WebRTC mit DTLS und SRTP.'),
      t('Sicherung: AES-256-GCM, der Schlüssel entsteht aus dem Kennwort mit PBKDF2 und einer Million Runden.')),
    ...text(t('Gerechnet wird mit der freien Bibliothek „noble“ und der Kryptografie des Browsers. Wer es ganz genau wissen will, liest im Quelltext nach.')),
  ]],
];

/** inside: innerhalb der App, sonst als Blatt vor der Anmeldung, wo es noch keine anderen Seiten gibt */
function chapters(inside) {
  const all = CHAPTERS.map(([id, sign, title, gist, body]) => ({ id, el: h('details', { class: 'chapter' },
    h('summary', {}, icon(sign), h('div', { class: 'grow' }, h('h2', {}, title()), h('p', { class: 'muted small' }, gist())), icon('down')), h('section', {}, body())) }));
  const go = id => { const el = all.find(c => c.id === id)?.el; if (el) { el.open = true; el.scrollIntoView(); el.querySelector('summary').focus({ preventScroll: true }); } };
  const out = (href, sign, name, away) => h('a', { class: 'row', href, ...(away && { target: '_blank', rel: 'noopener noreferrer' }) }, icon(sign), h('span', { class: 'grow' }, name), icon(away ? 'share' : 'next'));
  return { go, nodes: [
    h('section', {}, h('p', {}, t('Accanto verschickt Nachrichten über Nostr, ein offenes Netz aus vielen unabhängigen Servern, den Relays.')), overview()),
    h('div', { class: 'chapters' }, h('p', { class: 'muted small' }, t('Tippe an, worüber du mehr wissen möchtest.')), all.map(c => c.el)),
    h('div', { class: 'rows' }, inside && out('#/privacy', 'lock', t('Datenschutz')), out(REPO, 'file', t('Quelltext auf GitHub'), true)),
  ] };
}

export function render(root, { at }, ctx) {
  const { go, nodes } = chapters(true);
  root.append(topBar(ctx, t('Technikdetails')), page(nodes));
  if (at) requestAnimationFrame(() => go(at));
}
export const techSheet = () => sheet(h('div', { class: 'privacy-sheet' }, chapters(false).nodes), { title: t('Technikdetails') });
