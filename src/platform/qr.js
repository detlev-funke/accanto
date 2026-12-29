// Generate QR codes (ISO 18004: byte mode, error correction M, versions 1–15) and read them with the camera.
import { native } from './native.js';

// Per version (index 0 = version 1) for level M: correction bytes per block and number of blocks
const ECC = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10];
const QUIET = 4;

const MASKS = [
  (x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3,
  (x, y) => ((x / 3 | 0) + (y / 2 | 0)) % 2, (x, y) => x * y % 2 + x * y % 3,
  (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2,
];

/** Text → square matrix [y][x], true = dark. */
export function qrMatrix(text) {
  const data = new TextEncoder().encode(text);
  const version = BLOCKS.findIndex((_, i) => data.length <= capacity(i + 1)) + 1;
  if (!version) throw new Error('The text is too long for a QR code.');
  const { grid, fixed } = frame(version);
  placeData(grid, fixed, withEcc(version, toCodewords(version, data)));
  let best, bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const g = grid.map((row, y) => row.map((dark, x) => fixed[y][x] ? dark : dark !== !MASKS[mask](x, y)));
    drawFormat(g, mask);
    const score = penalty(g);
    if (score < bestScore) [best, bestScore] = [g, score];
  }
  return best;
}

const sizeOf = version => version * 4 + 17;
const lengthBits = version => version < 10 ? 8 : 16;

/** All bytes of a version, payload and correction together. */
function totalCodewords(version) {
  let bits = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const n = (version / 7 | 0) + 2;
    bits -= (25 * n - 10) * n - 55;
    if (version >= 7) bits -= 36;
  }
  return bits >> 3;
}
const dataCodewords = version => totalCodewords(version) - ECC[version - 1] * BLOCKS[version - 1];
const capacity = version => (dataCodewords(version) * 8 - 4 - lengthBits(version)) >> 3;

