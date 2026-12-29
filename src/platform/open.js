// Open a file from a message: in the browser in a tab of its own, in the shells with whatever the phone shows it with.
import { safeName } from './gallery.js';
import { native } from './native.js';

/** What a tab may show, by extension. Never HTML or SVG: a page from a stranger would run there with the rights of this app. */
const SHOWS = {
  pdf: 'application/pdf', txt: 'text/plain', md: 'text/plain', csv: 'text/plain', log: 'text/plain', json: 'text/plain',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm',
};
const APPS = /\.(apk[a-z]?|xapk|aab)$/i;
/** The extension counts, without one the stated type; null: not for a tab */
export const typeOf = (name, mime) => { const end = String(name ?? '').match(/\.(\w+)$/)?.[1].toLowerCase(); return end ? SHOWS[end] ?? null : Object.values(SHOWS).find(x => x === mime) ?? null; };
/** Home screen app on the iPhone: a second window cannot read files from this one. */
const alone = () => navigator.standalone === true;

/** Can this file be opened here? Otherwise it can only be saved. Apps are never opened, someone would only have to tap by mistake. */
export function opens(name, mime) {
  if (native) return !APPS.test(name ?? '') && mime !== 'application/vnd.android.package-archive';
  const type = typeOf(name, mime);
  return !!type && !alone() && (type !== 'application/pdf' || navigator.pdfViewerEnabled === true);
}

/** load() → Promise<Uint8Array>. Call it directly on the tap: the browser only allows a new tab then. note: what the tab says until the file is there. → false if the browser did not allow the tab */
export async function openFile(name, mime, load, note) {
  if (native) { await native.openFile(safeName(name, mime), mime, await load()); return true; }
  const tab = window.open('', '_blank'); if (!tab) return false;
  try {
    tab.opener = null; tab.document.title = safeName(name, mime); tab.document.body.textContent = note;
    const type = typeOf(name, mime), url = URL.createObjectURL(new File([await load()], safeName(name, mime), { type: type === 'text/plain' ? 'text/plain;charset=utf-8' : type }));
    if (tab.closed) { URL.revokeObjectURL(url); return true; }
    tab.location.replace(url); setTimeout(() => URL.revokeObjectURL(url), 600_000); // reloading the tab still works for a while
    return true;
  } catch (e) { tab.close(); throw e; }
}
