// Die Datenschutzseite (src/ui/about.js) und die Technikseite (src/ui/tech.js) nennen Zahlen und Zusagen. Ändert sich der Code, muss auch der Text neu geprüft werden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { distance, region } from '../src/core/geo.js';
import { AREAS } from '../src/core/interests.js';
import { decodeInvite, encodeInvite, newSecret } from '../src/core/channel.js';
import { fuzzyPast, generateKey, getPublicKey, now } from '../src/core/nostr.js';
import { DEFAULTS } from '../src/core/messenger.js';

const root = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8'), text = read('src/ui/about.js'), tech = read('src/ui/tech.js');
const all = ['src/', 'android/java/', 'ios/'].flatMap(dir => readdirSync(new URL(dir, root), { recursive: true }).map(f => dir + f.replaceAll('\\', '/'))).filter(f => /\.(js|java|swift)$/.test(f));

test('Zahlen auf der Datenschutzseite stimmen mit dem Code überein', () => {
  const messenger = read('src/core/messenger.js');
  assert.match(text, /alle 15 Minuten wechselt/); assert.match(read('src/core/near.js'), /\bROTATE = 15 \* 60_000\b/);
  assert.match(text, /nach sieben Tagen ohne neue Angabe/); assert.match(messenger, /\bAREA_OLD = 7 \* DAY\b/);
  assert.match(text, /höchstens sieben Tage verschlüsselt/); assert.match(messenger, /\bNEAR_DAYS = 7 \* DAY\b/); assert.match(messenger, /\bBLOB_DAYS = 3 \* DAY\b/);
  assert.match(text, /liegen dort nur, wenn du „Mehrere Geräte“ einschaltest/); assert.match(messenger, /await this\.#enter\(nostr\.generateKey\(\), false\)/); assert.match(messenger, /if \(!this\.devices \|\| this\.#private\(table, row\)\) return;/); // dazu test/geraete.test.mjs
  assert.match(tech, /PBKDF2 und einer Million Runden/); assert.match(read('src/core/backup.js'), /\bROUNDS = 1_000_000\b/); assert.match(tech, /bis zu zwei Tage zurück/);
  assert.match(messenger, /\bJOTS = \['todos', 'diary'\]/); assert.match(messenger, /encrypt44\(JSON\.stringify\(\{ table, row: rows\.shared\(row\) \}\), secret\)/);
  assert.match(text, /etwa 11 Kilometer/);
  for (const lat of [0, 40.4, 52.5]) assert.ok(Math.abs(distance(region({ lat, lon: 0 }), region({ lat: lat + .1, lon: 0 })) - 11_100) < 200);
});

test('Zahlen auf der Technikseite stimmen mit dem Code überein', () => {
  const messenger = read('src/core/messenger.js'), near = read('src/core/near.js'), fire = read('src/core/fire.js'), says = (what, ...rest) => { assert.match(tech, what); for (const [file, code] of rest) assert.match(file, code); };
  assert.equal(DEFAULTS.relays.length, 3); assert.equal(DEFAULTS.blossom.length, 3); says(/Voreingestellt sind drei Relays, deinen Kontakten nennt Accanto bis zu sechs/, [messenger, /\bMAX_RELAYS = 6\b/]); says(/Voreingestellt sind drei Datei-Server/);
  says(/die alten noch 30 Tage/, [messenger, /\bFORMER = 30 \* DAY\b/]);
  says(/höchstens 40 000 Byte/, [messenger, /length > 40_000\) throw/]);
  says(/Art 1059,/, [read('src/core/channel.js'), /\bWRAP = 1059, LIVE = 21059\b/]); says(/Art 21059\./);
  says(/alle 15 Minuten wechselt/); says(/mindestens 128\./, [near, /\bSLOTS = 128\b/]); says(/aus den letzten sieben Tagen/, [messenger, /\bNEAR_DAYS = 7 \* DAY\b/]); says(/sechsstelligen Code/, [near, /% 1_000_000\)\.padStart\(6/]);
  says(/Jede Liste hat 20 Einträge/, [read('src/core/psi.js'), /\bOFFERS = 20, ASKS = 20\b/]); says(/allen zwölf Bereichen/); assert.equal(AREAS.length, 12); says(/Mehr als drei Vergleiche in der Minute/, [fire, /\bCOMPARES = 3\b/]);
  says(/höchstens 45 Sekunden/, [read('src/core/call.js'), /\bRING = 45\b/]); says(/bei fünf Personen Schluss/, [read('src/core/call.js'), /\bCROWD = 5\b/]);
  says(/STUN-Server von Cloudflare/); assert.match(DEFAULTS.stun, /cloudflare\.com/); says(/Ein TURN-Server ist nicht eingetragen/); assert.equal(DEFAULTS.turn, null);
  for (let i = 0; i < 500; i++) { const back = now() - fuzzyPast(); assert.ok(back >= 0 && back <= 2 * 86400); }
  says(/16 Byte Geheimnis/); const secret = newSecret(), code = encodeInvite({ pubkey: getPublicKey(generateKey()), secret }); assert.equal(secret.length, 32); assert.equal(decodeInvite(code).secret, secret);
});

