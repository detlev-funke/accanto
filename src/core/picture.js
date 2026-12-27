// Profilbilder: klein genug für eine Nachricht, als Base64. Was von außen kommt, muss wirklich ein kleines, stehendes JPEG, PNG oder WebP sein.
import { fromBase64 } from './bytes.js';

export const MAX_PIC = 16_384; // Byte
const MAX_SIDE = 1024, MAX_TEXT = Math.ceil(MAX_PIC / 3) * 4; // Wenige Byte könnten sonst ein riesiges Bild beschreiben
const text = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n)), big = (b, at) => b[at] << 8 | b[at + 1], little = (b, at) => b[at] | b[at + 1] << 8;

function jpeg(b) {
  for (let at = 2; at + 9 < b.length && b[at] === 0xff;) {
    const mark = b[at + 1];
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return [big(b, at + 7), big(b, at + 5)];
    at += 2 + big(b, at + 2);
  }
  return null;
}
function webp(b) {
  const kind = text(b, 12, 4);
  if (kind === 'VP8 ') return [little(b, 26) & 0x3fff, little(b, 28) & 0x3fff];
  if (kind === 'VP8L') return [(little(b, 21) & 0x3fff) + 1, ((b[24] << 16 | b[23] << 8 | b[22]) >> 6 & 0x3fff) + 1];
  if (kind === 'VP8X' && !(b[20] & 2)) return [(b[24] | b[25] << 8 | b[26] << 16) + 1, (b[27] | b[28] << 8 | b[29] << 16) + 1];
  return null;
}
/** Art eines Bildes: { mime, w, h }, null bei allem anderen und bei Bewegtem */
function read(b) {
  if (b.length < 32) return null;
  const [mime, side] = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? ['image/jpeg', jpeg(b)]
    : text(b, 0, 8) === '\x89PNG\r\n\x1a\n' && text(b, 12, 4) === 'IHDR' && !text(b, 0, b.length).includes('acTL') ? ['image/png', [big(b, 16) * 65536 + big(b, 18), big(b, 20) * 65536 + big(b, 22)]]
      : text(b, 0, 4) === 'RIFF' && text(b, 8, 4) === 'WEBP' ? ['image/webp', webp(b)] : [];
  return side?.every(n => n > 0 && n <= MAX_SIDE) ? { mime, w: side[0], h: side[1] } : null;
}
/** Base64 → { bytes, mime, w, h } oder null */
export function openPicture(data) {
  if (typeof data !== 'string' || !data || data.length > MAX_TEXT) return null;
  try { const bytes = fromBase64(data), found = bytes.length <= MAX_PIC && read(bytes); return found ? { bytes, ...found } : null; } catch { return null; }
}
