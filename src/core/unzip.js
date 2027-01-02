// Reads a ZIP, also one with a password (WinZip AES). Only the index is read at first, every file when it is asked for; the archive itself stays where it is (Blob).
// Format: PKWARE APPNOTE 4.3 and https://www.winzip.com/en/support/aes-encryption/. The old ZIP password protection (ZipCrypto) is not supported.
import { utf8ToBytes } from './bytes.js';
import { crc32 } from './zip.js';

const { subtle } = globalThis.crypto;
const BROKEN = 'The file is damaged or incomplete.', WRONG = 'The password is wrong.', LOCKED = 'locked';
const MAX_FILES = 200_000, MAX_INDEX = 64_000_000, ROUNDS = 1000, CHECK = 2, MAC = 10;
const fail = (text = BROKEN) => { throw new Error(text); };
const view = async (blob, from, to) => new DataView(await blob.slice(from, to).arrayBuffer());
const wide = (d, at) => { const n = d.getUint32(at, true) + d.getUint32(at + 4, true) * 2 ** 32; return Number.isSafeInteger(n) ? n : fail(); };

/** → [{ name, size, packed, … }] in the order of the archive, without folders */
export async function listZip(blob) {
  const tail = await view(blob, Math.max(0, blob.size - 65_557), blob.size); let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) fail();
  let count = tail.getUint16(end + 10, true), size = tail.getUint32(end + 12, true), from = tail.getUint32(end + 16, true);
  if (count === 0xffff || size === 0xffffffff || from === 0xffffffff) { // ZIP64: the real numbers are in a second end record
    if (end < 20 || tail.getUint32(end - 20, true) !== 0x07064b50) fail();
    const at = wide(tail, end - 12), far = await view(blob, at, at + 56);
    if (far.byteLength < 56 || far.getUint32(0, true) !== 0x06064b50) fail();
    count = wide(far, 32); size = wide(far, 40); from = wide(far, 48);
  }
  if (count > MAX_FILES || size > MAX_INDEX || from + size > blob.size) fail();
  const d = await view(blob, from, from + size), bytes = new Uint8Array(d.buffer), files = [];
  for (let n = 0, at = 0; n < count; n++) {
    if (at + 46 > size || d.getUint32(at, true) !== 0x02014b50) fail();
    const flags = d.getUint16(at + 8, true), nameEnd = at + 46 + d.getUint16(at + 28, true), extraEnd = nameEnd + d.getUint16(at + 30, true);
    if (extraEnd > size) fail();
    const f = { name: nameOf(bytes.subarray(at + 46, nameEnd)), locked: !!(flags & 1), method: d.getUint16(at + 10, true), crc: d.getUint32(at + 16, true), packed: d.getUint32(at + 20, true), size: d.getUint32(at + 24, true), at: d.getUint32(at + 42, true) };
    for (let x = nameEnd; x + 4 <= extraEnd;) {
      const id = d.getUint16(x, true), stop = x + 4 + d.getUint16(x + 2, true); let p = x + 4;
      if (stop > extraEnd) break;
      if (id === 1) for (const k of ['size', 'packed', 'at']) if (f[k] === 0xffffffff && p + 8 <= stop) { f[k] = wide(d, p); p += 8; }
      if (id === 0x9901 && stop - p >= 7) Object.assign(f, { aes: d.getUint8(p + 4), bare: d.getUint16(p, true) === 2, method: d.getUint16(p + 5, true) }); // bare: version 2 leaves out the checksum
      x = stop;
    }
    if (!f.name.endsWith('/')) files.push(f);
    at = extraEnd + d.getUint16(at + 32, true);
  }
  return files;
}
const strict = new TextDecoder('utf-8', { fatal: true }), loose = new TextDecoder('latin1');
const nameOf = b => { try { return strict.decode(b); } catch { return loose.decode(b); } };

/** The bytes of one file. Throws 'locked' without a password where one is needed. max: larger ones are refused instead of filling the memory. */
export async function readZip(blob, f, password, max = 2 ** 30) {
  if (f.size > max || f.packed > max + 1024) fail();
  const head = await view(blob, f.at, f.at + 30);
  if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) fail();
  const from = f.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  let data = new Uint8Array(await blob.slice(from, from + f.packed).arrayBuffer());
  if (data.length !== f.packed) fail();
  if (f.locked) data = await unlock(data, f, password);
  const out = f.method === 0 ? data : f.method === 8 ? await inflate(data, f.size) : fail();
  if (out.length !== f.size || !f.bare && crc32(out) !== f.crc) fail();
  return out;
}
async function inflate(data, size) {
  if (typeof DecompressionStream !== 'function') fail('This browser is too old for backups.');
  const out = new Uint8Array(size); let at = 0;
  try {
    const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    for (let r; !(r = await reader.read()).done; at += r.value.length) { if (at + r.value.length > size) { reader.cancel().catch(() => {}); fail(); } out.set(r.value, at); } // never more than the index promises
  } catch { fail(); }
  return out.subarray(0, at);
}

