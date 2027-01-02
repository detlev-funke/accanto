# Sprachprobe

Eine kleine App für Android, die eine einzige Frage beantwortet: Lohnt es sich, in Accanto ein eigenes Modell für „Sprachnachricht als Text“ anzubieten? Sie lässt **Parakeet v3** (356 MB) auf dem Handy rechnen und stellt das Ergebnis neben die Erkennung, die Android mitbringt.
Mit Accanto hat sie nichts zu tun: eigener Name, eigene Daten, keine Veröffentlichung. Wer fertig ist, löscht sie.

## So geht’s

Du brauchst ein Handy mit Android 10 oder neuer und 64 Bit, 6 GB Arbeitsspeicher und 1 GB freien Platz. Für den Vergleich mit der eingebauten Erkennung muss es Android 13 oder neuer sein.

1. Auf GitHub, angemeldet: **Actions → Sprachprobe →** der oberste grüne Lauf **→** unten bei „Artifacts“ **sprachprobe.apk** laden, öffnen und die Installation erlauben. Läuft noch keiner, startet ihn „Run workflow“.
2. **Modell laden.** Einmal 356 MB, am besten im WLAN. Bricht es ab, geht es beim nächsten Mal dort weiter.
3. **Datei auswählen** und eine Sprachnachricht nehmen, oder auf **Aufnehmen** tippen und eine halbe Minute reden. Aus anderen Apps geht auch „Teilen → Sprachprobe“.
4. **Vergleichen.** Die App dabei offen lassen.
5. Beide Texte lesen und antippen, welcher besser ist. **Ergebnis teilen** schickt nur die Messwerte; die Texte nur, wenn du das Häkchen setzt.

Bitte fünf verschiedene Nachrichten, eine davon über fünf Minuten lang, und die lange zweimal hintereinander. Andere Apps wie Spiele oder Videos vorher schließen, und das Handy nicht ans Ladekabel hängen.

Aufnahmen und Texte verlassen das Handy nicht. Ins Netz geht die App nur, um das Modell zu laden. Die Aufnahme liegt solange im Zwischenspeicher der App und wird beim Schließen gelöscht, Texte werden gar nicht gespeichert.

## Woran sich die Entscheidung bemisst

Diese Grenzen standen fest, bevor das erste Handy gemessen hat (`core/Result.java`). Gemessen werden soll auf mindestens zwei Handys, darunter ein gewöhnliches mit 6 GB.

| | passt | grenzwertig | zu viel |
|---|---|---|---|
| Rechenzeit je Minute Ton | bis 20 s | bis 40 s | darüber |
| Höchster Speicherbedarf | bis 900 MB | bis 1100 MB | darüber |
| Modell öffnen | bis 5 s | bis 10 s | darüber |
| Erwärmung nach dem Lauf | keine, leicht | mittel | stark |
| Abstürze, oder Android beendet die Erkennung | nie | | einmal genügt |
| Besserer Text bei fünf Nachrichten | mindestens viermal | dreimal | seltener |

- **Alles passt** auf beiden Handys: Accanto bekommt das Modell, abgeschaltet, zum Einschalten und Laden.
- **Etwas ist grenzwertig**, nichts zu viel: nur für Handys ab 8 GB anbieten.
- **Etwas ist zu viel** auf dem Handy mit 6 GB: kein eigenes Modell. Accanto bleibt bei der eingebauten Erkennung.

Warum gerade diese Zahlen: 20 Sekunden je Minute wartet man bei einer Sprachnachricht noch gern, über 40 hört man sie lieber an. Von 6 GB sind auf einem gewöhnlichen Handy meist 2 bis 2,5 GB frei, Accanto selbst braucht einen Teil davon; mit mehr als etwa 1,1 GB räumt Android andere Apps weg.

## Was schon geprüft ist und was nicht

Am Rechner (vier Kerne, x86) mit gesprochenen deutschen Sätzen aus dem frei zugänglichen Datensatz FLEURS: gut fünf Minuten am Stück ergaben 5,4 % falsche Wörter und höchstens 628 MB, das Tempo lag ohne andere Last bei 4,5 s je Minute. Die Fassungen für neuere Handyprozessoren rechnen in einem Emulator richtig.
Nur auf Handys zeigt sich: Tempo, Speicher und Wärme dort, ob Android die Erkennung beendet, das Lesen von Sprachnachrichten aus anderen Apps, das Mikrofon und die eingebaute Erkennung.

Grenzen der Probe: Die eingebaute Erkennung nimmt die Sprache des Handys, Parakeet erkennt die Sprache selbst (25 europäische). Gerechnet wird immer mit vier Kernen. Aufnahmen werden nach 20 Minuten abgeschnitten.

## Für die Entwicklung

- `test.sh` prüft, was ohne Android läuft; mit Bibliothek, Modell und einer PCM-Datei lässt es die Erkennung auf dem Rechner laufen.
- `build.sh` baut ohne Gradle, braucht `ANDROID_HOME` und `ANDROID_NDK_HOME`. whisper.cpp holt es auf einem festen Commit; im Repository liegt nichts davon.
- Der Lauf `sprachprobe.yml` hat keine Geheimnisse, keinen Schreibzugriff und nichts mit dem Release zu tun.
- `core/` ist die Logik ohne Android, `Work` rechnet in einem eigenen Prozess: So lässt sich dessen Speicher messen, und wenn Android ihn beendet, bleibt die App da und sagt es. `BuiltIn` benutzt die eingebaute Erkennung so wie Accanto (`android/…/Speech.java`).
- Lizenzen: `LIZENZEN.md`.
