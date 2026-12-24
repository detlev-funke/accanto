# Accanto – Architektur

Nostr-Chat als PWA. **Keine npm-Pakete, kein Build-Schritt**: Die Dateien im Repo sind die App.
Einzige Fremdanteile sind eingecheckt: die auditierte Kryptografie `vendor/noble` (MIT) und Schriften (OFL).

## Schichten

| Ordner | Inhalt | Regel |
|---|---|---|
| `src/core/` | Protokoll, Krypto, Messenger-Logik | Kein DOM, kein `window`, läuft auch in Node (Tests) |
| `src/platform/` | Speicher, Galerie, Mikrofon, Bluetooth, Bilder, QR | Einzige Stelle mit Geräte-APIs; wird für native Apps ausgetauscht |
| `src/ui/` | Oberfläche | Spricht nur mit `Messenger` (core) und `platform` |

UI-Texte deutsch (du-Form), Bezeichner englisch, Kommentare deutsch und sparsam. ES-Module, relative Pfade
(die App muss auch unter einem Unterpfad wie `/accanto/` laufen). CSP verbietet Inline-Skripte und
Inline-`style`-Attribute in HTML-Strings; Styles per Klasse oder `el.style.setProperty`. Nie `innerHTML` mit fremden Daten.

## Nostr

| Zweck | Umsetzung |
|---|---|
| Text | NIP-17 Kind 14, NIP-44-verschlüsselt, NIP-59 Gift Wrap (Kind 1059), auch als Kopie an sich selbst |
| Dateien, Bilder, Sprache | NIP-17 Kind 15; Datei AES-256-GCM-verschlüsselt auf Blossom (BUD-01/02), hochgeladen mit einem je Datei abgeleiteten Schlüssel |
| Antwort | `["e", <id>, "", "reply"]` |
| Reaktion | Kind 7 im Gift Wrap |
| Bearbeiten | Kind 1010 im Gift Wrap, `e` = Original (Accanto-eigen, kein NIP-17-Standard) |
| Löschen für alle | Kind 5 im Gift Wrap, `e` = Original |
| Gruppen | NIP-17 mit mehreren `p`-Tags, Name über `subject` |
| Threads | `t`-Tags in der Nachricht |
| Stil | `["style", id, "size=120", "ink=rot", "paper=pergament"]` – andere Clients ignorieren es |
| Profil / Posteingang | Kind 0 / Kind 10050 |

## Messenger (src/core/messenger.js) – Schnittstelle für die UI

```js
// Message
{ id, conv, from /*pubkey hex*/, mine, ts /*Sekunden*/, kind: 'text' | 'file',
  text, style: {id, size, ink, paper} | null,
  tags: ['urlaub'],          // Threads, kleingeschrieben, ohne #
  replyTo: id | null,
  file: { url, mime, size, name, w, h, duration, waveform /*[0..100]*/, x, key, nonce } | null,
  type: 'text' | 'image' | 'audio' | 'file',
  saved: 'dateiname.jpg' | null,   // Name im Galerie-Ordner
  links: ['https://…'], reactions: { <pubkey>: '❤️' },
  editedAt: ts | null, deleted: bool, status: 'pending' | 'sent' | 'failed' | null }

// Conversation (id = pubkey bei 1:1, Hash bei Gruppen)
{ id, peers: [pubkey], group: bool, name /*fertiger Anzeigename*/, last: Message | null, ts, unread, accepted /*false = Anfrage*/ }

// Contact
{ pubkey, name /*eigener Name*/, status: 'contact' | 'blocked' }
```

Synchron: `m.me` → `{pubkey, npub, nsec, name}` oder `null`; `m.contacts()`; `m.contact(pubkey)`; `m.isContact(pubkey)`;
`m.displayName(pubkey)`; `m.conversations()` (neueste zuerst; auch Kontakte ohne Nachrichten, `last: null`); `m.conversation(id)`;
`m.relays()` → `[{url, connected}]`; `m.settings` → `{relays, blossom, plainStyles, emoticons, imageQuality, styleTweaks}`.

Asynchron: `createAccount(name)`, `importAccount(nsec)`, `logout()`, `setName(name)`, `setSettings(patch)`,
`addContact(npubOrHexOrNprofile, name?)` → pubkey, `renameContact(pubkey, name)`, `removeContact(pubkey)`, `block(pubkey)`, `unblock(pubkey)`,
`acceptConversation(id)`, `openConversation([pubkey, …], name?)` → id, `renameGroup(id, name)`, `deleteConversation(id)` (nur lokal),
`messages(convId)` → Message[] aufsteigend (gelöschte mit `deleted: true`), `message(id)`,
`send(convId, {text, style, replyTo, thread})`,
`sendFile(convId, {bytes, mime, name, w, h, duration, waveform, replyTo, thread}, onProgress)` – wirft bei Upload-Fehler,
`edit(id, {text, style})`, `remove(id, {everyone})`, `react(id, emoji | null)`, `retry()`, `markRead(convId)`,
`search(query, {conv?, limit?})` → `{conversations: Conversation[], messages: Message[]}` (Teilwörter, mehrere Wörter = UND, ohne Akzente/Groß-Klein),
`media({conv?, type: 'image'|'audio'|'file'|'link'})` → Message[] neueste zuerst, `fetchFile(message)` → Uint8Array (entschlüsselt, geprüft),
`setSaved(id, name)`.

