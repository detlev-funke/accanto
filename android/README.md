# Android-Hülle

Dünne App in reinem Java, ohne Gradle, androidx und fremde Pakete. Sie zeigt die Web-App aus dem APK in einer WebView und gibt ihr
Bluetooth, Galerie, Benachrichtigungen und Hintergrundbetrieb. Ab Android 10. Verschlüsselt wird allein im JS-Kern, die Hülle sieht nur Geheimtext und protokolliert keine Inhalte.

## Bauen und installieren

Nötig: JDK 21 oder neuer, Android-SDK mit `build-tools` 35 und `platforms/android-35`.

```sh
ANDROID_HOME=~/Android/Sdk android/build.sh     # → ~/.cache/accanto/accanto.apk (Debug, Wegwerfschlüssel daneben)
adb install -r ~/.cache/accanto/accanto.apk
android/test.sh                                 # Verbindungslogik und Funkformat, ohne Gerät
```

`ACCANTO_OUT` = andere Ausgabedatei. Für eine Veröffentlichung `ACCANTO_KEYSTORE` und `ACCANTO_KEYSTORE_PASS` setzen. Den Schlüssel gut aufheben: Mit einem anderen
lässt sich die App nicht mehr aktualisieren. Die Versionsnummer ist die Zahl der Commits. Ins APK kommen genau die `FILES` aus `sw.js`.

## Release über GitHub

`.github/workflows/android.yml` prüft und baut bei jeder Änderung an der Hülle eine Testfassung. Unter Actions → Android → „Run workflow“ auf `main` entsteht nach der Freigabe ein Release mit signierter APK. Den Text dafür liefert `docs/NEUES.md`; `release.sh` setzt Dateinamen und Prüfsummen ein und bricht ab, wenn die APK nicht mit dem Schlüssel der veröffentlichten App signiert ist. Die APK hängt zusätzlich als `accanto.apk` am Release, deshalb führt <https://github.com/detlev-funke/accanto/releases/latest/download/accanto.apk> immer zur neuesten.

Einmal einrichten: Settings → Environments → `release`, dort „Required reviewers“ und als erlaubten Zweig nur `main`. Als Environment secrets `ACCANTO_KEYSTORE` (die Schlüsseldatei in Base64) und `ACCANTO_KEYSTORE_PASS` eintragen.

## Aufbau

| Datei | Aufgabe |
|---|---|
| `org/accanto/link/` | Verbindungslogik ohne Android: `Link` (Rahmen, Bestätigung, Wiederholung, Lebenszeichen), `Seen`, `Budget`, `PacketStream`, `Beacon` (Kennung in der Dienst-UUID), `Track` (Takt von Standort und Kompass) |
| `Shell` | Einmal je Prozess: WebView, Brücke, Funk. Überlebt das Fenster, solange der Dienst läuft |
| `MainActivity` | Fenster, Ränder, Tastatur, Antworten auf Rückfragen |
| `Symbol` | Farbe des Symbols auf dem Startbildschirm: schaltet zwischen den Einträgen im Manifest um |
| `Due` | Wecker für geplante Nachrichten; startet nach Handy-Neustart und Update den Hintergrunddienst wieder |
| `Update` | neue Fassungen von GitHub laden, prüfen und Android übergeben |
| `Bridge` | Aufrufe und Ereignisse, Gegenstück zu `src/platform/native.js` |
| `Pages`, `Assets`, `Requests`, `Camera` | Was die WebView laden darf; Dateiauswahl, Mikrofon, Kamera |
| `Radio` | Werben, Suchen, Anwählen; stellt alle 10 s den Soll-Zustand her |
| `Central`, `Host`, `Pipe` | Wege: GATT anwählend, GATT annehmend, L2CAP |
| `Keyboard` | GIFs und Bilder aus der Tastatur an die Seite geben (Ereignis `{t:'content', mime, data}`) |
| `Place` | Standort (GPS und „fused“, ohne Play-Dienste) und Blickrichtung; bei verstecktem Accanto nur während des Live-Standorts |
| `Talk` | Während eines Anrufs: Ton über Kopfhörer oder Lautsprecher, Bildschirm an |
| `Small` | Videoanruf im kleinen Fenster (Bild-in-Bild), solange man in einer anderen App ist |
| `Earpiece` | Sprachnachrichten am Ohr: Näherungssensor, Bildschirm aus, Ton aus der Hörmuschel |
| `Speech` | Sprachnachrichten in Text mit der Erkennung auf dem Gerät, ab Android 13 |
| `Tongue` | Nachrichten übersetzen mit dem Übersetzungsdienst des Handys, nur auf dem Gerät, ab Android 12 |
| `Gallery`, `Notes`, `BackgroundService` | Dateien, Benachrichtigungen, Vordergrunddienst |

