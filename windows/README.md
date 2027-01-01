# Accanto für Windows

Ein eigenes Fenster für die Web-Version, das erreichbar bleibt, wenn man es schließt. `Accanto.exe` ist eine einzige Datei von gut 1 MB. Sie läuft unter Windows 10 und 11, ohne dass etwas dazu installiert werden muss.

## Was sie kann

- **Nach dem Schließen weiterlaufen:** Das Fenster verschwindet, Accanto wartet als Symbol neben der Uhr und braucht dann viel weniger Speicher. Ganz beenden geht mit einem Rechtsklick darauf.
- **Mitteilungen** für Nachrichten, Anrufe, Spielzüge und Erinnerungen. Ein Klick führt an die richtige Stelle. Die Zahl der ungelesenen Nachrichten steht am Knopf in der Taskleiste.
- **Tastenkürzel**, die überall funktionieren: eins zeigt und versteckt Accanto, eins schaltet im Anruf das Mikrofon aus und ein. Beide sind ab Werk nicht belegt, man legt sie bei Bedarf in den Einstellungen fest.
- **Mit dem Computer starten**, wenn man es einschaltet: in den Einstellungen oder mit einem Rechtsklick auf das Symbol neben der Uhr. Beides gibt es, sobald Accanto eingerichtet ist.

Einstellungen dazu stehen in der App unter Einstellungen → Auf diesem Computer.

## Einrichten

Datei herunterladen und öffnen. Sie fragt, ob sie sich einrichten soll. Dann kopiert sie sich nach `%LocalAppData%\Programs\Accanto` und legt einen Eintrag im Startmenü an. Administratorrechte braucht sie nicht. Entfernen geht in den Windows-Einstellungen unter Apps.

Für viele Rechner: `Accanto.exe --install` richtet ohne Nachfrage ein, `Accanto.exe --remove --quiet` entfernt das Programm und lässt Schlüssel und Nachrichten liegen. `Accanto.exe --quit` beendet ein laufendes Accanto.

Die Datei ist nicht signiert, deshalb warnt Windows beim ersten Öffnen („Weitere Informationen“ → „Trotzdem ausführen“).

Beim Einrichten meldet sich Accanto bei Windows für Adressen mit `accanto:` an (`HKCU\Software\Classes\accanto`), damit ein Einladungslink aus dem Browser in die App findet. Der Aufruf ist `Accanto.exe --link "accanto:add/…"`. Solche Adressen kann jede Webseite schicken: Was nach `--link` kommt, wird nie als Schalter gelesen, und `Rules.Invite` lässt nur Einladungen durch. Annehmen muss man sie in Accanto immer noch selbst. Läuft Accanto schon, liegt der Link kurz in `einladung.txt` im Datenordner, und die laufende App holt ihn ab.

## Wie sie gebaut ist

Die App lädt https://detlev-funke.github.io/accanto/ in WebView2, dem Browser, den Windows mitbringt. Neue Fassungen von Accanto kommen damit von selbst an, und nach dem ersten Mal startet sie auch ohne Internet. Schlüssel, Kontakte und Nachrichten liegen getrennt vom normalen Browser in `%LocalAppData%\Accanto`.

| Datei | Aufgabe |
| --- | --- |
| `Shell.cs` | Fenster, Symbol neben der Uhr, Aufrufe der Seite |
| `Setup.cs` | Einrichten, Entfernen, Autostart, Bibliotheken auspacken |
| `Rules.cs` | Was ohne Fenster entschieden wird: welche Adressen dazugehören, Tastenkürzel. Geprüft in `test/` |
| `Native.cs` | Aufrufe, die .NET nicht selbst anbietet |
| `../src/platform/desk.js`, `../src/ui/desk.js` | Die andere Seite: Aufrufe und Einstellungen |

- Im Fenster öffnet sich nur Accanto selbst. Links gehen an den normalen Browser, andere Adressen auf demselben Server auch. Nur Accanto darf die App ansprechen.
- Kamera, Mikrofon und Zwischenablage sind für Accanto erlaubt, dafür hat Windows eigene Schalter. Nach Standort und Ordnern wird gefragt. Beim Bildschirmteilen wählt man jedes Mal selbst.
- Adressprüfung und Absturzberichte an Microsoft sind im Fenster ausgeschaltet.
- Einzige Zutat von außen ist die Schnittstelle zu WebView2 von Microsoft (drei kleine Bibliotheken in der Datei). `packages.lock.json` legt die genaue Fassung mit Prüfsumme fest.

## Prozesse und Speicher

WebView2 ist ein vollständiger Edge. Er verteilt sich immer auf mehrere Prozesse, auch bei einer einzigen Seite: Steuerung, die Seite selbst, Grafik, Netzwerk, Speicherzugriff, bei Bedarf Ton und ein Wächter für Abstürze. So reißt ein Absturz nicht alles mit, und die Seite kommt nicht direkt an den Computer heran. Abschalten lässt sich das nicht.

Nach dem Schließen des Fensters läuft die Seite weiter, mit allen Verbindungen. Nur der Speicher schrumpft: Sobald 10 Sekunden nichts los war, räumt die WebView auf (`MemoryUsageTargetLevel`) und Windows bekommt zurück, was gerade niemand braucht (`Rest()` in `Shell.cs`). Nach jeder Nachricht passiert das von Neuem, während eines Anrufs nicht. Außerdem wirft ein Chat, in dem viel angekommen ist, ältere Blasen wieder aus der Anzeige (`paint()` in `src/ui/chat.js`).

Gemessen mit einem Chat mit 600 Nachrichten, alle Prozesse zusammen: offen etwa 500 MB, 45 Sekunden nach dem Schließen etwa 80 MB, eine Minute nach einer neuen Nachricht wieder etwa 80 MB. Geteilte Bibliotheken sind dabei mehrfach gezählt. Prozesse über Browser-Schalter zusammenzulegen spart dann fast nichts mehr und nimmt die Trennung weg, deshalb bleibt es bei den normalen.

## Bauen und ausprobieren

Mit dem .NET SDK ab Version 8, auch unter Linux und macOS:

```sh
windows/build.sh ORDNER                       # → ORDNER/Accanto.exe
dotnet run --project windows/test             # Regeln prüfen
node windows/probe.mjs Accanto.exe ORDNER     # Probelauf unter Windows, mit Bildern
```

Bei jeder Änderung macht GitHub alle drei Schritte (`.github/workflows/windows.yml`). Zum Ausprobieren mit dem Entwicklungsserver: `Accanto.exe --home=http://localhost:8787/ --data=ORDNER`. Andere Adressen als `localhost` nimmt sie nicht an.
