// Landkarte ohne DOM: Vektorkacheln lesen (Mapbox Vector Tile 2, protobuf) und zwischen Orten, Kacheln und Bildpunkten umrechnen.
// Die Kacheln kommen von Fremden: Alles hat Grenzen, Kaputtes wirft oder fällt weg.
export const SIZE = 512; // Kantenlänge einer Kachel in Bildpunkten, solange der Zoom ganzzahlig ist
const TAU = 2 * Math.PI, MAX_LAT = 85.05112878, EARTH = 40_075_016.686;
const MAX_BYTES = 6_000_000, MAX_FEATURES = 120_000, MAX_POINTS = 1_500_000, MAX_TEXT = 120;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// --- Umrechnen: Die Welt ist ein Quadrat von 0 bis 1, y zeigt nach Süden ---
export function project({ lat, lon }) {
  const s = Math.sin(clamp(lat, -MAX_LAT, MAX_LAT) * Math.PI / 180);
  return { x: lon / 360 + .5, y: .5 - Math.log((1 + s) / (1 - s)) / (2 * TAU) };
}
export const unproject = ({ x, y }) => ({ lat: 360 / Math.PI * Math.atan(Math.exp((.5 - y) * TAU)) - 90, lon: (x - .5) * 360 });
/** Meter je Bildpunkt auf der Höhe y */
export const metresPerPixel = (y, zoom) => EARTH * Math.cos(unproject({ x: 0, y }).lat * Math.PI / 180) / (SIZE * 2 ** zoom);
/** Kacheln, die einen Ausschnitt decken, die mittleren zuerst. x läuft über die Datumsgrenze hinaus, col ist die Spalte beim Server. */
export function cover({ x, y, zoom, width, height }, max = 14) {
  const z = clamp(Math.floor(zoom), 0, max), n = 2 ** z, world = SIZE * 2 ** zoom, list = [];
  const from = v => Math.floor(v * n), dx = width / 2 / world, dy = height / 2 / world;
  if (!(width > 0 && height > 0) || ![x, y, zoom].every(Number.isFinite)) return list;
  for (let row = Math.max(0, from(y - dy)); row <= Math.min(n - 1, from(y + dy)); row++)
    for (let col = from(x - dx); col <= from(x + dx) && list.length < 200; col++) list.push({ z, x: col, y: row, col: ((col % n) + n) % n });
  const far = t => (t.x + .5 - x * n) ** 2 + (t.y + .5 - y * n) ** 2;
  return list.sort((a, b) => far(a) - far(b));
}
/** Ausschnitt, in dem alle Punkte { x, y } mit Rand Platz haben */
export function frame(points, { width, height, pad = 0, max = 16 }) {
  const xs = points.map(p => p.x), ys = points.map(p => p.y), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const room = Math.min(Math.max(40, width - 2 * pad) / Math.max(x1 - x0, 1e-12), Math.max(40, height - 2 * pad) / Math.max(y1 - y0, 1e-12));
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, zoom: clamp(Math.log2(room / SIZE), 0, max) };
}

