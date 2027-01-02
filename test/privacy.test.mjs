// The privacy page (src/ui/about.js) and the tech page (src/ui/tech.js) state numbers and promises. If the code changes, the text must be checked again too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { distance, region } from '../src/core/geo.js';
import { AREAS } from '../src/core/interests.js';
import { decodeInvite, encodeInvite, newSecret, seal } from '../src/core/channel.js';
import { fuzzyPast, generateKey, getPublicKey, now, signEvent } from '../src/core/nostr.js';
import { uses } from '../src/core/modules.js';
import { LEAST, MOST, WAIT } from '../src/core/rescue.js';
import { MAX_PIC, SHOT_SIDE } from '../src/core/picture.js';
import { AWAY } from '../src/core/sync.js';
import { DEFAULTS, KEEPS } from '../src/core/messenger.js';
import { HOPS, SHARE, SPAN, TOTAL } from '../src/core/carry.js';
import de from '../src/lang/de.js';
import { literals } from '../dev/lang.mjs';
import { startServer } from '../dev/server.mjs';
import { jpeg } from './bilder.mjs';
import { connect, got, pair, pause, until, user } from './helpers.mjs';

const root = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8');
/** The source with the German sentences instead of the English ones. The two are linked: a changed English sentence would no longer have a translation, and dev/lang.mjs compares numbers. */
const german = code => { for (const x of literals(code).reverse()) if (typeof de[x.value] === 'string') code = code.slice(0, x.start) + `'${de[x.value]}'` + code.slice(x.end); return code; };
const text = german(read('src/ui/about.js')), tech = german(read('src/ui/tech.js'));
const all = ['src/', 'android/java/', 'ios/'].flatMap(dir => readdirSync(new URL(dir, root), { recursive: true }).map(f => dir + f.replaceAll('\\', '/'))).filter(f => /\.(js|java|swift)$/.test(f));

