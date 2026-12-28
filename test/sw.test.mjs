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
  const app = ['./', 'manifest.webmanifest', ...files('css/', /\.css$/), ...files('src/', /\.(js|json)$/), ...files('vendor/', /\.js$/), ...files('fonts/', /\.woff2$/), ...files('icons/', /(\.svg|\.webmanifest|^[^/]*icons\/[^/]+\.png)$/)];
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
