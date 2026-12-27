# Accanto – Architektur

Nostr-Chat als PWA. **Keine npm-Pakete, kein Build-Schritt**: Die Dateien im Repo sind die App.
Einzige Fremdanteile sind eingecheckt: die auditierte Kryptografie `vendor/noble` (MIT) und Schriften (OFL).

## Schichten

| Ordner | Inhalt | Regel |
|---|---|---|
| `src/core/` | Protokoll, Krypto, Messenger-Logik | Kein DOM, kein `window`, läuft auch in Node (Tests) |
| `src/platform/` | Speicher, Galerie, Mikrofon, Bilder, QR | Einzige Stelle mit Geräte-APIs; wird für native Apps ausgetauscht |
| `android/` | Native Hülle | Zeigt dieselben Dateien und stellt über `src/platform/native.js` Bluetooth, Galerie und Benachrichtigungen bereit |
| `ios/` | iPhone-Hülle in Swift | Dieselbe Brücke. Bluetooth nur, solange die App offen ist |
| `src/lang/` | Übersetzungen | Schlüssel ist der deutsche Satz; `node dev/lang.mjs <Kürzel>` meldet fehlende und überzählige |
| `src/games/` | Spielregeln | Reine Funktionen: `{id, title, start(), play(state, player, move) → state\|null, moves(state, player)}`. `live: true` heißt Echtzeit: Hier gibt es keine Züge der Reihe nach, sondern Ergebnismeldungen |
| `src/ui/` | Oberfläche | Spricht nur mit `Messenger` (core) und `platform` |

UI-Texte deutsch (du-Form) und immer durch `t()` und Verwandte aus `src/ui/lang.js`, Bezeichner englisch, Kommentare deutsch und sparsam. ES-Module, relative Pfade
(die App muss auch unter einem Unterpfad wie `/accanto/` laufen). CSP verbietet Inline-Skripte und
Inline-`style`-Attribute in HTML-Strings; Styles per Klasse oder `el.style.setProperty`. Nie `innerHTML` mit fremden Daten.

## Protokoll

**Goldene Regel: Nichts Dauerhaftes geht offen nach außen.** Nostr-Relays sind nur Briefkästen. Kontoschlüssel und Name stehen nie lesbar darauf,
es gibt kein öffentliches Profil und keine Posteingangsliste. Andere Nostr-Apps können deshalb nicht mitreden.

| Begriff | Umsetzung |
|---|---|
| Konto | secp256k1-Schlüssel, bleibt auf den eigenen Geräten. Alle weiteren Schlüssel sind daraus abgeleitet (HMAC) oder zufällig. Den öffentlichen Teil kennen nur Kontakte, Gruppenmitglieder und wer eine Einladung hat |
| Kanal (`channel.js`) | Geheimnis K je Paar und je Gruppe. Daraus Adresse (`p`-Tag) und Inhaltsschlüssel (NIP-44 v2) |
| Umschlag | Kind 1059 von einem Wegwerfschlüssel an die Kanaladresse, Zeit bis zu 2 Tage rückdatiert. Darin ein mit dem Konto signiertes Event. **Einer je Nachricht**, auch in Gruppen; die eigenen Geräte lesen denselben |
| Bindung | Das innere Event trägt `["p", Empfänger]` bzw. `["g", Gruppe]`, sonst ließe es sich in einen anderen Kanal verpflanzen |
| Einladung | Link `#/add/<code>?n=Name`; Code = Version, Kontoschlüssel des Einladenden, 16 Byte Geheimnis, Relays falls unüblich. Beliebig viele, einzeln zurückziehbar |
| Annehmen | Gast nimmt je Annahme einen Wegwerfschlüssel. `K = HMAC(Geheimnis, ECDH(Gast, Kontoschlüssel) ‖ beide öffentlichen Teile)`. Steht sofort fest, Schreiben geht, auch wenn der andere offline ist. Kommt dort als Anfrage an. Ein Link mit fremdem Kontoschlüssel nützt seinem Bastler nichts, denn K braucht dessen geheimen Teil |
| Gruppe | Zufälliges K, vom Ersteller jedem Mitglied im Paar-Kanal gegeben (Kind 1012). `id = SHA-256(Ersteller, Zufall)`, niemand kann sie kapern. Mitglieder stehen fest |
| Ablage (`rows.js`) | Kontakte, Gruppen, Einladungen, eigenes Profil: je Zeile ein Kind 30078 unter einem abgeleiteten Schlüssel, `d` = HMAC, Inhalt NIP-44. Zeitstempel je Feld, das jüngere gewinnt. Geheimnisse sind eine Menge, vergessene stehen namentlich in `dead` und kommen nie zurück; Uhren spielen dabei keine Rolle. Jedes Relay wird beim Verbinden gelesen, dann ergänzt |

**Mehrere Geheimnisse je Paar:** Nach einer neuen Einladung kennt die Gegenseite das neue Geheimnis vielleicht nicht. Deshalb geht jede Nachricht über das letzte bewährte (`seen`: Gegenseite hat es benutzt)
und alle neueren oder höchstens einen Tag älteren, unbewährte nur eine Woche lang nebenher; doppelt Angekommenes fällt über die id weg. „Gesendet“ zählt nach den bewährten Wegen.
Nachrichten merken sich ihre Wege (`via`). Werden Geheimnisse vergessen, verschwindet genau, was nur darüber kam.
**Persönliche Anfragen** (Kind 1014): Der Gastschlüssel ist aus Konto und Einladung abgeleitet statt zufällig, damit alle eigenen Geräte auf dasselbe Geheimnis kommen.
**Relay-Umzug:** Verlassene Relays (`former`) werden 30 Tage weiter mitgelesen, damit alte Links, Kontakte und eigene Geräte nachkommen.
**Anfragen** (Personen und Gruppen) erfahren vor dem Annehmen nichts: keinen Namen, keine Relays, keine Verbindung zu ihren Servern. Zum Kontakt macht nur eine eigene Handlung.
**Blockiert** heißt nicht mitlesen. Nach dem Entsperren erscheint, was noch auf den Relays liegt.

Kinds im Umschlag: 14 Text, 15 Datei (AES-256-GCM auf Blossom, Upload mit je Datei abgeleitetem Schlüssel), 7 Reaktion, 5 Löschen, 1010 Bearbeiten, 1011 Vorstellung (Name, Relays, an einzelne Kontakte auch `likes`: wofür ich brenne, höchstens 24 kB),
1012 Gruppe, 1013 Gruppenname, 1014 Anfrage an ein Gruppenmitglied (enthält eine Einladung, nur für diese Person lesbar),
1015 Quittung, 1016 „tippt gerade“, 1017 Spiel, 1018 Spielzug, 1021 Kontakte austauschen (nur über Funk), 1022 grober Ort, 1023 Anruf, 1024 Vermittlung eines Anrufs (nur flüchtig), 1025 Vermerk zu einem Anruf, 1030 weitere Seite der Liste „Dafür brenne ich“, 1031 Spielfeld (nur flüchtig).
Diese Liste ist beliebig lang: Sie reist in Seiten zu 24 000 Byte, die älteste steckt in der Vorstellung (1011, `pages` = Anzahl), verschickt wird nur, was sich geändert hat. Beim Kontakt liegt jede Seite in einer eigenen Zeile von `likes`.

**Im Hintergrund** (`messenger.calm`, gesetzt in `app.js`): Unsichtbar wird nichts gezeichnet (`parts.js` `whenSeen`, `every`), beim Zurückkommen einmal alles. Der Winken-Vergleich läuft alle 4 statt 2 Sekunden, ein Treffer bleibt damit unter 5 Sekunden. Relays werden ohne Netz höchstens alle 5 Minuten versucht; kommt Internet zurück, meldet die Hülle `net` und es geht sofort los. Bilder, die nirgends zu sehen sind, verlassen den Speicher. In der Android-Hülle: schmalere Suche, Bekannte nur alle 8 Sekunden gemeldet, Wachhalter 5 statt 10 Sekunden.

