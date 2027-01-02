# iPhone-Hülle

Dünne App in Swift, nur mit Apples eigenen Bibliotheken, ab iOS 16. Sie zeigt die Web-App aus dem App-Paket in einer WKWebView und gibt ihr Bluetooth, Fotos, Benachrichtigungen, Standort und
einen QR-Leser. Die Brücke ist dieselbe wie in `android/`. Verschlüsselt wird allein im JS-Kern, die Hülle sieht nur Geheimtext und protokolliert keine Inhalte.

**Stand:** Verbindungslogik und Funkformat sind unter Linux getestet. Auf einem echten iPhone lief die App noch nie; ob sie baut und startet, zeigt der Ablauf „iPhone“ auf GitHub.

## Was man braucht

| Ziel | Mac | Apple-Konto |
|---|---|---|
| Prüfen, ob es baut, und ein Bild sehen | nein, GitHub baut (`.github/workflows/ios.yml`) | nein |
| Auf dem eigenen iPhone ausprobieren | nein, siehe „Ohne Mac“; bequemer mit Xcode ab 26 | kostenlos; höchstens 3 Geräte, nach 7 Tagen neu aufspielen |
| An andere verteilen (TestFlight, App Store) | ja | Apple Developer Program, 99 USD im Jahr |

Eine Datei zum Antippen und Installieren wie das APK gibt es für iPhones nicht.

**Ohne Mac:** Der Ablauf „iPhone“ auf GitHub legt `accanto-iphone-ohne-signatur` ab (darin `Accanto.ipa`). Unter Windows signiert sie ein Programm wie Sideloadly mit einer Apple-ID und spielt sie per Kabel auf.
Danach auf dem iPhone unter „Einstellungen > Allgemein > VPN & Geräteverwaltung“ der Apple-ID vertrauen und unter „Datenschutz & Sicherheit“ den Entwicklermodus einschalten. Zum Auffrischen darüber installieren, sonst sind die Daten weg.

## Bauen

```sh
ios/test.sh                               # Verbindungslogik; geht auch unter Linux mit Swift
ios/build.sh                              # für den Simulator, ohne Signatur
ios/simulator.sh <Accanto.app> <Ordner>   # startet sie zweimal, prüft die Selbstauskunft, macht Bilder
ACCANTO_TEAM=ABCDE12345 ios/build.sh iphone
ios/build.sh datei                        # Accanto.ipa ohne Signatur
```

Fürs eigene iPhone am einfachsten: `ios/Accanto.xcodeproj` öffnen, unter „Signing & Capabilities“ das eigene Team wählen, iPhone anstecken, Entwicklermodus einschalten, Start drücken.
Ist die Kennung `org.accanto.app` vergeben, dort eine eigene eintragen (in `build.sh`: `ACCANTO_BUNDLE`). Das Team nicht einchecken.

Die Projektdatei ist von Hand geschrieben und lesbar. Neue Dateien in `App/` und `Link/Sources/` nimmt Xcode von selbst auf. Ins Paket kommen genau die `FILES` aus `sw.js` (`web.sh`).

## Aufbau

| Datei | Aufgabe |
|---|---|
| `Link/` | Verbindungslogik ohne UIKit und CoreBluetooth als Swift-Paket mit Tests; Gegenstück zu `org/accanto/link` |
| `App/App`, `Shell` | Start und Fenster; das Dauerhafte: WebView, Brücke, Funk, Standort |
| `App/Bridge` | Aufrufe und Ereignisse, Gegenstück zu `src/platform/native.js` |
| `App/WebFiles` | liefert die Web-App unter `accanto://accanto.localhost/` |
| `App/Radio`, `Central`, `Host`, `Pipe` | Werben, Suchen, Anwählen; GATT in beide Richtungen, L2CAP |
| `App/Place`, `Gallery`, `Notes`, `Scanner` | Standort, Fotos und Dateien, Benachrichtigungen, QR-Code |
| `App/Earpiece` | Sprachnachrichten am Ohr über die Hörmuschel, Aufrufe wie bei Android (`ear.*`) |
| `App/Dictation` | Sprachnachrichten in Text, nur mit der Erkennung auf dem iPhone; `Link/…/Pieces` schneidet und setzt zusammen |
| `App/Scribe` | dasselbe mit der Erkennung ab iOS 26, samt Sprachpaketen; `Link/…/Ways` wählt zwischen den Erkennungen |
| `App/Tongue` | Nachrichten übersetzen mit dem Translation-Framework, ab iOS 18 |
| `App/Probe` | nur im Debug-Bau: Selbstauskunft für `simulator.sh` |

