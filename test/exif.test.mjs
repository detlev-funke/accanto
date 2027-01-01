// What a camera wrote into a photo: read from all kinds of files, and nothing breaks when the file is damaged or hostile.
import assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { readExif } from '../src/core/exif.js';

const bytes = s => Uint8Array.from(s, c => c.charCodeAt(0)), join = (...x) => Uint8Array.from(x.flatMap(y => [...typeof y === 'string' ? bytes(y) : y]));
/** lists: [[tag, type, values or text]] per directory → TIFF, in either byte order */
function tiff({ image = [], photo = [], gps = [] }, little = true) {
  const num = (v, n) => { const b = Array.from({ length: n }, (_, i) => (v >>> (8 * i)) & 255); return little ? b : b.reverse(); }, out = [...bytes(little ? 'II' : 'MM'), ...num(42, 2), ...num(8, 4)];
  const data = (type, v) => type === 2 ? [...new TextEncoder().encode(v), 0] : type === 5 || type === 10 ? v.flatMap(([a, b]) => [...num(a, 4), ...num(b, 4)]) : type === 3 ? v.flatMap(x => num(x, 2)) : type === 4 ? v.flatMap(x => num(x, 4)) : v;
  const long = list => 2 + list.length * 12 + 4, size = (type, v) => type === 2 ? data(2, v).length : v.length;
  const links = [photo.length && [0x8769, photo], gps.length && [0x8825, gps]].filter(Boolean), all = [[...image, ...links.map(([tag]) => [tag, 4, [0]])], ...links.map(x => x[1])];
  let at = 8; const starts = all.map(list => { const from = at; at += long(list); return from; }); links.forEach(([tag], i) => { all[0].find(x => x[0] === tag)[2] = [starts[i + 1]]; });
  const tail = [];
  for (const list of all) {
    out.push(...num(list.length, 2));
    for (const [tag, type, v] of list) { const d = data(type, v); out.push(...num(tag, 2), ...num(type, 2), ...num(size(type, v), 4)); if (d.length <= 4) out.push(...d, ...Array(4 - d.length).fill(0)); else { out.push(...num(at + tail.length, 4)); tail.push(...d); } }
    out.push(0, 0, 0, 0);
  }
  return Uint8Array.from([...out, ...tail]);
}
const be = (v, n) => Array.from({ length: n }, (_, i) => (v >>> (8 * (n - 1 - i))) & 255), le = v => be(v, 4).reverse();
const jpeg = t => join([0xff, 0xd8, 0xff, 0xe0], be(16, 2), Array(14).fill(0), [0xff, 0xe1], be(t.length + 8, 2), 'Exif\0\0', t, [0xff, 0xda, 0, 2]);
const png = t => join('\x89PNG\r\n\x1a\n', be(13, 4), 'IHDR', Array(17).fill(0), be(t.length, 4), 'eXIf', t, [0, 0, 0, 0]);
const webp = t => join('RIFF', le(0), 'WEBP', 'VP8X', le(10), Array(10).fill(0), 'EXIF', le(t.length), t);
const heic = t => join(be(24, 4), 'ftypheic', Array(40).fill(0), be(6, 4), 'Exif\0\0', t);
const PHOTO = {
  image: [[0x010f, 2, 'Kamera'], [0x0110, 2, 'Kamera Zwei'], [0x0131, 2, 'Ofen 1.0']],
  photo: [[0x829a, 5, [[1, 250]]], [0x829d, 5, [[18, 10]]], [0x8827, 3, [64]], [0x9003, 2, '2026:07:14 18:05:09'], [0x9011, 2, '+02:00'], [0x9209, 3, [25]], [0x920a, 5, [[57, 10]]], [0xa405, 3, [26]], [0xa434, 2, 'Weitwinkel']],
  gps: [[1, 2, 'N'], [2, 5, [[50, 1], [56, 1], [2880, 100]]], [3, 2, 'E'], [4, 5, [[6, 1], [57, 1], [3000, 100]]], [5, 1, [0]], [6, 5, [[531, 10]]]],
};

suite('EXIF', () => {
  test('The same data from JPEG, PNG, WebP and HEIC, in both byte orders', () => {
    for (const little of [true, false]) for (const wrap of [jpeg, png, webp, heic, x => x]) {
      const x = readExif(wrap(tiff(PHOTO, little)));
      assert.deepEqual([x.model, x.lens, x.software, x.exposure, x.aperture, x.iso, x.focal, x.focal35, x.flash], ['Kamera Zwei', 'Weitwinkel', 'Ofen 1.0', .004, 1.8, 64, 5.7, 26, true]);
      assert.deepEqual(x.taken, { day: [2026, 7, 14], time: [18, 5], zone: '+02:00' });
      assert.ok(Math.abs(x.lat - 50.94133) < 1e-4 && Math.abs(x.lon - 6.95833) < 1e-4); assert.equal(x.altitude, 53.1);
      assert.deepEqual(x.all.find(([name]) => name === 'FNumber'), ['FNumber', '1.8']); assert.equal(x.all.length, 18);
    }
  });
  test('South and west count as negative, and 0/0 is not a place', () => {
    const at = (a, lat, b, lon) => readExif(jpeg(tiff({ gps: [[1, 2, a], [2, 5, lat], [3, 2, b], [4, 5, lon]] }))), deg = n => [[n, 1], [0, 1], [0, 1]];
    let x = at('S', deg(33), 'W', deg(70)); assert.deepEqual([x.lat, x.lon], [-33, -70]);
    x = at('N', deg(0), 'E', deg(0)); assert.equal(x.lat, null); x = at('N', deg(91), 'E', deg(5)); assert.equal(x.lat, null); x = at('N', [[1, 0], [0, 1], [0, 1]], 'E', deg(5)); assert.equal(x.lat, null);
  });
  test('Unknown fields appear by number, secrets of the maker and the thumbnail do not', () => {
    const x = readExif(jpeg(tiff({ image: [[0x010f, 2, 'A\u202eB\nC'], [0x9999, 3, [7]]], photo: [[0x927c, 7, [1, 2, 3, 4, 5]], [0x9286, 7, [...bytes('ASCII\0\0\0Hallo')]]] })));
    assert.deepEqual(x.all, [['Make', 'A B C'], ['0x9999', '7'], ['UserComment', 'Hallo']]);
  });
  test('No data, damaged or hostile: nothing or less, but never an error and never slow', () => {
    for (const x of [new Uint8Array(), bytes('Hallo'), new Uint8Array(1000), jpeg(new Uint8Array(40)), bytes('\xff\xd8\xff\xe1\xff\xff'), join('\x89PNG\r\n\x1a\n', be(0xffffffff, 4), Array(20).fill(65))]) assert.equal(readExif(x), null);
    const whole = jpeg(tiff(PHOTO)); for (let n = 0; n < whole.length; n++) readExif(whole.subarray(0, n));
    let seed = 7; const dice = n => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
    for (let i = 0; i < 20_000; i++) { const b = whole.slice(); for (let k = 0; k < 6; k++) b[dice(b.length)] = dice(256); const x = readExif(b); if (x) { assert.ok(x.all.length <= 200); for (const [, v] of x.all) assert.ok(v.length <= 400); assert.ok(x.lat === null || Math.abs(x.lat) <= 90 && Math.abs(x.lon) <= 180); } }
    const loop = tiff({ image: [[0x8769, 4, [8]]] }); assert.equal(readExif(jpeg(loop)), null, 'a list that links to itself');
  });
});