// --- Vektorkachel lesen ---
const text = new TextDecoder();
class Reader {
  constructor(bytes, at = 0, end = bytes.length) { this.b = bytes; this.at = at; this.end = end; }
  varint() {
    let v = 0, f = 1;
    for (let i = 0; i < 10; i++) {
      if (this.at >= this.end) throw new RangeError('tile: cut off');
      const c = this.b[this.at++];
      v += (c & 127) * f; f *= 128;
      if (c < 128) return v; // über 2^53 ungenau, das trifft nur Zahlen, die niemand braucht
    }
    throw new RangeError('tile: broken');
  }
  skip(n) { if (n > this.end - this.at) throw new RangeError('tile: cut off'); this.at += n; }
  part() { const n = this.varint(), at = this.at; this.skip(n); return new Reader(this.b, at, at + n); }
  text() { const p = this.part(); return text.decode(this.b.subarray(p.at, Math.min(p.end, p.at + 4 * MAX_TEXT))); }
  /** Ruft fn(feld, art) für jedes Feld; true heißt gelesen, sonst wird es übersprungen. */
  fields(fn) {
    while (this.at < this.end) {
      const key = this.varint(), wire = key & 7, no = Math.floor(key / 8);
      if (fn(no, wire)) continue;
      if (wire === 0) this.varint(); else if (wire === 1) this.skip(8); else if (wire === 2) this.part(); else if (wire === 5) this.skip(4); else throw new RangeError('tile: broken');
    }
  }
}
function value(r) {
  let v = null; const view = n => { const at = r.at; r.skip(n); return new DataView(r.b.buffer, r.b.byteOffset + at, n); };
  r.fields((no, wire) => {
    if (no === 1 && wire === 2) v = r.text(); else if (no === 2 && wire === 5) v = view(4).getFloat32(0, true); else if (no === 3 && wire === 1) v = view(8).getFloat64(0, true);
    else if ((no === 4 || no === 5) && wire === 0) v = r.varint(); else if (no === 6 && wire === 0) { const n = r.varint(); v = n % 2 ? -(n + 1) / 2 : n / 2; } else if (no === 7 && wire === 0) v = r.varint() !== 0;
    else return false;
    return true;
  });
  return v;
}
/** Züge aus x, y, x, y …; bei Flächen ohne den letzten Punkt, der wieder der erste wäre */
function lines(r, limit, budget) {
  const all = []; let x = 0, y = 0, now = null;
  const step = () => { const n = r.varint() % 4294967296; return n % 2 ? -(n + 1) / 2 : n / 2; };
  while (r.at < r.end) {
    const c = r.varint(), id = c & 7, count = Math.floor(c / 8);
    if (id === 7) continue;
    if ((id !== 1 && id !== 2) || (id === 2 && !now) || (budget.points -= count) < 0) throw new RangeError('tile: broken');
    for (let i = 0; i < count; i++) {
      x += step(); y += step();
      if (id === 1) all.push(now = []);
      now.push(clamp(x, -limit, limit), clamp(y, -limit, limit));
    }
  }
  return all;
}
/** want: { ebene: [eigenschaften] } → { ebene: { extent, features: [{ type: 1 Punkt | 2 Linie | 3 Fläche, props, lines }] } }; nicht Gewünschtes wird übersprungen. */
export function decode(bytes, want) {
  if (bytes.length > MAX_BYTES) throw new RangeError('tile: too big');
  const out = {}, budget = { points: MAX_POINTS, features: MAX_FEATURES };
  const tile = new Reader(bytes);
  tile.fields((no, wire) => {
    if (no !== 3 || wire !== 2) return false;
    const r = tile.part(), keys = [], values = [], parts = []; let name = '', extent = 4096;
    r.fields((no, wire) => {
      if (no === 1 && wire === 2) name = r.text(); else if (no === 2 && wire === 2) parts.push(r.part()); else if (no === 3 && wire === 2) keys.push(r.text());
      else if (no === 4 && wire === 2) values.push(r.part()); else if (no === 5 && wire === 0) extent = r.varint(); else return false;
      if (name && !Object.hasOwn(want, name)) r.at = r.end; // braucht niemand
      return true;
    });
    if (!Object.hasOwn(want, name)) return true;
    if (!(extent >= 256 && extent <= 65_536) || (budget.features -= parts.length) < 0) throw new RangeError('tile: broken');
    const asked = keys.map(k => want[name].includes(k)), read = new Map(), get = i => { if (!read.has(i)) read.set(i, value(values[i])); return read.get(i); };
    const features = parts.map(f => {
      const props = {}; let type = 0, shape = null;
      f.fields((no, wire) => {
        if (no === 2 && wire === 2) { const t = f.part(); while (t.at < t.end) { const k = t.varint(), v = t.varint(); if (asked[k] && values[v]) props[keys[k]] = get(v); } }
        else if (no === 3 && wire === 0) type = f.varint(); else if (no === 4 && wire === 2) shape = f.part(); else return false;
        return true;
      });
      return { type, props, lines: shape && type >= 1 && type <= 3 ? lines(shape, extent * 4, budget) : [] };
    }).filter(f => f.lines.length);
    if (out[name]) out[name].features.push(...features); else out[name] = { extent, features };
    return true;
  });
  return out;
}
