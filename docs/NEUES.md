Neue Fassung von **Accanto**, dem privaten Chat ohne Konto.

**Im Browser:** https://detlev-funke.github.io/accanto/ (lässt sich als App installieren)
**Android ab Version 10:** `{apk}` unten herunterladen und öffnen (`accanto.apk` ist dieselbe Datei). Android fragt einmal, ob du Apps aus dieser Quelle zulassen möchtest. Über eine ältere Fassung lässt sie sich einfach darüber installieren.
**Windows 10 und 11:** `Accanto.exe` unten herunterladen und öffnen. Vielleicht warnt Windows, weil das Programm nicht signiert ist, dann hilft „Weitere Informationen“ → „Trotzdem ausführen“.

## Neu
- **Einladungslinks kommen immer an:** Ist Accanto schon in einem anderen Fenster offen, öffnet sich die Einladung dort. Mit „Hier weitermachen“ holst du Accanto in das Fenster, in dem du gerade bist.
- **Einladungen in der Windows-App:** Öffnest du unter Windows einen Einladungslink im Browser, kannst du ihn an die App weitergeben. Dafür muss die neue Windows-App einmal eingerichtet sein.
- **Welches Profil?** Hast du mehrere Profile, fragt Accanto bei einer Einladung zuerst, zu welchem der Kontakt gehören soll.
- **Damit Nachrichten dich erreichen:** Gleich nach dem Einrichten holt Accanto auf Android nacheinander die Freigaben, ohne die Nachrichten im Hintergrund zu spät oder gar nicht ankommen: Mitteilungen, die Ausnahme vom Akkusparen und auf manchen Handys „Autostart“. Wer Accanto schon hat und noch etwas davon braucht, wird einmal gefragt.
- **Vom Hashtag in den Chat:** In einem Thread zeigt ein kleiner Pfeil neben einer Nachricht, dass im Chat noch etwas ohne den Hashtag folgte. Tippe darauf, und du siehst die Stelle im ganzen Gespräch. „Zurück“ bringt dich wieder an dieselbe Stelle im Thread.
- **Mehrere Nachrichten auswählen:** Dafür gibt es jetzt ein Symbol oben im Chat, auf sehr schmalen Displays im Drei-Punkte-Menü. Am linken Rand startet die Auswahl nicht mehr von selbst, und sie endet, sobald du die letzte Nachricht abwählst.
- **Kein markierter Text beim Halten:** Hältst du eine Nachricht für das Menü gedrückt, wird dabei kein Text mehr markiert.
- **Seltener orten:** Für den groben Ort fragt Accanto jetzt höchstens einmal in der Stunde. Bisher geschah das fast jedes Mal, wenn du die App geöffnet hast, und Android zeigte dafür seinen Punkt. Auf Android reicht oft der Ort, den das Handy schon kennt.
- **Einstellungen durchsuchen:** Oben in den Einstellungen gibt es ein Suchfeld. Es findet jeden Schalter, auch über seine Erklärung, und führt dich direkt zur Stelle. „Mein Profil“ und „Über Accanto“ werden mit durchsucht.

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