Zusätzlich zur vereinbarten Schnittstelle: `radio.permit` und `notify.permit` liefern `blocked: true`, wenn Android nicht mehr fragt; `settings {}` öffnet dann die App-Einstellungen.
`reach` (nur Android) sagt, was Mitteilungen im Weg steht: `{notes, battery: free|saving|limited, saver, vibration: {messages, others, nearby, games, calls}}`; `notify.vibrate {kind, rhythm}` ändert den Rhythmus einer Art (Pause, Vibrieren, Pause … in ms, leer = aus). Jede Art hat ihren Benachrichtigungskanal, und weil eine App das Vibrieren an einem bestehenden nicht mehr ändern darf, legt `Notes` dafür einen neuen an und übernimmt den Rest; `reach.free` lässt Android fragen, ob Accanto vom Akkusparen ausgenommen wird, `reach.notes` öffnet die Mitteilungseinstellungen.
`copy.image {mime, job}` legt ein Bild, das vorher mit `gallery.part` herüberkam, in die Zwischenablage. `share.files {files: [{job, name, mime}], text}` öffnet damit das Teilen-Menü. `open.file {job, name, mime}` zeigt eine Datei: Android mit der App dafür (`ACTION_VIEW`), das iPhone in seiner eigenen Vorschau (Quick Look). Auf Android warten die Dateien dafür im Zwischenspeicher (`Handed`), höchstens einen Tag, in der Zwischenablage immer nur die letzte.
`notify` liefert `{shown}`; `kind` (`messages`, `others`, `nearby`, `games`) wählt den Kanal; `answer` und `key` ergeben einen Knopf darin, er meldet `answer {key}` an die Seite, ohne die App zu öffnen; `game: true` zeigt die Figuren mit Gamepad statt der Sprechblase. Fehlercodes des Funks: `unseen`, `full`, `timeout`, `failed`, `stopped`, `closed`, `refused`.

**Standort:** `place.start {rough, pace, fine}` → `{ok, blocked}`, fragt nötigenfalls nach dem Recht; Fehlercode `off`, wenn der Standort ausgeschaltet ist. `place.stop {}`. Bis dahin kommen
`{t:'place', lat, lon, acc, at}` alle 2 bis 5 s bei Bewegung (im Stehen seltener) und `{t:'heading', deg}` höchstens 5 je Sekunde; vor dem ersten Standort zeigt `deg` nach magnetisch Nord.
Mit `pace` (Sekunden) geht es in diesem Takt auch bei verstecktem Accanto weiter: Dann läuft der Hintergrunddienst mit dem Typ Standort und eigener Daueranzeige. Zu sehen ortet die App im selben Takt, aber mindestens alle 15 Sekunden, mit `fine` (Kompass) alle 2. Ohne `pace` ruht die Ortung, sobald die App nicht zu sehen ist.

**Anrufe:** Alles Wesentliche macht die WebView (WebRTC). `ring {tag, title, text, path}` meldet auf dem Kanal „Anrufe“ mit dem Rufton des Handys, bis `notify.clear {tag}` kommt, höchstens 50 s; Lautlos und „Bitte nicht stören“ gelten dort von selbst.
`quiet {}` → `{quiet}` sagt der offenen App, ob sie still klingeln soll. `call {on}` schaltet auf `MODE_IN_COMMUNICATION`, wählt Bluetooth- oder Kabel-Kopfhörer, sonst den Lautsprecher, hält den Bildschirm an und
gibt dem Vordergrunddienst den Typ Mikrofon, damit der Ton im Hintergrund weiterläuft. Danach und wenn die Seite verschwindet, gilt wieder der alte Stand. Die Kamera geht aus, sobald man die App verlässt, und beim Zurückkehren wieder an, außer es gibt ein kleines Fenster:
`call.small {on, w, h, muted, mic, end}` meldet an, dass ein Videoanruf beim Verlassen der App als Bild-in-Bild weiterläuft (`w`, `h`: Seitenverhältnis, `mic`, `end`: Beschriftung der Knöpfe). Ab Android 12 öffnet es das System von selbst, davor `onUserLeaveHint`. Ereignisse: `{t:'small', on}` und `{t:'press', key: 'mic'|'end'}`. Im kleinen Fenster gilt die App als nicht sichtbar (`visible: false`), damit Nachrichten weiter gemeldet und nicht als gelesen gewertet werden. Mit `on: false` geht das Fenster zu.

