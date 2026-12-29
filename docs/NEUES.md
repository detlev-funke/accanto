Neue Fassung von **Accanto**, dem privaten Chat ohne Konto.

**Im Browser:** https://detlev-funke.github.io/accanto/ (lässt sich als App installieren)
**Android ab Version 10:** `{apk}` unten herunterladen und öffnen (`accanto.apk` ist dieselbe Datei). Android fragt einmal, ob du Apps aus dieser Quelle zulassen möchtest. Über eine ältere Fassung lässt sie sich einfach darüber installieren.

## Neu
- **Partie zurückdrehen:** Unter jedem Spielbrett gibt es jetzt einen Schieber. Damit gehst du die Partie Zug für Zug vor und zurück, auch nach dem Ende. Drückst du den Schieber oder den Knopf für den aktuellen Stand nur an, leuchtet der letzte Zug auf. An der Partie selbst ändert das nichts, und nur du siehst es. Bei Pong gibt es keinen.
- **Im Hintergrund erreichbar:** Accanto meldet Nachrichten jetzt von Anfang an auch dann, wenn es geschlossen ist. Mit diesem Update wird das **einmalig bei allen eingeschaltet**, auch wenn du es vorher ausgeschaltet hattest. Es kostet etwas Akku.
- **Ausschalten:** Das geht direkt in der Daueranzeige „Accanto ist erreichbar“ oder unter „Einstellungen“ → „Benachrichtigungen“. Danach bleibt es aus.
- **Ausblenden:** Stört dich nur die Anzeige, tipp dort auf „Ausblenden“ und schalte sie in den Android-Einstellungen ab. Accanto läuft trotzdem weiter und meldet Nachrichten sofort.
- **Neues auf einen Blick:** Oben in der Statusleiste steht bei einer neuen Nachricht jetzt eine gefüllte Sprechblase, bei reinen Spielzügen und Spieleinladungen die zwei Figuren mit Gamepad. Läuft Accanto nur im Hintergrund, sind dort bloß zwei kleine Umrisse zu sehen.
- **Keine Benachrichtigungen?** Unter „Einstellungen“ → „Benachrichtigungen“ steht jetzt, was sie aufhält, etwa eine fehlende Erlaubnis oder der Energiesparmodus. Ein Tipp führt an die richtige Stelle. Vom Akkusparen nimmt Android Accanto nur aus, wenn du zustimmst; dafür hat die App eine neue Berechtigung.
- **Tags einfügen:** Das # in der Eingabeleiste zeigt deine zuletzt benutzten Tags, ein Tipp setzt einen davon in die Nachricht.
- **Schneller bearbeiten:** Tippst du eine eigene Nachricht an, steht neben den Emojis ein Stift.
- **Schiffe versenken:** Du siehst sofort, ob dein Schuss getroffen hat, und nicht erst nach dem nächsten Zug der anderen Person. Dafür brauchen beide diese Fassung.
- **Bilder kopieren:** Ein Bild lässt sich in die Zwischenablage legen, über langes Drücken, in der Vollbildansicht oder nach dem Auswählen, und in anderen Apps einfügen.
- **Teilen:** Text, Bilder, Dateien und Sprachnachrichten lassen sich auch an andere Apps geben, über „Teilen“ beim langen Drücken oder über „Andere App“ beim Weiterleiten.
- **Noch eine Partie:** Der Knopf steht jetzt oben neben dem Ergebnis statt unter dem Brett.
- **Kontakt entfernt:** Nutzt du Accanto auf mehreren Geräten, konnten in seltenen Fällen Angaben zu den Statusbildern der entfernten Person liegen bleiben. Das räumt Accanto jetzt auf, auch rückwirkend.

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
