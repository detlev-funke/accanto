// Fetches the event logs of all phones connected via USB (debug version), aligns their clocks and puts them into one timeline.
//   node dev/protokoll.mjs [minutes=15] [search word …]     the latest minutes, optionally only lines containing one of the words
//   node dev/protokoll.mjs leeren                           before an experiment
// ADB=/path/to/adb if adb is not in the search path.
import { execFileSync } from 'node:child_process';

const APP = 'org.accanto.app', FILES = ['files/protokoll-alt.txt', 'files/protokoll.txt'];
const adb = (...args) => execFileSync(process.env.ADB ?? 'adb', args, { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
const devices = adb('devices', '-l').split('\n').slice(1).filter(l => /\bdevice\b/.test(l)).map(l => ({ serial: l.split(/\s+/)[0], name: l.match(/model:(\S+)/)?.[1] ?? l.split(/\s+/)[0] }));
if (!devices.length) { console.error('No phone found (adb devices).'); process.exit(1); }

const [first, ...rest] = process.argv.slice(2);
if (first === 'leeren') {
  for (const d of devices) for (const f of FILES) adb('-s', d.serial, 'shell', `run-as ${APP} rm -f ${f}`);
  console.log(`Cleared: ${devices.map(d => d.name).join(', ')}`); process.exit();
}
const minutes = Number(first) || 15, words = (Number(first) ? rest : [first, ...rest].filter(Boolean)).map(w => w.toLowerCase());
const lines = [];
for (const d of devices) {
  // Clock deviation: phone time against the middle of the call
  const before = Date.now(), theirs = Number(adb('-s', d.serial, 'shell', 'date +%s%N').trim().slice(0, 13)), skew = theirs - (before + Date.now()) / 2;
  const zone = adb('-s', d.serial, 'shell', 'date +%z').trim().replace(/(\d\d)$/, ':$1');
  console.log(`# ${d.name}: clock is ${Math.abs(Math.round(skew))} ms ${skew < 0 ? 'slow' : 'fast'}, compensated below`);
  for (const f of FILES) {
    let text = ''; try { text = adb('-s', d.serial, 'shell', `run-as ${APP} cat ${f} 2>/dev/null`); } catch { /* does not exist yet */ }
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