**Sprachnachrichten am Ohr:** `ear.watch {on}` heißt, dass etwas spielt; dann kommt `{t:'near', on}`, sobald das Handy ans Ohr kommt oder wieder weg ist (nicht bei Kopfhörern, nicht im Anruf, nicht bei verstecktem Accanto).
`ear.start {job, speed}`, dann `ear.feed {job, data, last}` mit 16 Bit, 16 kHz, mono, spielt über die Hörmuschel. `ear.stop {job}` → `{at}` in Sekunden Ton (−1: läuft nicht mehr). War alles zu hören oder braucht ein Anruf oder eine andere App den Ton, kommt `{t:'ear', job, played, at}`.

**Sprachnachrichten in Text:** `speech.info {langs}` → `{load, langs: [{id, state}]}` oder null, wenn das Gerät es nicht kann (`langs` leer: Es verrät seine Sprachen nicht). `speech.start {job, lang}` fragt nötigenfalls nach dem Mikrofon,
weil Android das Recht auch für fertigen Ton verlangt. Dann `speech.feed {job, data}` mit 16 Bit, 16 kHz, mono, `speech.end {job}` → `{text}`, `speech.stop {job}`; unterwegs `{t:'speech', job, text}`. `speech.load {lang}` lässt Android ein Sprachpaket laden
→ `{state: 'ready'|'later'}`, unterwegs `{t:'speechLoad', percent}`. Fehlercodes: `lang` (Sprachpaket fehlt), `mic`, `stopped`, `failed`. Hört die Erkennung mittendrin auf, liest eine neue an derselben Stelle der Leitung weiter.

**Übersetzen:** `translate.info {to}` → `{load: 'settings'|'', langs: [{id, state: 'ready'|'missing'}]}` oder null, wenn das Handy es nicht kann. `translate.detect {text}` → `{lang, sure}` oder null. `translate.run {job, from, to, texts}` → `{texts}` in derselben Reihenfolge,
`from` so geschrieben wie in `info`; `translate.stop {job}`. `translate.settings {}` öffnet die Einstellungen des Dienstes, nur dort gibt es Sprachpakete. Fehlercodes: `lang` (Sprachpaket fehlt), `stopped`, `failed`. Ein Recht braucht es dafür nicht.

**App-Sperre:** `lock.able` → `{able}`, ob das Handy eine eigene Sperre hat. `lock.ask {title}` zeigt Androids Abfrage mit Fingerabdruck, Gesicht oder Code → `{ok}`, abgebrochen ist `false`, Fehlercode `lock`. `lock.cover {on}` verbirgt das Bild in der App-Übersicht
(ab Android 13 nur dort, davor mit `FLAG_SECURE`, das auch Bildschirmfotos verbietet) und wird für den nächsten Start gemerkt. `lock.leave` legt die App weg. `visible` trägt `busy`, wenn Accanto selbst eine andere Ansicht geöffnet hat, etwa die Kamera.

## Funkformat

**Werbung** (verbindbar, klassisch, 27 von 31 Byte): Flags 3 + Service-Daten 2 + 16 + 6. UUID `0eeb99de-80d8-4787-9bca-eb828c5dd721`, Inhalt die 6-Byte-Kennung. Kein Name.
Eine UUID-Liste passt nicht mehr daneben. Sie steht in der Scan-Antwort (18 Byte): dieselbe UUID, deren letzte 6 Byte die Kennung sind, also `0eeb99de-80d8-4787-9bca-<Kennung>`.
iPhones können keine Service-Daten werben und senden nur diese UUID. Die Suche hat deshalb zwei Filter: Service-Daten und UUID mit Maske. Jede neue Kennung ist eine neue Werbung mit neuer zufälliger Geräteadresse; die alte endet, sobald die neue läuft.

**GATT:** ein Dienst (dieselbe UUID) mit einem Kanal `b503b529-0113-4355-9fa6-e4dfa9f5a186`: Schreiben hin, Benachrichtigen zurück, MTU bis 517.

