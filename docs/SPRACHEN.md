# Sprachen

Accanto spricht dreißig Sprachen. Die Quelle ist Englisch: Der englische Satz steht im Code (`t('…')`) und ist zugleich der Schlüssel im Wörterbuch `src/lang/<kürzel>.js`. Fehlt eine Übersetzung, erscheint der englische Satz.

`node dev/lang.mjs` meldet je Sprache, was fehlt, übrig ist oder nicht passt (Platzhalter, Mehrzahlformen, Zahlen); `node dev/lang.mjs sv` nur für eine. Die Tests verlangen, dass alle Sprachen vollständig sind.

## Neuer oder geänderter Satz

1. Im Code auf Englisch schreiben, kurz und warm.
2. In allen Dateien unter `src/lang/` übersetzen. Ein geänderter englischer Satz ist ein neuer Schlüssel.

## Neue Sprache

1. `node dev/lang.mjs xx --neu > src/lang/xx.js` legt die Vorlage an.
2. Zeile in `LANGS` (`src/ui/lang.js`), Datei in `FILES` (`sw.js`).
3. Suchwörter für Emojis, falls es sie gibt: `dev/build-emoji.mjs`. Sonst sucht man dort auf Englisch.
4. Fragen zum Kennenlernen: `src/data/talk-xx.json` mit allen Fragen und Paaren in derselben Reihenfolge wie `talk-en.json`, auch in `FILES`. Lange Wörter der Paare bekommen ein weiches Trennzeichen.
5. iPhone: `ios/App/xx.lproj/InfoPlist.strings`.

## Regeln

- Ton: locker, warm und kurz, wie unter Freunden. Das Du nehmen, wo es eins gibt. Den Sinn übersetzen, nicht die Wörter. Knöpfe möglichst nicht länger als im Englischen.
- `{platzhalter}` bleiben genau so stehen, dürfen aber an jede Stelle im Satz. `{1}` steht in Fehlermeldungen für eingesetzten Text.
- Mehrzahl ist ein Objekt mit allen Formen der Sprache (`one`, `few`, `many`, `other` …). In der Einzahl darf `{n}` fehlen.
- Hinter `|` steht nur ein Hinweis, was gemeint ist: `Queen|Chess` ist die Schachfigur. Nicht mit übersetzen.
- Lange Wörter auf den Kacheln des Startbildschirms bekommen einen weichen Trennstrich (U+00AD), sonst ragen sie auf schmalen Handys hinaus.
- Anführungszeichen und Auslassungspunkte wie in der Sprache üblich.
- Accanto hat kein Konto. Es heißt überall „Schlüssel“, nie „Konto“; nur „Kein Konto nötig“ stimmt.
- Zum Kennenlernen winkt man sich zu. Nichts davon soll nach Partnersuche klingen.
- Personen neutral ansprechen und beschreiben, wo die Sprache es hergibt.
- „Accanto“, „Nostr“, „Bluetooth“ und Adressen bleiben, wie sie sind. „Relay“ steht in der Form, die in der Sprache üblich ist (реле, relé), überall gleich.
