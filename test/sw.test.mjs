// Der Service Worker muss genau die Dateien der App vorhalten – sonst startet sie offline nicht.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8');
const files = (dir, pattern) => readdirSync(new URL(dir, root), { recursive: true }).map(f => `${dir}${f.replaceAll('\\', '/')}`).filter(f => pattern.test(f));
const listed = [...read('sw.js').match(/const FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);

test('Liste im Service Worker entspricht den App-Dateien', () => {
  const app = ['./', 'manifest.webmanifest', ...files('css/', /\.(css|svg)$/), ...files('src/', /\.(js|json)$/), ...files('vendor/', /\.js$/), ...files('fonts/', /\.woff2$/), ...files('icons/', /(\.svg|\.webmanifest|^[^/]*icons\/[^/]+\.png)$/)];
  assert.deepEqual(app.filter(f => !listed.includes(f)), [], 'fehlt in FILES (sw.js)');
  assert.deepEqual(listed.filter(f => !app.includes(f)), [], 'steht in FILES (sw.js), gibt es aber nicht');
  assert.equal(new Set(listed).size, listed.length, 'doppelte Einträge');
});

test('index.html und Manifest verweisen nur auf vorgehaltene Dateien', () => {
  const refs = [...read('index.html').matchAll(/(?:href|src)="([^"]+)"/g)].map(m => m[1]), icons = JSON.parse(read('manifest.webmanifest')).icons.map(i => i.src);
  assert.deepEqual([...refs, ...icons].filter(f => !listed.includes(f)), []);
});

test('Alle Skripte sind gültiges JavaScript', async () => {
  const bad = await Promise.all([...files('src/', /\.js$/), 'sw.js'].map(f => new Promise(r => execFile(process.execPath, ['--check', fileURLToPath(new URL(f, root))], e => r(e && f)))));
  assert.deepEqual(bad.filter(Boolean), []);
});

test('Nach langer Pause gilt die neue Fassung sofort, sonst ab dem nächsten Öffnen; ohne Netz geht die alte auf', async () => {
  const boxes = new Map(), on = {}, base = 'https://a.example/accanto/'; let web = 'eins', net = true, slow = 0, asked = 0, clock = Date.now();
  const key = r => typeof r === 'string' ? r : r.url;
  const box = () => { const m = new Map(); return { m, match: async k => m.get(key(k))?.clone(), put: async (k, v) => { m.set(key(k), v); } }; };
  const caches = { keys: async () => [...boxes.keys()], open: async n => boxes.get(n) ?? boxes.set(n, box()).get(n), delete: async n => boxes.delete(n) };
  class Now extends Date { static now() { return clock; } }
  const self = { location: `${base}sw.js`, addEventListener: (t, f) => { on[t] = f; }, skipWaiting: async () => {}, clients: { matchAll: async () => [] } };
  const get = async () => { asked++; if (slow) await new Promise(r => setTimeout(r, slow)); if (!net) throw new TypeError('ohne Netz'); return new Response(web); };
  new Function('self', 'caches', 'fetch', 'Date', 'setTimeout', read('sw.js'))(self, caches, get, Now, (f, ms) => setTimeout(f, ms / 50));
  let n = 0, work = [];
  const open = async () => { let out; work = []; on.fetch({ request: { url: `${base}#/add/x`, method: 'GET', mode: 'navigate' }, resultingClientId: `f${n++}`, respondWith: p => { out = p; }, waitUntil: p => work.push(p) }); return (await out).text(); };
  const later = async (hours, text) => { await Promise.all(work); clock += hours * 3600_000; web = text ?? web; };
  on.install({ waitUntil: p => work.push(p) }); await later(1, 'zwei');
  assert.equal(await open(), 'eins', 'kurz weg: sofort auf'); await later(1);
  assert.equal(await open(), 'zwei', 'beim nächsten Öffnen'); await later(5); assert.equal(await open(), 'zwei'); await later(5, 'drei');
  assert.equal(await open(), 'zwei', 'die Prüfung vorhin zählt, auch ohne Neues'); await later(80, 'vier');
  assert.equal(await open(), 'vier', 'lange weg: gleich die neue'); await later(80, 'fünf'); net = false;
  assert.equal(await open(), 'vier', 'ohne Netz'); await later(1); net = true; slow = 400;
  assert.equal(await open(), 'vier', 'langsames Netz: nach fünf Sekunden die alte'); await later(1); slow = 0; assert.equal(await open(), 'fünf');
  const lasting = listed.filter(f => f.startsWith('fonts/gefuehl/')).length;
  assert.ok(asked > (listed.length - lasting) * 6 && asked < (listed.length - lasting) * 12 + lasting * 2, 'Schriften der Gefühle werden einmal geladen'); assert.ok(boxes.size <= 2);
});