**Pakete** (erstes Byte = Art, Zahlen mit dem höchsten Byte zuerst):

| Art | Inhalt |
|---|---|
| 1 HELLO | Fassung (1), Zufall (8), eigener L2CAP-Kanal (2, 0 = keiner). Der Anwählende beginnt, der andere antwortet |
| 2 DATA | Stelle im Strom (4), Daten |
| 3 ACK / 4 NAK | lückenlos empfangen bis (4); NAK: ab dort noch einmal |
| 5 PING / 6 PONG | Lebenszeichen nach 8 s Stille, nach 25 s gilt die Verbindung als tot; bleibt eine Bestätigung 3,5 s aus, sofort |
| 7 WANT | „Ich habe viel zu senden, wähl bitte meinen L2CAP-Kanal an“ |
| 8 BYE | aufgelegt |
| 9 JOIN | erstes Paket auf L2CAP: Zufall aus dem HELLO der Gegenseite |
| 10 SLOW | „Mein schneller Weg ist weg, leg deinen auch weg“ |

Der Strom ist eine Folge von Rahmen `[Länge:4][Daten]`, 1 Byte bis 256 KiB. Höchstens 8 KiB (L2CAP: 64 KiB) sind unbestätigt unterwegs. Weil jedes Paket seine Stelle nennt, schaden Verlust, Dopplung und
der Wechsel des Weges mitten im Rahmen nicht. Ab 8 KiB Rückstand kommt L2CAP dazu (Pakete dort als `[Länge:2][Paket]`); fällt es aus, geht es über GATT weiter.
Über L2CAP gehen nur Daten ab 8 KiB Rückstand. Kleine Nachrichten und Bestätigungen bleiben immer auf GATT, denn ein L2CAP-Kanal kann auf einer Seite unbemerkt tot sein. Kommt dort 2 s lang keine Bestätigung, wird er aufgegeben.

**Wenn eine Richtung verstummt.** Auf S20 und S24 kam nach dem Ausschalten des WLANs von diesem Handy oft nichts mehr drüben an, obwohl Android jedes Paket als gesendet meldet und die Verbindung steht. Deshalb:
- Bei jedem Netzwechsel fragt das Handy dreimal nach (`Link.probe`, 0,2 / 2 / 4,5 s danach). Ohne Antwort in 1,5 s legt es auf und wählt selbst neu, egal wer die kleinere Kennung hat.
- Nach jeder angenommenen Verbindung wirbt es unter einer neuen Funkadresse. Eine Anwahl an die alte landet bei Android auf der alten, womöglich toten Verbindung.
- `cancelConnection` trennt eine angenommene Verbindung nur, wenn der Server sie vorher mit `connect` beansprucht hat.

Alles auf einmal, von allen angeschlossenen Handys in einer Zeitleiste: `node dev/protokoll.mjs 10` (letzte 10 Minuten), `node dev/protokoll.mjs 10 Post Nähe` (nur diese Bereiche), `node dev/protokoll.mjs leeren` vor einem Versuch. Nur Debug-Fassungen.

Protokoll: `adb logcat -s AccantoFunk`, mit einzelnen Paketen nach `adb shell setprop log.tag.AccantoFunk VERBOSE` (Paketarten wie in der Tabelle, `Art/Länge`).
Grenzen: 6 Verbindungen, davon 4 eingehende; je Verbindung 4 MiB Warteschlange und 1000 Rahmen je Sekunde.

`test/funkformat.txt` ist ein Mitschnitt aller Pakete eines festen Gesprächs. Java und Swift (`ios/Link`) müssen ihn Byte für Byte erzeugen; `android/test.sh --neu` schreibt ihn neu, wenn sich das Format ändern soll.

Wählen sich zwei gleichzeitig an, entstehen zwei Verbindungen. Welche bleibt, entscheidet der JS-Kern, denn nur er weiß, wer dahintersteckt.

## Nur auf echten Geräten prüfbar

Funk, Rechte-Dialoge, Ränder und Tastatur, Hintergrundbetrieb. Am besten mit zwei Handys verschiedener Hersteller, eines davon mit Android 10 oder 11:

