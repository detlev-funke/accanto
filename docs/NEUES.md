Neue Fassung von **Accanto**, dem privaten Chat ohne Konto.

**Im Browser:** https://detlev-funke.github.io/accanto/ (lässt sich als App installieren)
**Android ab Version 10:** `{apk}` unten herunterladen und öffnen (`accanto.apk` ist dieselbe Datei). Android fragt einmal, ob du Apps aus dieser Quelle zulassen möchtest. Über eine ältere Fassung lässt sie sich einfach darüber installieren.

## Neu
- **Später senden:** Halte den Senden-Knopf gedrückt (am Rechner: Rechtsklick) und such eine Zeit aus. Die Nachricht wartet auf deinem Gerät und geht von dort raus. Auf Android klappt das auch, wenn Accanto zu ist. Im Browser muss Accanto dafür offen sein. Bilder und Aufnahmen lassen sich noch nicht planen.
- **Lautlos senden:** steckt hinter demselben Knopf. Die Nachricht kommt ohne Ton an, sofern die Gegenseite auch diese Fassung hat.
- **Tagebuch:** Neben dem freien Eintrag gibt es sechs Vorlagen mit Fragen, zum Beispiel „Drei gute Dinge“, „Rückblick“ und „Stimmung“. Auf Wunsch erinnert dich Accanto täglich zu deiner Uhrzeit, solange für den Tag noch nichts dasteht.
- **Gesundheitstagebuch:** unter „Für mich“. Ein Tipp startet zum Beispiel eine Migräne, dazu kommen Stärke, Dauer und Maßnahmen wie ein Triptan und ob es geholfen hat. Eine Auswertung zeigt Tage und Häufigkeit, für den Arzttermin gibt es alles als Text oder Tabelle. Accanto zählt nur und gibt keinen medizinischen Rat.
- **Live mittippen** lässt sich jetzt direkt am Eingabefeld und im Menü des Chats einschalten.
- **Updates direkt in der Android-App:** Accanto sieht höchstens einmal am Tag bei GitHub nach. Gibt es etwas Neues, steht es auf dem Startbildschirm. Die App lädt es, prüft die Signatur, und Android fragt, ob du installieren möchtest. Diese Fassung musst du noch von Hand laden, danach geht es in der App. Abschalten kannst du es unter „Einstellungen“

## Gut zu wissen
- Dies ist eine frühe Fassung. Verschlüsselung und Protokoll hat noch niemand Unabhängiges geprüft.
- Getestet auf zwei Samsung-Handys mit Android 13 und 17, darunter Videoanrufe zu zweit. Dort noch nicht geprüft sind das Update in der App, das Teilen aus anderen Apps und der Text aus langen Sprachnachrichten sowie unter anderem Anrufe in Gruppen, das Zurücknehmen von Nachrichten, Statusbilder, das Aufnehmen von Fotos und der Live-Standort unterwegs.
- Nach dem Update gibt es kein Zurück zu einer älteren Fassung ohne Neuinstallation. Leg unter „Einstellungen“ vorher eine Sicherung an. Ohne Sicherung oder notierten Schlüssel ist bei einem verlorenen Handy alles weg.
- Die Karte kommt von OpenFreeMap. Der Kartenserver sieht deine IP-Adresse und ungefähr die Gegend, die du ansiehst, aber nicht, wer wo ist.
- Mit anderen Nostr-Apps kann Accanto nicht schreiben.
- Eine iPhone-App zum Herunterladen gibt es noch nicht, dort geht es im Browser.

## Prüfen
SHA-256 der APK: `{sha256}`
SHA-256 des Signaturzertifikats: `{zertifikat}`

## Lizenz
Accanto ist freie Software unter der [GPL-3.0](https://github.com/detlev-funke/accanto/blob/main/LICENSE). Schriften und Verschlüsselungsbibliothek behalten ihre eigenen Lizenzen, die Texte liegen in der APK.
