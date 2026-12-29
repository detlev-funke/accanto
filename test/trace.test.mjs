// Event log: useful enough for tracing, but without contents, names and keys
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { cut, trace } from '../src/core/trace.js';
import { randomBytes } from '../src/core/bytes.js';
import { Air } from './radio.mjs';
import { got, pair, until } from './helpers.mjs';

test('The log traces message and file and reveals neither text nor names nor keys', async () => {
  const lines = []; trace.sink = (area, text) => lines.push(`${area}: ${text}`);
  const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), air = new Air();
  for (const m of [a, b]) { await m.setSettings({ near: true }); await m.useRadio(air.radio()); }
  await until(() => a.near.has(toB), 'recognised');
  const m = await a.send(toB, { text: 'Streng geheim' }), f = await a.sendFile(toB, { bytes: randomBytes(3000), mime: 'image/png', name: 'urlaub.png' });
  await got(b, m.id); await b.fetchFile(await got(b, f.id)); trace.sink = null;
  const all = lines.join('\n');
  assert.match(all, new RegExp(`Mail: ${cut(m.id)} to K[0-9a-f]{4}`)); assert.match(all, new RegExp(`Mail: ${cut(m.id)} received`)); assert.match(all, /Nearby: connection/);
  for (const secret of ['Streng', 'geheim', 'urlaub', a.me.name, b.me.name, a.me.pubkey, b.me.pubkey, a.me.nsec, m.id, f.file.key]) assert.ok(!all.includes(secret), secret);
  assert.ok(!/[0-9a-f]{13}/.test(all), 'no long keys'); // radio IDs have 12
  a.stop(); b.stop(); air.close(); await s.close();
});
