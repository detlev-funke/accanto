// „Über Accanto“ und Datenschutz. Jede Aussage hier ist am Code belegt; Fundstellen stehen in docs/ARCHITEKTUR.md unter „Datenschutzseite“.
import { copyText, h, icon, sheet, toast } from './dom.js';
import { date, t } from './lang.js';
import { dataMap } from './data-map.js';
import { logo, page, section, topBar } from './parts.js';
import { techSheet } from './tech.js';

/** App: Fassung der Hülle. Browser: wann die geladene Seite veröffentlicht wurde; sagt der Server es nicht, nennt der Browser die Ladezeit, dann lieber nichts. */
export function version(ctx) {
  const { native } = ctx.platform;
  if (native) return native.version ? t('Version {version}', { version: native.version }) : '';
  const built = Date.parse(document.lastModified);
  return built && built < performance.timeOrigin - 60_000 ? t('Stand: {date}', { date: date(built / 1000, { dateStyle: 'long' }) }) : '';
}

/** Nur in Fassungen der Hülle, die ein Ablaufprotokoll schreiben. Verschickt wird erst, was jemand im Teilen-Menü auswählt. */
function shareLog(native) {
  const go = h('button', { class: 'btn primary wide', onclick: async () => { go.disabled = true; try { await native.shareLog(); s.close(); } catch (e) { toast(t(e.message)); go.disabled = false; } } }, t('Teilen'));
  const s = sheet(h('div', { class: 'stack' }, h('p', {}, t('Eine Textdatei: wann Accanto sich verbunden, gesendet und geschlafen hat, dazu Handymodell und Android-Version.')),
    h('p', {}, t('Inhalte, Namen und Schlüssel stehen nicht darin. Du suchst aus, wer sie bekommt.')), go), { title: t('Protokoll teilen') });
}

/** Adresse der Webversion, zum Öffnen am selben Gerät oder zum Mitnehmen an ein anderes */
function webSheet({ platform: { home, native, share } }) {
  const away = share && (() => share(home).catch(e => { if (e.name !== 'AbortError') toast(t('Teilen hat nicht geklappt')); }));
  sheet(h('div', { class: 'stack' }, h('p', {}, t('Accanto läuft auch am Computer und auf anderen Handys, ohne Installation. Öffne dort diese Adresse:')), h('p', { class: 'address' }, home),
    h('div', { class: 'actions' }, native && h('a', { class: 'btn primary', href: home, target: '_blank', rel: 'noopener noreferrer' }, icon('globe'), t('Öffnen')),
      away && h('button', { type: 'button', class: 'btn', onclick: away }, icon('share'), t('Teilen')), h('button', { type: 'button', class: 'btn', onclick: () => copyText(home, t('Link kopiert')) }, icon('copy'), t('Link kopieren'))),
    h('p', { class: 'muted small' }, t('Der Link enthält nichts von dir. Um dort als du weiterzuschreiben, brauchst du deinen geheimen Schlüssel oder eine Sicherung. Beides findest du in den Einstellungen, ebenso „Mehrere Geräte“, damit sich alles abgleicht.'))), { title: t('Accanto im Browser') });
}

