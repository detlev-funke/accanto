# Schriften

Alle Schriften dürfen eingebettet und weiterverteilt werden. Lizenztexte: `lizenzen/`.

| Datei | Stil | Schrift | Urheber | Lizenz | Quelle |
|---|---|---|---|---|---|
| `bricolage-700.woff2` | Überschriften | Bricolage Grotesque | The Bricolage Grotesque Project Authors | [OFL 1.1](lizenzen/OFL-Bricolage-Grotesque.txt) | npm `@fontsource/bricolage-grotesque` 5.3.2 |
| `mittelerde.woff2` | Mittelerde | Uncial Antiqua | Brian J. Bonislawsky (Astigmatic) | [OFL 1.1](lizenzen/OFL-Uncial-Antiqua.txt) | npm `@fontsource/uncial-antiqua` 5.3.1 |
| `ring.woff2` | Ringschrift | Accanto Ringschrift, eigene Zeichnung | The Accanto Authors | [OFL 1.1](lizenzen/OFL-Accanto-Ringschrift.txt) | [`quellen/ring.py`](quellen/ring.py) |
| `ring-lesbar.woff2` | Ring lesbar | Accanto Ringschrift Lesbar, eigene Zeichnung | The Accanto Authors | [OFL 1.1](lizenzen/OFL-Accanto-Ringschrift.txt) | [`quellen/ring_lesbar.py`](quellen/ring_lesbar.py) |
| `schwung.woff2` | Schwung | Great Vibes | The Great Vibes Pro Project Authors | [OFL 1.1](lizenzen/OFL-Great-Vibes.txt) | npm `@fontsource/great-vibes` 5.3.1 |
| `technik.woff2` | Technik | Share Tech Mono | Ralph du Carrois (Carrois Type Design) | [OFL 1.1](lizenzen/OFL-Share-Tech-Mono.txt) | npm `@fontsource/share-tech-mono` 5.3.1 |
| `herzlich.woff2` | Herzlich | Merienda | The Merienda Project Authors | [OFL 1.1](lizenzen/OFL-Merienda.txt) | npm `@fontsource/merienda` 5.3.1 |
| `suetterlin.woff2` | Sütterlin | Accanto Suetterlin, abgeleitet von `wesu` | Walter Entenmann (Original) | [LPPL 1.3c](lizenzen/LPPL-1.3c.txt) | [CTAN: schulschriften](https://ctan.org/pkg/schulschriften) |

Die OFL-Dateien mit npm-Quelle sind unverändert die lateinischen Teilschriften aus den genannten Paketen (Dateiname geändert, Schriftname nicht).
`…-ext.woff2` und `…-kyrillisch.woff2` sind weitere Teilschriften derselben Schriften für Polnisch, Türkisch, Ukrainisch und andere, ebenso unverändert
(Bricolage Grotesque, Great Vibes und Merienda aus Version 6.0.0, Uncial Antiqua aus 5.3.1). Share Tech Mono hat keine; dort springt die Schrift des Geräts ein.

## Sütterlin

`suetterlin.woff2` ist eine **geänderte Fassung** der METAFONT-Schrift `wesu` (Sütterlin-Ausgangsschrift von 1911) aus dem Paket
„schulschriften“ von Walter Entenmann. Der Originalautor betreut sie nicht. Das unveränderte Original gibt es unter dem CTAN-Link oben.
Geändert: Umrisse statt METAFONT, schmaler, kräftigere Feder, OpenType-Regeln für Verbindungen, Wortenden und langes/rundes s,
zusätzliche Akzent- und Satzzeichen. Die Einzelheiten und der Weg zur Datei stehen in [`quellen/suetterlin.py`](quellen/suetterlin.py).

## Ringschrift

`ring.woff2` ist für Accanto neu gezeichnet: Federzüge als Punktfolgen in [`quellen/ring.py`](quellen/ring.py), keine fremde Schrift als Vorlage.
Die Zuordnung ist eine deutsche Lesart der Tengwar: Vokalzeichen stehen über dem folgenden Mitlaut, ohne Mitlaut auf einem Träger;
sch, ch, st, sp, ng, ei, au, eu, ie sind eigene Zeichen, Doppelbuchstaben tragen einen Strich darunter, nt, nd, nk, mp, mb einen darüber.
Der Text in der Nachricht bleibt normales Latein.
