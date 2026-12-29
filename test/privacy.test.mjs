// Die Datenschutzseite (src/ui/about.js) und die Technikseite (src/ui/tech.js) nennen Zahlen und Zusagen. Ändert sich der Code, muss auch der Text neu geprüft werden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { distance, region } from '../src/core/geo.js';
import { AREAS } from '../src/core/interests.js';
import { decodeInvite, encodeInvite, newSecret, seal } from '../src/core/channel.js';
import { fuzzyPast, generateKey, getPublicKey, now, signEvent } from '../src/core/nostr.js';
import { MAX_PIC, SHOT_SIDE } from '../src/core/picture.js';
import { AWAY } from '../src/core/sync.js';
import { DEFAULTS, KEEPS } from '../src/core/messenger.js';
import de from '../src/lang/de.js';
import { literals } from '../dev/lang.mjs';
import { startServer } from '../dev/server.mjs';
import { got, pair, until, user } from './helpers.mjs';

const root = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8');
/** Der Quelltext mit den deutschen Sätzen statt der englischen. Beide hängen zusammen: Ein geänderter englischer Satz hätte keine Übersetzung mehr, und Zahlen vergleicht dev/lang.mjs. */
const german = code => { for (const x of literals(code).reverse()) if (typeof de[x.value] === 'string') code = code.slice(0, x.start) + `'${de[x.value]}'` + code.slice(x.end); return code; };
const text = german(read('src/ui/about.js')), tech = german(read('src/ui/tech.js'));
const all = ['src/', 'android/java/', 'ios/'].flatMap(dir => readdirSync(new URL(dir, root), { recursive: true }).map(f => dir + f.replaceAll('\\', '/'))).filter(f => /\.(js|java|swift)$/.test(f));