**Bilder** liegen nur in der Galerie des Handys. Empfangene kommen direkt dorthin, ebenso solche von den eigenen anderen Geräten (ohne `status`) und die von Fremden, sobald man sie sich ansieht; jedes vom Server geladene Bild geht denselben Weg (`ctx.keepImage`). „Sichern“ bieten Ansicht und Menü nur an, wenn es wirklich fehlt (`inGallery`): Browser ohne Ordnerzugriff oder in der Galerie gelöscht. Hier gesendete, sobald jemand in der Nähe sie holen könnte; die App merkt sich den Verweis und verschlüsselt bei Bedarf mit demselben Schlüssel neu (`messenger.album`, `#blobData`). Zum Anzeigen gibt es nur einen Zwischenspeicher im Arbeitsspeicher, und Abrufe vom Dateiserver umgehen den Browser-Cache.

**Kamera** (`composer.js`, `files.js` `settlePhoto`): Ein Dateifeld mit `capture`. In der Android-Hülle öffnet `Requests` dafür die Kamera-App, die über `Camera` direkt nach „Bilder/Accanto“ schreibt; eine Kopie in der App gibt es nie. Abgebrochen oder im Bildblatt verworfen, löscht `photo {keep: false}` den Eintrag wieder. Browser und iPhone halten das Foto nur im Speicher; verschickt, kommt es unverändert in den Galerie-Ordner, falls es einen gibt.

**Kachel** (`core/album.js`, `ui/album.js`): Zusammen verschickte Bilder bleiben einzelne Nachrichten mit gemeinsamem Tag `["album", <16 Hex-Zeichen>]`. Zusammengefasst wird nur beim Anzeigen: direkt aufeinanderfolgende Bilder derselben Person mit demselben Merkmal, höchstens eine Stunde auseinander. Ältere Fassungen übergehen den Tag und zeigen sie einzeln. `m.together(id)` liefert die Reihe für Liste und Benachrichtigung; dort zählt eine Meldung mit (`still`), statt für jedes Bild zu klingeln.

**Nicht einfrieren** (Android): Chromium friert eine unsichtbare Seite nach 60 Sekunden ein, auch mit laufendem Hintergrunddienst. Die WebView meldet ihm deshalb immer „sichtbar“ (`Shell.Page`). Ob jemand hinsieht, sagt die Hülle; `native.js` überschreibt damit `document.hidden` und löst `visibilitychange` aus. `Pulse.java` fragt die Seite jede Minute und lädt sie neu, wenn sie im Hintergrund zweimal nicht antwortet.

**Ablaufprotokoll** (`src/core/trace.js`, `src/ui/trail.js`, `Trail.java`): In Debug-Fassungen schreiben Seite und Hülle in dieselbe Datei, was wann warum geschah: Sichtbarkeit, Einfrieren, Schlafen, Anwahl, Verbindungen, Server, Weg jeder Nachricht und Datei. Nur Kürzel, nie Inhalte, Namen oder Schlüssel (`test/trace.test.mjs`). `node dev/protokoll.mjs` holt es von allen angeschlossenen Handys, gleicht die Uhren ab und mischt es zu einer Zeitleiste. Im Browser: `localStorage.protokoll = '1'`, dann steht es in der Konsole.

**Einführung** (`src/ui/intro.js`): wischbare Seiten vor der ersten Namenseingabe, im Browser vier, in der App fünf; „Kein Konto nötig“ und „Deine Daten gehören dir“ stehen vorn. Die Namenseingabe ist die letzte Seite derselben Wischleiste, deshalb lässt sich alles mit einem Tipp überspringen. Eingeladene und wer sie schon gesehen hat (`localStorage`, je Gerät), beginnen gleich dort. Noch einmal ansehen unter `#/intro`.

**Sprachnachrichten in Text** (`platform/speech.js`, `src/ui/said.js`, `Speech.java`, `Dictation.swift`): Nur Erkennungen, die auf dem Gerät laufen; `info()` liefert sonst null und die Oberfläche zeigt nichts davon. Die Seite dekodiert (WebAudio, 16 kHz mono) und reicht je zwei Sekunden als Base64 an die Hülle; deren Bestätigung kommt erst, wenn wieder Platz ist. Android liest aus einer Leitung (ab 13), das iPhone bekommt Stücke von höchstens 55 Sekunden, geschnitten in einer Sprechpause (`Pieces.swift`). Der Browser hört eine Tonspur in Echtzeit, nur mit `processLocally`. Der Text steht als `said` an der Nachricht (`setSaid`), bleibt auf diesem Gerät, wird durchsucht und gesichert und verschwindet mit ihr. Aufträge laufen nacheinander, auch ohne offenen Chat, und halten die Seite wach (`writing` in `nap.js`).

**Datenschutzseite** (`src/ui/about.js`): Jede Aussage muss am Code belegt sein; wer etwas daran ändert, prüft den Text mit. Fundstellen: Speicher `platform/store.js`, verschlossene Schlüssel `core/sealed.js`, Umschläge `core/channel.js`, Dateien `core/blossom.js`, Zufallszahl `ROTATE` in `core/near.js`, Vergleich am Feuer `core/fire.js`, grober Ort `core/geo.js` und `AREA_OLD`, genauer Ort `core/find.js`, Anrufe `core/call.js`, STUN `DEFAULTS` in `core/messenger.js`, Zwischenlager `#tidyNear`, Löschen `remove` und `logout` in `core/messenger.js`. `test/privacy.test.mjs` hält Zahlen und Netzzugriffe fest. Die Seite ist keine vollständige Datenschutzerklärung im Sinne der DSGVO, dafür fehlen verantwortliche Stelle und Kontakt. Schaubild `src/ui/data-map.js`: echter Text in Kästen statt Bild, zeigt den Stand von „Mehrere Geräte“.

**Technikseite** (`src/ui/tech.js`, `#/tech`, einzelne Kapitel `#/tech/nachricht` usw.): erklärt unabhängig davon, wie es funktioniert und warum so. Die Datenschutzseite sagt, was mit den Daten geschieht, und muss ohne die Technikseite vollständig sein; Verfahren, Zahlen und Alternativen gehören auf die Technikseite. Jedes Kapitel in `CHAPTERS`: einfache Sätze, Schaubild, „Warum so?“, „Wo die Grenze liegt“, das Genaueste in `details`. Vor der Anmeldung gibt es keine Routen, dort öffnet sich dieselbe Seite als Blatt (`techSheet`); die Sprungmarken sind deshalb Knöpfe. Schaubilder aus `box` und `way` (`data-map.js`) und eigenen Listen (`css/tech.css`), immer echter Text; die Linien sind für Vorleser unsichtbar. Auch hier muss jede Aussage am Code belegt sein: Umschlag, Einladung und Gruppenschlüssel `core/channel.js`, Unterschrift, NIP-44 und verschobene Zeit `core/nostr.js`, abgeleitete Schlüssel `deriveKey(…, 'accanto/…')`, Dateien `core/blossom.js`, Ablage `core/rows.js`, Vorhaltezeit und Quittungen `core/messenger.js`, Abgleich eigener Geräte `core/sync.js`, Bluetooth `core/near.js`, geheimer Vergleich und Zuwinken `core/fire.js` und `core/psi.js`, Anrufe `core/call.js`, Sicherung `core/backup.js`. Die Zahlen hält `test/privacy.test.mjs` fest.

