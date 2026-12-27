// Landkarte: Vektorkacheln lesen und umrechnen (src/core/tiles.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { SIZE, cover, decode, frame, metresPerPixel, project, unproject } from '../src/core/tiles.js';

// --- Kleiner Schreiber für protobuf ---
const varint = n => { const out = []; while (n > 127) { out.push(n % 128 + 128); n = Math.floor(n / 128); } return [...out, n]; };
const field = (no, wire, ...data) => [...varint(no * 8 + wire), ...data], part = (no, bytes) => field(no, 2, ...varint(bytes.length), ...bytes), number = (no, n) => field(no, 0, ...varint(n));
const words = s => [...new TextEncoder().encode(s)], zig = n => n < 0 ? -2 * n - 1 : 2 * n, packed = list => list.flatMap(varint);
const float = x => [...new Uint8Array(new Float32Array([x]).buffer)], double = x => [...new Uint8Array(new Float64Array([x]).buffer)];
const move = (x, y) => [1 | 1 << 3, zig(x), zig(y)], line = (...d) => [2 | d.length / 2 << 3, ...d.map(zig)], CLOSE = 15;
const feature = (type, shape, tags = []) => part(2, [...number(1, 7), ...part(2, packed(tags)), ...number(3, type), ...part(4, packed(shape))]);
const layer = (name, features, keys = [], values = [], extent = 4096) => part(3, [...number(15, 2), ...part(1, words(name)), ...features.flat(), ...keys.flatMap(k => part(3, words(k))), ...values.flatMap(v => part(4, v)), ...number(5, extent)]);
const tile = (...layers) => new Uint8Array(layers.flat());

test('Liest Formen und Eigenschaften, Unerwünschtes bleibt weg', () => {
  const bytes = tile(
    layer('road', [feature(2, [...move(10, 20), ...line(5, 0, -3, 40), ...move(1, 1), ...line(2, 2)], [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6])], ['class', 'secret', 'len', 'width', 'layer', 'on', 'id'], [part(1, words('Straße')), part(1, words('x')), field(2, 5, ...float(1.5)), field(3, 1, ...double(2.25)), number(6, zig(-3)), number(7, 1), number(5, 300)]),
    layer('area', [feature(3, [...move(0, 0), ...line(10, 0, 0, 10), CLOSE])]), layer('noise', [feature(1, move(1, 2))]));
  const out = decode(bytes, { road: ['class', 'len', 'width', 'layer', 'on', 'id'], area: [] });
  assert.deepEqual(Object.keys(out), ['road', 'area']);
  assert.deepEqual(out.road.features, [{ type: 2, props: { class: 'Straße', len: 1.5, width: 2.25, layer: -3, on: true, id: 300 }, lines: [[10, 20, 15, 20, 12, 60], [13, 61, 15, 63]] }]);
  assert.deepEqual(out.area.features[0].lines, [[0, 0, 10, 0, 10, 10]]); assert.equal(out.area.extent, 4096);
});

test('Kaputte und bösartige Kacheln werfen oder bleiben harmlos', () => {
  const good = tile(layer('road', [feature(2, [...move(1, 1), ...line(5, 5)], [0, 0])], ['class'], [part(1, words('a'))])), want = { road: ['class'] };
  assert.deepEqual(decode(new Uint8Array(), want), {});
  for (let i = 1; i < good.length; i++) assert.throws(() => decode(good.subarray(0, i), want), /tile: /, `nach ${i} Byte`);
  const shape = s => () => decode(tile(layer('road', [feature(2, s)])), want);
  assert.throws(shape([1 | 500_000_000 << 3, 2, 2]), /tile: /); // behauptet riesige Mengen
  assert.throws(shape(line(1, 1)), /broken/); assert.throws(shape([3 | 1 << 3]), /broken/);
  assert.throws(() => decode(tile(layer('road', [feature(2, move(0, 0))], [], [], 1)), want), /broken/);
  assert.throws(() => decode(new Uint8Array(7_000_000), want), /too big/); assert.throws(() => decode(new Uint8Array(20).fill(255), want), /broken/);
  const far = decode(tile(layer('road', [feature(2, [...move(1e9, -1e9), ...line(5, 5)], [0, 9, 9, 0])], ['class'], [])), want).road.features[0];
  assert.deepEqual(far.props, {}); assert.ok(far.lines[0].every(v => Math.abs(v) <= 4 * 4096));
  assert.deepEqual(decode(tile(layer('__proto__', [feature(1, move(1, 1))]), layer('constructor', [feature(1, move(1, 1))])), want), {});
  let seed = 7; const dice = n => (seed = seed * 48271 % 2147483647) % n;
  for (let i = 0; i < 3000; i++) { const bytes = good.slice(); for (let k = 0; k < 3; k++) bytes[dice(bytes.length)] = dice(256); try { decode(bytes, want); } catch (e) { assert.match(e.message, /tile: /); } }
});

