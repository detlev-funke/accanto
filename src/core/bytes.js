export { bytesToHex, concatBytes, hexToBytes, randomBytes, utf8ToBytes } from '../../vendor/noble/hashes/utils.js';

const B64 = Uint8Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', c => c.charCodeAt(0)), PAD = 61;
const B64_INV = new Uint8Array(128).fill(255); B64.forEach((c, i) => { B64_INV[c] = i; });

export function toBase64(bytes) {
  const { length } = bytes, out = new Uint8Array(Math.ceil(length / 3) * 4);
  for (let i = 0, o = 0; i < length; i += 3) {
    const n = bytes[i] << 16 | bytes[i + 1] << 8 | bytes[i + 2]; // hinter dem Ende gilt undefined hier als 0
    out[o++] = B64[n >> 18]; out[o++] = B64[n >> 12 & 63]; out[o++] = i + 1 < length ? B64[n >> 6 & 63] : PAD; out[o++] = i + 2 < length ? B64[n & 63] : PAD;
  }
  return new TextDecoder().decode(out);
}

export function fromBase64(str) {
  let end = str.length;
  while (end && str.charCodeAt(end - 1) === PAD) end--;
  const out = new Uint8Array(Math.floor(end * 3 / 4));
  let acc = 0, bits = 0, o = 0;
  for (let i = 0; i < end; i++) {
    const c = str.charCodeAt(i), v = c < 128 ? B64_INV[c] : 255;
    if (v === 255) throw new Error('Ungültiges Base64');
    acc = (acc << 6 | v) & 0xffffff; bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = acc >> bits & 255; }
  }
  return out;
}

export const bytesToUtf8 = b => new TextDecoder('utf-8', { fatal: true }).decode(b);
export const isHex64 = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
