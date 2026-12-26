// Holt die Ablaufprotokolle aller per USB angeschlossenen Handys (Debug-Fassung), gleicht ihre Uhren ab und legt sie in eine Zeitleiste.
//   node dev/protokoll.mjs [Minuten=15] [Suchwort …]     neueste Minuten, auf Wunsch nur Zeilen mit einem der Wörter
//   node dev/protokoll.mjs leeren                        vor einem Versuch
// ADB=/pfad/zu/adb, falls adb nicht im Suchpfad liegt.
import { execFileSync } from 'node:child_process';

const APP = 'org.accanto.app', FILES = ['files/protokoll-alt.txt', 'files/protokoll.txt'];
const adb = (...args) => execFileSync(process.env.ADB ?? 'adb', args, { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
const devices = adb('devices', '-l').split('\n').slice(1).filter(l => /\bdevice\b/.test(l)).map(l => ({ serial: l.split(/\s+/)[0], name: l.match(/model:(\S+)/)?.[1] ?? l.split(/\s+/)[0] }));
if (!devices.length) { console.error('Kein Handy gefunden (adb devices).'); process.exit(1); }

const [first, ...rest] = process.argv.slice(2);
if (first === 'leeren') {
  for (const d of devices) for (const f of FILES) adb('-s', d.serial, 'shell', `run-as ${APP} rm -f ${f}`);
  console.log(`Geleert: ${devices.map(d => d.name).join(', ')}`); process.exit();
}
const minutes = Number(first) || 15, words = (Number(first) ? rest : [first, ...rest].filter(Boolean)).map(w => w.toLowerCase());
const lines = [];
for (const d of devices) {
  // Uhrabweichung: Handyzeit gegen die Mitte des Aufrufs
  const before = Date.now(), theirs = Number(adb('-s', d.serial, 'shell', 'date +%s%N').trim().slice(0, 13)), skew = theirs - (before + Date.now()) / 2;
  const zone = adb('-s', d.serial, 'shell', 'date +%z').trim().replace(/(\d\d)$/, ':$1');
  console.log(`# ${d.name}: Uhr geht ${Math.abs(Math.round(skew))} ms ${skew < 0 ? 'nach' : 'vor'}, ist unten ausgeglichen`);
  for (const f of FILES) {
    let text = ''; try { text = adb('-s', d.serial, 'shell', `run-as ${APP} cat ${f} 2>/dev/null`); } catch { /* gibt es noch nicht */ }
    for (const line of text.split(/\r?\n/)) { const at = Date.parse(`${line.slice(0, 10)}T${line.slice(11, 23)}${zone}`) - skew; if (at) lines.push({ at, name: d.name, text: line.slice(24) }); }
  }
}
const since = Date.now() - minutes * 60_000, width = Math.max(...devices.map(d => d.name.length));
let last = 0;
for (const { at, name, text } of lines.sort((a, b) => a.at - b.at)) {
  if (at < since || (words.length && !words.some(w => text.toLowerCase().includes(w)))) continue;
  const gap = last ? at - last : 0; last = at;
  console.log(`${new Date(at).toLocaleTimeString('de', { hour12: false })}.${String(Math.floor(at % 1000)).padStart(3, '0')} ${gap >= 1000 ? `+${(gap / 1000).toFixed(1)}s`.padStart(8) : '        '} ${name.padEnd(width)} ${text}`);
}
