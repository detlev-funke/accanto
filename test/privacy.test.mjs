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
  assert.match(text, /To-dos und dein Tagebuch liegen dort, verschlüsselt/); assert.match(messenger, /\bJOTS = \['todos', 'diary'\]/); assert.match(messenger, /encrypt44\(JSON\.stringify\(\{ table, row: rows\.shared\(row\) \}\), secret\)/);
  assert.match(text, /etwa 11 Kilometer/);
  for (const lat of [0, 40.4, 52.5]) assert.ok(Math.abs(distance(region({ lat, lon: 0 }), region({ lat: lat + .1, lon: 0 })) - 11_100) < 200);
});

test('Kein Tracking: Ins Netz gehen nur Relays, Datei-Server und eigene Dateien', () => {
  const net = all.filter(f => /\bfetch\(|new WebSocket|XMLHttpRequest\(|sendBeacon|EventSource|HttpURLConnection|URLSession|SSLSocketFactory/.test(read(f)));
  assert.deepEqual(net.sort(), ['android/java/org/accanto/link/Ear.java', 'src/core/blossom.js', 'src/core/relay.js', 'src/ui/emoji-picker.js']); // Ear hört an denselben Relays mit, emoji-picker lädt src/data
  assert.match(read('android/AndroidManifest.xml'), /MetricsOptOut" android:value="true"/);
  assert.deepEqual(all.filter(f => /firebase|com\.google\.android\.gms|registerForRemoteNotifications/i.test(read(f))), []); // kein Push-Dienst
});