test('Numbers on the privacy page match the code', () => {
  const messenger = read('src/core/messenger.js');
  assert.match(text, /alle 15 Minuten wechselt/); assert.match(read('src/core/near.js'), /\bROTATE = 15 \* 60_000\b/);
  assert.match(text, /nach 30 Tagen ohne neue Angabe/); assert.match(messenger, /\bSEEN_OLD = 30 \* DAY\b/); assert.match(text, /einmal denselben Schlüssel/); assert.match(messenger, /!again && !ask && row\._seen\?\.key === this\.#beacon/); assert.match(text, /bekommen die anderen einen neuen Schlüssel/); assert.match(messenger, /async #newBeacon\(/);
  assert.match(text, /nach sieben Tagen ohne neue Angabe/); assert.match(messenger, /\bAREA_OLD = 7 \* DAY\b/);
  assert.match(text, /höchstens sieben Tage verschlüsselt/); assert.match(messenger, /\bNEAR_DAYS = 7 \* DAY\b/); assert.match(messenger, /\bBLOB_DAYS = 3 \* DAY\b/);
  assert.match(text, /liegen dort nur, wenn du „Mehrere Geräte“ einschaltest/); assert.match(messenger, /await this\.#enter\(nostr\.generateKey\(\), false\)/); assert.match(messenger, /if \(!this\.devices \|\| this\.#private\(table, row\)\) return;/); // see also test/geraete.test.mjs
  assert.match(tech, /PBKDF2 und einer Million Runden/); assert.match(read('src/core/backup.js'), /\bROUNDS = 1_000_000\b/); assert.match(tech, /bis zu zwei Tage zurück/);
  assert.match(tech, /App-Sperre: Gespeichert ist nur ein Prüfwert der PIN, gebildet mit PBKDF2 und 600\.000 Runden/); assert.match(read('src/core/lock.js'), /\bROUNDS = 600_000\b/);
  for (const page of [text, tech]) assert.match(page, /Zusätzlich verschlüsselt werden deine Nachrichten dadurch nicht/); assert.doesNotMatch(read('src/core/lock.js'), /encrypt\(|AES/); assert.doesNotMatch(read('src/core/sync.js') + read('src/core/messenger.js'), /'lock'/);
  assert.match(messenger, /\bJOTS = \['todos', 'diary', 'health', 'pics'\]/); assert.match(messenger, /encrypt44\(JSON\.stringify\(\{ table, row: rows\.shared\(row\) \}\), secret\)/);
  assert.match(text, /höchstens vier Tage lang\. Sie sehen nicht, für wen/); assert.match(tech, /alle zwei Tage wechselt\. Unterwegs/); assert.match(tech, /Nach höchstens vier Tagen verfällt/); assert.equal(2 * SPAN, 4 * 86400); // see also test/carry.test.mjs
  assert.match(tech, /in höchstens fünf Schritten/); assert.equal(HOPS, 5); assert.match(tech, /höchstens 100 Umschläge von einer Person und 500 insgesamt/); assert.deepEqual([SHARE, TOTAL], [100, 500]);
  assert.match(text, /etwa 11 Kilometer/);
  for (const lat of [0, 40.4, 52.5]) assert.ok(Math.abs(distance(region({ lat, lon: 0 }), region({ lat: lat + .1, lon: 0 })) - 11_100) < 200);
});

test('Numbers on the tech page match the code', () => {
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

test('Profile and status pictures: shown only after approval, limits are right, none of it goes to the gallery', () => {
  const messenger = read('src/core/messenger.js'), ui = ['src/ui/faces.js', 'src/ui/shots.js'].map(read).join();
  assert.match(text, /sehen nur Kontakte, denen du sie zeigst\. Andere Kontakte erfahren höchstens, dass es welche gibt/); assert.equal(DEFAULTS.showPic, false); assert.match(messenger, /c\.show === 'yes' \? this\.#shownShots : \[\]/); assert.match(tech, /löscht die App deiner Kontakte Fundort und Schlüssel/); assert.match(messenger, /yes && mine && \{ pic: mine\.data \}/);
  assert.match(tech, /höchstens 1920 Pixel lang/); assert.equal(SHOT_SIDE, 1920); assert.match(tech, /höchstens 16 Kilobyte/); assert.equal(MAX_PIC, 16 * 1024); // Behaviour: test/bild.test.mjs, test/status.test.mjs
  assert.doesNotMatch(ui, /keepImage|saveFile|gallery|fileUrl/);
});

test('Retention time and sync are the same on both pages', () => {
  for (const page of [text, tech]) {
    assert.match(page, /zwei Wochen/); assert.match(page, /eine Woche, einen Monat, drei Monate oder keine Grenze wählen/); assert.match(page, /Einladungen und Gruppenschlüssel laufen mindestens 90 Tage/);
    assert.match(page, /weder eine Quittung noch etwas Neues zurück, verschickt dein Gerät sie vor dem Ablauf noch einmal/); assert.match(page, /(dürfen|darf) auch früher löschen/); assert.match(page, /[Bb]ilder selbst sind nicht dabei, nur ihr Verweis/i);
  }
  assert.match(tech, /Zeit auf dem Umschlag plus zwei Tage plus die eingestellte Frist/); assert.match(text, /Dateien auf dem Datei-Server und die Ablage für deine eigenen Geräte haben kein Ablaufdatum/);
  const messenger = read('src/core/messenger.js'), sync = read('src/core/sync.js'), says = (what, ...rest) => { assert.match(tech, what); for (const [file, code] of rest) assert.match(file, code); };
  assert.equal(DEFAULTS.keep, 14); assert.deepEqual(KEEPS, [7, 14, 30, 90, 0]);
  const event = signEvent({ kind: 14, tags: [], content: 'x', created_at: now() }, generateKey()), due = days => { const wrap = seal(event, generateKey(), days), tag = wrap.tags.find(x => x[0] === 'expiration'); return tag && (tag[1] - wrap.created_at) / 86400; };
  assert.equal(due(14), 16); assert.equal(due(0), undefined);
  assert.match(messenger, /\bLASTING = \[INTRO, GROUP, CREW, LEAVE, PAST, WIPE, OFFER, SWAP, LIKES, TITLE, PIC, SHOT, SEEN, STATE, LINK, RESCUE\], LASTING_DAYS = 90\b/); assert.match(messenger, /days && LASTING_DAYS\)/);
  says(/Dein grober Ort läuft schon nach höchstens einer Woche ab/, [messenger, /kind === AREA \? Math\.min\(keep \|\| 7, 7\)/]);
  says(/etwa einen Tag vor dem Ablauf, spätestens nach 29 Tagen, und insgesamt bis zu 90 Tage/, [messenger, /\(Math\.min\(this\.settings\.keep \|\| 30, 30\) - 1\) \* DAY/], [messenger, /\bHELD_MAX = 90 \* DAY\b/]);
  says(/nach sechs Tagen, knapp unter der kürzesten Frist/); assert.equal(AWAY, 6 * 86400); says(/ersten sechs Byte ihrer Kennungen/, [sync, /\bSHORT = 6, ENTRY = SHORT \+ 1\b/]);
  says(/bis 20 000 Byte passt direkt/, [sync, /\bINLINE = 20_000\b/]); says(/Nach 90 Tagen ohne Antwort/, [sync, /\bGIVE_UP = 90 \* DAY\b/]); says(/nur über Bluetooth gibt, sind beim Abgleich nicht dabei/, [messenger, /this\.isContact\(conv\) && !this\.nearOnly\(conv\)\)\),/]);
  assert.match(text, /nach dem Abholen gelöscht/); assert.match(sync, /this\.#clean\(x\.pack\)/); assert.match(text, /steht das als Zeile im Chat\. Dein Gerät bildet sie selbst/); assert.match(messenger, /!\['love', 'crew'\]\.includes\(type\) && !this\.outbox/);
  assert.match(text, /Er geht verschlüsselt an die Leute in diesem Chat, bis die Zeit um ist oder du aufhörst/); says(/für jede Person einzeln verschlüsselt/, [messenger, /seal: \(pubkey, text\) => nostr\.encrypt44/]); says(/lädt dafür nur grobe Felder von OpenFreeMap/, [read('src/core/tiles.js'), /max = 14/]); says(/Relays reichen sie nur weiter und heben sie nicht auf/, [messenger, /send: \(conv, x\) => this\.#sendLive\(conv, PLACE/]);
  says(/besteht aus 32 zufälligen Byte/, [messenger, /const group = \{ nonce, key: bytesToHex\(randomBytes\(32\)\)/]); says(/höchstens 100 Mitglieder\. Sind es mehr als 30/, [read('src/core/crew.js'), /\bMAX_MEMBERS = 100\b/], [messenger, /\bSMALL = 30\b/]);
  says(/löscht Accanto ihren Schlüssel auf deinen Geräten/, [messenger, /#change\('groups', id, \{ status: 'gone', key: '', members: \[\], admins: \[\]/]); says(/bekommt ihn einzeln, in einem verschlüsselten Umschlag im Einzelchat/, [messenger, /for \(const p of peers\) await this\.#dispatch\(p, \{ kind: GROUP,/]);
  assert.doesNotMatch(text + tech, /\b(dein|deine[mns]?|Accanto-)\s?Kont(o|en)\b/i);
  assert.match(text, /Der Schlüssel eines Chats bleibt gleich/); assert.match(text, /kannst du in den Einstellungen ansehen und ändern/);
  assert.doesNotMatch(text + tech, /\bHerz/);
});

test('What is sealed on the device and who gets the log', () => {
  const sealed = read('src/core/sealed.js'), backup = read('src/core/backup.js');
  assert.match(text, /!native \|\| native\.safe\.failed \?/, 'without a keychain the other sentence must appear');
  assert.match(sealed, /SECRET = \{ contacts: \['keys', 'parts', '_funk', '_once'\], groups: \['key', '_steps', '_past'\], outbox: \['own'\], self: \['turn', 'rescue'\] \}/);
  assert.equal(backup.match(/\bsk: secret/g).length, 3, 'new secret key in the database? Then it belongs in sealed.js too'); // account, _funk, _once
  const manifest = read('android/AndroidManifest.xml'); assert.match(manifest, /android:allowBackup="false"/); assert.match(manifest, /<provider android:name="\.LogFile"[^>]*android:exported="false"/);
  assert.match(read('ios/App/Safe.swift'), /ThisDeviceOnly/);
});

test('Help from friends: numbers and promises match the code', () => {
  const rescue = read('src/core/rescue.js'), says = (page, what, ...code) => { assert.match(page, what); for (const x of code) assert.match(rescue, x); };
  assert.equal(LEAST, 3); assert.equal(MOST, 7); assert.match(tech, /drei bis sieben Kontakte/); assert.equal(WAIT, 86400); assert.match(tech, /sonst nach einem Tag/);
  says(text, /einmal im Monat/, /\bBEAT = 30 \* DAY\b/, /now - \(c\.beat \?\? 0\) > BEAT/); says(text, /Wer sonst noch hilft, erfahren sie nicht/, /\{ t: 'part', set: plan\.set, k: plan\.k, i, y: [^{}]*\(plan\.ok && \{ only: true \}\) \}/, /\{ t: 'ask' \}/);
  says(text, /zeigen dir das deine Geräte/, /this\.#open\(h\); await this\.#send\(id, \{ t: 'try'/); // before the friend sees a word
  assert.doesNotMatch(rescue + read('src/core/shamir.js'), /Math\.random\(|console\.\w+\([^)]*(sk|share|secret|parts)\b/);
});

test('No tracking: only relays, file servers and own files are reached on the network', () => {
  const net = all.filter(f => /\bfetch\(|new WebSocket|XMLHttpRequest\(|sendBeacon|EventSource|Https?URLConnection|URLSession|SSLSocketFactory/.test(read(f)));
  assert.deepEqual(net.sort(), ['android/java/org/accanto/app/Update.java', 'android/java/org/accanto/link/Ear.java', 'src/core/blossom.js', 'src/core/relay.js', 'src/platform/native.js', 'src/ui/emoji-picker.js', 'src/ui/map-tiles.js', 'src/ui/talk.js']); // Ear listens on the same relays, emoji-picker and talk load src/data
  assert.deepEqual(read('src/ui/talk.js').match(/fetch\([^)]*\)/g), ['fetch(new URL(`../data/talk-${id}.json`, import.meta.url)']);
  assert.deepEqual(read('src/platform/native.js').match(/fetch\([^)]*/g), ['fetch(`geteilt?id=${encodeURIComponent(id', 'fetch(`galerie?uri=${encodeURIComponent(uri']); // answered by the shell itself, see Pages.java and WebFiles.swift
  assert.match(text, /höchstens einmal am Tag bei GitHub/); assert.match(read('src/ui/update.js'), /DAY = 86_400_000.*\n(.*\n)*.*m\.settings\.updates && native\.visible && \(Date\.now\(\) >= next/); assert.match(read('android/java/org/accanto/app/Update.java'), /"User-Agent", "Accanto"\)/);
  const map = read('src/ui/map-tiles.js'); assert.match(text, /Die Karte kommt von OpenFreeMap/); assert.match(map, /tiles\.openfreemap\.org/); assert.match(map, /credentials: 'omit'/); assert.match(map, /referrerPolicy: 'no-referrer'/);
  assert.match(read('android/AndroidManifest.xml'), /MetricsOptOut" android:value="true"/);
  assert.deepEqual(all.filter(f => /firebase|com\.google\.android\.gms|registerForRemoteNotifications/i.test(read(f))), []); // no push service
});

test('Chats brought over from elsewhere stay on this device', () => {
  assert.match(text, /werden auf diesem Gerät gelesen und bleiben darauf/); assert.match(text, /auch nicht an deine anderen Geräte, gehören aber zur Sicherung/);
  for (const f of ['takeover', 'takeover-worker', 'chat-text', 'threema', 'unzip', 'past']) assert.doesNotMatch(read(`src/core/${f}.js`), /fetch\(|WebSocket|from '\.\/(relay|blossom|nostr|sync|messenger)\.js'/, f);
  const m = read('src/core/messenger.js'); assert.match(m, /wants: \(\{ id, conv, type, took \}\) => !took &&/); assert.match(m, /row\.gone \|\| row\.took/); assert.match(read('src/core/sync.js'), /&& !x\.took\) ids/); // test/past.test.mjs tries it out
});

test('Blocking does exactly what the page says', async () => {
  for (const x of [/kommt nichts mehr bei dir an: keine Nachrichten, keine Dateien, keine Anrufe/, /lässt Accanto weg, was sie ab dann schreibt/, /bekommt nichts Neues mehr von dir/, /In gemeinsamen Gruppen liest sie aber weiter mit/, /nie als zugestellt angezeigt/, /Was sie schon von dir hat, behält sie/, /bleiben aus, bis du sie wieder einschaltest/]) assert.match(text, x);
  const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), c = await user(s, 'Cem'), b64 = x => Buffer.from(x).toString('base64');
  await connect(a, c); const g = await a.createGroup([toB, c.me.pubkey], 'Runde'); await until(() => b.conversation(g), 'group'); if (!b.conversation(g).accepted) await b.acceptConversation(g);
  await a.setPicture(jpeg(1)); await a.showPicture(toB, true); await b.showPicture(fromA, true); await until(() => b.picture(fromA) === b64(jpeg(1)), 'picture');
  await a.shareArea(toB, true); await a.shareSeen(toB, true); const before = await b.send(fromA, { text: 'vorher' }); await got(b, before.id, x => x.got?.[fromA]);

  await a.block(toB); assert.deepEqual(a.conversations().map(c => c.id).filter(id => id === toB), []); assert.ok(a.message(before.id), 'history stays'); assert.ok(!a.canCall(toB));
  const direct = await b.send(fromA, { text: 'Hallo?' }), file = await b.sendFile(fromA, { bytes: new Uint8Array(50), mime: 'text/plain', name: 'x.txt' }), inGroup = await b.send(g, { text: 'und hier?' }), mine = await a.send(g, { text: 'an alle' }); await a.setPicture(jpeg(2));
  await got(b, mine.id); for (const m of [direct, file, inGroup]) await got(b, m.id, x => x.status === 'sent'); await pause(1200);
  for (const m of [direct, file, inGroup]) { assert.equal(a.message(m.id), null); assert.ok(!b.message(m.id).got?.[fromA], 'never delivered'); }
  assert.equal(b.picture(fromA), b64(jpeg(1)), 'keeps the old one, does not get the new one'); assert.ok(b.message(before.id));

  await a.unblock(toB); await got(a, direct.id); assert.equal(a.sharesArea(toB), false); assert.equal(a.sharesSeen(toB), false); await s.close();
});

test('Voice messages to text: only with on-device recognition', () => {
  assert.match(text, /wandelt nur dein Gerät selbst in Text um/);
  const android = read('android/java/org/accanto/app/Speech.java'), iphone = read('ios/App/Dictation.swift'), web = read('src/platform/speech.js');
  assert.ok(all.every(f => !/\bcreateSpeechRecognizer\(/.test(read(f))), 'the other one may use the network'); assert.match(android, /createOnDeviceSpeechRecognizer/);
  assert.equal(iphone.match(/SFSpeech(AudioBuffer|URL)RecognitionRequest\(/g).length, iphone.match(/requiresOnDeviceRecognition = true/g).length); assert.match(iphone, /r\.supportsOnDeviceRecognition else \{ return nil \}/); // without this the setting has no effect
  const scribe = read('ios/App/Scribe.swift'), shell = [iphone, scribe, read('ios/App/Bridge.swift')]; // according to Apple, the one from iOS 26 never sends audio; its packs only come after a tap
  assert.equal(shell.join().match(/downloadAndInstall\(|assetInstallationRequest\(/g).length, 2); assert.match(scribe, /static func load\([\s\S]*downloadAndInstall\(\)[\s\S]*\/\/ MARK: Recognising/); assert.doesNotMatch(scribe, /URLSession|SFSpeech/);
  assert.equal(shell.join().match(/Scribe\.load\(/g).length, 1); assert.equal(read('src/ui/said.js').match(/speech\.load\(/g).length, 1);
  assert.equal(web.match(/new api\(/g).length, 1); assert.match(web, /rec\.processLocally = true;\n\s+if \(rec\.processLocally !== true\) return reject/);
  assert.deepEqual(all.filter(f => /\bsaid\b/.test(read(f)) && f.startsWith('src/core/')).sort(), ['src/core/backup.js', 'src/core/messenger.js']); // is not sent anywhere
});

test('Translating: off by default, only with translators that work on the device, and nothing is sent or kept', () => {
  assert.match(text, /Nachrichten werden nur übersetzt, wenn du das möchtest, und dann ebenfalls auf deinem Gerät, nie von einem Dienst im Netz/); assert.equal(uses({}, 'translate'), false);
  const android = read('android/java/org/accanto/app/Tongue.java'), web = read('src/platform/translate.js'), ui = read('src/ui/translate.js');
  assert.match(android, /createOnDeviceTranslator\(/); assert.match(android, /getOnDeviceTranslationCapabilities\(/); assert.ok(all.every(f => !/\bcreateTranslator\(|\.getTranslationCapabilities\(/.test(read(f))), 'the others may use the network');
  assert.match(web, /const LOCAL = \['Google Chrome', 'Microsoft Edge'\]/); assert.match(web, /const able = [^\n]*LOCAL\.includes\(b\.brand\)/); assert.match(web, /async function browserInfo\(goal\) \{\n\s+if \(!able\) return null;/);
  for (const code of [web, ui, read('ios/App/Tongue.swift'), android]) assert.doesNotMatch(code, /\bfetch\(|XMLHttpRequest|WebSocket|URLSession|HttpURLConnection|localStorage|indexedDB|setKv/);
});

test('Only encrypted things are on the relays: messages, names, lists, file references and the own vault', async () => {
  assert.match(tech, /Kein Relay bekommt den Inhalt je zu sehen/);
  const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), a2 = await user(s, '', { nsec: a.me.nsec });
  await a.saveFavorite({ title: 'Geheimliste', topic: { id: 'jazz', text: 'Geheimthema' } }); await until(() => JSON.stringify(b.likesOf?.(fromA) ?? [...b.rows.likes.values()]).includes('Geheimliste'), 'list');
  await a.renameContact(toB, 'Geheimname'); await a.addTodo({ text: 'Geheimaufgabe' }); const m = await a.send(toB, { text: 'Geheimtext #geheimtag' }), file = await a.sendFile(toB, { bytes: new TextEncoder().encode('Geheiminhalt'.repeat(20)), mime: 'text/plain', name: 'geheimdatei.txt' });
  await got(b, m.id); await got(b, file.id); await until(() => a2.contact(toB)?.name === 'Geheimname' && a2.todos().length, 'second device'); await until(() => !a.outbox.size && !b.outbox.size, 'sent out');
  const events = [...s.events.values()]; assert.ok(events.length > 10);
  for (const e of events) {
    const { content, ...outside } = e, inside = Buffer.from(content, 'base64');
    assert.doesNotMatch(JSON.stringify(outside), /geheim|Anna|Ben\b|https?:|text\/plain/i);
    // The content is pure base64: “anna” would now and then appear in the characters themselves by chance, so the search looks at what is behind them
    assert.equal(inside.toString('base64'), content); assert.doesNotMatch(inside.toString('latin1'), /[Gg]eheim|Anna|https?:|text\/plain/); assert.equal(e.tags.some(x => x.includes(a.me.pubkey) || x.includes(toB)) || [a.me.pubkey, toB].includes(e.pubkey), false, 'public key on the outside');
    if (content) assert.equal(inside[0], 2, 'NIP-44, version 2');
  }
  await s.close();
});
