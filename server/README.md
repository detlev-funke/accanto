# Eigene Server für Accanto

Beides ist freiwillig und kommt ohne Abhängigkeiten aus: ein [Datei-Server](#datei-server) fürs Team und eine [Brücke](#brücke-zu-awork-jira-kalender-und-personio) zu awork, Jira, Kalendern und Personio.

## Datei-Server

Accanto legt Bilder, Sprachnachrichten und Dateien verschlüsselt auf Datei-Servern ab ([Blossom](https://github.com/hzrd149/blossom), BUD-01 und BUD-02).
`dateien.mjs` ist ein kleiner Server dafür: eine Datei, ein Ordner, keine Abhängigkeiten. Er sieht nur verschlüsselte Bytes, nie Namen, Schlüssel oder Inhalte.

### Starten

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

### Wer darf was

- **Ablegen** darf nur, wer gerade im Team ist. Jede Datei bringt einen Nachweis mit, der sich aus dem aktuellen Schlüssel des Teams ergibt.
- **Wer geht**, hat den nächsten Schlüssel nicht mehr. Bei jeder Änderung am Team meldet das Gerät einer Person mit Adminrechten dem Server den neuen Schlüssel (`PUT /team`). Das gilt nur, wenn die Meldung von jemandem mit Adminrechten unterschrieben ist.
- **Laden** kann jeder, der die Adresse einer Datei kennt. Sie steht nur in der verschlüsselten Nachricht, und ohne den Schlüssel daraus ist der Inhalt unlesbar.
- **Löschen** kann nur das Accanto-Profil, das die Datei abgelegt hat.

Der Server erfährt dabei die öffentlichen Schlüssel der Leute mit Adminrechten und die IP-Adressen aller, die laden oder ablegen. Wer welche Datei abgelegt hat, sieht er nicht: Jede Datei ist mit einem eigenen Einmalschlüssel unterschrieben.

Der Ordner `DATA` ist alles, was du sichern musst. Darin merkt sich `team.json`, welches Team und welcher Schlüssel gilt.

## Brücke zu awork, Jira, Kalender und Personio

`bruecke.mjs` ist ein eigenes Mitglied in Accanto, hinter dem ein Programm steht. Es gleicht gemeinsame Aufgaben einer Gruppe mit einem Projekt in awork oder Jira ab und sagt jeder Person auf ihren eigenen Geräten, wann sie laut Kalender oder Personio beschäftigt ist. Daraus setzt Accanto den Status.

Die Brücke braucht keinen offenen Port und keine eigene Adresse, nur Internet und einen Ordner. Ein kleiner Rechner im Büro genügt.

### Starten

Du brauchst Node.js ab Version 22 und dieses Repository. Leg eine Datei `bruecke.json` an und lass weg, was ihr nicht benutzt:

```json
{
  "name": "Brücke",
  "awork": { "key": "…" },
  "jira": { "site": "https://firma.atlassian.net", "mail": "bruecke@example.org", "token": "…" },
  "personio": { "id": "…", "secret": "…" },
  "calendar": true
}
```

```sh
node server/bruecke.mjs bruecke.json
```

Beim Start zeigt sie einen Link. Den öffnen alle, die mitmachen, in Accanto und nehmen die Brücke als Kontakt an. Wer den Link hat, kann sich mit ihr verbinden, also gib ihn nur im Team weiter.

| Angabe | Bedeutung | Vorgabe |
| --- | --- | --- |
| `name` | So heißt die Brücke in Accanto | `Accanto-Brücke` |
| `data` | Ordner für Schlüssel und Stand, neben der Datei | `bruecke` |
| `relays` | Liste eigener Relays | die von Accanto |
| `people` | Wem welche Mailadresse gehört: `{ "anna@example.org": "<öffentlicher Schlüssel, 64 Zeichen>" }`. Dann gelten nur diese. | leer: wer eine Adresse zuerst nennt, hat sie |

### Zugänge

- **awork:** Unter Einstellungen → Integrationen einen API-Client anlegen und dort einen Schlüssel erzeugen. Er darf so viel wie sein Benutzer: Projekte und Aufgaben lesen und ändern, Benutzer lesen.
- **Jira Cloud:** Am besten einen eigenen Benutzer für die Brücke nehmen und unter https://id.atlassian.com/manage-profile/security/api-tokens ein Token erzeugen. Er braucht Zugriff auf die Projekte, die ihr abgleichen wollt. Jira auf eigenen Servern wird nicht unterstützt.
- **Personio:** Unter Einstellungen → Integrationen → API-Zugangsdaten anlegen, mit den Rechten `personio:persons:read` und `personio:absences:read`.
- **Kalender:** Hier ist nichts einzutragen. Jede Person gibt in Accanto selbst die geheime iCal-Adresse ihres Kalenders an. Bei Google steht sie in den Einstellungen des Kalenders unter „Privatadresse im iCal-Format“; in Google Workspace kann die Verwaltung sie ausblenden.

### In Accanto

1. Auf der Seite der Brücke gibst du deine Mailadresse bei der Arbeit an und, wenn du magst, deinen Kalender.
2. Eine Gruppe mit der Brücke anlegen oder sie zu einer Gruppe hinzufügen.
3. In den Infos der Gruppe wählt jemand mit Adminrechten unter „Aufgaben abgleichen“ das Projekt.

### Was abgeglichen wird

- Titel, Beschreibung, Datum, erledigt oder offen und wer sich kümmert. Nach Änderungen schaut die Brücke jede Minute.
- Neue Aufgaben in beide Richtungen, ab dem Verbinden. Offene von vorher auf Wunsch.
- Gelöscht wird nie etwas auf der anderen Seite. Aufwand, Kommentare und Anhänge bleiben, wo sie sind.
- Zuständig sein kann nur, wer der Brücke dieselbe Mailadresse genannt hat, die im anderen Programm steht.
- Ändern beide Seiten gleichzeitig dasselbe Feld, zählt, was zuletzt ankommt.

### Was sie sieht und was nicht

- Solange sie in einer Gruppe ist, kann sie alles mitlesen, was dort geschrieben wird. Auf die Platte kommen nur Aufgaben.
- Aus Kalendern liest sie nur, von wann bis wann jemand beschäftigt ist. Titel, Orte und Gäste gibt sie nicht weiter und speichert sie nicht.
- Aus Personio werden genehmigte Abwesenheiten zu „Im Urlaub“ oder „Abwesend“. Krankheit steht als „Abwesend“ da. Arbeiten von zu Hause zählt nicht als Abwesenheit.
- Kalender, die auf eine Adresse im eigenen Netz zeigen, fragt sie nicht ab.

`bruecke.json` und der Ordner enthalten Zugänge und Schlüssel. Beide gehören nur dem Benutzer, unter dem die Brücke läuft, und in eine Sicherung.

Geprüft ist die Brücke gegen nachgebaute Server nach der Dokumentation der Anbieter, noch nicht gegen echte Zugänge.
