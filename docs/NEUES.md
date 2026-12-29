Neue Fassung von **Accanto**, dem privaten Chat ohne Konto.

**Im Browser:** https://detlev-funke.github.io/accanto/ (lässt sich als App installieren)
**Android ab Version 10:** `{apk}` unten herunterladen und öffnen (`accanto.apk` ist dieselbe Datei). Android fragt einmal, ob du Apps aus dieser Quelle zulassen möchtest. Über eine ältere Fassung lässt sie sich einfach darüber installieren.

## Neu
- **Bearbeitet, wann?** Halte eine Nachricht gedrückt: Unter den Zeiten fürs Senden und Lesen steht jetzt auch, wann sie bearbeitet wurde, jedes einzelne Mal.
- **Spiele:** Tippst du auf eine Mitteilung wie „Du bist dran“ oder auf eine Einladung, landest du direkt in der Partie statt im Chat.
- **Noch eine Partie:** Tippt ihr beide darauf, landet ihr jetzt in derselben Partie. Bisher entstanden zwei. Dafür braucht ihr beide diese Fassung.
- **Zurück:** Der Zurück-Knopf wandert nicht mehr durch alle Partien, die du unterwegs geöffnet hast.
- **Startseite:** Hinweise wie „4 Partien laufen“ sind jetzt abgerundete Karten, so breit wie „Neue Leute in der Nähe“.
- **Nachrichten im Hintergrund:** Fällt ein Server aus, sieht Accanto jetzt zuverlässig auf allen anderen nach. Vorher konnte in seltenen Fällen eine Nachricht erst später gemeldet werden.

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
SHA-256 des Signaturzertifikats: `{zertifikat}`

## Lizenz
Accanto ist freie Software unter der [GPL-3.0](https://github.com/detlev-funke/accanto/blob/main/LICENSE). Schriften und Verschlüsselungsbibliothek behalten ihre eigenen Lizenzen, die Texte liegen in der APK.
