Neue Fassung von **Accanto**, dem privaten Chat ohne Konto.

**Im Browser:** https://detlev-funke.github.io/accanto/ (lässt sich als App installieren)
**Android ab Version 10:** `{apk}` unten herunterladen und öffnen (`accanto.apk` ist dieselbe Datei). Android fragt einmal, ob du Apps aus dieser Quelle zulassen möchtest. Über eine ältere Fassung lässt sie sich einfach darüber installieren.
**Windows 10 und 11:** `Accanto.exe` unten herunterladen und öffnen. Vielleicht warnt Windows, weil das Programm nicht signiert ist, dann hilft „Weitere Informationen“ → „Trotzdem ausführen“.

## Neu
- **Benachrichtigungen räumen sich auf:** Hast du eine Nachricht oder einen Spielzug in einer Partie angesehen, verschwindet die Mitteilung auf dem Handy. Bisher blieb sie stehen, wenn mit derselben Person noch etwas anderes offen war, zum Beispiel eine zweite Partie.
- **Ruhigerer Kopf im Chat:** Ob jemand online ist, steht dort nur noch unter dem Namen. Der grüne Punkt am Bild bleibt in der Übersicht.
- **Mehr auf einen Blick in der Übersicht:** Neben der Uhrzeit zeigen die Haken, ob deine letzte Nachricht gesendet, zugestellt oder gelesen ist. Neben dem Namen stehen der Status und wann jemand zuletzt da war. Wer gerade online ist, hat den grünen Punkt am Bild, jetzt auch mit gesetztem Status.
- **Umfragen für alle:** Umfragen sind jetzt auch im privaten Profil dabei. Planungs- und Entscheidungspoker sind ein eigenes Modul, das du unter Einstellungen → Module anschaltest.
- **Umfragen im Chat nur ansehen:** Die Karte im Chat zeigt den Stand. Zum Antworten tippst du sie an, so stimmt niemand mehr aus Versehen ab.
- **Eigene Symbole neben dem Textfeld:** Umfrage, Live-Standort, Spiel und gemeinsame Aufgabe haben jetzt je ein eigenes Symbol, sobald ihr Modul an ist. Die Büroklammer ist nur noch für Bilder und Dateien da. Passt auf einem schmalen Handy nicht alles nebeneinander, steht der Rest unter „Mehr“. Lautlos oder später senden geht weiter, wenn du den Senden-Knopf gedrückt hältst. Auch auf breiten Bildschirmen stehen die Symbole jetzt unter dem Textfeld statt weit rechts daneben.
- **Klar, welches Profil:** Hast du mehrere Profile, stehen sie jetzt als Tabs oben auf „Mein Profil“. Name, Status, Profilbild und Statusbilder darunter gehören nur zum gewählten Profil. Ein weiteres fügst du ganz unten hinzu. Im Arbeitsprofil sind Statusbilder anfangs aus, du schaltest sie dort unter „Module“ ein.
- **Seltener orten:** Für den groben Ort fragt Accanto jetzt höchstens einmal in der Stunde. Bisher geschah das fast jedes Mal, wenn du die App geöffnet hast, und Android zeigte dafür seinen Punkt. Auf Android reicht oft der Ort, den das Handy schon kennt.
- **Einstellungen durchsuchen:** Oben in den Einstellungen gibt es ein Suchfeld. Es findet jeden Schalter, auch über seine Erklärung, und führt dich direkt zur Stelle. „Mein Profil“ und „Über Accanto“ werden mit durchsucht.
- **Live mittippen als Modul:** Wer es nicht braucht, schaltet es unter Einstellungen → Module aus. Dann verschwindet das Symbol, und niemand liest mehr mit.
- **Infos zu einem Bild:** In der Vollbildansicht zeigt der Infoknopf oben, wann, wo und womit ein Bild aufgenommen wurde, dazu alle EXIF-Daten. Den Ort öffnest du auf der Karte in Accanto, in Google Maps oder in OpenStreetMap. Diese Daten sind nur dabei, wenn ein Bild als „Original“ verschickt wurde.
- **Live-Standort in anderen Karten:** Tippe unter der Karte auf eine Person, um ihren Ort in Google Maps oder OpenStreetMap zu öffnen.
- **Flüssig tippen beim Hochladen:** Große Dateien und Bilder halten die Eingabe nicht mehr auf.

## Gut zu wissen
- Dies ist eine frühe Fassung. Verschlüsselung und Protokoll hat noch niemand Unabhängiges geprüft.
- Getestet auf zwei Samsung-Handys mit Android 13 und 17, darunter Videoanrufe zu zweit. Dort noch nicht geprüft sind das Chatten in der Partie, die neuen Schriften und Dekorationen, das geplante Senden, das Update in der App, das Teilen aus anderen Apps und der Text aus langen Sprachnachrichten sowie unter anderem Anrufe in Gruppen, das Zurücknehmen von Nachrichten, Statusbilder, das Aufnehmen von Fotos und der Live-Standort unterwegs.
- Wer noch eine ältere Fassung hat, sieht Nachrichten in den neuen Schriften als normale Nachrichten.
- Ab Version 0.1.0.139 kannst du dieses Update in der App laden, ältere Fassungen brauchen die APK von hier.
- Nach dem Update gibt es kein Zurück zu einer älteren Fassung ohne Neuinstallation. Leg unter „Einstellungen“ vorher eine Sicherung an. Ohne Sicherung oder notierten Schlüssel ist bei einem verlorenen Handy alles weg.
- Die Karte kommt von OpenFreeMap. Der Kartenserver sieht deine IP-Adresse und ungefähr die Gegend, die du ansiehst, aber nicht, wer wo ist.
- Mit anderen Nostr-Apps kann Accanto nicht schreiben.
- Eine iPhone-App zum Herunterladen gibt es noch nicht, dort geht es im Browser.

## Prüfen
SHA-256 der APK: `{sha256}`
SHA-256 von `Accanto.exe`: `{sha256exe}`
SHA-256 des Signaturzertifikats: `{zertifikat}`

## Lizenz
Accanto ist freie Software unter der [GPL-3.0](https://github.com/detlev-funke/accanto/blob/main/LICENSE). Schriften und Verschlüsselungsbibliothek behalten ihre eigenen Lizenzen, die Texte liegen in der APK.