function toCodewords(version, data) {
  const bits = [];
  const put = (value, n) => { while (n--) bits.push(value >> n & 1); };
  put(0b0100, 4);
  put(data.length, lengthBits(version));
  for (const b of data) put(b, 8);
  const total = dataCodewords(version);
  put(0, Math.min(4, total * 8 - bits.length));
  put(0, -bits.length & 7);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; out.length < total; pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

function gfMul(a, b) {
  let r = 0;
  for (let i = 7; i >= 0; i--) r = r << 1 ^ (r >> 7) * 0x11d ^ (b >> i & 1) * a;
  return r;
}

function reedSolomon(data, degree) {
  const gen = Array(degree).fill(0);
  gen[degree - 1] = 1;
  for (let i = 0, root = 1; i < degree; i++, root = gfMul(root, 2)) {
    for (let j = 0; j < degree; j++) gen[j] = gfMul(gen[j], root) ^ (gen[j + 1] ?? 0);
  }
  const rest = Array(degree).fill(0);
  for (const b of data) {
    const factor = b ^ rest.shift();
    rest.push(0);
    gen.forEach((g, i) => { rest[i] ^= gfMul(g, factor); });
  }
  return rest;
}

/** Distribute data over blocks, append correction and interleave everything; the later blocks are one byte longer. */
function withEcc(version, data) {
  const count = BLOCKS[version - 1], short = Math.floor(data.length / count), longFrom = count - data.length % count;
  const blocks = [];
  for (let i = 0, at = 0; i < count; i++) blocks.push(data.slice(at, at += short + (i >= longFrom)));
  const ecc = blocks.map(b => reedSolomon(b, ECC[version - 1]));
  const interleave = parts => Array.from({ length: Math.max(...parts.map(p => p.length)) }, (_, i) => parts.map(p => p[i])).flat().filter(b => b !== undefined);
  return [...interleave(blocks), ...interleave(ecc)];
}

/** Fixed patterns; `fixed` marks everything that carries no data. */
function frame(version) {
  const size = sizeOf(version);
  const grid = Array.from({ length: size }, () => Array(size).fill(false));
  const fixed = grid.map(row => [...row]);
  const set = (x, y, dark) => { if (grid[y]?.[x] !== undefined) { grid[y][x] = dark; fixed[y][x] = true; } };

  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const ring = Math.max(Math.abs(dx), Math.abs(dy));
      set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
    }
  }
  const align = alignment(version), last = align.length - 1;
  align.forEach((cx, i) => align.forEach((cy, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return; // the large markers sit there
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  if (version >= 7) {
    const bits = version << 12 | bch(version, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + i % 3, b = i / 3 | 0, dark = (bits >> i & 1) === 1;
      set(a, b, dark); set(b, a, dark);
    }
  }
  drawFormat({ set, size }, 0); // reserves the space
  return { grid, fixed };
}

function alignment(version) {
  if (version === 1) return [];
  const n = (version / 7 | 0) + 2, step = Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
  return [6, ...Array.from({ length: n - 1 }, (_, i) => sizeOf(version) - 7 - (n - 2 - i) * step)];
}

/** Check bits of the format and version information. */
function bch(value, poly, degree) {
  let r = value;
  for (let i = 0; i < degree; i++) r = r << 1 ^ (r >> degree - 1) * poly;
  return r;
}

/** Level M (00) and mask, twice next to the markers. */
function drawFormat(target, mask) {
  const size = target.size ?? target.length;
  const set = target.set ?? ((x, y, dark) => { target[y][x] = dark; });
  const bits = (mask << 10 | bch(mask, 0x537, 10)) ^ 0x5412;
  const bit = i => (bits >> i & 1) === 1;
  for (let i = 0; i < 15; i++) {
    const near = i < 6 ? i : i < 8 ? i + 1 : 14 - i; // skips the timing line
    if (i < 8) { set(8, near, bit(i)); set(size - 1 - i, 8, bit(i)); }
    else { set(i === 8 ? 7 : near, 8, bit(i)); set(8, size - 15 + i, bit(i)); }
  }
  set(8, size - 8, true);
}

/** Zigzag in double columns from the bottom right. */
function placeData(grid, fixed, bytes) {
  const size = grid.length;
  let i = 0;
  for (let right = size - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let n = 0; n < size; n++) for (const x of [right, right - 1]) {
      const y = up ? size - 1 - n : n;
      if (!fixed[y][x]) { grid[y][x] = (bytes[i >> 3] >> 7 - (i & 7) & 1) === 1; i++; }
    }
  }
}

function penalty(grid) {
  const size = grid.length;
  let score = 0, dark = 0;
  for (const lines of [grid, grid[0].map((_, x) => grid.map(row => row[x]))]) for (const line of lines) {
    const s = line.map(Number).join('');
    for (const run of s.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
    // Sequences that look like a corner marker
    for (let i = 0; i <= size - 11; i++) if (s.startsWith('10111010000', i) || s.startsWith('00001011101', i)) score += 40;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = grid[y][x];
    dark += c;
    if (x && y && c === grid[y - 1][x] && c === grid[y][x - 1] && c === grid[y - 1][x - 1]) score += 3;
  }
  return score + 10 * Math.floor(Math.abs(dark / size ** 2 - 0.5) * 20);
}

/** Always black on white with a quiet zone, regardless of the colour scheme. */
export function qrSvg(text) {
  const grid = qrMatrix(text), full = grid.length + 2 * QUIET;
  const node = (tag, attrs, ...children) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...children);
    return el;
  };
  let d = '';
  grid.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`; }));
  return node('svg', { viewBox: `0 0 ${full} ${full}`, 'shape-rendering': 'crispEdges', role: 'img', 'aria-label': 'QR code' },
    node('rect', { width: full, height: full, fill: '#fff' }), node('path', { d, fill: '#000' }));
}

export async function canScan() {
  if (native?.scan) return true;
  if (!navigator.mediaDevices?.getUserMedia || !globalThis.BarcodeDetector) return false;
  return (await BarcodeDetector.getSupportedFormats().catch(() => [])).includes('qr_code');
}

/** Shows the camera in the <video> and returns the first code read. Cancelling through the signal throws AbortError. */
export async function scan(video, signal) {
  if (native?.scan) {
    signal?.throwIfAborted();
    const text = await native.scan(signal).catch(e => { throw new Error(e.message, { cause: e }); });
    if (text !== null) return text;
    video.closest('dialog')?.close(); // cancelled in the shell's view
    throw new DOMException('Abgebrochen', 'AbortError');
  }
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  } catch (e) {
    throw new Error({
      NotAllowedError: 'Accanto isn’t allowed to use your camera. Allow it in your browser’s settings.',
      NotFoundError: 'No camera found.',
    }[e.name] ?? 'Couldn’t open the camera.', { cause: e });
  }
  try {
    signal?.throwIfAborted();
    const detector = new BarcodeDetector({ formats: ['qr_code'] });
    Object.assign(video, { srcObject: stream, muted: true, playsInline: true });
    await video.play();
    for (;;) {
      signal?.throwIfAborted();
      const [code] = await detector.detect(video).catch(() => []); // detect() throws before the first frame
      signal?.throwIfAborted();
      if (code?.rawValue) return code.rawValue;
      await new Promise(resolve => setTimeout(resolve, 150));
    }
  } finally {
    stream.getTracks().forEach(t => t.stop());
    video.srcObject = null;
  }
}