test('Vorhaltezeit und Abgleich stehen auf beiden Seiten gleich', () => {
  for (const page of [text, tech]) {
    assert.match(page, /zwei Wochen/); assert.match(page, /eine Woche, einen Monat, drei Monate oder keine Grenze wählen/); assert.match(page, /Einladungen und Gruppenschlüssel laufen mindestens 90 Tage/);
    assert.match(page, /laut Quittung noch nicht angekommen, verschickt dein Gerät sie vor dem Ablauf noch einmal/); assert.match(page, /(dürfen|darf) auch früher löschen/); assert.match(page, /[Bb]ilder selbst sind nicht dabei, nur ihr Verweis/i);
  }
  assert.match(tech, /Zeit auf dem Umschlag plus zwei Tage plus die eingestellte Frist/); assert.match(text, /Dateien auf dem Datei-Server und die Ablage für deine eigenen Geräte haben kein Ablaufdatum/);
  assert.match(text, /Der Schlüssel eines Chats bleibt gleich/); assert.match(text, /kannst du in den Einstellungen ansehen und ändern/);
  assert.doesNotMatch(text + tech, /\bHerz/);
});

test('Was auf dem Gerät verschlossen ist und wer das Protokoll bekommt', () => {
  const sealed = read('src/core/sealed.js'), backup = read('src/core/backup.js');
  assert.match(text, /!native \|\| native\.safe\.failed \?/, 'ohne Schlüsselbund muss der andere Satz erscheinen');
  assert.match(sealed, /SECRET = \{ contacts: \['keys', '_funk', '_once'\], groups: \['key'\], self: \['turn'\] \}/);
  assert.equal(backup.match(/\bsk: secret/g).length, 3, 'neuer geheimer Schlüssel in der Datenbank? Dann gehört er auch in sealed.js'); // Konto, _funk, _once
  const manifest = read('android/AndroidManifest.xml'); assert.match(manifest, /android:allowBackup="false"/); assert.match(manifest, /<provider android:name="\.LogFile"[^>]*android:exported="false"/);
  assert.match(read('ios/App/Safe.swift'), /ThisDeviceOnly/);
});

test('Kein Tracking: Ins Netz gehen nur Relays, Datei-Server und eigene Dateien', () => {
  const net = all.filter(f => /\bfetch\(|new WebSocket|XMLHttpRequest\(|sendBeacon|EventSource|HttpURLConnection|URLSession|SSLSocketFactory/.test(read(f)));
  assert.deepEqual(net.sort(), ['android/java/org/accanto/link/Ear.java', 'src/core/blossom.js', 'src/core/relay.js', 'src/ui/emoji-picker.js']); // Ear hört an denselben Relays mit, emoji-picker lädt src/data
  assert.match(read('android/AndroidManifest.xml'), /MetricsOptOut" android:value="true"/);
  assert.deepEqual(all.filter(f => /firebase|com\.google\.android\.gms|registerForRemoteNotifications/i.test(read(f))), []); // kein Push-Dienst
});

test('Sprachnachrichten in Text: nur mit der Erkennung auf dem Gerät', () => {
  assert.match(text, /wandelt nur dein Gerät selbst in Text um/);
  const android = read('android/java/org/accanto/app/Speech.java'), iphone = read('ios/App/Dictation.swift'), web = read('src/platform/speech.js');
  assert.ok(all.every(f => !/\bcreateSpeechRecognizer\(/.test(read(f))), 'die andere darf ins Netz'); assert.match(android, /createOnDeviceSpeechRecognizer/);
  assert.equal(iphone.match(/SFSpeech(AudioBuffer|URL)RecognitionRequest\(/g).length, iphone.match(/requiresOnDeviceRecognition = true/g).length); assert.match(iphone, /r\.supportsOnDeviceRecognition else \{ return nil \}/); // ohne das bleibt die Vorgabe wirkungslos
  assert.equal(web.match(/new api\(/g).length, 1); assert.match(web, /rec\.processLocally = true;\n\s+if \(rec\.processLocally !== true\) return reject/);
  assert.deepEqual(all.filter(f => /\bsaid\b/.test(read(f)) && f.startsWith('src/core/')).sort(), ['src/core/backup.js', 'src/core/messenger.js']); // wird nirgends verschickt
});