test('Zahlen auf der Datenschutzseite stimmen mit dem Code überein', () => {
  const messenger = read('src/core/messenger.js');
  assert.match(text, /alle 15 Minuten wechselt/); assert.match(read('src/core/near.js'), /\bROTATE = 15 \* 60_000\b/);
  assert.match(text, /nach 30 Tagen ohne neue Angabe/); assert.match(messenger, /\bSEEN_OLD = 30 \* DAY\b/); assert.match(messenger, /at = on \? this\.lastOpen \?\? 0 : 0/);
  assert.match(text, /nach sieben Tagen ohne neue Angabe/); assert.match(messenger, /\bAREA_OLD = 7 \* DAY\b/);
  assert.match(text, /höchstens sieben Tage verschlüsselt/); assert.match(messenger, /\bNEAR_DAYS = 7 \* DAY\b/); assert.match(messenger, /\bBLOB_DAYS = 3 \* DAY\b/);
  assert.match(text, /liegen dort nur, wenn du „Mehrere Geräte“ einschaltest/); assert.match(messenger, /await this\.#enter\(nostr\.generateKey\(\), false\)/); assert.match(messenger, /if \(!this\.devices \|\| this\.#private\(table, row\)\) return;/); // dazu test/geraete.test.mjs
  assert.match(tech, /PBKDF2 und einer Million Runden/); assert.match(read('src/core/backup.js'), /\bROUNDS = 1_000_000\b/); assert.match(tech, /bis zu zwei Tage zurück/);
  assert.match(messenger, /\bJOTS = \['todos', 'diary', 'health', 'pics'\]/); assert.match(messenger, /encrypt44\(JSON\.stringify\(\{ table, row: rows\.shared\(row\) \}\), secret\)/);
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

test('Profil- und Statusbilder: gezeigt nur nach Freigabe, Grenzen stimmen, nichts davon geht in die Galerie', () => {
  const messenger = read('src/core/messenger.js'), ui = ['src/ui/faces.js', 'src/ui/shots.js'].map(read).join();
  assert.match(text, /sehen nur Kontakte, denen du sie zeigst\. Andere Kontakte erfahren höchstens, dass es welche gibt/); assert.equal(DEFAULTS.showPic, false); assert.match(messenger, /c\.show === 'yes' \? this\.#shownShots : \[\]/); assert.match(tech, /löscht die App deiner Kontakte Fundort und Schlüssel/); assert.match(messenger, /yes && mine && \{ pic: mine\.data \}/);
  assert.match(tech, /höchstens 1920 Pixel lang/); assert.equal(SHOT_SIDE, 1920); assert.match(tech, /höchstens 16 Kilobyte/); assert.equal(MAX_PIC, 16 * 1024); // Verhalten: test/bild.test.mjs, test/status.test.mjs
  assert.doesNotMatch(ui, /keepImage|saveFile|gallery|fileUrl/);
});

test('Vorhaltezeit und Abgleich stehen auf beiden Seiten gleich', () => {
  for (const page of [text, tech]) {
    assert.match(page, /zwei Wochen/); assert.match(page, /eine Woche, einen Monat, drei Monate oder keine Grenze wählen/); assert.match(page, /Einladungen und Gruppenschlüssel laufen mindestens 90 Tage/);
    assert.match(page, /weder eine Quittung noch etwas Neues zurück, verschickt dein Gerät sie vor dem Ablauf noch einmal/); assert.match(page, /(dürfen|darf) auch früher löschen/); assert.match(page, /[Bb]ilder selbst sind nicht dabei, nur ihr Verweis/i);
  }
  assert.match(tech, /Zeit auf dem Umschlag plus zwei Tage plus die eingestellte Frist/); assert.match(text, /Dateien auf dem Datei-Server und die Ablage für deine eigenen Geräte haben kein Ablaufdatum/);
  const messenger = read('src/core/messenger.js'), sync = read('src/core/sync.js'), says = (what, ...rest) => { assert.match(tech, what); for (const [file, code] of rest) assert.match(file, code); };
  assert.equal(DEFAULTS.keep, 14); assert.deepEqual(KEEPS, [7, 14, 30, 90, 0]);
  const event = signEvent({ kind: 14, tags: [], content: 'x', created_at: now() }, generateKey()), due = days => { const wrap = seal(event, generateKey(), days), tag = wrap.tags.find(x => x[0] === 'expiration'); return tag && (tag[1] - wrap.created_at) / 86400; };
  assert.equal(due(14), 16); assert.equal(due(0), undefined);
  assert.match(messenger, /\bLASTING = \[INTRO, GROUP, OFFER, SWAP, LIKES, TITLE, PIC, SHOT, SEEN\], LASTING_DAYS = 90\b/); assert.match(messenger, /days && LASTING_DAYS\)/);
  says(/Dein grober Ort läuft schon nach höchstens einer Woche ab/, [messenger, /kind === AREA \? Math\.min\(keep \|\| 7, 7\)/]);
  says(/etwa einen Tag vor dem Ablauf, spätestens nach 29 Tagen, und insgesamt bis zu 90 Tage/, [messenger, /\(Math\.min\(this\.settings\.keep \|\| 30, 30\) - 1\) \* DAY/], [messenger, /\bHELD_MAX = 90 \* DAY\b/]);
  says(/nach sechs Tagen, knapp unter der kürzesten Frist/); assert.equal(AWAY, 6 * 86400); says(/ersten sechs Byte ihrer Kennungen/, [sync, /\bSHORT = 6, ENTRY = SHORT \+ 1\b/]);
  says(/bis 20 000 Byte passt direkt/, [sync, /\bINLINE = 20_000\b/]); says(/Nach 90 Tagen ohne Antwort/, [sync, /\bGIVE_UP = 90 \* DAY\b/]); says(/nur über Bluetooth gibt, sind beim Abgleich nicht dabei/, [messenger, /this\.isContact\(conv\) && !this\.nearOnly\(conv\)\)\),/]);
  assert.match(text, /nach dem Abholen gelöscht/); assert.match(sync, /this\.#clean\(x\.pack\)/); assert.match(text, /steht das als Zeile im Chat\. Dein Gerät bildet sie selbst/); assert.match(messenger, /type !== 'love' && !this\.outbox/);
  assert.match(text, /Er geht verschlüsselt an die Leute in diesem Chat, bis die Zeit um ist oder du aufhörst/); says(/für jede Person einzeln verschlüsselt/, [messenger, /seal: \(pubkey, text\) => nostr\.encrypt44/]); says(/lädt dafür nur grobe Felder von OpenFreeMap/, [read('src/core/tiles.js'), /max = 14/]); says(/Relays reichen sie nur weiter und heben sie nicht auf/, [messenger, /send: \(conv, x\) => this\.#sendLive\(conv, PLACE/]);
  says(/besteht aus 32 zufälligen Byte/, [messenger, /const group = \{ nonce, key: bytesToHex\(randomBytes\(32\)\)/]); says(/höchstens 100 Mitglieder\. Sind es mehr als 20/, [messenger, /\bMAX_MEMBERS = 100\b/], [messenger, /\bSMALL = 20\b/]);
  says(/löscht Accanto ihren Schlüssel auf deinen Geräten/, [messenger, /#change\('groups', id, \{ status: 'gone', key: '', members: \[\]/]); says(/bekommt ihn einzeln, in einem verschlüsselten Umschlag im Einzelchat/, [messenger, /for \(const p of peers\) await this\.#dispatch\(p, \{ kind: GROUP,/]);
  assert.doesNotMatch(text + tech, /\b(dein|deine[mns]?|Accanto-)\s?Kont(o|en)\b/i);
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
  const net = all.filter(f => /\bfetch\(|new WebSocket|XMLHttpRequest\(|sendBeacon|EventSource|Https?URLConnection|URLSession|SSLSocketFactory/.test(read(f)));
  assert.deepEqual(net.sort(), ['android/java/org/accanto/app/Update.java', 'android/java/org/accanto/link/Ear.java', 'src/core/blossom.js', 'src/core/relay.js', 'src/platform/native.js', 'src/ui/emoji-picker.js', 'src/ui/map-tiles.js']); // Ear hört an denselben Relays mit, emoji-picker lädt src/data
  assert.deepEqual(read('src/platform/native.js').match(/fetch\([^)]*/g), ['fetch(`geteilt?id=${encodeURIComponent(id', 'fetch(`galerie?uri=${encodeURIComponent(uri']); // beantwortet die Hülle selbst, siehe Pages.java und WebFiles.swift
  assert.match(text, /höchstens einmal am Tag bei GitHub/); assert.match(read('src/ui/update.js'), /DAY = 86_400_000.*\n(.*\n)*.*m\.settings\.updates && native\.visible && \(Date\.now\(\) >= next/); assert.match(read('android/java/org/accanto/app/Update.java'), /"User-Agent", "Accanto"\)/);
  const map = read('src/ui/map-tiles.js'); assert.match(text, /Die Karte kommt von OpenFreeMap/); assert.match(map, /tiles\.openfreemap\.org/); assert.match(map, /credentials: 'omit'/); assert.match(map, /referrerPolicy: 'no-referrer'/);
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

test('Auf den Relays liegt nur Verschlüsseltes: Nachrichten, Namen, Listen, Dateiverweise und die eigene Ablage', async () => {
  assert.match(tech, /Kein Relay bekommt den Inhalt je zu sehen/);
  const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), a2 = await user(s, '', { nsec: a.me.nsec });
  await a.saveFavorite({ title: 'Geheimliste', topic: { id: 'jazz', text: 'Geheimthema' } }); await until(() => JSON.stringify(b.likesOf?.(fromA) ?? [...b.rows.likes.values()]).includes('Geheimliste'), 'Liste');
  await a.renameContact(toB, 'Geheimname'); await a.addTodo({ text: 'Geheimaufgabe' }); const m = await a.send(toB, { text: 'Geheimtext #geheimtag' }), file = await a.sendFile(toB, { bytes: new TextEncoder().encode('Geheiminhalt'.repeat(20)), mime: 'text/plain', name: 'geheimdatei.txt' });
  await got(b, m.id); await got(b, file.id); await until(() => a2.contact(toB)?.name === 'Geheimname' && a2.todos().length, 'zweites Gerät'); await until(() => !a.outbox.size && !b.outbox.size, 'verschickt');
  const events = [...s.events.values()]; assert.ok(events.length > 10);
  for (const e of events) {
    const { content, ...outside } = e, inside = Buffer.from(content, 'base64');
    assert.doesNotMatch(JSON.stringify(outside), /geheim|Anna|Ben\b|https?:|text\/plain/i);
    // Der Inhalt ist reines Base64: In den Zeichen selbst stünde „anna“ ab und zu durch Zufall, gesucht wird deshalb in dem, was dahintersteckt
    assert.equal(inside.toString('base64'), content); assert.doesNotMatch(inside.toString('latin1'), /[Gg]eheim|Anna|https?:|text\/plain/); assert.equal(e.tags.some(x => x.includes(a.me.pubkey) || x.includes(toB)) || [a.me.pubkey, toB].includes(e.pubkey), false, 'öffentlicher Schlüssel außen');
    if (content) assert.equal(inside[0], 2, 'NIP-44, Fassung 2');
  }
  await s.close();
});