**Verschlossene Schlüssel** (`core/sealed.js`, `Safe.java`, `Safe.swift`): In den Apps liegt zwischen Messenger und Datenbank `SealedStore`. Der Kontoschlüssel steht dort nur umhüllt, mit einem AES-GCM-Schlüssel aus dem Schlüsselbund (Android: nicht auslesbar, ohne Entsperren nutzbar, weil die Seite auch im Hintergrund aufwacht; iOS: Keychain, nur dieses Gerät). Die Schlüssel in Kontakten (`keys`, `_funk`, `_once`) und Gruppen (`key`) sind mit einem aus dem Kontoschlüssel abgeleiteten Schlüssel verschlossen: ein einziger Gang zum Schlüsselbund je Start, und wer den Kontoschlüssel eingibt, hat alles wieder. Im Klartext bleiben Nachrichten samt den Schlüsseln ihrer Dateien, Namen, Einladungen und die Warteschlange. Beim Umzug aus einer älteren Fassung wird erst umhüllt geschrieben, zurückgelesen und geöffnet, dann verschwindet der Klartext; Reste in alten Datenbankdateien räumt erst Chromium auf. Scheitert das Verschließen, bleibt der Klartext und der nächste Start versucht es wieder (`safe.failed`, die Datenschutzseite sagt es). Scheitert das Öffnen, startet der Messenger gar nicht: `src/ui/locked.js` bietet neuen Versuch, Schlüssel und Sicherung an und nimmt nur den Schlüssel desselben Kontos (`pub`). Der Browser bleibt beim Klartext: Ein nicht auslesbarer WebCrypto-Schlüssel läge im selben Profilordner wie die Daten und schützte vor niemandem, der diese lesen kann.

**Rückmeldung geben** (`src/ui/feedback.js`, `core/project.js`): ein Formular, zwei Wege. GitHub bekommt es über die Adresse vorausgefüllt; die Namen der Felder müssen den `id` in `.github/ISSUE_TEMPLATE` entsprechen (`test/feedback.test.mjs` prüft das), Auswahllisten sind dort Textfelder, weil sich nur die sicher vorausfüllen lassen. Über Accanto nimmt die App die öffentliche Einladung des Projektkontos an und schickt die Meldung als gewöhnliche Nachricht. „Dafür brenne ich“ bekommt das Projekt nicht.

**Protokoll teilen** (`about.js` `shareLog`, `LogFile.java`): die kleine Zeile ganz unten in „Über Accanto“, nur in Testfassungen. Der eigene ContentProvider gibt allein die Abschrift beider Protokolldateien heraus, nur lesend und nur an die im Teilen-Menü gewählte App.

**Hell oder dunkel** (`src/ui/look-early.js`, `look.js`): Alle Farben hängen an `color-scheme`; `data-look` an der Wurzel legt es fest. Das kleine Skript im Kopf läuft vor dem ersten Bild. Die Hülle merkt sich die Wahl für Leisten, Ränder und Startbildschirm (`Memo.java`, `Look` in `App.swift`).

**„Stopp“ in der Daueranzeige**: `BackgroundService` hält an und merkt sich das (`Memo.stopped`). Die Seite erfährt es sofort oder, wenn sie schlief, mit `ready`, schaltet „Im Hintergrund erreichbar“ aus und bestätigt mit `background`. Die Texte der Hülle schickt sie bei jedem Start in der gewählten Sprache (`words`).

**Schlafen** (Android, `src/ui/nap.js`, `Nap.java`, `Ears.java`): Ist im Hintergrund einige Minuten nichts los, wird die ganze Seite samt WebView beendet. Vorher bekommt die Hülle über `messenger.watch()` die Relays und die Adressen, an denen Neues ankäme, nie Schlüssel oder Konten. Sie hört dort mit und startet die Seite, sobald etwas Unbekanntes erscheint; lesen und melden kann es nur die Seite. Umschläge sind rückdatiert, deshalb merkt sich `Ears`, was beim Einschlafen schon da war, und vergleicht nach jedem Abriss. Der Funk läuft weiter und wechselt seine Kennung selbst; taucht eine neue Kennung auf oder ruft jemand an, wacht die Seite ebenfalls auf. Wach bleibt sie, solange ein Kontakt über Bluetooth verbunden ist, ein Feuer brennt oder etwas Angefangenes verloren ginge.

**Funk im Leerlauf** (`Radio.eager()`): Unsichtbar, ohne Feuer und eine Minute nach dem letzten Ereignis sendet Android nur noch jede Sekunde und sammelt Treffer im Funkchip bis zu 10 Sekunden. Jede Anwahl oder Trennung schaltet für eine Minute zurück auf schnell.

**Gedächtnis** (`messenger.js`): Im Arbeitsspeicher liegen je Gespräch die neuesten 200 Nachrichten, dazu Ungelesenes, Spiele, offene Quittungen und Anfragen. Von älteren kennt `msgs` nur die Kennung mit einem gemeinsamen Platzhalter je Weg (`asleep`), das reicht, um Doppeltes zu erkennen. Wer eine alte Nachricht braucht, holt sie mit `#msg(id)`, einen ganzen Verlauf mit `#load(conv)`; `messages`, `media` und `search` tun das selbst. Nach einer Minute ohne Gebrauch, im Hintergrund nach Sekunden, schläft Altes wieder ein. Ein offener Chat verhindert das mit `hold(conv)`. Gespeichert wird nur über `#store`, denn jede Zeile trägt ihren Weg (`way`) und Marken (`marks`) für die Indizes. Reaktionen, Bearbeitungen und Züge (`ops`) bleiben alle im Speicher.

**Mehrere Geräte** (`m.devices`, `m.setDevices(an)`, `src/ui/devices.js`, `test/geraete.test.mjs`): Neue Konten starten ohne Ablage; Konten aus 0.1.0 ohne Angabe gelten als eingeschaltet, Anmelden mit Schlüssel schaltet ein. Aus heißt: keine Zeile geht auf ein Relay, Notizen an mich samt Quittungen an eigene Geräte bleiben hier. Die Notizen warten in der Warteschlange (`#stays`), ihre Dateien als `mine` bei den Blobs (Bilder als Verweis in die Galerie), bis jemand einschaltet; dann holt ein zweites Gerät auch sie. Ausschalten schreibt die Zeile `geraete` mit `on: false`, löscht alles andere mit Kind 5 von allen bekannten Relays (`#sweep`, was fehlt, steht im Merkzettel `raeumen` und kommt beim nächsten Verbinden dran) und erreicht so auch die anderen eigenen Geräte: Sie schalten sich ab und behalten ihren Stand. Gelöscht wird nur über `e`, nie über `a`: Sonst nähmen Relays dieselben Einträge mit ihrer alten Zeit später nicht wieder an.

**Vorhaltezeit** (`settings.keep` in der Zeile `ich`, 7, 14, 30 oder 90 Tage, 0 ohne Grenze, Vorgabe 14): Umschläge tragen `expiration` (NIP-40), zwei Tage großzügiger, weil ihre Zeit rückdatiert ist. Das ist eine Bitte um früheres Löschen; länger aufheben, als ein Relay will, lässt sich nicht verlangen. `#daysOf` entscheidet je Art: Grundlagen (`LASTING`: Vorstellung, Gruppe, Angebot, Tausch, Liste, Gruppenname) und persönliche Anfragen mindestens 90 Tage, der grobe Ort höchstens 7, die Ablage der eigenen Geräte ohne Grenze.

**Nachsenden** (Tabelle `held`, `#hold`, `#reached`, `#resend`): Was verschickt ist, bleibt liegen, bis von jeder Gegenstelle etwas Neueres oder eine Quittung kommt. Kurz vor Ablauf (spätestens nach 29 Tagen) geht dasselbe Ereignis in neuem Umschlag noch einmal hinaus, insgesamt bis 90 Tage. Wer es schon hat, erkennt es an der Kennung.

