export { bytesToHex, concatBytes, hexToBytes, randomBytes, utf8ToBytes } from '../../vendor/noble/hashes/utils.js';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INV = new Map([...B64].map((c, i) => [c, i]));

export function toBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = bytes[i] << 16 | (bytes[i + 1] ?? 0) << 8 | (bytes[i + 2] ?? 0);
    out += B64[n >> 18] + B64[n >> 12 & 63] + (i + 1 < bytes.length ? B64[n >> 6 & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return out;
}

export function fromBase64(str) {
  const s = str.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor(s.length * 3 / 4));
  let acc = 0, bits = 0, o = 0;
  for (const c of s) {
    const v = B64_INV.get(c);
    if (v === undefined) throw new Error('Ungültiges Base64');
    acc = (acc << 6 | v) & 0xffffff; bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = acc >> bits & 255; }
  }
  return out;
}

export const bytesToUtf8 = b => new TextDecoder('utf-8', { fatal: true }).decode(b);
export const isHex64 = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
