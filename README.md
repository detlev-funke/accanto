# Accanto

Privater Chat als installierbare Web-App (PWA). Öffentliche [Nostr](https://nostr.com)-Server dienen als verschlüsselte Briefkästen.
Kein npm-Paket, kein Build-Schritt: Die Dateien im Repo sind die App.

**Kann:** Einzel- und Gruppenchats · Hashtags als Threads, auch mit Unterthemen (`#politik/china`) · Schriftstile je Nachricht (Mittelerde, glühende Ringschrift und eine lesbare Fassung davon, Schwung, Sütterlin, Technik, Herzlich) ·
Bilder in fünf Qualitätsstufen, GIFs, Sprachnachrichten (auf Wunsch als Text, auf dem Gerät erkannt), Dateien (alles verschlüsselt) · Antworten, Bearbeiten, Löschen für alle, Zurücknehmen ohne Spur im Chat, Reaktionen ·
Emojis und Emoticons · Teilwort-Suche · Übersichten für Bilder, Links, Dateien, Audio · empfangene Bilder direkt in den Galerie-Ordner ·
Video- und Sprachanrufe mit Kontakten und in Gruppen bis fünf Personen, direkt von Gerät zu Gerät, auf Wunsch mit Latenz, Datenraten und Datenmenge ·
Pong, Schach, Dame, Vier gewinnt, Schiffe versenken und Tic-Tac-Toe zu zweit · To-dos und Tagebuch ·
auf Wunsch mehrere Geräte mit einem Schlüssel (Kontakte, Gruppen, To-dos, Tagebuch und Notizen gleichen sich verschlüsselt ab).

**Live-Standort:** Teile für eine begrenzte Zeit, wo du bist. Der Chat sieht dich live auf der Karte oder im Kompass, in dem Takt, den du einstellst. Dauerhaft kannst du einzelnen Kontakten deine ungefähre Gegend zeigen, dann steht dort „etwa 500 km entfernt“.
**Dreißig Sprachen:** Albanisch, Belarussisch, Bulgarisch, Dänisch, Deutsch, Englisch, Estnisch, Finnisch, Französisch, Griechisch, Italienisch, Katalanisch, Kroatisch, Lettisch, Litauisch, Mazedonisch, Niederländisch, Norwegisch, Polnisch, Portugiesisch, Rumänisch, Russisch, Schwedisch, Slowakisch, Slowenisch, Spanisch, Tschechisch, Türkisch, Ukrainisch, Ungarisch. Accanto startet in der Sprache des Geräts. Mitmachen: [docs/SPRACHEN.md](docs/SPRACHEN.md).

**In der Android-App außerdem:** Chatten über Bluetooth ohne Internet und Menschen in der Nähe finden: Mach dich auf dem Startbildschirm für eine Weile sichtbar, dann stehen andere, die das auch tun, ohne Namen in der Liste oder als Funken am Lagerfeuer.
Ihr seht nur, welche groben Bereiche wie Musik oder Sport ihr teilt, und lernt euch erst kennen, wenn beide winken. Dann schreibt ihr euch über Bluetooth, und erst wenn beide es im Chat antippen, tauscht ihr eure Nostr-Kontakte aus. Wer mag, zeigt seine genauen Kategorien schon vorher allen in der Nähe. Wofür du brennst, Tätigkeiten, Orte, Bücher, sammelst du auf einer Liste, die nur deine Kontakte sehen.

**Unsichtbar:** Dein Schlüssel und dein Name stehen auf keinem Server. Jedes Kontaktpaar und jede Gruppe hat eine eigene geheime Adresse.
Schreiben kann dir nur, wer eine Einladung (QR-Code oder Link) von dir hat, und jede Einladung lässt sich einzeln zurückziehen.
Der Preis: Mit anderen Nostr-Apps geht es nicht zusammen.

## Starten

```sh
npm run dev   # http://localhost:8787 – mit eigenem Test-Relay und Test-Datei-Server, Daten nur im RAM
npm test
```

Für echte Geräte die Dateien auf irgendeinen statischen **HTTPS**-Webspace legen (z. B. GitHub Pages, auch in einem Unterordner).
GitHub Pages: Settings → Pages → „Deploy from a branch“, Branch wählen, Ordner `/ (root)`. Jeder Push auf den Branch aktualisiert die App.
Mikrofon, Kamera, Installation und Galerie-Ordner funktionieren im Browser nur über HTTPS.

## Grenzen im Browser

| Thema | Stand |
|---|---|
| Empfangene Bilder in die Galerie | Chrome/Edge (Android, Desktop): automatisch in einen einmal gewählten Ordner. iPhone und Firefox: einzeln über „Sichern“ – Browser dürfen dort nicht selbst in die Fotos schreiben. |
| Bluetooth | Nur in der Android-App: Browser können Bluetooth-Geräte nur suchen, nicht selbst gefunden werden. |
| Mehrere Geräte | Muss in den Einstellungen eingeschaltet werden, vorher bleibt alles Eigene auf dem Gerät. Server heben Nachrichten nur eine Weile auf (Vorgabe zwei Wochen, einstellbar). War ein Gerät länger aus, holt es sich das Fehlende von einem anderen eigenen Gerät, sobald dort Accanto läuft. Was auf einem Gerät gelesen ist, gilt auf allen. |
| Benachrichtigungen | Nur solange die App offen ist (Zähler). Die Android-App meldet Nachrichten auch im Hintergrund. |
| Anrufe | Gehen direkt von Gerät zu Gerät, in Gruppen mit höchstens fünf Personen, jede mit jeder verbunden: Das eigene Bild geht dann mehrfach hinaus. Mindestens eine Person muss dafür im WLAN sein, zwischen zwei Handys im Mobilfunk klappt es meist nur mit einem eigenen TURN-Server (Einstellungen). Klingeln kann es nur, solange die App offen ist, in der Android-App auch im Hintergrund. |
| Löschen, Zurücknehmen und Bearbeiten für alle | Accanto hält sich daran. Eine veränderte App könnte Nachrichten trotzdem behalten. |

## Android-App

`android/` ist eine dünne Hülle in reinem Java ohne Fremdpakete. Sie zeigt dieselben Dateien und bringt Bluetooth, Galerie und Benachrichtigungen dazu.
Bauen, Funkformat und Prüfliste für echte Handys: [android/README.md](android/README.md).

`ios/` ist dieselbe Hülle für das iPhone in Swift, bisher nur im Simulator geprüft, siehe [ios/README.md](ios/README.md). `src/core` kennt weder DOM noch Browser, die Brücke zu den Hüllen steckt in `src/platform/native.js`. Details: [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md).

## Mitreden

Fehler und Wünsche: in der App unter „Über Accanto“ → „Rückmeldung geben“, oder direkt als [Issue](https://github.com/detlev-funke/accanto/issues/new/choose). In der App geht es auch ohne GitHub-Konto, verschlüsselt an das Projekt; so meldest du bitte auch Sicherheitslücken. Wünsche anderer kannst du mit 👍 unterstützen.

## Lizenz

Copyright (C) 2026 The Accanto Authors. Accanto ist freie Software unter der [GNU General Public License, Version 3](LICENSE) (GPL-3.0-only), ohne jede Gewährleistung.
Wer eine veränderte Fassung weitergibt, muss auch deren Quelltext unter dieser Lizenz weitergeben. Fremde Bestandteile behalten ihre eigenen Lizenzen:

## Fremde Bestandteile (eingecheckt)

`vendor/noble` – auditierte Kryptografie von Paul Miller, MIT (`dev/vendor.sh` holt sie neu) · Schriften: [fonts/LIZENZEN.md](fonts/LIZENZEN.md) ·
Emoji-Namen: Unicode CLDR über emojibase-data, MIT.
