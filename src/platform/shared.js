// Was eine andere App über „Teilen“ an Accanto gibt: { text, files: [File] }. Bleibt nur im Arbeitsspeicher, bis ein Chat ausgesucht ist.
import { native } from './native.js';

const BOX = 'geteilt'; // legt sw.js an; Browser reichen Geteiltes nur dem Service Worker
let held = null; // { id, text, files }
const MAX = 100_000_000;

async function fromWorker(id) {
  if (!globalThis.caches || !await caches.has(BOX)) return null;
  const box = await caches.open(BOX), head = await (await box.match(`${id}/`))?.json();
  if (!head) return null;
  const files = await Promise.all(head.files.map(async ({ name, mime }, i) => new File([await (await box.match(`${id}/${i}`)).blob()], name, { type: mime })));
  return { text: head.text, files };
}
async function fromShell(id) {
  const told = await native.shared(id);
  if (!told) return null;
  if (told.files.some(f => f.size > MAX)) throw new Error('Die Datei ist zu groß.');
  const files = [];
  for (const [i, { name, mime }] of told.files.entries()) { // nacheinander, es können viele sein
    const blob = await native.sharedFile(id, i);
    if (!blob) throw new Error('Das Geteilte lässt sich nicht lesen. Versuch es noch einmal.');
    if (blob.size > MAX) throw new Error('Die Datei ist zu groß.');
    files.push(new File([blob], name || nameFor(mime), { type: mime }));
  }
  return { text: told.text, files };
}
const nameFor = mime => { const [kind, end] = mime.split('/'), ext = /^[a-z0-9]{2,5}$/.test(end) ? `.${end.replace('jpeg', 'jpg')}` : ''; return `${{ image: 'Bild', audio: 'Audio', video: 'Video' }[kind] ?? 'Datei'}${ext}`; };

/** null, wenn nichts (mehr) da ist */
export async function shared(id) {
  if (held?.id === id) return held;
  const found = await (native ? fromShell(id) : fromWorker(id));
  await forget(id);
  return held = found && (found.text || found.files.length) ? { id, ...found } : null;
}
export async function forget(id) {
  held = null;
  await (native ? native.sharedDone(id) : globalThis.caches?.delete(BOX));
}
