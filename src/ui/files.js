// Dateien aus Nachrichten: Die App hebt nur Links auf. Bilder kommen aus dem Galerie-Ordner, sonst vom Server.
import { scaled } from '../platform/scale.js';
import { toast } from './dom.js';
import { t } from './lang.js';

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'audio/mp4': 'm4a', 'audio/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg' };
const pad = n => String(n).padStart(2, '0');

export function fileName(msg) {
  if (msg.file.name) return msg.file.name;
  const d = new Date(msg.ts * 1000);
  return `Accanto ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}.${EXT[msg.file.mime] ?? 'bin'}`;
}

// Kleiner Zwischenspeicher nur im Arbeitsspeicher, solange die App offen ist.
const cache = new Map(), LIMIT = 40;
const blobs = new Map(); // objectURL → Inhalt, denn die CSP lässt ihn nicht zurücklesen
const link = blob => { const url = URL.createObjectURL(blob); blobs.set(url, blob); return url; }, unlink = url => { blobs.delete(url); URL.revokeObjectURL(url); };
/** → Promise<objectURL>. Fremde Dateitypen bekommen nie einen ausführbaren MIME-Typ. */
export function fileUrl(ctx, msg) {
  if (!cache.has(msg.id)) {
    const job = load(ctx, msg);
    job.catch(() => cache.delete(msg.id));
    cache.set(msg.id, job);
    if (cache.size > LIMIT) { const [id, old] = cache.entries().next().value; cache.delete(id); old.then(url => setTimeout(() => unlink(url), 60_000), () => {}); }
  }
  return cache.get(msg.id);
}
/** Im Hintergrund: Bilder, die gerade nirgends zu sehen sind, aus dem Speicher nehmen. */
export function freeFiles() {
  const shown = new Set([...document.querySelectorAll('img, audio')].map(x => x.src));
  for (const [key, job] of small) job.then(({ url, own }) => { if (!shown.has(url) && small.get(key) === job && !document.querySelector('dialog[open]')) { small.delete(key); if (own) unlink(url); } }, () => {});
  for (const [id, job] of cache) job.then(url => { if (!shown.has(url) && cache.get(id) === job && !document.querySelector('dialog[open]')) { cache.delete(id); unlink(url); } }, () => {});
}
async function load(ctx, msg) {
  const type = msg.type === 'file' ? 'application/octet-stream' : msg.file.mime;
  const there = await fromGallery(ctx, msg);
  if (there) return link(new Blob([there], { type }));
  const bytes = await ctx.m.fetchFile(msg);
  ctx.keepImage?.(msg, bytes); // was hier zu sehen ist, liegt auch in der Galerie
  return link(new Blob([bytes], { type }));
}
// Dieselben Bilder in Anzeigegröße, auch nur im Arbeitsspeicher
const small = new Map(), SMALL = 120;
export const TILE = 320, BUBBLE = 960, screenSide = () => Math.round(Math.max(innerWidth, innerHeight) * Math.min(2, devicePixelRatio || 1));
const sizeKey = (msg, side) => `${msg.id} ${side}`;
/** Wie fileUrl, aber höchstens side Bildpunkte lang, als Kachel (TILE) quadratisch. Bewegtes bleibt, wie es ist. first: gleich gebraucht */
export function imageUrl(ctx, msg, side, first) {
  const key = sizeKey(msg, side), square = side === TILE;
  if (msg.file.mime === 'image/gif' && !square) return fileUrl(ctx, msg);
  if (!small.has(key)) {
    const job = (async () => {
      const url = await fileUrl(ctx, msg), blob = blobs.get(url), done = blob && await scaled(blob, { w: msg.file.w, h: msg.file.h, side, square }, first).catch(() => null); // dann eben groß
      return { url: done ? link(done) : url, own: !!done };
    })();
    job.catch(() => small.delete(key)); small.set(key, job); job.then(x => { if (small.get(key) === job) job.now = x.url; }, () => {});
    if (small.size > SMALL) { const [k, old] = small.entries().next().value; small.delete(k); old.then(x => x.own && setTimeout(() => unlink(x.url), 60_000), () => {}); }
  }
  return small.get(key).then(x => x.url);
}
/** Was von diesem Bild schon bereitliegt, sonst undefined */
export const readyUrl = (msg, side) => small.get(sizeKey(msg, side))?.now;
/** Dasselbe als Bytes, ohne ein zweites Mal zu laden */
export const fileBytes = async (ctx, msg) => blobs.get(await fileUrl(ctx, msg))?.arrayBuffer() ?? (await ctx.m.fetchFile(msg)).slice().buffer;
// null, wenn gelöscht, gesperrt oder nie gesichert – dann hilft der Server. moved: Der Verweis kam mit einer Sicherung und trifft hier vielleicht ein anderes Bild.
const fromGallery = async (ctx, msg) => {
  const file = msg.saved ? await ctx.platform.gallery.read(msg.saved).catch(() => null) : null, found = file && msg.moved && file.size !== msg.file.size ? null : file;
  if (msg.saved) lost[found ? 'delete' : 'add'](msg.id);
  return found;
};
const lost = new Set(); // hat einen Verweis, liegt aber nicht mehr dort
/** Liegt dieses Bild schon in der Galerie? Dann gibt es nichts zu sichern. */
export const inGallery = (ctx, msg) => { const now = ctx.m.message(msg.id) ?? msg; return msg.type === 'image' && !!now.saved && !lost.has(msg.id); };
/** Ruft fn einmal auf, sobald wieder ein Relay oder ein Kontakt in der Nähe da ist. alive() → false meldet ab. */
export function onceReachable(ctx, error, fn, alive = () => true) {
  if (!error.passing) return;
  const heard = ({ detail }) => {
    if (!alive()) return ctx.m.removeEventListener('change', heard);
    if (!(detail.type === 'near' && ctx.m.near?.peers().length || detail.type === 'relays' && [...ctx.m.relayMap.values()].some(r => r.connected))) return;
    ctx.m.removeEventListener('change', heard); setTimeout(() => { if (alive()) fn(); }, 300);
  };
  ctx.m.addEventListener('change', heard);
}
/** Selbst Gesendetes sofort zeigen, ohne es wieder herunterzuladen. */
export const primeFile = (id, blob) => cache.set(id, Promise.resolve(link(blob)));

