import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { safeName } from '../src/platform/gallery.js';
import { loudness, toWaveform } from '../src/platform/recorder.js';

test('fremde Dateinamen werden entschärft', () => {
  assert.equal(safeName('Urlaub.jpg', 'image/jpeg'), 'Urlaub.jpg');
  assert.equal(safeName('../../etc/passwd', 'image/png'), 'passwd.png');
  assert.equal(safeName('C:\\bild.PNG', 'image/png'), 'bild.PNG');
  assert.equal(safeName('foto.exe', 'image/jpeg'), 'foto.exe.jpg');
  assert.equal(safeName('gnp.\u202eexe', 'image/png'), 'gnp.exe.png');
  assert.equal(safeName('a:b?.pdf', 'application/pdf'), 'a_b_.pdf');
  assert.equal(safeName('con.jpg', 'image/jpeg'), '_con.jpg');
  assert.equal(safeName('...', 'image/webp'), 'Accanto.webp');
  assert.equal(safeName(undefined, 'audio/mp4'), 'Accanto.m4a');
  assert.ok(safeName('ä'.repeat(500) + '.jpg', 'image/jpeg').length < 100);
});

test('Wellenform hat immer 48 Werte von 0 bis 100', () => {
  for (const n of [0, 1, 7, 48, 1000]) {
    const w = toWaveform(Array(n).fill(0.5));
    assert.equal(w.length, 48);
    assert.ok(w.every(v => v === 0 || v === 50));
  }
  assert.equal(toWaveform([...Array(95).fill(0), 1]).at(-1), 100);
  assert.equal(loudness(new Float32Array(8)), 0);
  assert.equal(loudness(new Float32Array(8).fill(1)), 1);
});

test('Emoji-Liste ist vollständig und durchsuchbar', () => {
  const groups = JSON.parse(readFileSync(new URL('../src/data/emoji-de.json', import.meta.url), 'utf8'));
  const all = groups.flatMap(x => x.e);
  assert.equal(groups[0].g, 'Smileys');
  assert.ok(all.length > 1500);
  assert.equal(new Set(all.map(x => x[0])).size, all.length);
  assert.ok(all.every(([e, words]) => e && words && !/[\u{1f3fb}-\u{1f3ff}]/u.test(e)));
  assert.ok(all.some(([e, words]) => e.startsWith('❤') && words.includes('liebe')));
});
