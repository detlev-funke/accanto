// The service worker must keep exactly the files of the app, otherwise it does not start offline.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8');
const files = (dir, pattern) => readdirSync(new URL(dir, root), { recursive: true }).map(f => `${dir}${f.replaceAll('\\', '/')}`).filter(f => pattern.test(f));
const listed = [...read('sw.js').match(/const FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);

test('List in the service worker matches the app files', () => {
  const app = ['./', 'manifest.webmanifest', ...files('css/', /\.(css|svg)$/), ...files('src/', /\.(js|json)$/), ...files('vendor/', /\.js$/), ...files('fonts/', /\.woff2$/), ...files('icons/', /(\.svg|\.webmanifest|^[^/]*icons\/[^/]+\.png)$/)];
  assert.deepEqual(app.filter(f => !listed.includes(f)), [], 'missing from FILES (sw.js)');
  assert.deepEqual(listed.filter(f => !app.includes(f)), [], 'is in FILES (sw.js) but does not exist');
  assert.equal(new Set(listed).size, listed.length, 'duplicate entries');
});

test('index.html and manifest only refer to cached files', () => {
  const refs = [...read('index.html').matchAll(/(?:href|src)="([^"]+)"/g)].map(m => m[1]), icons = JSON.parse(read('manifest.webmanifest')).icons.map(i => i.src);
  assert.deepEqual([...refs, ...icons].filter(f => !listed.includes(f)), []);
});

test('All scripts are valid JavaScript', async () => {
  const bad = await Promise.all([...files('src/', /\.js$/), 'sw.js'].map(f => new Promise(r => execFile(process.execPath, ['--check', fileURLToPath(new URL(f, root))], e => r(e && f)))));
  assert.deepEqual(bad.filter(Boolean), []);
});

test('After a long break the new version applies at once, otherwise from the next opening; without a network the old one opens', async () => {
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
  assert.equal(await open(), 'eins', 'briefly away: opens at once'); await later(1);
  assert.equal(await open(), 'zwei', 'on the next opening'); await later(5); assert.equal(await open(), 'zwei'); await later(5, 'drei');
  assert.equal(await open(), 'zwei', 'the check just now counts, even without anything new'); await later(80, 'vier');
  assert.equal(await open(), 'vier', 'away for long: the new one straight away'); await later(80, 'fünf'); net = false;
  assert.equal(await open(), 'vier', 'without a network'); await later(1); net = true; slow = 400;
  assert.equal(await open(), 'vier', 'slow network: the old one after five seconds'); await later(1); slow = 0; assert.equal(await open(), 'fünf');
  const lasting = listed.filter(f => f.startsWith('fonts/gefuehl/')).length;
  assert.ok(asked > (listed.length - lasting) * 6 && asked < (listed.length - lasting) * 12 + lasting * 2, 'fonts of the moods are loaded once'); assert.ok(boxes.size <= 2);
});
