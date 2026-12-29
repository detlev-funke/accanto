// Profile pictures: small enough for a message, as Base64. Status pictures: larger, as an encrypted file; the list holds the reference, key, caption and a tiny preview.
// Whatever comes from outside must really be a still JPEG, PNG or WebP of a permitted size.
import { safeUrl } from './blossom.js';
import { fromBase64, isHex64, utf8ToBytes } from './bytes.js';
import { cleanStyle } from './styles.js';
import { printable } from './text.js';

export const MAX_PIC = 16_384; // bytes
const MAX_SIDE = 1024, MAX_TEXT = Math.ceil(MAX_PIC / 3) * 4; // Otherwise a few bytes could describe a huge picture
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
/** Type of a picture: { mime, w, h }, null for everything else and for anything animated */
function read(b, max = MAX_SIDE) {
  if (b.length < 32) return null;
  const [mime, side] = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? ['image/jpeg', jpeg(b)]
    : text(b, 0, 8) === '\x89PNG\r\n\x1a\n' && text(b, 12, 4) === 'IHDR' && !text(b, 0, b.length).includes('acTL') ? ['image/png', [big(b, 16) * 65536 + big(b, 18), big(b, 20) * 65536 + big(b, 22)]]
      : text(b, 0, 4) === 'RIFF' && text(b, 8, 4) === 'WEBP' ? ['image/webp', webp(b)] : [];
  return side?.every(n => n > 0 && n <= max) ? { mime, w: side[0], h: side[1] } : null;
}
/** Base64 → { bytes, mime, w, h } or null */
export function openPicture(data) {
  if (typeof data !== 'string' || !data || data.length > MAX_TEXT) return null;
  try { const bytes = fromBase64(data), found = bytes.length <= MAX_PIC && read(bytes); return found ? { bytes, ...found } : null; } catch { return null; }
}

export const MAX_SHOTS = 15, MAX_TITLE = 60, MAX_CAPTION = 300, SHOT_SIDE = 1920, MAX_SHOT = 1_500_000, MAX_THUMB = 1400, THUMB_SIZE = 900; // A full list must fit into one message, many relays accept 64 KB at most
export const openShot = bytes => bytes?.length <= MAX_SHOT ? read(bytes, SHOT_SIDE) : null;
const cut = (text, max) => text.slice(0, max).replace(/\p{Cs}$/u, '').trim();
/** Description: line breaks stay, but no walls of blank lines */
export const caption = text => cut(String(text ?? '').split(/\r\n?|\n/).map(printable).join('\n').replace(/\n{3,}/g, '\n\n'), MAX_CAPTION);
/** Details of a status picture. Only what is set is in the list. until: time from which nobody sees it any more; off: hidden, only stored with me */
export function shotInfo({ text, title, until, style, off } = {}) {
  const head = cut(printable(String(title ?? '')), MAX_TITLE), look = cleanStyle(style);
  return { text: caption(text), ...(head && { title: head }), ...(until > 0 && { until }), ...(look && { style: look }), ...(off === true && { off }) };
}
const ROOM = 40_000, weight = list => utf8ToBytes(JSON.stringify(JSON.stringify({ list }))).length; // encrypted and padded, this stays under 64 KB
/** If the list with very long texts does not fit into one message, the pictures at the back give up their preview. */
export function slimShots(list) {
  let out = list;
  for (let i = list.length - 1; i >= 0 && weight(out) > ROOM; i--) if (out[i].thumb) out = out.with(i, { ...out[i], thumb: '' });
  return out;
}
export const isShown = (s, now) => !s.off && !(s.until <= now);
const whole = (n, max) => Number.isInteger(n) && n > 0 && n <= max;
/** List of status pictures, strictly checked: null if something is wrong. url is empty if the file is only available over Bluetooth. */
export function cleanShots(list) {
  if (!Array.isArray(list) || list.length > MAX_SHOTS) return null;
  const all = list.map(s => {
    const { x, url, key, nonce, w, h, ts, text, title = '', until = 0, thumb } = s ?? {}, preview = thumb === '' || (typeof thumb === 'string' && thumb.length <= Math.ceil(MAX_THUMB / 3) * 4 && openPicture(thumb));
    return isHex64(x) && isHex64(key) && typeof nonce === 'string' && /^[0-9a-f]{24}$/.test(nonce) && (url === '' || (typeof url === 'string' && url.length <= 300 && safeUrl(url) === url))
      && whole(w, SHOT_SIDE) && whole(h, SHOT_SIDE) && whole(ts, 1e11) && typeof text === 'string' && text.length <= MAX_CAPTION && typeof title === 'string' && title.length <= MAX_TITLE && (until === 0 || whole(until, 1e11)) && preview ? { x, url, key, nonce, w, h, ts, ...shotInfo(s), thumb } : null;
  });
  return all.every(Boolean) && new Set(all.map(s => s.x)).size === all.length ? all : null;
}