Unterschiede zur Android-Brücke: `qr.scan {}` → `{text}` (null bei Abbruch) und `qr.stop {}`, weil Safari keinen BarcodeDetector hat. `seen.rssi` kann null sein. `background` behält nur bestehende Verbindungen (siehe unten).

**Eigene Adresse.** WebKit behandelt Seiten aus einem `WKURLSchemeHandler` ab iOS 16 als sicheren Kontext; das ist Voraussetzung für Mikrofon, `crypto.subtle` und `navigator.locks`. Die Adresse braucht einen
Hostnamen, sonst scheitert die Aufnahme, und er darf nicht genau `localhost` heißen, weil die Seite dann den Entwicklungsserver sucht. `simulator.sh` prüft das alles samt IndexedDB über einen Neustart hinweg.

**Sprachnachrichten.** iPhones nehmen AAC in MP4 auf, das spielt Chrome ab. Android nimmt ebenfalls AAC, wenn seine WebView es kann, sonst WebM/Opus; das spielen iPhones verlässlich erst ab iOS 17.4.

**Anrufe.** Das macht WebKit selbst (WebRTC); die Hülle erlaubt Mikrofon und Kamera und lässt mit `call {on}` den Bildschirm an. Lautsprecher oder Kopfhörer wählt iOS. Ein iPhone klingelt nur, solange Accanto offen ist:
WebKit hält Seiten im Hintergrund an, dann kommt keine Einladung an, und ein laufender Anruf verliert das Bild und reißt womöglich ab (auf Geräten zu prüfen). Klingeln wie beim Telefon ginge nur mit Push und einem Server dahinter.

**Sprachnachrichten in Text.** Wie bei Android (`speech.*`, siehe dort). Bis iOS 25 gibt es nur `SFSpeechRecognizer`; sein Sprachpaket kommt mit der Diktierfunktion, Apps können es nicht laden. `requiresOnDeviceRecognition` wirkt nur, wenn `supportsOnDeviceRecognition` zutrifft, deshalb
gibt es ohne das keinen Auftrag. Apple nennt eine Minute als Grenze je Anfrage, die Stücke sind höchstens 55 s lang. Scheitert eines, etwa weil iOS die App im Hintergrund anhielt, wird es einmal wiederholt. Fehlercodes: `lang`, `denied`, `stopped`, `failed`.

Ab iOS 26 kommt `SpeechAnalyzer` dazu (`Scribe`). Die Reihenfolge: `SpeechTranscriber` (für Gespräche und längere Aufnahmen, nicht auf jedem iPhone, daher `isAvailable`), dann `DictationTranscriber` (dasselbe Modell wie bisher), zuletzt die alte Erkennung. Genommen wird nur, was schon auf dem iPhone liegt.
Scheitert eine zweimal, ist die nächste dran; es wird also nie schlechter als vorher. Geladen wird allein in `Scribe.load`, nach einem Tipp: `speech.info` gibt je Sprache zusätzlich `load` (es gibt etwas zu laden) und `better` (geht schon, mit dem Paket aber besser). Die Pakete gehören dem System, nicht der App;
je App sind nur wenige Sprachen zugleich vorgemerkt, die erste macht einer neuen Platz. `speech.start` antwortet hier `{paced: true}`: Der Ton wird auf einmal angenommen, `speech` meldet mit `at` selbst den Fortschritt (`text` kann dann null sein). Nach einer Minute ohne ein Wort gilt die Erkennung als hängen geblieben.
Gebaut wird mit dem SDK von iOS 26; `build.sh` prüft, dass alles daraus schwach eingebunden ist. Im Simulator gibt es keine Sprachen, dort bleibt die alte Erkennung.

