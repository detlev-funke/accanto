import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeImage, isMoving, readFile } from '../src/platform/image.js';

test('A picture that can no longer be read reports it clearly', async t => {
  const lost = { name: 'a.jpg', type: 'image/jpeg', size: 9, arrayBuffer: () => Promise.reject(new DOMException('The requested file could not be read', 'NotReadableError')), slice() { return this; } };
  globalThis.createImageBitmap = () => Promise.reject(new DOMException('', 'InvalidStateError')); t.after(() => { delete globalThis.createImageBitmap; });
  const clear = { message: 'Couldn’t read the file. Please choose it again.', unreadable: true };
  await assert.rejects(readFile(lost), clear);
  for (const stufe of ['sd', 'hd', 'xd', 'full', 'original']) await assert.rejects(encodeImage(lost, stufe), clear);
  await assert.rejects(isMoving({ ...lost, type: 'image/png' }), clear);
  const odd = new File(['kein Bild'], 'a.heic', { type: 'image/heic' }); // readable, just not convertible
  await assert.rejects(encodeImage(odd, 'sd'), e => !e.unreadable && /convert this format/.test(e.message));
  assert.equal((await encodeImage(odd, 'original')).bytes.length, 9);
});
