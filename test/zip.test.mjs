import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, Zip } from '../src/core/zip.js';

test('Checksum', () => { assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926); assert.equal(crc32(new Uint8Array()), 0); });
test('Others can unpack it, names stay apart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'zip-')), z = new Zip(), bytes = [1, 2, 3].map(n => new Uint8Array(1000 * n).fill(n)), ts = new Date(2026, 11, 31, 18, 5, 6) / 1000;
  z.add('Grüße.jpg', bytes[0], ts); z.add('Grüße.jpg', bytes[1], ts); z.add('b.png', bytes[2], ts); assert.equal(z.count, 3);
  try {
    writeFileSync(join(dir, 'a.zip'), Buffer.from(await z.blob().arrayBuffer())); let list;
    try { list = JSON.parse(execFileSync('python3', ['-I', '-c', 'import zipfile,sys,json\nz=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2]); print(json.dumps([[i.filename,i.date_time] for i in z.infolist()]))', join(dir, 'a.zip'), dir], { encoding: 'utf8' })); }
    catch (e) { if (e.code === 'ENOENT') return; throw e; } // no Python here
    assert.deepEqual(list, ['Grüße.jpg', 'Grüße (2).jpg', 'b.png'].map(n => [n, [2026, 12, 31, 18, 5, 6]]));
    assert.deepEqual(new Uint8Array(readFileSync(join(dir, 'Grüße (2).jpg'))), bytes[1]);
  } finally { rmSync(dir, { recursive: true }); }
});
