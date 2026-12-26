// Ablaufprotokoll: nützlich genug zum Verfolgen, aber ohne Inhalte, Namen und Schlüssel
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { cut, trace } from '../src/core/trace.js';
import { randomBytes } from '../src/core/bytes.js';
import { Air } from './radio.mjs';
import { got, pair, until } from './helpers.mjs';

test('Das Protokoll verfolgt Nachricht und Datei und verrät weder Text noch Namen noch Schlüssel', async () => {
  const lines = []; trace.sink = (area, text) => lines.push(`${area}: ${text}`);
  const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), air = new Air();
  for (const m of [a, b]) { await m.setSettings({ near: true }); await m.useRadio(air.radio()); }
  await until(() => a.near.has(toB), 'erkannt');
  const m = await a.send(toB, { text: 'Streng geheim' }), f = await a.sendFile(toB, { bytes: randomBytes(3000), mime: 'image/png', name: 'urlaub.png' });
  await got(b, m.id); await b.fetchFile(await got(b, f.id)); trace.sink = null;
  const all = lines.join('\n');
  assert.match(all, new RegExp(`Post: ${cut(m.id)} an K[0-9a-f]{4}`)); assert.match(all, new RegExp(`Post: ${cut(m.id)} empfangen`)); assert.match(all, /Nähe: Verbindung/);
  for (const secret of ['Streng', 'geheim', 'urlaub', a.me.name, b.me.name, a.me.pubkey, b.me.pubkey, a.me.nsec, m.id, f.file.key]) assert.ok(!all.includes(secret), secret);
  assert.ok(!/[0-9a-f]{13}/.test(all), 'keine langen Schlüssel'); // Funkkennungen haben 12
  a.stop(); b.stop(); air.close(); await s.close();
});