/** Datei auf Wunsch sichern (Teilen-Menü oder Download). */
export const saveFile = (ctx, msg) => saveFiles(ctx, [msg]);
export async function saveFiles(ctx, list) {
  let done = '';
  try { for (const msg of list) {
    const saved = await fromGallery(ctx, msg), bytes = saved ? new Uint8Array(await saved.arrayBuffer()) : await ctx.m.fetchFile(msg);
    if (msg.type === 'image' && await ctx.platform.gallery.state() === 'ready') {
      if (!saved) { const ref = await ctx.platform.gallery.save(fileName(msg), bytes, msg.file.mime); lost.delete(msg.id); await ctx.m.setSaved(msg.id, ref); }
      done = 'gallery'; continue;
    }
    done = await ctx.platform.saveManually(fileName(msg), bytes, msg.file.mime) || done;
  } } catch (e) { return toast(t(e.message)); }
  const where = { gallery: t('In der Galerie gesichert'), folder: t('Gesichert im Ordner „Downloads/Accanto“'), files: t('Gesichert in der App „Dateien“, im Ordner „Accanto“'), download: t('Gesichert in deinem Download-Ordner') }[done];
  if (where) toast(where, 5000);
}

/**
 * Mit der Kamera aufgenommen: Verschickt kommt das Foto, so wie es ist, in die Galerie, sonst bleibt nichts davon. Liefert den Verweis oder null.
 * Android legt es schon beim Aufnehmen dorthin, überall sonst liegt es bis hierher nur im Speicher.
 */
export async function settlePhoto({ platform: { native, gallery } }, file, keep) {
  if (native?.photo) return native.photo(keep);
  if (!keep || await gallery.state() !== 'ready') return null;
  return gallery.save(fileName({ ts: Date.now() / 1000, file: { mime: file.type } }), new Uint8Array(await file.arrayBuffer()), file.type);
}

/** Bilder von Fremden weder laden noch sichern: das verriete die IP und füllte die Galerie. */
export const trusted = (ctx, msg) => msg.mine || ctx.m.isContact(msg.from);

/** Hier verschickt? Dann kommt das Bild aus dieser Galerie. Was ein anderes eigenes Gerät geschickt hat, trägt keinen Versandstand. */
const sentHere = msg => msg.mine && !!msg.status;
/** Bilder von Kontakten und von meinen anderen Geräten landen von selbst in der Galerie, solche von Fremden, sobald man sie sich ansieht. */
export function startAutoSave(ctx) {
  const { gallery } = ctx.platform;
  ctx.m.album = {
    save: async (bytes, mime) => await gallery.state() === 'ready' ? gallery.save(fileName({ ts: Date.now() / 1000, file: { mime } }), bytes, mime) : null,
    read: async ref => { const f = await gallery.read(ref); return f && new Uint8Array(await f.arrayBuffer()); },
  };
  let queue = Promise.resolve(); const tries = new Map();
  const save = (old, bytes) => { queue = queue.then(async () => {
    const msg = ctx.m.message(old.id) ?? old;
    if (msg.type !== 'image' || sentHere(msg) || msg.saved || msg.deleted || msg.gone || !(bytes || trusted(ctx, msg)) || await gallery.state() !== 'ready') return; // gelöscht heißt gelöscht: saved bleibt stehen
    try { await ctx.m.setSaved(msg.id, await gallery.save(fileName(msg), bytes ?? await ctx.m.fetchFile(msg), msg.file.mime)); } catch (e) { console.warn('Galerie', e.message); const tried = tries.get(msg.id) ?? 0; tries.set(msg.id, tried + 1); if (tried < 10) onceReachable(ctx, e, () => save(msg)); }
  }); };
  ctx.keepImage = save;
  ctx.m.addEventListener('change', e => { if (e.detail.type === 'message' && e.detail.isNew) save(e.detail.message); });
  /** Nach Auswahl oder Freigabe des Ordners alles Offene nachholen. */
  ctx.saveOpenImages = async () => { if (ctx.m.me && await ctx.platform.gallery.state() === 'ready') for (const msg of await ctx.m.unsaved()) save(msg); };
  ctx.saveOpenImages();
}