**Abgleich nach langer Pause** (`core/sync.js`, `src/ui/synclog.js`, `test/sync.test.mjs`): War ein Gerät mehr als sechs Tage weg (`AWAY`, knapp unter der kürzesten Vorhaltezeit) oder ist es neu, schickt es `ASK` (1032) an den eigenen Notizen-Kanal: ab wann etwas fehlen kann und je Nachricht sechs Byte Kennung und ein Byte Stand. Ein anderes Gerät meldet mit `GIVE` (1033) „ich übernehme“ und schickt nur das Fehlende, gepackt; bis 20 kB im Umschlag, darüber als verschlüsselte Datei, die nach dem Abholen gelöscht wird. Zufällige Wartezeit und das „ich übernehme“ verhindern doppelte Antworten. Hat das antwortende Gerät selbst eine Lücke, gilt die Frage als halb beantwortet und bleibt für andere offen. Nach fünf Tagen fragt es neu, nach 90 gibt es auf. Empfangenes prüft `backup.check`. Bekanntschaften über Funk bleiben außen vor. Merkzettel in `kv`: `geraet`, Protokoll `abgleich` (80 Zeilen, `#/sync`). Ohne „Mehrere Geräte“ passiert nichts davon. Vom Relay selbst holt ein Gerät weiter alles ab dem letzten Abgleich (`sync:`, drei Tage Überlappung), die Ablage ganz.

**Neues in der Liste eines Kontakts** (`#lovesAfter`, `chat-start.js` `loveNews`, `test/neues.test.mjs`): eine Zeile im Verlauf (`type: 'love'`), die jedes Gerät selbst aus alter und neuer Liste bildet. Sie wird nie verschickt, zählt nicht als ungelesen und meldet sich nicht. Kommt gleich noch etwas dazu, wächst die letzte Zeile; wird ein Eintrag gelöscht oder umbenannt, geht er aus ihr. Die erste Liste eines Kontakts ist keine Neuigkeit.

**Hashtags vorschlagen** (`src/ui/tag-tips.js`, `m.usedTags(conv)`): beim Tippen von `#`, erst die dieses Gesprächs, dann andere; Wortanfänge vor Treffern mittendrin. Tab nimmt den ersten, Pfeile wählen, Enter nimmt nur Gewähltes und sendet sonst.

**To-dos und Tagebuch** (`jots.js`, `src/ui/mine.js`, `todos.js`, `diary.js`): Tabellen `todos` und `diary`, nur für die eigenen Geräte. Sie liegen in einer zweiten Ablage unter einem eigenen Schlüssel (`accanto/notizbuch`), weil sie über Jahre wachsen: Geholt wird nur, was seit dem letzten Abgleich dazukam, einmal die Woche alles. Deshalb trägt das Ereignis dort die Zeit des Verschickens; was zählt, steht in der Zeile (`v`, `at`).
Ein To-do hat ein Feld je Eigenschaft, so gehen Text und Haken von zwei Geräten zusammen; gelöscht heißt leerer Text. Ein Tagebucheintrag ist ein einziges Feld `entry` und nennt in `past` seine früheren Fassungen. Treffen sich zwei, die einander nicht kannten, bleibt der unterlegene Text als eigener Eintrag (`lost`, `rescueId`), auf allen Geräten derselbe. Ein Eintrag fasst 30 000 Byte.

**Sicherung** (`backup.js`, `src/ui/backup.js`): Eine Datei `….accanto` mit Kopf (Kennung, Fassung, Runden, Salz, Kennwortprobe, Nonce) und AES-GCM-Inhalt; der Schlüssel kommt aus dem Kennwort über PBKDF2-SHA-256 mit 1 000 000 Runden. Darin steht gepackt je Zeile `[Tabelle, Zeile]`: Konto, geteilte Zeilen samt Bekanntschaften über Funk, Nachrichten, `ops`, Wartendes und die örtlichen Einstellungen. `seen`, `near` und `sync:` fehlen, weil Doppeltes an den Nachrichten auffällt und das neue Gerät die Server einmal ganz abfragt; `blobs`, weil Dateien in die Galerie gehören; Bluetooth, Hintergrund und Entfernung, weil sie eine Erlaubnis des Geräts brauchen. **Jedes gespeicherte Feld ist dort beschrieben, alles andere fällt beim Sichern (mit Hinweis in der Konsole) und beim Einspielen weg: Wer ein Feld hinzufügt, trägt es in `backup.js` ein.** Eingespielt wird nur in eine leere App (`m.restore`), nach einem Abbruch ist sie wieder leer. Das alte Gerät darf weiterlaufen, es sind dann zwei eigene Geräte. Tauscht es aber danach mit einer Bekanntschaft die Konten, bleibt auf dem neuen Gerät der alte Eintrag daneben stehen. Verweise in die Galerie bekommen `moved`: Passt die Größe des Bildes dort nicht, hilft der Server.

**Entfernung** (`geo.js` `region`, `src/ui/area.js`): Je Kontakt einschaltbar und nur von diesem Gerät geht die Mitte eines etwa 11 km großen Feldes an diese Person (Kind 1022, leer = beendet). Den genauen Standort behält die App nicht. Geortet wird ohne GPS, nur bei sichtbarer App und höchstens alle 30 Minuten; gesendet, wenn sich das Feld ändert oder nach 20 Stunden. Nach 7 Tagen verfällt der Ort. An der Feldgrenze bleibt er beim alten Feld, sonst verriete das Springen die genaue Lage. Wer nur empfängt, vergleicht auf dem eigenen Gerät.

**Quittungen** (Kind 1015, Inhalt `1` angekommen, `2` gelesen) nennen bis zu 100 Nachrichten per `e` und werden gebündelt verschickt. Dieselben Quittungen sagen auch den eigenen Geräten, was gelesen ist. Ohne Lesebestätigung steht „gelesen“ nur in den eigenen Notizen (mit `c` = Gespräch, `still`), und zwar für immer: Was still gelesen wurde, wird auch später nicht verraten. Die Einstellung gilt auf allen eigenen Geräten. Anfragen, nicht angenommene Gruppen und Gruppen über 20 Mitglieder bekommen keine.

**„Tippt gerade“** reist in einem flüchtigen Umschlag (Kind 21059): Relays reichen ihn durch, statt ihn aufzuheben. Es zählt nur, was höchstens zehn Minuten alt ist.
Lässt du einen Kontakt **live mitlesen** (`live` in der Kontaktzeile), steht darin statt „1“ der Entwurf `{ n, text, style, tag }`, höchstens alle 1,2 s, über Funk alle 0,4 s. `n` steigt an, damit nichts Altes nachkommt; ein leerer Entwurf beendet ihn. Angenommen wird er nur von Kontakten im Einzelchat und nie gespeichert.

**In der Nähe** (`near.js`, nur native Hülle): In der Luft ist nur eine zufällige 6-Byte-Kennung, die alle 15 Minuten wechselt. Eine Verbindung beginnt mit einem Handschlag (Wegwerfschlüssel, der Anwählende legt sich vorher per Hash fest), danach ist alles ChaCha20-Poly1305. Beide schicken dann gleich viele Marken: je Kontakt `HMAC(Funkschlüssel aus K, Verbindung, Richtung, eigenes Konto)`, aufgefüllt mit Zufall auf mindestens 128. Nur wer dasselbe K hat, erkennt seine Marke; Fremde und Blockierte lernen nichts.
Darüber laufen dieselben Umschläge wie über Relays. Beim Wiedersehen nennen beide die Anfänge ihrer eigenen Ereignisse der letzten sieben Tage (`have`), der andere fordert Fehlendes an (`want`); kannte er eine Gruppe noch nicht, bittet er danach noch einmal darum (`again`). Je Gerät des Kontakts gibt es eine Verbindung, Bitten werden nacheinander und nur begrenzt erfüllt. Die Relays bekommen alles trotzdem, sobald Netz da ist. Dateien liegen dafür bis zu drei Tage verschlüsselt auf dem Gerät und werden mit `get`/`part` übertragen; ohne Netz verschickte landen später auf dem Datei-Server.
Neue Kontakte: Beide haben die Suche offen, vergleichen einen sechsstelligen Code und bestätigen. In ihn fließen Zufallszahlen beider Seiten ein, auf die sie sich vorher festlegen; nach 20 aufgedeckten Codes ist die Suche zu Ende, damit niemand dazwischen Codes durchprobieren kann. Erst dann nennen sie ihre Schlüssel, und eine persönliche Einladung (`for`) reist über die Verbindung.