export function render(root, _params, ctx) {
  const { native } = ctx.platform;
  root.append(topBar(ctx, t('Über Accanto')), page(
    h('div', { class: 'stack' }, h('div', { class: 'wordmark about-mark' }, logo(), h('h2', {}, 'Accanto')),
      h('p', {}, t('„Accanto“ ist italienisch und heißt „nebenan“. Die App ist für Menschen, die dir nah sind oder es werden könnten: private Chats, in denen jede Nachricht ihre eigene Schrift haben darf.')),
      h('p', {}, t('Sie nutzt Nostr, ein offenes Netz aus vielen unabhängigen Servern. Es gibt keine Firma, bei der du dich anmeldest. Du hast nur einen Accanto-Schlüssel, und der gehört allein dir.')),
      h('p', { class: 'muted small' }, version(ctx))),
    h('div', { class: 'rows' },
      h('a', { class: 'row', href: '#/news' }, icon('star'), h('span', { class: 'grow' }, t('Neuigkeiten')), icon('next')),
      h('a', { class: 'row', href: '#/intro' }, icon('play'), h('span', { class: 'grow' }, t('Einführung ansehen')), icon('next')),
      h('button', { type: 'button', class: 'row', onclick: () => webSheet(ctx) }, icon('globe'), h('span', { class: 'grow' }, t('Accanto im Browser')), icon('next')),
      h('a', { class: 'row', href: '#/feedback' }, icon('edit'), h('span', { class: 'grow' }, t('Rückmeldung geben')), icon('next')),
      h('a', { class: 'row', href: '#/privacy' }, icon('lock'), h('span', { class: 'grow' }, t('Datenschutz')), icon('next')),
      h('a', { class: 'row', href: '#/tech' }, icon('sliders'), h('span', { class: 'grow' }, t('Technikdetails')), icon('next'))),
    h('p', { class: 'muted small' }, t('Enthält die Verschlüsselung „noble“ von Paul Miller (MIT-Lizenz) und freie Schriften (OFL, LPPL und Apache-Lizenz).')),
    native?.debug && h('button', { class: 'faint', onclick: () => shareLog(native) }, t('Protokoll teilen'))));
}

export function renderPrivacy(root, { at }, ctx) {
  root.append(topBar(ctx, t('Datenschutz')), page(privacy(ctx.platform, ctx.m.devices)));
  if (at) requestAnimationFrame(() => root.querySelector('.data-map')?.closest('section').scrollIntoView());
}
/** Vor der Anmeldung gibt es keine Bildschirme, deshalb als Blatt. */
export const privacySheet = platform => sheet(h('div', { class: 'privacy-sheet' }, privacy(platform)), { title: t('Datenschutz') });

