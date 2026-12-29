// Scales pictures down to what can be seen. A phone photo has twelve megapixels, a bubble does not show even one.
// Runs in scale-worker.js, where it holds nobody up; where that is not possible, here.

/** w, h: dimensions according to the sender, may be missing or wrong. side: longest side afterwards; square: square from the middle. Returns null if the picture is already small enough. */
export async function scale(blob, { w, h, side, square = false }) {
  if (!square && w && h && Math.max(w, h) <= side) return null;
  const by = wide => createImageBitmap(blob, { [wide ? 'resizeWidth' : 'resizeHeight']: side, resizeQuality: 'medium' }); // this way the browser reads it in small right away
  let bitmap;
  if (w && h) {
    bitmap = await by(square ? w < h : w >= h);
    if (square ? Math.min(bitmap.width, bitmap.height) < side - 1 : Math.max(bitmap.width, bitmap.height) > side + 1) { const wide = square ? bitmap.width < bitmap.height : bitmap.width >= bitmap.height; bitmap.close(); bitmap = await by(wide); } // dimensions swapped
  } else {
    const whole = await createImageBitmap(blob), { width, height } = whole; whole.close();
    if (!square && Math.max(width, height) <= side) return null;
    bitmap = await by(square ? width < height : width >= height);
  }
  const width = square ? side : bitmap.width, height = square ? side : bitmap.height, type = blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp', quality = square ? 0.8 : 0.88; // webp keeps transparency
  const canvas = globalThis.OffscreenCanvas ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d').drawImage(bitmap, (width - bitmap.width) / 2, (height - bitmap.height) / 2); bitmap.close();
  if (canvas.convertToBlob) return canvas.convertToBlob({ type, quality });
  return new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error('Photo too large')), type, quality));
}

let worker, broken = false, running = null;
const queue = [];
function next() {
  if (running || !queue.length) return;
  const job = running = queue.shift(), done = (fn, x) => { running = null; fn(x); next(); }, here = () => scale(job.blob, job.want).then(x => done(job.ok, x), e => done(job.no, e));
  if (broken || !globalThis.Worker || !globalThis.OffscreenCanvas) return here();
  try { worker ??= new Worker(new URL('./scale-worker.js', import.meta.url), { type: 'module' }); } catch { broken = true; return here(); }
  worker.onmessage = ({ data }) => data.error ? done(job.no, new Error(data.error)) : done(job.ok, data.blob);
  worker.onerror = e => { e.preventDefault?.(); broken = true; worker.terminate(); worker = null; here(); };
  worker.postMessage({ blob: job.blob, want: job.want });
}
/** Always one after another, otherwise several large pictures are in memory at once. first: someone is waiting for it right now. */
export const scaled = (blob, want, first = false) => new Promise((ok, no) => { queue[first ? 'unshift' : 'push']({ blob, want, ok, no }); next(); });