**Am Lagerfeuer** (`fire.js`, `psi.js`, auf dem Startbildschirm als Liste, `src/ui/nearby.js`; nur solange beide sichtbar sind, einstellbar von 15 Minuten bis acht Stunden): Jedes Feuer hat einen eigenen Wegwerfschlüssel. Treffen sich zwei Fremde, unterschreiben beide damit die Verbindung (`feuer`) und vergleichen dann geheim ihre Sprachen und groben Bereiche (Musik, Sport, zwölf insgesamt; `offen`, `antwort`): Ich zeige `s·H(x)` für alles auf meiner Liste und frage `r·H(q)`; die andere Seite antwortet `s'·r·H(q)`, ich rechne `r` heraus und suche `s'·H(q)` in ihrer Liste. In H steckt der Feuerschlüssel dessen, dem die Liste gehört, damit niemand Listen spiegeln oder durchreichen kann. Beide Listen haben immer 20 Einträge (Rest Zufall), alle Geheimzahlen gelten für ein Treffen. Einzelne Kategorien kommen vor dem Winken in keiner Nachricht vor, auch eine veränderte App kann sie deshalb nicht abfragen; sie erfährt höchstens Bereiche und Sprachen. Freie Kategorien gehören zu keinem Bereich. Die Kategorien (ohne Titel) reisen erst nach beidseitigem Winken mit der Karte (`karte`).
Aus beiden Wegwerfschlüsseln entsteht ein Geheimnis, an dem sich die Geräte auch nach dem Wechsel der Funkkennung wiedererkennen, bis eines der Feuer aus ist. Sind beide so weit (`glut`), bleibt die Verbindung offen, und alle zwei Sekunden vergleichen sie geheim, ob beide gewunken haben (`herz`, `herz2`, `herz3`: `a·P`, `b·a·P` mit `b·Q`, `a·b·Q`; P und Q sind nur bei einem Herz derselbe Punkt, sonst Zufall). Der Takt ist fest, damit er nicht verrät, wer gerade getippt hat. Höchstens drei Funken bleiben verbunden, die übrigen treffen sich alle 30 Sekunden kurz. Wer sich einen Funken ansieht, verbindet sich sofort mit ihm; das Ansehen kann eine veränderte App also bemerken, das Herz nicht. Erst bei zwei Herzen nennen sie ihre Namen und Kategorien (`karte`), noch nicht ihre Konten: Daraus wird eine Bekanntschaft (siehe unten). Kontakte und Blockierte werden vorher an ihren Marken erkannt und nie zu Funken. Wer als Kontakt entfernt wird, verliert auch das alte Herz. Während der Suche mit Code ruht das Feuer.
Haben beide gewunken und sind Kontakte, bleibt die Verbindung offen: Mit `du` zeigen beide per Marke, dass sie den neuen gemeinsamen Schlüssel haben, dann ist sie eine gewöhnliche Kontaktverbindung. Antwortet die andere Seite nach 2,5 Sekunden nicht, verbinden sie sich neu. Dasselbe gilt nach dem Vergleich des Codes in der Umgebungssuche.
Schutz: Je Feuerschlüssel beantworte ich höchstens drei Vergleiche in der Minute. Bekannte Funken machen danach mit dem alten Stand weiter (`spaeter`), das Winken hängt nicht davon ab. Nach vierzig Fremden in einer Minute geht es langsamer weiter, und das Los entscheidet, wer dran ist; so sperrt ein Störer niemanden dauerhaft aus. Ein Funke belegt nur eine Verbindung. Kommt trotz zweier Herzen dreimal keine Karte, nimmt die App das Herz zurück und sagt es mir. Entferne oder blockiere ich jemanden, trennt die App erst die Verbindung und wechselt dann Feuerschlüssel und Funkkennung; andere Funken behalten den alten Schlüssel, damit sie mich wiedererkennen. Reißt der Funk ab, wählt das Gerät nach etwa einer Sekunde neu; wer absichtlich Pause macht, sagt es vorher (`ruhe`).
**Bekanntschaften** (`messenger.js`, `#befriend` bis `#settle`): Wer sich am Feuer gefunden hat, schreibt sich zuerst nur über Bluetooth. Beide kennen voneinander nur den Wegwerfschlüssel jenes Feuers; er steht überall dort, wo sonst das Konto steht, auch als Gesprächs-id, und unterschreibt die Nachrichten. K kommt aus dem gemeinsamen Geheimnis des Funkens. Nichts davon geht an ein Relay, einen Datei-Server oder die eigenen anderen Geräte; Ungesendetes wartet, bis man sich wieder trifft. Damit das klappt, schaltet der erste Fund „Über Bluetooth chatten“ ein.
Im Chat bietet jede Seite an, die Nostr-Kontakte auszutauschen (Kind 1021: `1` ja, `0` doch nicht). Wollen beide, schickt der kleinere Wegwerfschlüssel eine gewöhnliche Einladung (`swap`), die andere Seite nimmt sie an, und das Hallo kommt über Funk oder Relay zurück. Vorher erfährt niemand ein Konto. Dann ziehen Verlauf, Partien und Verbindung zum Konto um (Ereignis `moved`); `_once` merkt sich die alten Schlüssel, damit Nachrichten von vorher weiter gelten. Bekanntschaften können nicht in Gruppen und nicht „Zueinander finden“.
**Offene Kategorien** (`settings.openTopics`, aus, bis man es einschaltet): Dann nennt `feuer` zusätzlich die ids der eigenen Kategorien (`themen`, höchstens 40), für jeden am Feuer lesbar; Änderungen gehen sofort über bestehende Verbindungen. Angezeigt werden davon nur Katalogeinträge und solche, die man selbst hat, damit niemand Fremden freien Text auf den Bildschirm schreibt. Wer das nutzt, ist an einer ungewöhnlichen Mischung auch an einem späteren Feuer wiederzuerkennen.

Grenzen: Eine veränderte App kann mit ständig neuen Schlüsseln herausfinden, welche der zwölf Bereiche jemand hat, aber keine einzelne Kategorie, solange sie nicht offen gezeigt wird. Sie kann allen zuwinken und nach der Karte abbrechen; dann kennt sie deinen Namen und deine Kategorien, du ihre nicht. Dein Konto erfährt sie nicht. Weil sie selbst Ja sagt, merkt sie im Takt von zwei Sekunden auch, wann du winkst. Und ein Kontakt mit veränderter App kann seine eigene Marke weglassen, dich an deiner erkennen und so als namenloser Funke neben dir sitzen; dann weiß er, wessen Zahlen er sieht. Diese Lücken lassen sich mit dem Verfahren nicht ganz schließen.

**Freunde finden** (`find.js`, `geo.js`): Die Einladung ist eine Nachricht (1019, `{until}`, höchstens zwölf Stunden; aus der Zukunft gilt sie nicht). Wer mitmacht, meldet sich in flüchtigen Umschlägen (21059, innen 1020: `{on, s, n, to}`). `s` ist eine Zufallszahl dieser Teilnahme, `n` zählt hoch. Seinen Ort verschlüsselt er darin einzeln (NIP-44 zwischen den Konten) für jeden, der sich in den letzten 90 Sekunden gemeldet hat und seit mindestens zwei Sekunden zu sehen ist. Wer nur zuschaut oder vorbeihuscht, bekommt nichts, und wer aufhört, bleibt eine Minute lang als „macht nicht mehr mit“ sichtbar. Im Eintrag steht `s` des Empfängers; an `s` und `n` scheitern noch einmal eingespielte alte Meldungen. Zwei Geräte desselben Kontos sind zwei Teilnahmen: Gezeigt wird der neueste Ort, und weg ist jemand erst, wenn beide geendet haben.
Die Liste `to` hat je anderem Mitglied einen Eintrag, alle gleich lang, ohne Namen und gemischt, der Rest ist Zufall. Gemeldet wird in festem Takt (anfangs 2,5, dann 7,5 Sekunden), egal ob sich jemand bewegt. Orte liegen nur im Arbeitsspeicher. Es gibt keine Kartenserver, die mitlesen könnten: Die App zeichnet nur Richtung und Entfernung.
Grenzen: Wer meinen Ort bekommen hat, kann ihn sich merken. Blockierte in derselben Gruppe sehen, dass ich mitmache, aber nicht, wo ich bin. Starte ich die App neu, kann ein anderes Gruppenmitglied jemanden bis zu zehn Minuten nach dessen letzter Meldung noch einmal als „dabei“ erscheinen lassen, ohne Ort. Ein Relay sieht, dass unter einer Kanaladresse regelmäßig etwas läuft.