**Übersetzen.** Wie bei Android (`translate.*`, siehe dort), nur ist `load` hier `here`: Fehlt eine Sprache, fragt iOS beim Übersetzen selbst, ob es sie laden darf. Einen Übersetzer gibt iOS 18 nur an eine SwiftUI-Ansicht heraus (`translationTask`), deshalb liegt eine
unsichtbare im Fenster. Im Simulator geht das nicht. `build.sh` prüft, dass die neuen Frameworks schwach eingebunden sind, sonst startete Accanto auf iOS 16 und 17 nicht mehr.

## Funk

Pakete und GATT-Dienst stehen in `android/README.md`; `Link/Tests` vergleicht den Mitschnitt `android/test/funkformat.txt` Byte für Byte.

iPhones dürfen nur Dienst-UUIDs und einen Namen werben. Die Kennung steckt deshalb in der UUID (`0eeb99de-80d8-4787-9bca-<Kennung>`, 18 von 28 Byte). Als Name wäre sie unsicher: Er steht in der
Scan-Antwort, und iOS kürzt ihn, wenn der Platz nicht reicht.

| | Accanto auf beiden offen | iPhone im Hintergrund oder gesperrt |
|---|---|---|
| iPhone und iPhone | finden, verbinden, senden | finden sich nicht |
| iPhone und Android | finden, verbinden, senden | finden sich nicht; das Android-Gerät darf im Hintergrund sein, solange Accanto auf dem iPhone offen ist |

**Warum im Hintergrund nicht?** iOS wirbt dort weder Namen noch UUIDs lesbar, sondern nur in einem eigenen Format, das allein iPhones verstehen, die gezielt nach dieser UUID suchen. Unsere kennt vorher niemand, denn sie wechselt.
Eine feste UUID fände ein Android-Gerät auch nicht und verriete jedem iPhone in der Nähe, dass hier Accanto läuft. Deshalb wirbt und sucht die App nur, solange sie zu sehen ist.

**Bestehende Verbindungen** enden etwa 20 s nach dem Verlassen der App. Mit „Im Hintergrund erreichbar“ bleiben sie, bis Daten kommen und die Seite sie nicht annimmt: iOS hält die WebView an, dann legt
die Hülle nach etwa 15 s auf, statt Empfang vorzutäuschen. **Auf Meldungen im Hintergrund ist auf dem iPhone kein Verlass**, weder über Bluetooth noch über Relays; Nachrichten kommen, wenn man die App öffnet.
Push bräuchte einen Server, der weiß, wer wann Post bekommt.

**State Restoration** ist weggelassen: iOS könnte die beendete App mit ihren Verbindungen wecken, aber deren Schlüssel lebten in der Seite und sind weg.

## Privatsphäre

- Accanto sendet nur die wechselnde Kennung, keinen Namen. Der Dienst verschwindet, sobald der Funk aus ist.
- Die Bluetooth-Adresse wechselt iOS nach eigenem Takt, nicht mit unserer Kennung. Wer dauernd mithört, kann alte und neue Kennung verknüpfen, solange die Adresse bleibt.
- Wer sich verbindet, erreicht auch die Bluetooth-Dienste, die iOS selbst anbietet. Eine App kann sie nicht abschalten; was sie verraten (etwa Gerätename oder Modell), ist mit nRF Connect zu prüfen.
- Die Datenbank der WebView ist von iCloud- und Finder-Sicherungen ausgenommen. Auf ein neues iPhone kommt das Konto also nur mit dem geheimen Schlüssel.
- `PrivacyInfo.xcprivacy`: keine Daten an uns, kein Tracking; einziger Grund ist das Messen von Zeitabständen.

## Weitere Grenzen

- Einladungslinks öffnen Safari, nicht die App; dort den Link kopieren und in Accanto einfügen. Direkt ginge es nur mit bezahltem Konto und einer Datei auf oberster Ebene der Domain.
- Bilder landen in „Fotos“, anderes in „Dateien“ → „Auf meinem iPhone“ → „Accanto“. Mit der App löscht iOS auch diesen Ordner.
- Bei Platzmangel darf iOS Daten von WebViews räumen. Den geheimen Schlüssel also sichern.
- Für iOS 26 berichten Entwickler von gekürzten Werbedaten und vom iPhone 17 von Lücken bei der Suche ohne Filter. Unsere Werbung sollte das nicht treffen, die Suche vielleicht.
- Für den App Store sind noch nötig: Datenschutzerklärung, Angaben zur Verschlüsselung (Export), Bilder und Meldewege für Inhalte von anderen.

