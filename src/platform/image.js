// Bring pictures to one of the five levels before sending; profile pictures become a small square.
import { toBase64 } from '../core/bytes.js';
import { lane } from '../core/lane.js';
import { MAX_PIC, MAX_SHOT, THUMB_SIZE, SHOT_SIDE } from '../core/picture.js';

export const QUALITIES = [
  { id: 'sd', label: 'SD', hint: 'Up to 1024 pixels, very small', max: 1024, quality: 0.72 },
  { id: 'hd', label: 'HD', hint: 'Up to 1920 pixels, a good balance', max: 1920, quality: 0.8 },
  { id: 'xd', label: 'XD', hint: 'Up to 2880 pixels, lots of detail', max: 2880, quality: 0.82 },
  { id: 'full', label: 'Full size', hint: 'Every pixel, compressed', max: Infinity, quality: 0.85 },
  { id: 'original', label: 'Original', hint: 'The untouched file, location included' },
];

/** References from the photo picker may have become invalid by now. unreadable: choosing again helps, another level does not. */
export async function readFile(file) {
  try { return new Uint8Array(await file.arrayBuffer()); } catch { throw Object.assign(new Error('Couldn’t read the file. Please choose it again.'), { unreadable: true }); }
}

/** file → { blob, w, h }, at most max pixels long. Runs in encode-worker.js, because reading back a large canvas stops everything. */
export async function redraw(file, { max, quality }) {
  // Without the imageOrientation option: the default respects the EXIF rotation, older browsers do not know 'from-image'.
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) { await readFile(file.slice(0, 1)); throw new Error('Your browser can’t convert this format. You can still send it as “Original”.'); }
  try {
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height)), w = Math.max(1, Math.round(bitmap.width * scale)), h = Math.max(1, Math.round(bitmap.height * scale)), blob = await toJpeg(bitmap, w, h, quality);
    if (!blob) throw new Error('This photo is too big for your device to convert. Pick a lower quality or “Original”.');
    return { blob, w, h };
  } finally { bitmap.close(); }
}
const redrawn = lane(() => { if (!globalThis.OffscreenCanvas) throw new Error(); return new Worker(new URL('./encode-worker.js', import.meta.url), { type: 'module' }); }, ({ file, want }) => redraw(file, want));

/** → { bytes: Blob, mime, name, w, h }. Re-encoded levels no longer contain metadata (EXIF, location); “original” keeps it. */
export async function encodeImage(file, qualityId) {
  const q = QUALITIES.find(x => x.id === qualityId);
  if (!q) throw new Error(`Unknown photo quality: ${qualityId}`);
  const moving = await isMoving(file), name = file.name || 'Photo', same = q.id === 'original' || moving; // Re-encoded, only the first frame would remain
  await readFile(file.slice(0, 1)); // gone by now?
  const bitmap = same ? await createImageBitmap(file).catch(() => null) : null;
  try {
    if (same) {
      return {
        bytes: file, mime: file.type || 'application/octet-stream', name,
        w: bitmap?.width ?? null, h: bitmap?.height ?? null,
      };
    }
    const { blob, w, h } = await redrawn({ file, want: { max: q.max, quality: q.quality } });
    return { bytes: blob, mime: 'image/jpeg', name: name.replace(/\.[^.]*$/, '') + '.jpg', w, h };
  } finally {
    bitmap?.close();
  }
}

/** Onto the clipboard. Browsers only take PNG, and the call has to come right with the tap: hence a promise of the blob. */
export const copyImage = globalThis.ClipboardItem && navigator.clipboard?.write && (blob => navigator.clipboard.write([new ClipboardItem({ 'image/png': Promise.resolve(blob).then(toPng) })]));
async function toPng(blob) {
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob), canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
  canvas.getContext('2d').drawImage(bitmap, 0, 0); bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob(x => x ? resolve(x) : reject(new Error()), 'image/png'));
}

/** GIF, animated WebP or PNG. Anything animated is always sent unchanged. */
export async function isMoving(file) {
  if (file.type === 'image/gif') return true;
  if (!['image/webp', 'image/png'].includes(file.type)) return false;
  const head = String.fromCharCode(...await readFile(file.slice(0, 4096)));
  return file.type === 'image/webp' ? head.slice(12, 16) === 'VP8X' && !!(head.charCodeAt(20) & 2) : head.includes('acTL');
}

// --- Profile picture ---
const FACE = 256, WORK = 1600;
/** File → canvas for cropping, scaled down to a handy size */
export async function openFace(file, side = WORK) {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error('Accanto can’t use this picture.');
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height)), canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) }), c = canvas.getContext('2d');
  c.imageSmoothingQuality = 'high'; c.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
  return canvas;
}
/** Square crop → JPEG bytes, at most MAX_PIC. Redrawn, so without metadata. */
export async function encodeFace(source, x, y, size) {
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d');
  try {
    for (const side of [FACE, 192, 128]) {
      canvas.width = canvas.height = side; c.fillStyle = '#fff'; c.fillRect(0, 0, side, side); c.imageSmoothingQuality = 'high'; c.drawImage(source, x, y, size, size, 0, 0, side, side);
      for (const quality of [.86, .76, .64, .5]) { const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality)); if (blob?.size <= MAX_PIC) return new Uint8Array(await blob.arrayBuffer()); }
    }
  } finally { canvas.width = canvas.height = 0; }
  throw new Error('Accanto can’t use this picture.');
}

/** Status picture from a crop: at most SHOT_SIDE pixels long, plus a tiny preview. Redrawn, so without metadata. */
export async function encodeShot(source, x, y, width, height) {
  const draw = async (side, qualities, max) => {
    const scale = Math.min(1, side / Math.max(width, height)), w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    for (const quality of qualities) { const blob = await toJpeg(source, w, h, quality, [x, y, width, height]); if (blob?.size <= max) return { bytes: new Uint8Array(await blob.arrayBuffer()), w, h }; }
    return null;
  };
  const shot = await draw(SHOT_SIDE, [.82, .7, .5], MAX_SHOT);
  if (!shot) throw new Error('Accanto can’t use this picture.');
  const tiny = await draw(48, [.6, .4, .2], THUMB_SIZE) ?? await draw(24, [.4, .2], THUMB_SIZE);
  return { ...shot, thumb: tiny ? toBase64(tiny.bytes) : '' };
}

/** Returns null if the canvas exceeds the browser's limits. */
async function toJpeg(bitmap, w, h, quality, from = [0, 0, bitmap.width, bitmap.height]) {
  const canvas = globalThis.OffscreenCanvas ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  try {
    const c = canvas.getContext('2d');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, w, h);
    c.imageSmoothingQuality = 'high';
    c.drawImage(bitmap, ...from, 0, 0, w, h);
    // iOS does not report a canvas that is too large, it simply stays empty.
    if (c.getImageData(0, 0, 1, 1).data[3] !== 255) return null;
    return canvas.convertToBlob ? await canvas.convertToBlob({ type: 'image/jpeg', quality }) : await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
  } catch {
    return null;
  } finally {
    canvas.width = canvas.height = 0; // frees the memory immediately on iOS
  }
}