**Spiele** (`play.js`, `src/games`): Die Einladung ist eine Nachricht (1017), wer eingeladen wird, beginnt. Jeder Zug (1018) nennt Partie (`e`) und vorigen Zug (`prev`), jedes Gerät spielt die Partie daraus selbst nach und verwirft Unerlaubtes. Gibt es zwei Züge auf dieselbe Stellung, gilt der, auf den geantwortet wurde. Der Reihe nach spielt man Schach, Dame, Vier gewinnt, Schiffe versenken und Tic-Tac-Toe. Vier gewinnt: Ein Zug nennt nur die Spalte, wohin der Stein fällt, rechnet jedes Gerät selbst aus. Schiffe versenken: Beide legen sich per Hash auf ihre Flotte fest und decken am Ende auf.

**Pong** (`games/pong.js` Regeln und Ballflug, `core/match.js` Gespräch der zwei Geräte, `ui/pong.js` Spielfeld): Die Einladung ist eine Spielnachricht (1017), gespielt wird in flüchtigen Umschlägen (21059, innen 1031), auch über Funk. Geschlagen wird abwechselnd, jeder Schlag hat eine laufende Nummer, und über den eigenen Schläger entscheidet nur das eigene Gerät. Nach jedem Schlag oder Fehlschlag geht eine Nachricht mit Ort, Richtung, Tempo und Stand hinaus und wird wiederholt, bis die andere Seite die Nummer bestätigt. Eine gemeinsame Uhr gibt es nicht: Ein ankommender Ball fliegt ab dem Empfang die volle Zeit, ein weggehender um die gemessene Laufzeit länger und läuft dafür weich aus. Schlägerstellungen sind nur zum Ansehen, höchstens vier je Sekunde, und dürfen verloren gehen. Zufallszahlen beider Seiten binden jede Nachricht an dieses Treffen, Zahlen außerhalb der Regeln und zu viele Nachrichten zählen nicht. Ist jemand weg, hält das Spiel an und endet nach 30 Sekunden ohne Wertung.

Das Ergebnis ist ein Spielzug (1018): Wer verloren hat, meldet es und gilt damit als glaubwürdig. Meldet nur die andere Seite, fragt die App nach; widersprechen sich beide, gibt es keine Wertung. Für die Oberfläche: `openMatch(id)` öffnet das Feld, `awaits(id)` sagt, ob die andere Person dort wartet. Ereignisse: `match` (`{id, what}`, Spielverlauf) und `field` (`{id}`, jemand kommt oder geht).
Tags: `["e", id, "", "reply"]` Antwort, `t` Threads, `["style", id, "size=120", "ink=rot", "paper=pergament"]` Stil.

**Anrufe** (`call.js`, `src/ui/call.js`, `src/platform/media.js`): WebRTC des Browsers, Ton und Bild direkt von Gerät zu Gerät. `call.js` ist eine Zustandsmaschine ohne DOM; Verbindung, Uhr und Wege werden eingereicht. Die Einladung ist eine Nachricht (1023: `{video, s}`), damit sie auch eine schlafende Seite weckt und als Anruf im Verlauf bleibt; ihre Kennung ist die Anrufkennung. Älter als 45 Sekunden klingelt sie nicht mehr. Was daraus wurde, steht in bleibenden Vermerken (1025: `{s: on | no | busy | end | same, secs}`), die auch die eigenen anderen Geräte verstummen lassen.
Der rasche Austausch reist in flüchtigen Umschlägen (21059, innen 1024: `{c: Anruf, s: meine Sitzung, t: gemeinte Sitzung, n, y}`; `y`: `ring`, `here`, `desc`, `cand`, `ack`, `again`, `bye`). Jedes Gerät würfelt je Anruf eine Sitzung. Die kleinere bietet an, das ist immer die Seite, die annimmt: Angebot und Antwort, zwei Wege bis zum Bild. Gefundene Adressen reisen gleich mit, Nachzügler einzeln. Weil Flüchtiges verloren gehen kann, wird wiederholt, bis die andere Seite bestätigt oder die Verbindung steht. Reißt sie ab, sucht dieselbe Seite neue Wege (ICE-Neustart), nach 30 Sekunden ist Schluss.
Die Fingerabdrücke der Verschlüsselung (DTLS) stehen nur in diesen signierten, verschlüsselten Umschlägen. Gültig ist eine Beschreibung nur von der Person des Gesprächs, für diesen Anruf und meine Sitzung, mit einem noch nie gesehenen Zähler, und innerhalb eines Anrufs darf sich der Fingerabdruck nicht ändern. Vor dem Annehmen entsteht keine Verbindung und reist keine Adresse. Anrufen können nur angenommene Kontakte und Mitglieder von Gruppen, denen ich beigetreten bin.
Rufen beide gleichzeitig an, gilt der Anruf mit der kleineren Kennung, der andere wird zu `same`. Kamera und Mikrofon aus- und einschalten tauscht nur die Spur, neu ausgehandelt wird nichts; ein Datenkanal sagt der anderen Seite, was gerade an ist, und verabschiedet sich.

**Gruppenanrufe** laufen über dieselbe Zustandsmaschine: höchstens fünf Personen, jede mit jeder direkt verbunden, kein Videoserver. Wer drin ist, sagt es der Gruppe alle paar Sekunden (`in`: `{j: seit wann, e: Dauer, a, v}`); daraus weiß auch, wer nicht dabei ist, dass ein Anruf läuft und wer spricht (`rooms`), und kann dazukommen. Je Paar bietet die kleinere Sitzung an, egal wer zuerst da war. Wer sich 13 Sekunden nicht meldet und nicht verbunden ist, fällt heraus; war mein eigenes Netz weg, bin ich mit neuer Sitzung wieder dabei. Gehen beendet nichts, allein endet der Anruf. Ist er voll, geht, wer später kam (`j`, dann Sitzung), das entscheiden alle gleich. Zwei fast gleichzeitig begonnene Anrufe ziehen in den mit der kleineren Kennung.
Im Gruppenkanal lesen alle mit, deshalb ist alles außer `in` und dem allgemeinen `bye` noch einmal für die eine Person verschlüsselt (NIP-44 zwischen den beiden Konten, Feld `z`). Empfänger `to`, Anruf `c` und Sitzung stehen mit unter der Signatur des Absenders; Zähler und Sitzungen gelten je Absender, ein Mitglied kann also weder einen Fingerabdruck unterschieben noch ein anderes hinauswerfen. Blockierte bleiben in beide Richtungen draußen. Mit jeder weiteren Verbindung sinken Bitrate und Auflösung meines Bildes (`SHARE`, `RTCRtpSender.setParameters`).
Adressen von STUN und TURN stehen in `settings.stun` und `settings.turn` und gleichen sich zwischen den eigenen Geräten ab. TURN ist nicht voreingestellt; ohne ihn klappt es zwischen manchen Netzen nicht, das sagt die App dann.
Messwerte (`meter.js`, `src/ui/call-info.js`): Während eines Anrufs wird einmal je Sekunde `getStats()` gelesen, auch wenn niemand hinsieht, sonst fehlte später ein Teil der Datenmenge. Gezählt wird je Verbindung und Weg nur der Zuwachs; Neustarts und gehende Personen nehmen nichts weg. Lücken bleiben Lücken. Am Ende steht die Menge in `msg.data` an der Nachricht, nur auf diesem Gerät. Gezeigt wird das klein und ohne eigenes Fenster: `place()` sucht neben dem wirklichen Bild (Ränder, wenn das Format nicht passt), eigenem Bild, Kopf und Knöpfen eine freie Fläche, sonst liegt es durchscheinend über dem Bild. In der Gruppe ist es eine Zeile zwischen Bildern und Knöpfen, die Latenz je Person steht in der Kachel.

