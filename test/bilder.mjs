// Small real pictures for testing
import { concatBytes, utf8ToBytes } from '../src/core/bytes.js';

const be16 = n => [n >> 8 & 255, n & 255], be32 = n => [...be16(n >>> 16), ...be16(n)];
/** JPEG with a frame header; the rest is filler, note tells them apart */
export const jpeg = (note = 0, { w = 256, h = 256, size = 400 } = {}) => concatBytes(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xc0, 0, 11, 8, ...be16(h), ...be16(w), 1, 1, 0x11, 0), new Uint8Array(size - 23).fill(note), Uint8Array.of(0xff, 0xd9));
export const png = ({ w = 64, h = 64, more = '' } = {}) => concatBytes(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13), utf8ToBytes('IHDR'), Uint8Array.from([...be32(w), ...be32(h), 8, 6, 0, 0, 0, ...Array(20).fill(0)]), utf8ToBytes(more));
export const webp = ({ kind = 'VP8 ', w = 64, h = 64, flags = 0 } = {}) => concatBytes(utf8ToBytes('RIFF'), new Uint8Array(4), utf8ToBytes(`WEBP${kind}`), new Uint8Array(4),
  kind === 'VP8X' ? Uint8Array.of(flags, 0, 0, 0, w - 1 & 255, w - 1 >> 8, 0, h - 1 & 255, h - 1 >> 8, 0) : Uint8Array.of(0, 0, 0, 0x9d, 1, 0x2a, w & 255, w >> 8, h & 255, h >> 8), new Uint8Array(8));
export const svg = utf8ToBytes('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
