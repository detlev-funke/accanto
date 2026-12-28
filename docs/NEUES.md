Neue Fassung von **Accanto**, dem privaten Chat ohne Konto.

**Im Browser:** https://detlev-funke.github.io/accanto/ (lässt sich als App installieren)
**Android ab Version 10:** `{apk}` unten herunterladen und öffnen (`accanto.apk` ist dieselbe Datei). Android fragt einmal, ob du Apps aus dieser Quelle zulassen möchtest. Über eine ältere Fassung lässt sie sich einfach darüber installieren.

## Neu
- **Tags mit Unterthemen:** `#politik/china` ordnet sich unter `#politik` ein. Oben im Chat klappen die Unterthemen auf, und `#politik` zeigt alles zusammen
- **Alle Tags auf einen Blick:** Die neue Kachel „Tags“ zeigt sie aus allen Chats von A bis Z
- **Startseite:** Interessen, „Für mich“, Spiele und Tags sind jetzt große Kacheln, darunter Bilder, Links, Dateien und Audio. „Dafür brennen wir“ heißt jetzt „Interessen“
- Neues Symbol: zwei Menschen Schulter an Schulter, in zwölf Farbkombinationen zum Aussuchen. Beim ersten Update kann es einmal vom Startbildschirm verschwinden, dann legst du es aus der App-Übersicht neu ab
- Die Einführung beginnt mit einem Willkommen und erklärt, was „Accanto“ heißt
- **Live-Standort:** Die Karte zeichnet den Weg, den ihr genommen habt, solange ihr teilt. Gespeichert wird er nicht
- **Verlauf nach Monaten:** Im Menü eines Chats steht, in welchem Monat ihr wie viel geschrieben habt. Ein Tipp springt dorthin
- **Neuigkeiten in der App:** Nach einem Update steht einmal auf der Startseite, was neu ist, danach unter „Über Accanto“
- **Kontakt in der Nähe hinzufügen:** Der Code auf dem Bildschirm wechselt nicht mehr, wenn sich beide Handys gleichzeitig finden
- Laufende Partien stehen wieder über den Chats. Ein Tipp führt direkt zum Spiel

## Behoben
- **Videoanruf:** Wer angerufen wird, kann jetzt auch zwischen vorderer und hinterer Kamera wechseln. Bisher fehlte der Knopf dort
- Kommt kein Anruf zustande, sagt Accanto jetzt, woran es meist liegt: Mindestens eine Person muss im WLAN sein
- Weniger Akku im Hintergrund: weniger offene Verbindungen, und nach einem kurzen Wecken schläft Accanto viel schneller wieder ein
- Im Tiefschlaf des Handys wechselte die Bluetooth-Kennung zu selten. Jetzt wechselt sie auch dann etwa alle 15 Minuten

## Gut zu wissen
- Dies ist eine frühe Fassung. Verschlüsselung und Protokoll hat noch niemand Unabhängiges geprüft.
- Getestet auf zwei Samsung-Handys mit Android 13 und 17, darunter Videoanrufe zu zweit. Dort noch nicht geprüft sind unter anderem der Kamerawechsel aus dieser Fassung, Anrufe in Gruppen, das Zurücknehmen von Nachrichten, Statusbilder, das Aufnehmen von Fotos und der Live-Standort unterwegs.
- Nach dem Update gibt es kein Zurück zu einer älteren Fassung ohne Neuinstallation. Leg unter „Einstellungen“ vorher eine Sicherung an. Ohne Sicherung oder notierten Schlüssel ist bei einem verlorenen Handy alles weg.
- Die Karte kommt von OpenFreeMap. Der Kartenserver sieht deine IP-Adresse und ungefähr die Gegend, die du ansiehst, aber nicht, wer wo ist.
- Mit anderen Nostr-Apps kann Accanto nicht schreiben.
- Eine iPhone-App zum Herunterladen gibt es noch nicht, dort geht es im Browser.

## Prüfen
SHA-256 der APK: `{sha256}`
SHA-256 des Signaturzertifikats: `{zertifikat}`

## Lizenz
Accanto ist freie Software unter der [GPL-3.0](https://github.com/detlev-funke/accanto/blob/main/LICENSE). Schriften und Verschlüsselungsbibliothek behalten ihre eigenen Lizenzen, die Texte liegen in der APK.