**Was trotzdem sichtbar bleibt:** Ein Relay sieht IP-Adressen und welche Adressen dieselbe Verbindung abfragt, also dass zwei Verbindungen denselben Kanal lesen, nicht wer dahintersteht.
Wer den geheimen Kontoschlüssel erbeutet, kann alles lesen, was noch auf den Relays liegt (keine Vorwärtsgeheimhaltung). Wer länger als 30 Tage nach einem Umzug noch an die alten Relays schreibt, erreicht niemanden mehr.

## Messenger (src/core/messenger.js) – Schnittstelle für die UI

```js
// Message
{ id, conv, from /*pubkey hex*/, mine, ts /*Sekunden*/, kind: 'text' | 'file',
  text, style: {id, size, ink, paper} | null,
  tags: ['urlaub'],          // Threads, kleingeschrieben, ohne #
  replyTo: id | null, album /*nur bei zusammen verschickten Bildern*/,
  file: { url, mime, size, name, w, h, duration, waveform /*[0..100]*/, x, key, nonce } | null,
  type: 'text' | 'image' | 'audio' | 'file' | 'game' | 'find' | 'call', until /*nur find*/,
  call: { video, how /*'' offen, on, end, lost, no, busy, none, same*/, secs } | null, data: { up, down } /*Byte, nur hier gemessen*/,
  saved: 'dateiname.jpg' | null,   // Name im Galerie-Ordner
  links: ['https://…'], reactions: { <pubkey>: '❤️' },
  editedAt: ts | null, deleted: bool, status: 'pending' | 'sent' | 'failed' | null }

// Conversation (id = Kontoschlüssel des Kontakts, Gruppen-id oder der eigene Schlüssel für Notizen)
{ id, peers: [pubkey], group: bool, name /*fertiger Anzeigename*/, last: Message | null, ts, unread, accepted /*false = Anfrage*/, waiting /*hat mich noch nicht angenommen*/,
  nearOnly /*nur über Bluetooth*/, swap: {mine, theirs} /*wer die Nostr-Kontakte austauschen möchte*/ }

// Contact
{ id /*pubkey*/, name /*eigener Name*/, theirs /*nennt sich selbst*/, status: 'contact' | 'request' | 'blocked' }
```

Synchron: `m.me` → `{pubkey, nsec, name}` oder `null`; `m.contacts()`; `m.blocked()`; `m.contact(pubkey)`; `m.isContact(pubkey)`;
`m.displayName(pubkey)`; `m.theirName(pubkey)`; `m.conversations()` (neueste zuerst; auch Kontakte ohne Nachrichten, `last: null`); `m.conversation(id)`; `m.groupCreator(id)`;
`m.invites()` → `[{id, label, created, joined}]`; `m.inviteCode(id)`; `m.asked(pubkey)`; `m.relays()` → `[{url, connected}]`;
`m.settings` → `{relays, blossom, plainStyles, emoticons, receipts, typing, imageQuality, styleTweaks}`;
`m.typing(conv, on)`; `conversation.typing` → [pubkey]; `msg.got` → `{pubkey: 1 angekommen | 2 gelesen}`;
`m.invitePlay(conv, spiel)`, `m.plays()` (alle Partien: ich bin dran, laufende, beendete), `m.game(msgId)` → `{engine, state, players, me, turn, over, moves}`, `m.playMove(msgId, zug)` (`'aufgeben'` geht immer), `m.markSeen(msgId)`;
`m.useRadio(funkgerät)`, `m.settings.near`, `conversation.near`, `m.searchNearby(an)`, `m.nearby()` → `[{link, name, code, mine, theirs}]`, `m.confirmNearby(link)`;
`m.fire()` → `{on, until, people: [{id, contact, name, heat /*0…1 oder null*/, areas, languages, topics: [{id, text, both}], heart}]}`, `m.feedFire()`, `m.giveHeart(id, an)`, `m.hideSpark(id)`, `m.lookAtSpark(id | null)`;
`m.find(conv)` → `{on, until, me, people: [{id, here, lat, lon, acc, at, distance /*m*/, bearing /*Grad*/, heat}]}`, `m.finding()` → [conv], `m.stopFind(conv)`, `m.setPlace({lat, lon, acc} | null)`;
`m.favorites()` → `[{id, title, why, topic: {id, text}, created}]`, `m.saveFavorite({id?, title, why, topic})`, `m.removeFavorite(id)`, Ereignis `favorites`: „Dafür brenne ich“, je Eintrag eine Zeile in der Ablage. `m.topics(liste?)` → `[{id, text, n}]`: ihre Kategorien. `m.theirFavorites(pubkey)` → `[{title, why, topic}]`: die Liste eines Kontakts (Ereignis `contacts`). Kontakte bekommen Änderungen gesammelt mit der nächsten Vorstellung, Gruppen und Anfragende nicht.
`m.todos()` → `[{id, text, done, top, created, from: {conv, id} | null}]`, `m.addTodo({text, from?})` → id, `m.saveTodo(id, text)`, `m.tickTodo(id, an)`, `m.raiseTodo(id)`, `m.removeTodo(id)`, `m.clearDone()`, Ereignis `todos`; `m.diary()` → `[{id, day: '2026-03-09', text, style, created, version}]`, `m.saveDiary({id?, version?, day, text, style})` → Eintrag, `m.removeDiary(id)`, Ereignis `diary`. `m.search` liefert beides mit.
`m.canCall(conv)`, `m.phone` → `view()`, `hangup()`, `mute(an)`, `use('video', spur | null)`; Ereignis `call`;
`m.settings.doubts` → `[{id, text}]`, `m.settings.languages` → `['de']` (gleichen sich zwischen den eigenen Geräten ab).

Asynchron: `createAccount(name)`, `importAccount(nsec)`, `logout()`, `setName(name)`, `setSettings(patch)`,
`newInvite(label)` → id, `revokeInvite(id)`, `join(decodeInvite(link), name?)` → pubkey, `askMember(pubkey)` (aus einer gemeinsamen Gruppe),
`renameContact(pubkey, name)`, `removeContact(pubkey)` (samt Verlauf), `block(pubkey)`, `unblock(pubkey)`, `acceptConversation(id)`,
`createGroup([pubkey, …], name?)` → id, `renameGroup(id, name)`, `deleteConversation(id)` (Kontakt: Verlauf hier; Gruppe: verlassen),
`messages(convId, {now}?)` → Message[] aufsteigend (gelöschte mit `deleted: true`; `now`: nur, was im Speicher liegt), `hasOlder(convId)`, `hold(convId)` → Abmeldung, `message(id)` (null auch für schlafende),
`send(convId, {text, style, replyTo, thread})`,
`sendFile(convId, {bytes, mime, name, w, h, duration, waveform, replyTo, thread}, onProgress)` – wirft bei Upload-Fehler,
`edit(id, {text, style})`, `remove(id, {everyone})`, `react(id, emoji | null)`, `retry()`, `markRead(convId)`,
`search(query, {conv?, limit?})` → `{conversations: Conversation[], messages: Message[]}` (Teilwörter, mehrere Wörter = UND, ohne Akzente/Groß-Klein),
`media({conv?, type: 'image'|'audio'|'file'|'link'})` → Message[] neueste zuerst, `unsaved()` → empfangene Bilder ohne Galerie, `fetchFile(message)` → Uint8Array (entschlüsselt, geprüft),
`offerSwap(conv, an)`, `shareArea(id, an)`, `sharesArea(id)`, `wantsArea()`, `setArea(ort)`, `distanceTo(id)` (`{at, distance: Meter oder null}` oder null), `setSaved(id, name)`, `startCall(id, {audio, video}, mitBild)`, `acceptCall({audio, video})`, `lightFire()`, `leaveFire()`, `startFind(conv, minuten)`.

