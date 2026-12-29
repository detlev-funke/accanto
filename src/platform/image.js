// Bilder vor dem Verschicken auf eine der fünf Stufen bringen; Profilbilder werden ein kleines Quadrat.
import { toBase64 } from '../core/bytes.js';
import { MAX_PIC, MAX_SHOT, THUMB_SIZE, SHOT_SIDE } from '../core/picture.js';

export const QUALITIES = [
  { id: 'sd', label: 'SD', hint: 'Up to 1024 pixels, very small', max: 1024, quality: 0.72 },
  { id: 'hd', label: 'HD', hint: 'Up to 1920 pixels, a good balance', max: 1920, quality: 0.8 },
  { id: 'hdplus', label: 'HD+', hint: 'Up to 2880 pixels, lots of detail', max: 2880, quality: 0.82 },
  { id: 'full', label: 'Full size', hint: 'Every pixel, compressed', max: Infinity, quality: 0.85 },
  { id: 'original', label: 'Original', hint: 'The untouched file, location included' },
];

/** Verweise aus der Fotoauswahl können inzwischen ungültig sein. unreadable: Neu aussuchen hilft, eine andere Stufe nicht. */
export async function readFile(file) {
  try { return new Uint8Array(await file.arrayBuffer()); } catch { throw Object.assign(new Error('Couldn’t read the file. Please choose it again.'), { unreadable: true }); }
}

/** Neu kodierte Stufen enthalten keine Metadaten mehr (EXIF, Ort); „original“ behält sie. */
export async function encodeImage(file, qualityId) {
  const q = QUALITIES.find(x => x.id === qualityId);
  if (!q) throw new Error(`Unknown photo quality: ${qualityId}`);
  // Ohne imageOrientation-Option: Der Standard beachtet die EXIF-Drehung, ältere Browser kennen 'from-image' nicht.
  const bitmap = await createImageBitmap(file).catch(() => null), moving = await isMoving(file);
  try {
    const name = file.name || 'Photo';
    if (q.id === 'original' || moving) { // Neu kodiert bliebe nur das erste Bild
      return {
        bytes: await readFile(file), mime: file.type || 'application/octet-stream', name,
        w: bitmap?.width ?? null, h: bitmap?.height ?? null,
      };
    }
    if (!bitmap) { await readFile(file.slice(0, 1)); throw new Error('Your browser can’t convert this format. You can still send it as “Original”.'); }
    const scale = Math.min(1, q.max / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale)), h = Math.max(1, Math.round(bitmap.height * scale));
    const blob = await toJpeg(bitmap, w, h, q.quality);
    if (!blob) throw new Error('This photo is too big for your device to convert. Pick a lower quality or “Original”.');
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/jpeg', name: name.replace(/\.[^.]*$/, '') + '.jpg', w, h };
  } finally {
    bitmap?.close();
  }
}

/** GIF, animiertes WebP oder PNG. Bewegtes geht immer unverändert auf die Reise. */
export async function isMoving(file) {
  if (file.type === 'image/gif') return true;
  if (!['image/webp', 'image/png'].includes(file.type)) return false;
  const head = String.fromCharCode(...await readFile(file.slice(0, 4096)));
  return file.type === 'image/webp' ? head.slice(12, 16) === 'VP8X' && !!(head.charCodeAt(20) & 2) : head.includes('acTL');
}

// --- Profilbild ---
const FACE = 256, WORK = 1600;
/** Datei → Zeichenfläche zum Zuschneiden, handlich verkleinert */
export async function openFace(file, side = WORK) {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error('Accanto can’t use this picture.');
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height)), canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) }), c = canvas.getContext('2d');
  c.imageSmoothingQuality = 'high'; c.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
  return canvas;
}
/** Quadratischer Ausschnitt → JPEG-Bytes, höchstens MAX_PIC. Neu gezeichnet, also ohne Metadaten. */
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

/** Statusbild aus einem Ausschnitt: höchstens SHOT_SIDE Punkte lang, dazu eine winzige Vorschau. Neu gezeichnet, also ohne Metadaten. */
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

/** Liefert null, wenn die Zeichenfläche die Grenzen des Browsers sprengt. */
async function toJpeg(bitmap, w, h, quality, from = [0, 0, bitmap.width, bitmap.height]) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  try {
    const c = canvas.getContext('2d');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, w, h);
    c.imageSmoothingQuality = 'high';
    c.drawImage(bitmap, ...from, 0, 0, w, h);
    // iOS meldet eine zu große Fläche nicht, sie bleibt einfach leer.
    if (c.getImageData(0, 0, 1, 1).data[3] !== 255) return null;
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
  } catch {
    return null;
  } finally {
    canvas.width = canvas.height = 0; // gibt den Speicher auf iOS sofort frei
  }
}