/** Bluetooth und Galerie gibt es so nur in der App; der Browser bekommt dafür, was für ihn gilt. */
function privacy({ native }, devices) {
  const part = (title, ...texts) => section(title, texts.filter(Boolean).map(text => h('p', {}, text)));
  const label = [icon('sliders'), h('span', { class: 'grow' }, t('Wie es genau funktioniert')), icon('next')]; // vor der Anmeldung gibt es die Adresse noch nicht
  return [
    part(t('Kurz gesagt'), t('Lesen kannst deine Nachrichten nur du und wem du schreibst. Accanto fragt weder nach Telefonnummer noch nach E-Mail-Adresse, zeigt keine Werbung und wertet nicht aus, was du tust.')),
    section(t('So reisen deine Daten'), dataMap(devices), native && h('p', {}, t('Seid ihr in Bluetooth-Reichweite, gehen dieselben verschlüsselten Umschläge direkt von Handy zu Handy.'))),
    section(t('So wird verschlüsselt'), h('ol', { class: 'steps' }, [
      t('Jeder Chat und jede Gruppe hat einen eigenen Schlüssel. Er entsteht, wenn ihr euch verbindet, und kein Server bekommt ihn zu sehen.'),
      t('Dein Gerät unterschreibt jede Nachricht, verschlüsselt sie mit diesem Schlüssel und steckt sie in einen Umschlag. Als Absender steht darauf ein Schlüssel, den es nur für diesen einen Umschlag gibt.'),
      t('Jedes Bild und jede Datei bekommt einen eigenen Schlüssel. Er reist im Umschlag mit, die verschlüsselte Datei liegt getrennt davon.'),
      t('Deine Ablage für weitere Geräte verschlüsselt ein Schlüssel, der sich nur aus deinem geheimen Schlüssel berechnen lässt.')].map(x => h('li', {}, x))),
    h('p', {}, t('Der Schlüssel eines Chats bleibt gleich, bis ihr euch neu verbindet. Wer ihn in die Hände bekäme, könnte auch ältere Umschläge öffnen.')),
    h('div', { class: 'rows' }, devices === undefined ? h('button', { class: 'row', onclick: techSheet }, label) : h('a', { class: 'row', href: '#/tech' }, label))),
    part(t('Wie lange etwas liegen bleibt'),
      t('Auf deinen Geräten bleibt alles, bis du es löschst. Auf den Servern trägt jeder Umschlag ein Ablaufdatum: Nach zwei Wochen sollen sie ihn löschen. In den Einstellungen kannst du stattdessen eine Woche, einen Monat, drei Monate oder keine Grenze wählen.'),
      t('Erzwingen kann Accanto das nicht, und Server dürfen auch früher löschen. Kam seit einer Nachricht weder eine Quittung noch etwas Neues zurück, verschickt dein Gerät sie vor dem Ablauf noch einmal.'),
      t('Einladungen und Gruppenschlüssel laufen mindestens 90 Tage, damit sie auch jemand bekommt, der länger weg war. Dateien auf dem Datei-Server und die Ablage für deine eigenen Geräte haben kein Ablaufdatum.')),
    part(t('Mehrere Geräte'),
      t('Ausgeschaltet bleiben Kontakte, Gruppen, Listen, To-dos, Tagebuch und Notizen auf diesem Gerät. Geht es verloren, bekommst du sie nur aus einer Sicherung wieder. Die Umschläge deiner Chats laufen trotzdem über die Server, sonst kämen sie nicht an.'),
      t('Eingeschaltet legt dein Gerät all das Eintrag für Eintrag verschlüsselt auf deine Server. Einem neuen Gerät gibst du deinen geheimen Schlüssel, damit holt und öffnet es die Einträge und deine Chats. Der geheime Schlüssel selbst geht nie auf einen Server.'),
      t('War ein Gerät länger weg oder ist es neu, holt es erst alles von den Servern und fragt dann deine anderen Geräte nach dem Rest. Frage und Antwort reisen verschlüsselt. Größeres liegt dafür kurz als verschlüsselte Datei auf dem Datei-Server und wird nach dem Abholen gelöscht. Bilder selbst sind nicht dabei, nur ihr Verweis.'),
      t('Das läuft von selbst. Eine kurze Meldung zeigt Beginn und Ende, das Protokoll steht in den Einstellungen unter „Mehrere Geräte“.'),
      t('Schaltest du es wieder aus, löscht Accanto die Ablage von den Servern. Dort bleibt nur ein verschlüsselter Hinweis für deine anderen Geräte. Umschläge mit früheren Notizen an dich kann Accanto nicht zurückholen, sie bleiben verschlossen liegen, bis sie ablaufen oder der Betreiber aufräumt.')),
    part(t('Auf deinem Gerät'),
      !native || native.safe.failed ? t('Dein Schlüssel, deine Kontakte und dein Verlauf liegen auf diesem Gerät. Accanto verschlüsselt sie dort nicht noch einmal, sie sind so gut geschützt wie das Gerät selbst.')
        : t('Dein geheimer Schlüssel und die Schlüssel deiner Chats liegen verschlossen auf diesem Gerät. Öffnen kann sie nur Accanto mithilfe des Schlüsselbunds deines Handys.'),
      native && !native.safe.failed && t('Kontakte und Verlauf verschlüsselt Accanto dort nicht noch einmal, sie sind so gut geschützt wie das Gerät selbst.'),
      native ? t('Bilder kommen in die Galerie deines Handys, Accanto merkt sich nur, wo sie liegen. Was ein Kontakt über Bluetooth noch abholen könnte, etwa eine Sprachnachricht, bleibt höchstens sieben Tage verschlüsselt in der App.')
        : t('Bilder speichert Accanto im Browser nur, wenn du einen Ordner dafür freigibst. Sonst holt es sie bei Bedarf wieder vom Server.'),
      t('Eine Sprachnachricht wandelt nur dein Gerät selbst in Text um, nie ein Dienst im Netz. Der Text wird nicht verschickt.'),
      t('Planst du eine Nachricht, wartet sie auf diesem Gerät, bis sie rausgeht. Vorher erfährt kein Server davon, und in einer Sicherung steht sie nicht.'),
      t('Dein Gesundheitstagebuch behandelt Accanto wie To-dos und Tagebuch: Kein Kontakt sieht es, und gezählt wird nur auf deinem Gerät. Eine Tabelle für den Arztbesuch entsteht nur, wenn du sie sicherst. Sie ist nicht verschlüsselt.'),
      t('Bringt ein Kontakt etwas Neues in seine Liste, steht das als Zeile im Chat. Dein Gerät bildet sie selbst, verschickt wird dafür nichts Zusätzliches.'),
      t('Eine Sicherungsdatei entsteht nur, wenn du sie anlegst. Sie ist mit deinem Kennwort verschlüsselt und bleibt, wo du sie ablegst.'),
      native && t('Benachrichtigungen erzeugt dein Handy selbst, ohne einen Push-Dienst von Google oder Apple.'),
      native?.staysAwake && t('Schaltest du „Letzte Chats beim Teilen“ ein, bekommt Android Namen und Bilder deiner vier letzten Chats für das Teilen-Menü und das Menü am App-Symbol. Schaltest du es aus, nimmt Accanto sie dort wieder weg.'),
      native?.debug && t('Diese Testfassung schreibt mit, wann sie sich verbindet und schläft, um Fehler zu finden. Darin stehen keine Inhalte, Namen oder Schlüssel, und es bleibt auf deinem Handy, außer du teilst es selbst.')),
    part(t('Auf den Servern'),
      t('Nachrichten laufen über Nostr-Server, die Relays. Sie bekommen verschlossene Umschläge, ohne Namen, ohne Absender und mit ungenauer Uhrzeit. Deine eigenen Dinge wie Kontakte, To-dos und Tagebuch liegen dort nur, wenn du „Mehrere Geräte“ einschaltest.'),
      t('Bilder, Aufnahmen und Dateien verschlüsselt dein Gerät, bevor sie auf einen Datei-Server gehen.'),
      t('Dein Profilbild und deine Statusbilder sehen nur Kontakte, denen du sie zeigst. Andere Kontakte erfahren höchstens, dass es welche gibt. Das Profilbild reist verschlüsselt im Umschlag und bleibt in der App deiner Kontakte, bis du es entfernst oder nicht mehr zeigst. Statusbilder liegen verschlüsselt auf einem Datei-Server, bis du sie entfernst.'),
      t('Sehen können die Server deine IP-Adresse, wann du verbunden bist, wie groß etwas ist und dass zwei Verbindungen dieselben Umschläge abholen. Bei deiner Ablage sehen sie, wie viele Einträge es sind und wann sich einer ändert, aber nicht, was darin steht. Welche Server du nutzt, kannst du in den Einstellungen ansehen und ändern.'),
      t('Schaltest du bei einem Kontakt „Live mittippen“ ein, sieht diese Person schon beim Schreiben, was du tippst. Auch das ist verschlüsselt, und Accanto hebt es nicht auf.'),
      t('Bei einem Anruf gehen Ton und Bild direkt von Gerät zu Gerät, Ende zu Ende verschlüsselt. Dabei sehen alle, mit denen du sprichst, und der STUN-Server deine IP-Adresse, voreingestellt ist der von Cloudflare. Läuft der Anruf über einen TURN-Server, sieht sie dieser. Aufgezeichnet wird nichts.'),
      native?.updates && t('Ob es eine neue Version gibt, fragt Accanto höchstens einmal am Tag bei GitHub nach. GitHub sieht dabei deine IP-Adresse und dass eine Accanto-App fragt. In den Einstellungen kannst du das abschalten.'),
      !native && t('Die App selbst lädt dein Browser von der Adresse, unter der du sie öffnest. Auch dieser Server sieht deine IP-Adresse.')),
    native && part(t('In deiner Nähe'),
      t('Ist Bluetooth in Accanto eingeschaltet, sendet dein Handy eine Zufallszahl, die etwa alle 15 Minuten wechselt. Wer danach sucht, merkt, dass hier jemand Accanto nutzt, aber nicht, wer. Was ihr euch über Bluetooth schickt, ist verschlüsselt.'),
      t('Zeigst du dich Leuten in der Nähe, erfahren Fremde höchstens grobe Bereiche wie Musik oder Sport und deine Sprachen. Deine genauen Kategorien sehen sie nur, wenn du das bei „Dafür brenne ich“ einschaltest. Bis du aufhörst, kann ein Gerät, das dich schon gesehen hat, dich wiedererkennen.'),
      t('Eure Namen und Kategorien tauscht ihr erst aus, wenn ihr euch beide zugewunken habt, eure Nostr-Kontakte erst auf Knopfdruck.'),
      t('Accanto merkt sich, wann du einen Kontakt zuletzt in Bluetooth-Reichweite hattest und wie oft ihr euch begegnet seid. Das siehst nur du auf deinen Geräten.')),
    part(t('Dein Standort'),
      t('Deinen groben Ort bekommt nur, für wen du ihn beim Kontakt einschaltest. Die Person erfährt die Mitte eines etwa 11 Kilometer großen Feldes, und nach sieben Tagen ohne neue Angabe gilt er nicht mehr.'),
      t('Genau sehen dich andere nur, wenn du in einem Chat deinen Live-Standort teilst. Er geht verschlüsselt an die Leute in diesem Chat, bis die Zeit um ist oder du aufhörst. Wer nur zusieht, wird dabei angezeigt. Die Karte zeichnet euren Weg als Linie, solange ihr teilt. Accanto speichert weder Orte noch Weg.'),
      t('Die Karte kommt von OpenFreeMap über Cloudflare. Dort sind deine IP-Adresse und ungefähr die Gegend zu sehen, die du dir ansiehst, aber nicht, wer wo ist. Der Kompass kommt ohne Kartenserver aus.')),
    part(t('Wer dir schreiben kann'), native
      ? t('Nur wer eine Einladung von dir hat, mit dir in einer Gruppe ist oder dir zugewunken hat und du zurück. Alles andere zeigt Accanto nicht an. Blockierst du jemanden, kommt von dieser Person nichts mehr an, und sie erfährt es nicht.')
      : t('Nur wer eine Einladung von dir hat oder mit dir in einer Gruppe ist. Alles andere zeigt Accanto nicht an. Blockierst du jemanden, kommt von dieser Person nichts mehr an, und sie erfährt es nicht.')),
    part(t('Rückmeldungen'), t('Accanto schickt von sich aus keine Fehlerberichte. Gibst du eine Rückmeldung, siehst du vorher, was mitgeht. Über Accanto liest sie nur das Projekt, es wird dabei zu einem Kontakt. Auf GitHub ist sie öffentlich.')),
    part(t('Löschen'),
      t('Löschst du eine Nachricht für alle, verschwindet sie auch bei den anderen, sobald ihre App wieder verbunden ist. Es bleibt ein Hinweis stehen, außer du nimmst sie zurück. Den Datei-Server bittet Accanto, die Datei zu löschen. Der verschlüsselte Umschlag kann bis zu seinem Ablauf noch auf den Relays liegen, und ein Bild, das schon in einer Galerie ist, bleibt dort.'),
      t('Meldest du dich ab, löscht Accanto Schlüssel, Kontakte und Verlauf von diesem Gerät. Deine Bilder bleiben in der Galerie, und auf den Servern bleibt Verschlüsseltes, bis es abläuft oder die Betreiber es entfernen.')),
  ].filter(Boolean);
}