Ereignisse: `m.addEventListener('change', e => e.detail)` mit `detail.type`:
`message` (`{message, isNew}`), `typing` (`{conv}`), `near`, `nearby`, `paired` (`{conv}`), `find` (`{conv}`), `fire`, `sparked` (`{conv, warm: [Text], cold: [Text], on}`, beide haben gewunken; on: Bluetooth-Chat wurde dabei eingeschaltet), `swap` (`{conv}`, möchte austauschen), `moved` (`{from, to}`, aus der Bekanntschaft ist ein Kontakt geworden; `m.movedTo(id)`), `conversations`, `contacts`, `groups`, `invites`, `relays`, `account`, `settings`.

Weitere reine Helfer: `src/core/text.js` → `tokenize(text)` liefert `[{type: 'text'|'link'|'tag', value, href?}]`,
`extractTags(text)`, `extractLinks(text)`, `replaceEmoticons(text)`, `normalize(text)`, `matchRanges(text, query)` → `[[start, end], …]`, `isEmojiOnly(text)`.
`src/core/styles.js` → `STYLES`, `INKS`, `PAPERS`, `cleanStyle(raw)`, `styleToTag(style)`, `styleFromTag(tag)`.
`src/ui/style.js` → `applyStyle(el, style | null)`. `src/ui/nearby.js` → neue Leute in der Nähe als einklappbare Liste (Kontakte stehen nur in der Kontaktliste; ohne Bluetooth zugeklappt), `src/ui/fire.js` → dasselbe als Lagerfeuer. `src/ui/glow.js` → Schreibanimation der Ringschrift, `src/ui/light.js` → Licht, das beim Ringpapier durch die Buchstaben dringt.

## Plattform (src/platform/)

```js
// image.js  – vier Stufen
QUALITIES = [{id:'sd',label:'SD'}, {id:'hd',label:'HD'}, {id:'full',label:'Volle Auflösung'}, {id:'original',label:'Original'}]
encodeImage(file, qualityId) → {bytes, mime, name, w, h}   // original: Bytes unverändert
// recorder.js
startRecording({onLevel}) → {stop() → {bytes, mime, duration, waveform}, cancel()}
// media.js  – für Anrufe
openMedia(mitBild) → {audio, video, problem}, openCamera('user' | 'environment') → Spur, cameras() → Anzahl, play('ring' | 'wait') → anhalten()
// speech.js
speech.info(sprachen) → {load, langs: [{id, state: 'ready'|'loading'|'missing'}]} | null, speech.load(sprache, onProgress) → 'ready'|'later'
speech.decode(ArrayBuffer) → Float32Array; speech.run(samples, sprache, {onText, onProgress, signal}) → Text
// gallery.js
gallery.supported, gallery.state() → 'unsupported'|'none'|'locked'|'ready'
gallery.choose(), gallery.unlock()   // brauchen Nutzer-Geste
gallery.save(name, bytes, mime), gallery.read(name) → File | null
saveManually(name, bytes, mime)      // Teilen-Menü bzw. Download
// qr.js
qrSvg(text) → SVGElement; canScan() → Promise<bool>; scan(videoEl, signal) → string
// store.js  – IndexedDB; für Nachrichten zusätzlich ways(), ids(way), along(way, ab?), marked(marke), für alle Tabellen part(tabelle, nach, n), fill(tabelle, zeilen)
```

## Oberfläche (src/ui/)

`app.js` startet, routet über den Hash und zeigt zwei Spalten (`#list`, `#main`), auf dem Handy eine.
Jeder Bildschirm exportiert `render(root, params, ctx)` und liefert eine Aufräumfunktion.
`ctx = { m, platform, go(path), back() }`. Routen: `''`, `chat/:id`, `chat/:id/t/:tag`, `chat/:id/m/:msgId`,
`info/:id`, `contact/:pubkey`, `add`, `add/:code`, `group`, `search`, `media/:type`, `media/:type/:convId`, `games`, `game/:id`, `settings`, `about`, `privacy`, `tech`, `tech/:kapitel`.
Gemeinsames: `dom.js` (`h`, `icon`, `sheet`, `confirmSheet`, `toast`, `avatar`, Formatierung), `files.js` (`fileUrl(ctx, msg)`, `openFile`), `viewer.js` (`openViewer(ctx, messages, index)`).
Fertige Bausteine: `richtext.js` (`richText`, `highlight`, `snippet`), `files.js` (`fileUrl`, `primeFile`, `saveFile`, `trusted`, `fileName`, `ctx.saveOpenImages()`),
`dom.js` zusätzlich `iconBtn`, `menuSheet`, `preview`, `copyText`, `fmtTime/Day/When/Size/Duration`.

Entwicklung: `npm run dev` (App, Test-Relay und Test-Datei-Server auf http://localhost:8787, Daten nur im RAM), `npm test`.

`sw.js` hält immer eine vollständige Fassung der App vor und sucht bei jedem Öffnen im Hintergrund nach einer neuen; sie gilt ab dem
nächsten Öffnen. Neue Dateien müssen dort in `FILES` stehen (ein Test prüft das).

### Benachrichtigungen, Stummschalten, Gesprächseinstiege
- `ui/notices.js` meldet nur, wenn niemand hinsieht. `settings.notes` schaltet alles ab, `settings.noteText` lässt den Inhalt weg; beides gilt je Gerät.
- Stumm ist ein Zeitpunkt (`muted`) in der Kontakt- oder Gruppenzeile und gleicht sich deshalb zwischen den eigenen Geräten ab. Nachrichten kommen an und zählen in der Liste, aber nicht im App-Symbol. Die andere Seite erfährt nichts.
- Anrufe: `native.ring` klingelt, bis der Zustand `ring` endet; danach steht einmal „Verpasster Anruf“ da. Bei stumm geschalteten Gesprächen klingelt nichts, der Anruf ist nur zu sehen.
- „Jemand Neues ist in der Nähe“ gibt es nur, solange man selbst sichtbar ist: höchstens alle zehn Minuten und je Person einmal. Funken behalten ihre id auch, wenn die Funkkennung wechselt.
- `ui/chat-start.js` steht immer über der ersten Nachricht: die Spiele zum Starten und bis zu drei Einträge aus der Liste der Person, Gemeinsames zuerst. Antippen hängt den Eintrag an die nächste Nachricht (`about`, Tag `love` mit Titel, Kategorie-id und -name, auf 80/60/40 Zeichen gekürzt); den Text schreibt man selbst. Dasselbe geht in den Chat-Infos, auf der Kontaktseite und unter „Meine Kontakte“ (`talkAbout`).
- `ui/starters.js` schlägt im leeren Chat Sätze vor, solange noch keine Liste da ist. Ein Tipp füllt nur das Eingabefeld, gesendet wird nichts von selbst.

### Je Kontakt: Kennengelernt, Chatfarbe
- `since` (kennengelernt) entsteht einmal, wenn jemand Kontakt wird. `seen = { at, n }` zählt Begegnungen über Funk; erst nach einer Stunde Pause ist es eine neue. Beides gleicht sich zwischen den eigenen Geräten ab und verschwindet mit dem Kontakt.
- `color` steht in der Kontakt- oder Gruppenzeile und meint einen Eintrag aus `COLORS` (core/styles.js). `ui/tint.js` färbt damit die eigenen Blasen und das Kürzel; Hell und Dunkel rechnet das CSS aus dem Farbton.