Ereignisse: `m.addEventListener('change', e => e.detail)` mit `detail.type`:
`message` (`{message, isNew}`), `conversations`, `contacts`, `profile` (`{pubkey}`), `relays`, `account`, `settings`.

Weitere reine Helfer: `src/core/text.js` → `tokenize(text)` liefert `[{type: 'text'|'link'|'tag', value, href?}]`,
`extractTags(text)`, `extractLinks(text)`, `replaceEmoticons(text)`, `normalize(text)`, `matchRanges(text, query)` → `[[start, end], …]`, `isEmojiOnly(text)`.
`src/core/styles.js` → `STYLES`, `INKS`, `PAPERS`, `cleanStyle(raw)`, `styleToTag(style)`, `styleFromTag(tag)`.
`src/ui/style.js` → `applyStyle(el, style | null)`. `src/ui/glow.js` → Schreibanimation der Ringschrift, `src/ui/light.js` → Licht, das beim Ringpapier durch die Buchstaben dringt.

## Plattform (src/platform/)

```js
// image.js  – vier Stufen
QUALITIES = [{id:'sd',label:'SD'}, {id:'hd',label:'HD'}, {id:'full',label:'Volle Auflösung'}, {id:'original',label:'Original'}]
encodeImage(file, qualityId) → {bytes, mime, name, w, h}   // original: Bytes unverändert
// recorder.js
startRecording({onLevel}) → {stop() → {bytes, mime, duration, waveform}, cancel()}
// gallery.js
gallery.supported, gallery.state() → 'unsupported'|'none'|'locked'|'ready'
gallery.choose(), gallery.unlock()   // brauchen Nutzer-Geste
gallery.save(name, bytes, mime), gallery.read(name) → File | null
saveManually(name, bytes, mime)      // Teilen-Menü bzw. Download
// bluetooth.js
bluetooth.available() → Promise<bool>; bluetooth.exchange({pubkey, name}) → {pubkey, name}
// qr.js
qrSvg(text) → SVGElement; canScan() → Promise<bool>; scan(videoEl, signal) → string
// store.js  – IndexedDB
```

## Oberfläche (src/ui/)

`app.js` startet, routet über den Hash und zeigt zwei Spalten (`#list`, `#main`), auf dem Handy eine.
Jeder Bildschirm exportiert `render(root, params, ctx)` und liefert eine Aufräumfunktion.
`ctx = { m, platform, go(path), back() }`. Routen: `''`, `chat/:id`, `chat/:id/t/:tag`, `chat/:id/m/:msgId`,
`info/:id`, `contact/:pubkey`, `add`, `add/:npub`, `group`, `search`, `media/:type`, `media/:type/:convId`, `settings`.
Gemeinsames: `dom.js` (`h`, `icon`, `sheet`, `confirmSheet`, `toast`, `avatar`, Formatierung), `files.js` (`fileUrl(ctx, msg)`, `openFile`), `viewer.js` (`openViewer(ctx, messages, index)`).
Fertige Bausteine: `richtext.js` (`richText`, `highlight`, `snippet`), `files.js` (`fileUrl`, `primeFile`, `saveFile`, `trusted`, `fileName`, `ctx.saveOpenImages()`),
`dom.js` zusätzlich `iconBtn`, `menuSheet`, `preview`, `copyText`, `fmtTime/Day/When/Size/Duration`.

Entwicklung: `npm run dev` (App, Test-Relay und Test-Datei-Server auf http://localhost:8787, Daten nur im RAM), `npm test`.

`sw.js` hält immer eine vollständige Fassung der App vor und sucht bei jedem Öffnen im Hintergrund nach einer neuen; sie gilt ab dem
nächsten Öffnen. Neue Dateien müssen dort in `FILES` stehen (ein Test prüft das).

**Einladungscode:** Link und QR-Code enthalten einen aus dem Schlüssel abgeleiteten Code (`me.code`). Bis zur ersten Antwort geht verschlüsselt
`["invite", sha256(code:absender)[0..16]]` mit, in Gruppen je Mitglied. Der Beleg gilt nur für diesen Absender. Von Fremden ohne ihn wird nichts gespeichert oder angezeigt; die Umschläge warten nur bis zum Schließen der App im
Arbeitsspeicher, falls noch der Beleg für die Bekanntschaft nachkommt. Gruppen kommen durch, sobald ein Kontakt darin schreibt.
