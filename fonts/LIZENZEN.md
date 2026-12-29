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

## Schriften der Gefühle

Unveränderte Teilschriften (latin, latin-ext, cyrillic) aus den genannten Paketen, nur die Dateinamen sind kürzer.

| Datei | Schrift | Urheber | Lizenz | Quelle |
|---|---|---|---|---|
| `gefuehl/abril-fatface.woff2` | Abril Fatface | 2011, TypeTogether (www.type-together.com) | [OFL 1.1](lizenzen/OFL-Abril-Fatface.txt) | npm `@fontsource/abril-fatface` 6.0.0 |
| `gefuehl/berkshire-swash.woff2` | Berkshire Swash | 2012 by Brian J. Bonislawsky DBA Astigmatic (AOETI) (astigma@astigmatic.com), with Reserved Font Names "Berkshire Swash" | [OFL 1.1](lizenzen/OFL-Berkshire-Swash.txt) | npm `@fontsource/berkshire-swash` 6.0.0 |
| `gefuehl/bungee.woff2` | Bungee | 2023 The Bungee Project Authors (https://github.com/djrrb/Bungee) | [OFL 1.1](lizenzen/OFL-Bungee.txt) | npm `@fontsource/bungee` 6.0.1 |
| `gefuehl/butcherman.woff2` | Butcherman | 2011, Typomondo | [OFL 1.1](lizenzen/OFL-Butcherman.txt) | npm `@fontsource/butcherman` 6.0.0 |
| `gefuehl/cabin-sketch.woff2` | Cabin Sketch | 2011 The Cabin Project Authors (impallari@gmail.com), with Reserved Font Name "Cabin", "Cabin Sketch" | [OFL 1.1](lizenzen/OFL-Cabin-Sketch.txt) | npm `@fontsource/cabin-sketch` 6.0.0 |
| `gefuehl/caveat-brush.woff2` | Caveat Brush | 2015 Google Inc | [OFL 1.1](lizenzen/OFL-Caveat-Brush.txt) | npm `@fontsource/caveat-brush` 6.0.0 |
| `gefuehl/cherry-bomb-one.woff2` | Cherry Bomb One | 2019 The Cherry Bomb Project Authors (https://github.com/satsuyako/CherryBomb) | [OFL 1.1](lizenzen/OFL-Cherry-Bomb-One.txt) | npm `@fontsource/cherry-bomb-one` 6.0.0 |
| `gefuehl/chewy.woff2` | Chewy | 2010 by Font Diner, Inc DBA Sideshow | [Apache 2.0](lizenzen/Apache-2.0.txt) | npm `@fontsource/chewy` 6.0.0 |
| `gefuehl/cinzel-decorative.woff2` | Cinzel Decorative | 2012 Natanael Gama (info@ndiscovered.com), with Reserved Font Name 'Cinzel' | [OFL 1.1](lizenzen/OFL-Cinzel-Decorative.txt) | npm `@fontsource/cinzel-decorative` 6.0.0 |
| `gefuehl/covered-by-your-grace.woff2` | Covered By Your Grace | 2010, Kimberly Geswein (kimberlygeswein.com) | [OFL 1.1](lizenzen/OFL-Covered-By-Your-Grace.txt) | npm `@fontsource/covered-by-your-grace` 6.0.0 |
| `gefuehl/creepster.woff2` | Creepster | 2011, Font Diner, Inc (diner@fontdiner.com) | [OFL 1.1](lizenzen/OFL-Creepster.txt) | npm `@fontsource/creepster` 6.0.0 |
| `gefuehl/delius-swash-caps.woff2` | Delius Swash Caps | 2010, 2011, Natalia Raices | [OFL 1.1](lizenzen/OFL-Delius-Swash-Caps.txt) | npm `@fontsource/delius-swash-caps` 6.0.0 |
| `gefuehl/dm-serif-display.woff2` | DM Serif Display | 2014-2018 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source' | [OFL 1.1](lizenzen/OFL-DM-Serif-Display.txt) | npm `@fontsource/dm-serif-display` 6.0.0 |
| `gefuehl/dynapuff.woff2` | DynaPuff | 2021 The DynaPuff Project Authors (https://github.com/googlefonts/dynapuff) | [OFL 1.1](lizenzen/OFL-DynaPuff.txt) | npm `@fontsource/dynapuff` 6.0.0 |
| `gefuehl/eater.woff2` | Eater | 2011, Typomondo | [OFL 1.1](lizenzen/OFL-Eater.txt) | npm `@fontsource/eater` 6.0.0 |
| `gefuehl/emilys-candy.woff2` | Emilys Candy | 2012, Font Diner (www.fontdiner.com) | [OFL 1.1](lizenzen/OFL-Emilys-Candy.txt) | npm `@fontsource/emilys-candy` 6.0.0 |
| `gefuehl/fleur-de-leah.woff2` | Fleur De Leah | 2008-2021 The Fleur De Leah Project Authors (https://github.com/googlefonts/fleurdeleah) | [OFL 1.1](lizenzen/OFL-Fleur-De-Leah.txt) | npm `@fontsource/fleur-de-leah` 6.0.1 |
| `gefuehl/gochi-hand.woff2` | Gochi Hand | 2011, Juan Pablo del Peral (juandelperal@htfonts.com) | [OFL 1.1](lizenzen/OFL-Gochi-Hand.txt) | npm `@fontsource/gochi-hand` 6.0.0 |
| `gefuehl/knewave.woff2` | Knewave | 2010, Tyler Finck <hello@sursly.com>, with Reserved Font Name: "Knewave" | [OFL 1.1](lizenzen/OFL-Knewave.txt) | npm `@fontsource/knewave` 6.0.0 |
| `gefuehl/la-belle-aurore.woff2` | La Belle Aurore | 2010, Kimberly Geswein (kimberlygeswein.com) | [OFL 1.1](lizenzen/OFL-La-Belle-Aurore.txt) | npm `@fontsource/la-belle-aurore` 6.0.0 |
| `gefuehl/licorice.woff2` | Licorice | 2004 The Licorice Project Authors (https://github.com/googlefonts/licorice) | [OFL 1.1](lizenzen/OFL-Licorice.txt) | npm `@fontsource/licorice` 6.0.1 |
| `gefuehl/life-savers.woff2` | Life Savers | 2012 The Life Savers Project Authors (https://github.com/googlefonts/life-savers) | [OFL 1.1](lizenzen/OFL-Life-Savers.txt) | npm `@fontsource/life-savers` 6.0.1 |
| `gefuehl/limelight.woff2` | Limelight | 2011 by Sorkin Type Co (www.sorkintype.com) | [OFL 1.1](lizenzen/OFL-Limelight.txt) | npm `@fontsource/limelight` 6.0.0 |
| `gefuehl/londrina-sketch.woff2` | Londrina Sketch | 2011 The Londrina Sketch Authors (https://github.com/marcelommp/Londrina-Typeface), with Reserved Font Name "Londrina Sketch" | [OFL 1.1](lizenzen/OFL-Londrina-Sketch.txt) | npm `@fontsource/londrina-sketch` 6.0.0 |
| `gefuehl/love-light.woff2` | Love Light | 2003 The Love Light Project Authors (https://github.com/googlefonts/love-light) | [OFL 1.1](lizenzen/OFL-Love-Light.txt) | npm `@fontsource/love-light` 6.0.1 |
| `gefuehl/luckiest-guy.woff2` | Luckiest Guy | 2010 by Brian J. Bonislawsky DBA Astigmatic (AOETI) | [Apache 2.0](lizenzen/Apache-2.0.txt) | npm `@fontsource/luckiest-guy` 6.0.0 |
| `gefuehl/macondo-swash-caps.woff2` | Macondo Swash Caps | � 1997 - 2011, John Vargas Beltr�n (www.johnvargasbeltran.com|john.vargasbeltran@gmail.com) | [OFL 1.1](lizenzen/OFL-Macondo-Swash-Caps.txt) | npm `@fontsource/macondo-swash-caps` 6.0.0 |
| `gefuehl/meow-script.woff2` | Meow Script | 2017 The Meow Script Project Authors (https://github.com/googlefonts/meow-script) | [OFL 1.1](lizenzen/OFL-Meow-Script.txt) | npm `@fontsource/meow-script` 6.0.1 |
| `gefuehl/monoton.woff2` | Monoton | 2011 by vernon adams (vern@newtypography.co.uk) | [OFL 1.1](lizenzen/OFL-Monoton.txt) | npm `@fontsource/monoton` 6.0.0 |
| `gefuehl/mountains-of-christmas.woff2` | Mountains of Christmas | 2010 2011, Font Diner, Inc DBA Tart Workshop (diner@fontdiner.com) with Reserved Font Name "Mountains of Christmas" | [Apache 2.0](lizenzen/Apache-2.0.txt) | npm `@fontsource/mountains-of-christmas` 6.0.0 |
| `gefuehl/mystery-quest.woff2` | Mystery Quest | 2012, Font Diner (www.fontdiner.com) | [OFL 1.1](lizenzen/OFL-Mystery-Quest.txt) | npm `@fontsource/mystery-quest` 6.0.0 |
| `gefuehl/nosifer.woff2` | Nosifer | 2011, Typomondo | [OFL 1.1](lizenzen/OFL-Nosifer.txt) | npm `@fontsource/nosifer` 6.0.0 |
| `gefuehl/parisienne.woff2` | Parisienne | 2012 by Brian J. Bonislawsky DBA Astigmatic (AOETI) | [OFL 1.1](lizenzen/OFL-Parisienne.txt) | npm `@fontsource/parisienne` 6.0.0 |
| `gefuehl/patrick-hand.woff2` | Patrick Hand | 2010-2012 Patrick Wagesreiter (mail@patrickwagesreiter.at) | [OFL 1.1](lizenzen/OFL-Patrick-Hand.txt) | npm `@fontsource/patrick-hand` 6.0.1 |
| `gefuehl/permanent-marker.woff2` | Permanent Marker | 2010 by Font Diner, Inc | [Apache 2.0](lizenzen/Apache-2.0.txt) | npm `@fontsource/permanent-marker` 6.0.0 |
| `gefuehl/playfair-display.woff2` | Playfair Display | 2017 The Playfair Display Project Authors (https://github.com/clauseggers/Playfair-Display), with Reserved Font Name "Playfair Display" | [OFL 1.1](lizenzen/OFL-Playfair-Display.txt) | npm `@fontsource/playfair-display` 6.0.1 |
| `gefuehl/princess-sofia.woff2` | Princess Sofia | 2011, Font Diner (www.fontdiner.com) | [OFL 1.1](lizenzen/OFL-Princess-Sofia.txt) | npm `@fontsource/princess-sofia` 6.0.0 |
| `gefuehl/protest-revolution.woff2` | Protest Revolution | 2013 The Protest Project Authors (https://github.com/octaviopardo/Protest) | [OFL 1.1](lizenzen/OFL-Protest-Revolution.txt) | npm `@fontsource/protest-revolution` 6.0.1 |
| `gefuehl/rubik-bubbles.woff2` | Rubik Bubbles | 2020 The Rubik Filtered Project Authors (https://https://github.com/NaN-xyz/Rubik-Filtered) | [OFL 1.1](lizenzen/OFL-Rubik-Bubbles.txt) | npm `@fontsource/rubik-bubbles` 6.0.0 |
| `gefuehl/rubik-dirt.woff2` | Rubik Dirt | 2020 The Rubik Filtered Project Authors (https://https://github.com/NaN-xyz/Rubik-Filtered) | [OFL 1.1](lizenzen/OFL-Rubik-Dirt.txt) | npm `@fontsource/rubik-dirt` 6.0.0 |
| `gefuehl/rubik-scribble.woff2` | Rubik Scribble | 2020 The Rubik Filtered Project Authors (https://https://github.com/NaN-xyz/Rubik-Filtered) | [OFL 1.1](lizenzen/OFL-Rubik-Scribble.txt) | npm `@fontsource/rubik-scribble` 6.0.0 |
| `gefuehl/rubik-wet-paint.woff2` | Rubik Wet Paint | 2020 The Rubik Filtered Project Authors (https://https://github.com/NaN-xyz/Rubik-Filtered) | [OFL 1.1](lizenzen/OFL-Rubik-Wet-Paint.txt) | npm `@fontsource/rubik-wet-paint` 6.0.0 |
| `gefuehl/sacramento.woff2` | Sacramento | 2012, Brian J. Bonislawsky DBA Astigmatic (AOETI) (astigma@astigmatic.com), with Reserved Font Names 'Sacramento' | [OFL 1.1](lizenzen/OFL-Sacramento.txt) | npm `@fontsource/sacramento` 6.0.0 |
| `gefuehl/shrikhand.woff2` | Shrikhand | 2015 Jonny Pinhorn (jonpinhorn.typedesign@gmail.com) | [OFL 1.1](lizenzen/OFL-Shrikhand.txt) | npm `@fontsource/shrikhand` 6.0.0 |
| `gefuehl/special-elite.woff2` | Special Elite | 2010 by Brian J. Bonislawsky DBA Astigmatic (AOETI) | [Apache 2.0](lizenzen/Apache-2.0.txt) | npm `@fontsource/special-elite` 6.0.0 |
| `gefuehl/waiting-for-the-sunrise.woff2` | Waiting for the Sunrise | 2010, Kimberly Geswein (kimberlygeswein.com) | [OFL 1.1](lizenzen/OFL-Waiting-for-the-Sunrise.txt) | npm `@fontsource/waiting-for-the-sunrise` 6.0.0 |
| `gefuehl/zeyada.woff2` | Zeyada | 2010, Kimberly Geswein (kimberlygeswein.com) | [OFL 1.1](lizenzen/OFL-Zeyada.txt) | npm `@fontsource/zeyada` 6.0.0 |