// --- Password ---
async function keysFor(raw, salt, n) {
  const base = await subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-1', salt, iterations: ROUNDS }, base, (2 * n + CHECK) * 8));
}
async function unlock(data, f, password) {
  const n = [0, 16, 24, 32][f.aes];
  if (!n) fail('There’s no chat in this file.');
  if (!password) fail(LOCKED);
  const salt = data.subarray(0, n / 2), check = data.subarray(n / 2, n / 2 + CHECK), body = data.subarray(n / 2 + CHECK, data.length - MAC);
  if (data.length < n / 2 + CHECK + MAC) fail();
  // Most programs take UTF-8, some only the lower byte of every character.
  const tries = [utf8ToBytes(password)]; if (/[^\x20-\x7e]/.test(password)) tries.push(utf8ToBytes(password.normalize('NFC')), Uint8Array.from(password, c => c.charCodeAt(0)));
  for (const raw of tries) {
    const all = await keysFor(raw, salt, n);
    if (check.some((b, i) => b !== all[2 * n + i])) continue;
    const mac = await subtle.importKey('raw', all.subarray(n, 2 * n), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const sum = new Uint8Array(await subtle.sign('HMAC', mac, body));
    // The two check bytes also fit one wrong password in 65,536
    if (data.subarray(data.length - MAC).some((b, i) => b !== sum[i])) continue;
    return counter(all.subarray(0, n), body);
  }
  return fail(WRONG);
}

// WebCrypto counts from the last byte, WinZip from the first: so the block cipher is needed here itself (FIPS 197). Only for reading what the owner of the password has; not written for secrets that someone could time.
const SBOX = new Uint8Array(256), T = [0, 1, 2, 3].map(() => new Uint32Array(256));
{
  const pow = new Uint8Array(256), log = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { pow[i] = x; log[x] = i; x ^= x << 1 ^ (x & 128 ? 0x11b : 0); x &= 255; }
  for (let i = 0; i < 256; i++) {
    const v = i ? pow[(255 - log[i]) % 255] : 0, s = v ^ rotl(v, 1) ^ rotl(v, 2) ^ rotl(v, 3) ^ rotl(v, 4) ^ 0x63, s2 = s << 1 ^ (s & 128 ? 0x11b : 0); SBOX[i] = s;
    const w = (s2 << 24 | s << 16 | s << 8 | s2 ^ s) >>> 0; for (let t = 0; t < 4; t++) T[t][i] = t ? w >>> 8 * t | w << 32 - 8 * t : w;
  }
}
function rotl(v, n) { return (v << n | v >> 8 - n) & 255; }
function expand(key) {
  const n = key.length / 4, w = new Uint32Array(4 * (n + 7)), d = new DataView(key.buffer, key.byteOffset, key.length), sub = x => SBOX[x >>> 24] << 24 | SBOX[x >>> 16 & 255] << 16 | SBOX[x >>> 8 & 255] << 8 | SBOX[x & 255];
  for (let i = 0, r = 1; i < w.length; i++) {
    if (i < n) { w[i] = d.getUint32(4 * i); continue; }
    let x = w[i - 1];
    if (i % n === 0) { x = sub(x << 8 | x >>> 24) ^ r << 24; r = r << 1 ^ (r & 128 ? 0x11b : 0); } else if (n > 6 && i % n === 4) x = sub(x);
    w[i] = w[i - n] ^ x;
  }
  return w;
}
/** AES-CTR as in WinZip: the counter begins at 1, lowest byte first */
export function counter(key, data) {
  const w = expand(key), last = w.length - 4, out = new Uint8Array(data.length), [A, B, C, D] = T, swap = x => (x << 24 | (x & 0xff00) << 8 | x >>> 8 & 0xff00 | x >>> 24) >>> 0;
  for (let at = 0, n = 1; at < data.length; at += 16, n++) {
    let a = swap(n >>> 0) ^ w[0], b = swap(Math.floor(n / 2 ** 32)) ^ w[1], c = w[2], d = w[3];
    for (let k = 4; k < last; k += 4) {
      const e = A[a >>> 24] ^ B[b >>> 16 & 255] ^ C[c >>> 8 & 255] ^ D[d & 255] ^ w[k], f = A[b >>> 24] ^ B[c >>> 16 & 255] ^ C[d >>> 8 & 255] ^ D[a & 255] ^ w[k + 1], g = A[c >>> 24] ^ B[d >>> 16 & 255] ^ C[a >>> 8 & 255] ^ D[b & 255] ^ w[k + 2];
      d = A[d >>> 24] ^ B[a >>> 16 & 255] ^ C[b >>> 8 & 255] ^ D[c & 255] ^ w[k + 3]; a = e; b = f; c = g;
    }
    const s = [a, b, c, d];
    for (let i = 0; i < 16 && at + i < data.length; i++) { const q = i >> 2, r = i & 3; out[at + i] = data[at + i] ^ SBOX[s[q + r & 3] >>> 24 - 8 * r & 255] ^ w[last + q] >>> 24 - 8 * r; }
  }
  return out;
}
