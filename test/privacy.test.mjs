// Die Datenschutzseite (src/ui/about.js) nennt Zahlen und Zusagen. Ändert sich der Code, muss auch der Text neu geprüft werden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { distance, region } from '../src/core/geo.js';

const root = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8'), text = read('src/ui/about.js');
const all = ['src/', 'android/java/', 'ios/'].flatMap(dir => readdirSync(new URL(dir, root), { recursive: true }).map(f => dir + f.replaceAll('\\', '/'))).filter(f => /\.(js|java|swift)$/.test(f));

test('Zahlen auf der Datenschutzseite stimmen mit dem Code überein', () => {
  const messenger = read('src/core/messenger.js');
  assert.match(text, /alle 15 Minuten wechselt/); assert.match(read('src/core/near.js'), /\bROTATE = 15 \* 60_000\b/);
  assert.match(text, /nach sieben Tagen ohne neue Angabe/); assert.match(messenger, /\bAREA_OLD = 7 \* DAY\b/);
  assert.match(text, /höchstens sieben Tage verschlüsselt/); assert.match(messenger, /\bNEAR_DAYS = 7 \* DAY\b/); assert.match(messenger, /\bBLOB_DAYS = 3 \* DAY\b/);
  assert.match(text, /liegen dort nur, wenn du „Mehrere Geräte“ einschaltest/); assert.match(messenger, /await this\.#enter\(nostr\.generateKey\(\), false\)/); assert.match(messenger, /if \(!this\.devices \|\| this\.#private\(table, row\)\) return;/); // dazu test/geraete.test.mjs
  assert.match(text, /PBKDF2 und einer Million Runden/); assert.match(read('src/core/backup.js'), /\bROUNDS = 1_000_000\b/); assert.match(text, /bis zu zwei Tage zurück/);
  assert.match(messenger, /\bJOTS = \['todos', 'diary', 'pics'\]/); assert.match(messenger, /encrypt44\(JSON\.stringify\(\{ table, row: rows\.shared\(row\) \}\), secret\)/);
  assert.match(text, /etwa 11 Kilometer/);
  for (const lat of [0, 40.4, 52.5]) assert.ok(Math.abs(distance(region({ lat, lon: 0 }), region({ lat: lat + .1, lon: 0 })) - 11_100) < 200);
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