test('Orte lassen sich hin und zurück umrechnen', () => {
  for (const p of [{ lat: 0, lon: 0 }, { lat: 52.52, lon: 13.405 }, { lat: -33.86, lon: 151.2 }, { lat: 84.9, lon: -179.9 }]) { const q = unproject(project(p)); assert.ok(Math.abs(q.lat - p.lat) < 1e-9 && Math.abs(q.lon - p.lon) < 1e-9); }
  assert.deepEqual(project({ lat: 0, lon: 0 }), { x: .5, y: .5 }); assert.ok(Math.abs(project({ lat: 90, lon: 0 }).y) < 1e-6);
  assert.ok(Math.abs(metresPerPixel(.5, 0) - 40_075_016.686 / SIZE) < .001);
  assert.ok(Math.abs(metresPerPixel(project({ lat: 60, lon: 0 }).y, 10) * 2 ** 10 / metresPerPixel(.5, 0) - .5) < 1e-6);
});

test('Kachelwahl: deckt den Ausschnitt, höchstens Zoom 14, läuft um die Welt', () => {
  const at = { ...project({ lat: 52.52, lon: 13.405 }), width: 400, height: 700 };
  const near = cover({ ...at, zoom: 17 }); assert.ok(near.length <= 2 && near.every(t => t.z === 14)); assert.deepEqual([near[0].x, near[0].y], [Math.floor(at.x * 2 ** 14), Math.floor(at.y * 2 ** 14)]);
  const wide = cover({ ...at, zoom: 11.5 }), side = SIZE * 2 ** 11.5; assert.ok(wide.every(t => t.z === 11));
  for (const [dx, dy] of [[-200, -350], [199, 349], [0, 0]]) assert.ok(wide.some(t => t.x === Math.floor((at.x + dx / side) * 2 ** 11) && t.y === Math.floor((at.y + dy / side) * 2 ** 11)));
  const seam = cover({ x: .999, y: .5, zoom: 5, width: 600, height: 300 }); assert.ok(seam.some(t => t.x === 32 && t.col === 0) && seam.every(t => t.col >= 0 && t.col < 32));
  assert.ok(cover({ x: .5, y: 0, zoom: 3, width: 900, height: 900 }).every(t => t.y >= 0)); assert.deepEqual(cover({ ...at, zoom: NaN }), []); assert.deepEqual(cover({ ...at, zoom: 5, width: 0 }), []);
});

test('Ausschnitt um alle Punkte', () => {
  const a = project({ lat: 52.5, lon: 13.3 }), b = project({ lat: 52.6, lon: 13.5 }), f = frame([a, b], { width: 400, height: 600, pad: 50, max: 16 }), s = SIZE * 2 ** f.zoom;
  assert.ok(Math.abs(a.x - b.x) * s <= 300.01 && Math.abs(a.y - b.y) * s <= 500.01); assert.ok(Math.abs(Math.abs(a.x - b.x) * s - 300) < .01 || Math.abs(Math.abs(a.y - b.y) * s - 500) < .01);
  assert.equal(frame([a], { width: 400, height: 600, max: 15 }).zoom, 15); assert.equal(frame([{ x: 0, y: 0 }, { x: 1, y: 1 }], { width: 100, height: 100 }).zoom, 0);
});