- [ ] Start, Hell/Dunkel umschalten, Drehen: Gespräch bleibt stehen, nichts liegt unter Leisten oder Tastatur
- [ ] Zurück schließt Blatt und Bild, dann geht es eine Ebene nach oben (Partie → Chat → Übersicht), zuletzt geht die App in den Hintergrund; ebenso, wenn eine Mitteilung die geschlossene App direkt in eine Partie öffnet
- [ ] Einladungslink aus einer anderen App öffnet Accanto (Android 12+: erst unter „Standardmäßig öffnen“ freigeben)
- [ ] Sprachnachricht abspielen und ans Ohr halten: Lautsprecher sofort still, Ton in der Hörmuschel, Bildschirm aus, Lautstärketasten wirken; wieder weg: geht laut an derselben Stelle weiter. Auch mit 2×, bis zum Ende am Ohr, mit Bluetooth- und Kabel-Kopfhörern (schaltet nicht um), mit einem Anruf mittendrin; danach spielt Musik wie vorher
- [ ] Bilder wählen, Sprachnachricht, QR-Code scannen, Bild in „Bilder/Accanto“, PDF in „Downloads/Accanto“
- [ ] Foto aufnehmen und senden: liegt einmal in „Bilder/Accanto“. In der Kamera abbrechen, das Bildblatt schließen, das Recht ablehnen: Dort bleibt nichts, und die App erklärt das fehlende Recht
- [ ] In der Tastatur ein GIF aussuchen (Gboard, Samsung): Das Sendeblatt öffnet sich, das GIF kommt bewegt an
- [ ] Flugmodus an, Bluetooth an: Handys finden sich, Text und großes Bild kommen in beide Richtungen an (`adb logcat -s AccantoFunk`)
- [ ] Bluetooth aus und an, 50 m weggehen und wiederkommen, eine App hart beenden: Verbindung kommt von selbst zurück
- [ ] Nach langer Pause: App offen lassen, Bildschirm aus, nach 5 Minuten eine Nachricht schicken lassen, erst nach weiteren Minuten zurückwechseln: Der Chat steht sofort da, kein leerer Schirm; ebenso über die Benachrichtigung
- [ ] Akku: zwei Handys mit bekanntem Kontakt nebeneinander, Bildschirm aus, eine Stunde warten: `dumpsys batterystats --charged org.accanto.app` zeigt kaum Weckrufe und keine Bluetooth-Suche; dasselbe über Mobilfunk
- [ ] Wecker im Tiefschlaf: Bildschirm aus, `dumpsys deviceidle force-idle`, eine Stunde warten: „wirbt als …“ wechselt etwa alle 11 bis 19 Minuten, und nach „Seite schläft“ gibt es keinen WebView-Prozess mehr. Danach `dumpsys deviceidle unforce`
- [ ] Statusleiste: Daueranzeige zeigt kleine Umrisse, eine neue Nachricht eine gefüllte Sprechblase, ein Spielzug allein die Figuren mit Gamepad; beides getrennt in der Liste, die Daueranzeige nicht auf dem Sperrbildschirm
- [ ] Nachricht bei gesperrtem Bildschirm: Handy vibriert und klingt; lautlos gesendet: weder noch. Nach dem Update von 0.2.0.209 sind ein selbst gewählter Ton und abgeschaltete Mitteilungen noch so eingestellt. Je Art einen Rhythmus wählen, einen eigenen klopfen (das Handy vibriert beim Drücken mit) und „Aus“, auch das Vibrieren in den Android-Einstellungen abschalten: Accanto zeigt danach das Richtige, der gewählte Ton bleibt. Kontakt, Gruppe, Spielzug und Anruf vibrieren verschieden, der Anruf wiederholt seinen Rhythmus
- [ ] „Ausblenden“ in der Daueranzeige: öffnet die Einstellung des Kanals; dort abgeschaltet ist die Anzeige weg, Nachrichten kommen weiter sofort
- [ ] Handy neu starten und entsperren, Accanto nicht öffnen: Die Daueranzeige erscheint, eine Nachricht wird gemeldet. Ebenso nach einem Update. Nach „Ausschalten“ bleibt beides aus
- [ ] „Im Hintergrund erreichbar“: App wegwischen, Bildschirm 30 min aus; Nachricht über Bluetooth und Relay wird gemeldet, Antippen öffnet das Gespräch
- [ ] Lagerfeuer auf beiden Handys anzünden (Konten ohne gemeinsamen Kontakt): Funke erscheint in wenigen Sekunden, wandert beim Weggehen nach außen, beidseitiges Winken verbindet binnen einer Minute
- [ ] „Benachrichtigungen“ in den Einstellungen: Mitteilungen in Android verbieten, Akkunutzung einschränken, Energiesparmodus an. Jedes Mal steht das Passende da, führt an die richtige Stelle und verschwindet danach
- [ ] Lagerfeuer mit drei und mehr Handys: alle sehen sich, Akku nach einer Stunde vergleichen, Bild ruckelt nicht
- [ ] Kennungswechsel nach 15 min trennt nichts; nRF Connect zeigt danach eine neue Adresse und keinen Namen
- [ ] Bluetooth-Recht in den Einstellungen entziehen: App erklärt es, statt abzustürzen
- [ ] Live-Standort draußen: Karte, Entfernung und Richtung stimmen, im Kompass auch quer gehalten
- [ ] Bilder über „Bilder“ aussuchen, eines und mehrere, PNG und JPG, auf jedem Testhandy: Alle fünf Stufen zeigen eine Größe, das Senden klappt. „Datei“ und Profilbild ebenso
- [ ] Live-Standort bei offener Karte: In `dumpsys location` steht nach 20 Sekunden der eingestellte Takt (höchstens 15 Sekunden), beim Kompass 2 Sekunden
- [ ] Live-Standort mit dem Handy in der Tasche (Bildschirm aus, 20 Minuten gehen): Das andere Handy sieht den Weg im eingestellten Takt; „Du teilst deinen Standort“ steht in den Benachrichtigungen und verschwindet samt Standortzeichen nach „Nicht mehr teilen“ und nach Ablauf der Zeit; ebenso mit „Im Hintergrund erreichbar“ aus und an
- [ ] Standort in den Schnelleinstellungen aus: Die App erklärt es; nach dem Einschalten und Zurückkehren geht es weiter. Ebenso mit nur ungefährem Standort
- [ ] Anruf bei ausgeschaltetem Bildschirm („Im Hintergrund erreichbar“ an): klingelt, Antippen öffnet den Anruf, Klingeln endet beim Auflegen drüben; ebenso auf lautlos
- [ ] Im Anruf: Lautsprecher, Bluetooth- und Kabel-Kopfhörer im laufenden Gespräch an- und abstecken, kein Echo; danach spielt Musik wieder wie vorher
- [ ] Gruppenanruf zu fünft: Wärme, Akku, Ton und Bild über WLAN und Mobilfunk
- [ ] Anruf über Mobilfunk auf beiden Seiten, Wechsel zwischen WLAN und Mobilfunk mitten im Gespräch; App verlassen: Ton läuft weiter, Kamera geht aus und kommt wieder
- [ ] Videoanruf, dann Home-Geste, Home-Taste, andere App über eine Benachrichtigung (Android 10/11 und ab 12): Das kleine Fenster erscheint, drüben läuft das Bild weiter. Mikrofon und Auflegen im Fenster; Antippen macht es wieder groß, ohne dass die Kamera flackert; Wegwischen lässt den Ton laufen und schaltet die Kamera aus. Legt die andere Person auf, verschwindet das Fenster, und Accanto öffnet sich danach normal. Bildschirm sperren und entsperren. Neue Nachricht währenddessen wird gemeldet
- [ ] „Als Text“ an einer kurzen und einer Aufnahme über zwei Minuten mit Pausen (Android 13 oder neuer): nichts fehlt, Zwischentext erscheint, Abbrechen wirkt sofort, das Mikrofonzeichen bleibt aus. Dasselbe im Flugmodus
- [ ] „Als Text“ in einer Sprache ohne Sprachpaket: laden, danach geht es von selbst weiter. Mikrofonrecht ablehnen: Die App erklärt es. Unter Android 12 fehlt der Knopf
- [ ] Mit einem iPhone: siehe Prüfliste in `ios/README.md`

## Links
Einladungslinks (`https://detlev-funke.github.io/accanto/#/add/…`) öffnet Android ab Version 12 im Browser, solange sie niemand unter „Standardmäßig öffnen“ für Accanto freigibt.
Selbst bestätigen könnte die App die Adresse nur über eine Datei an der Wurzel von `detlev-funke.github.io`; das ist mit Absicht nicht so, dort laufen auch andere Projekte.
Stattdessen fragt die Webversion, womit es weitergehen soll, und hilft beim Installieren (`src/ui/in-app.js`).