## Nur auf echten Geräten prüfbar

Der Simulator hat weder Bluetooth noch Kamera. Zwei iPhones (eines mit iOS 16 oder 17, eines mit dem neuesten) und ein Android-Gerät:

- [ ] Start, Hell/Dunkel, Drehen, Tastatur, Wischen zurück: nichts liegt unter Kerbe oder Tastatur
- [ ] App beenden, iPhone neu starten: Konto und Gespräche sind noch da
- [ ] Rechte: Jede Frage kommt erst beim Benutzen, auf Deutsch und Englisch; nach Ablehnen erklärt die App den Weg
- [ ] QR-Code scannen, abbrechen, fremden Code zeigen
- [ ] Sprachnachricht iPhone → Android und zurück, auch auf iOS 16
- [ ] Sprachnachricht abspielen und ans Ohr halten: Hörmuschel, Bildschirm aus; wieder weg: laut an derselben Stelle weiter; auch mit AirPods, danach spielt Musik wie vorher
- [ ] „Als Text“ auf iOS 16 oder 17: geht wie bisher
- [ ] „Als Text“ ab iOS 26, bevor ein Paket geladen ist: geht wie bisher, es wird nichts geladen (WLAN aus: gleiches Ergebnis). Unter dem Sprachkürzel steht dann „Sprachpaket laden“; der Tipp zeigt Prozente, danach läuft dieselbe Aufnahme von selbst neu und hat Satzzeichen. Im Flugmodus noch einmal
- [ ] Dasselbe mit Diktierfunktion aus und mit verweigertem Recht „Spracherkennung“: Mit geladenem Paket geht es trotzdem
- [ ] Eine lange Aufnahme (über fünf Minuten), dabei die App wechseln und zurück: der Text ist vollständig. Abbrechen mittendrin, danach die nächste Aufnahme
- [ ] Ein iPhone ohne das neue Modell (etwa SE der 2. Generation) ab iOS 26: kein Angebot zum Laden, wo die alte Erkennung geht; Laden mit WLAN aus und ein
- [ ] „Als Text“ kurz und über zwei Minuten mit Pausen, auch im Flugmodus: nichts fehlt, nichts steht doppelt, an den Schnitten geht kein Wort verloren. App währenddessen verlassen und zurückkehren
- [ ] „Als Text“ bei ausgeschalteter Diktierfunktion und in einer Sprache, die das iPhone nicht ohne Netz kann
- [ ] Übersetzen auf iOS 18 und neuer: fehlende Sprache (iOS fragt, auch ablehnen), lange Nachricht, „Immer übersetzen“ beim Blättern, im Flugmodus. Auf iOS 16 oder 17 startet Accanto wie vorher, und das Modul erscheint nicht
- [ ] Bild empfangen und in „Fotos“ sehen, auch mit „Eingeschränkter Zugriff“; PDF in „Dateien“
- [ ] Flugmodus an, Bluetooth an: iPhone/iPhone und iPhone/Android finden sich in beide Richtungen, Text und großes Bild kommen an
- [ ] nRF Connect: Werbung enthält nur die UUID; nach 15 min eine andere; was steht in den Diensten von iOS selbst?
- [ ] App verlassen: Die Gegenseite sieht das Ende nach etwa 20 s; nach dem Zurückkehren verbinden sich beide wieder
- [ ] „Im Hintergrund erreichbar“: wie lange hält die Verbindung wirklich, was kostet sie an Akku?
- [ ] Gruppenanruf zu dritt und zu fünft: Bild, Ton, Wärme
- [ ] Anruf iPhone/iPhone und iPhone/Android: Bild und Ton in beide Richtungen, Kamera wechseln, Kopfhörer; App verlassen und zurückkehren
- [ ] Bluetooth aus und an, 50 m weggehen und wiederkommen: Verbindung kommt von selbst zurück
- [ ] Live-Standort draußen: Karte, Entfernung und Richtung stimmen, auch quer; ausprobieren, ob es mit gesperrtem iPhone weitergeht (WebKit hält die Seite vermutlich an, deshalb verspricht die App es nicht), und ob der blaue Hinweis nach „Nicht mehr teilen“ verschwindet; Ortungsdienste aus und nur ungefährer Standort werden erklärt
