Neue Fassung von **Accanto**, dem privaten Chat ohne Konto.

**Im Browser:** https://detlev-funke.github.io/accanto/ (lässt sich als App installieren)
**Android ab Version 10:** `{apk}` unten herunterladen und öffnen (`accanto.apk` ist dieselbe Datei). Android fragt einmal, ob du Apps aus dieser Quelle zulassen möchtest. Über 0.1.0 lässt sie sich einfach darüber installieren.

## Neu
- **Anrufe:** Sprache und Video zu zweit und in Gruppen bis fünf Personen, direkt von Gerät zu Gerät
- **Live-Standort:** auf einer Karte sehen, wo ihr gerade seid, mit einstellbarem Takt von 5 Sekunden bis 5 Minuten. Die Android-App teilt auch in der Tasche weiter
- **Nachrichten zurücknehmen:** Sie verschwinden bei allen, ohne dass „Nachricht gelöscht“ stehen bleibt. Ältere Fassungen zeigen weiterhin diesen Hinweis
- **Profil- und Statusbilder:** Kontakte sehen sie erst, wenn du es ihnen erlaubst
- **Spiele:** Pong in Echtzeit und Vier gewinnt, dazu Schach, Dame, Schiffe versenken und Tic-Tac-Toe
- **Mehrere Geräte** mit demselben Schlüssel, nur auf Wunsch. Sie gleichen sich auch nach langer Pause wieder ab
- Sprachnachrichten als Text, auf dem Gerät erkannt, sofern dein Handy das kann
- Bewegte GIFs, Vorschläge für Hashtags, alle Suchtreffer auf einmal kopieren
- Listen ohne Obergrenze; Neues in der Liste eines Kontakts erscheint im Chat
- Einstellbar, wie lange Nachrichten auf den Servern liegen, voreingestellt sind zwei Wochen
- Seite „Technikdetails“, überarbeitete Datenschutzerklärung und „Rückmeldung geben“ in der App

## Behoben
- Nach langer Pause blieb der Bildschirm beim Zurückwechseln manchmal leer
- Weniger Akku im Hintergrund: Accanto schläft auch dann, wenn ein Kontakt in Bluetooth-Reichweite ist
- Bilder aus der Fotoauswahl ließen sich auf manchen Handys nicht senden
- Die Ortung hält sich an den eingestellten Takt und schont so den Akku

## Gut zu wissen
- Dies ist eine frühe Fassung. Verschlüsselung und Protokoll hat noch niemand Unabhängiges geprüft.
- Getestet auf zwei Samsung-Handys mit Android 13 und 17. Dort noch nicht geprüft sind unter anderem die beiden ersten Punkte unter „Behoben“, das Zurücknehmen, Anrufe, Gruppen, Statusbilder, das Aufnehmen von Fotos und der Live-Standort unterwegs.
- Nach dem Update gibt es kein Zurück zu 0.1.0 ohne Neuinstallation. Leg unter „Einstellungen“ vorher eine Sicherung an. Ohne Sicherung oder notierten Schlüssel ist bei einem verlorenen Handy alles weg.
- Die Karte kommt von OpenFreeMap. Der Kartenserver sieht deine IP-Adresse und ungefähr die Gegend, die du ansiehst, aber nicht, wer wo ist.
- Mit anderen Nostr-Apps kann Accanto nicht schreiben.
- Eine iPhone-App zum Herunterladen gibt es noch nicht, dort geht es im Browser.

## Prüfen
SHA-256 der APK: `{sha256}`
SHA-256 des Signaturzertifikats: `{zertifikat}`

## Lizenz
Accanto ist freie Software unter der [GPL-3.0](https://github.com/detlev-funke/accanto/blob/main/LICENSE). Schriften und Verschlüsselungsbibliothek behalten ihre eigenen Lizenzen, die Texte liegen in der APK.
