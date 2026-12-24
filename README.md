# Accanto

Privater Chat über [Nostr](https://nostr.com) als installierbare Web-App (PWA).
Kein npm-Paket, kein Build-Schritt: Die Dateien im Repo sind die App.

**Kann:** Einzel- und Gruppenchats · Hashtags als Threads · Schriftstile je Nachricht (Mittelerde, glühende Ringschrift und eine lesbare Fassung davon, Schwung, Sütterlin, Technik, Herzlich) ·
Bilder in vier Qualitätsstufen, Sprachnachrichten, Dateien (alles verschlüsselt) · Antworten, Bearbeiten, Löschen für alle, Reaktionen ·
Emojis und Emoticons · Teilwort-Suche · Übersichten für Bilder, Links, Dateien, Audio · empfangene Bilder direkt in den Galerie-Ordner ·
Kontakte per QR-Code, Link oder Bluetooth · Spam-Schutz: Schreiben kann dir nur, wer deinen Einladungslink hat oder dein Kontakt ist.

## Starten

```sh
npm run dev   # http://localhost:8787 – mit eigenem Test-Relay und Test-Datei-Server, Daten nur im RAM
npm test
```

Für echte Geräte die Dateien auf irgendeinen statischen **HTTPS**-Webspace legen (z. B. GitHub Pages, auch in einem Unterordner).
GitHub Pages: Settings → Pages → „Deploy from a branch“, Branch wählen, Ordner `/ (root)`. Jeder Push auf den Branch aktualisiert die App.
Mikrofon, Bluetooth, Installation und Galerie-Ordner funktionieren im Browser nur über HTTPS.

## Grenzen im Browser

| Thema | Stand |
|---|---|
| Empfangene Bilder in die Galerie | Chrome/Edge (Android, Desktop): automatisch in einen einmal gewählten Ordner. iPhone und Firefox: einzeln über „Sichern“ – Browser dürfen dort nicht selbst in die Fotos schreiben. |
| Bluetooth-Schlüsselaustausch | Browser können Bluetooth-Geräte nur suchen, nicht selbst gefunden werden. Die Suche ist fertig (Profil: `src/core/ble-profile.js`); die Gegenstelle braucht die spätere native App. Bis dahin: QR-Code oder Link teilen. iPhone-Browser können gar kein Bluetooth. |
| Benachrichtigungen | Nur solange die App offen ist (Zähler). Push bei geschlossener App bräuchte einen eigenen Server oder die native App. |
| Löschen/Bearbeiten für alle | Accanto-Apps halten sich daran; andere Nostr-Apps können Nachrichten behalten. |

## Weg zur nativen App

`src/core` kennt weder DOM noch Browser, alles Gerätenahe steckt in `src/platform`. Eine native Hülle (Android WebView, iOS WKWebView)
liefert dieselben Dateien aus und ersetzt nur einzelne Module dieses Ordners – ohne Framework. Details: [docs/ARCHITEKTUR.md](docs/ARCHITEKTUR.md).

## Fremde Bestandteile (eingecheckt)

`vendor/noble` – auditierte Kryptografie von Paul Miller, MIT (`dev/vendor.sh` holt sie neu) · Schriften: [fonts/LIZENZEN.md](fonts/LIZENZEN.md) ·
Emoji-Namen: Unicode CLDR über emojibase-data, MIT.
