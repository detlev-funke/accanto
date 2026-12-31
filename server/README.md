# Eigener Datei-Server für Accanto

Accanto legt Bilder, Sprachnachrichten und Dateien verschlüsselt auf Datei-Servern ab ([Blossom](https://github.com/hzrd149/blossom), BUD-01 und BUD-02).
`dateien.mjs` ist ein kleiner Server dafür: eine Datei, ein Ordner, keine Abhängigkeiten. Er sieht nur verschlüsselte Bytes, nie Namen, Schlüssel oder Inhalte.

## Starten

Du brauchst Node.js ab Version 20 und dieses Repository.

```sh
TEAM=<öffentlicher Schlüssel> DATA=/srv/accanto HOME_URL=https://dateien.example.org node server/dateien.mjs
```

Den fertigen Befehl mit deinem öffentlichen Schlüssel zeigt Accanto auf der Seite des Teams unter „Selbst einen betreiben“.

| Variable | Bedeutung | Vorgabe |
| --- | --- | --- |
| `TEAM` | Öffentlicher Schlüssel (64 Zeichen) einer Person mit Adminrechten im Team. Ohne diese Angabe darf jeder Dateien ablegen. | leer |
| `DATA` | Ordner für die Dateien | `./files` |
| `HOME_URL` | Adresse, unter der man den Server von außen erreicht | aus der Anfrage |
| `PORT`, `HOST` | Wo der Server lauscht | `3000`, `127.0.0.1` |
| `DAYS` | Dateien nach so vielen Tagen löschen, `0` behält sie | `0` |
| `MAX_MB` | Höchste Größe einer Datei | `200` |
| `ROOM_GB` | Platz insgesamt | `50` |

Davor gehört ein Webserver mit HTTPS, denn Accanto spricht nur mit `https://`-Adressen. Mit [Caddy](https://caddyserver.com) genügen zwei Zeilen:

```
dateien.example.org {
  reverse_proxy 127.0.0.1:3000
}
```

Danach trägst du `https://dateien.example.org` auf der Seite des Teams als Datei-Server ein. Ab dann legen alle im Team ihre Dateien dort ab.

## Wer darf was

- **Ablegen** darf nur, wer gerade im Team ist. Jede Datei bringt einen Nachweis mit, der sich aus dem aktuellen Schlüssel des Teams ergibt.
- **Wer geht**, hat den nächsten Schlüssel nicht mehr. Bei jeder Änderung am Team meldet das Gerät einer Person mit Adminrechten dem Server den neuen Schlüssel (`PUT /team`). Das gilt nur, wenn die Meldung von jemandem mit Adminrechten unterschrieben ist.
- **Laden** kann jeder, der die Adresse einer Datei kennt. Sie steht nur in der verschlüsselten Nachricht, und ohne den Schlüssel daraus ist der Inhalt unlesbar.
- **Löschen** kann nur das Accanto-Profil, das die Datei abgelegt hat.

Der Server erfährt dabei die öffentlichen Schlüssel der Leute mit Adminrechten und die IP-Adressen aller, die laden oder ablegen. Wer welche Datei abgelegt hat, sieht er nicht: Jede Datei ist mit einem eigenen Einmalschlüssel unterschrieben.

Der Ordner `DATA` ist alles, was du sichern musst. Darin merkt sich `team.json`, welches Team und welcher Schlüssel gilt.
