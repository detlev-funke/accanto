// Files from messages: the app only keeps links. Pictures come from the gallery folder, otherwise from the server.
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

// Small cache in memory only, while the app is open.
const cache = new Map(), LIMIT = 40;
const blobs = new Map(); // objectURL → content, because the CSP does not allow reading it back
const link = blob => { const url = URL.createObjectURL(blob); blobs.set(url, blob); return url; }, unlink = url => { blobs.delete(url); URL.revokeObjectURL(url); };
/** → Promise<objectURL>. Unknown file types never get an executable MIME type. */
export function fileUrl(ctx, msg) {
  if (!cache.has(msg.id)) {
    const job = load(ctx, msg);
    job.catch(() => cache.delete(msg.id));
    cache.set(msg.id, job);
    if (cache.size > LIMIT) { const [id, old] = cache.entries().next().value; cache.delete(id); old.then(url => setTimeout(() => unlink(url), 60_000), () => {}); }
  }
  return cache.get(msg.id);
}
/** In the background: drop pictures from memory that are not visible anywhere at the moment. */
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
  ctx.keepImage?.(msg, bytes); // what can be seen here is also in the gallery
  return link(new Blob([bytes], { type }));
}
// The same pictures at display size, also in memory only
const small = new Map(), SMALL = 120;
export const TILE = 320, BUBBLE = 960, screenSide = () => Math.round(Math.max(innerWidth, innerHeight) * Math.min(2, devicePixelRatio || 1));
const sizeKey = (msg, side) => `${msg.id} ${side}`;
/** Like fileUrl, but at most side pixels long, square as a tile (TILE). Animated ones stay as they are. first: needed right away */
export function imageUrl(ctx, msg, side, first) {
  const key = sizeKey(msg, side), square = side === TILE;
  if (msg.file.mime === 'image/gif' && !square) return fileUrl(ctx, msg);
  if (!small.has(key)) {
    const job = (async () => {
      const url = await fileUrl(ctx, msg), blob = blobs.get(url), done = blob && await scaled(blob, { w: msg.file.w, h: msg.file.h, side, square }, first).catch(() => null); // large it is, then
      return { url: done ? link(done) : url, own: !!done };
    })();
    job.catch(() => small.delete(key)); small.set(key, job); job.then(x => { if (small.get(key) === job) job.now = x.url; }, () => {});
    if (small.size > SMALL) { const [k, old] = small.entries().next().value; small.delete(k); old.then(x => x.own && setTimeout(() => unlink(x.url), 60_000), () => {}); }
  }
  return small.get(key).then(x => x.url);
}
/** What is already available of this picture, otherwise undefined */
export const readyUrl = (msg, side) => small.get(sizeKey(msg, side))?.now;
/** The same as bytes, without loading a second time */
export const fileBytes = async (ctx, msg) => blobs.get(await fileUrl(ctx, msg))?.arrayBuffer() ?? (await ctx.m.fetchFile(msg)).slice().buffer;
// null if deleted, locked or never saved, in which case the server helps. moved: the reference came with a backup and may point to a different picture here.
const fromGallery = async (ctx, msg) => {
  const file = msg.saved ? await ctx.platform.gallery.read(msg.saved).catch(() => null) : null, found = file && msg.moved && file.size !== msg.file.size ? null : file;
  if (msg.saved) lost[found ? 'delete' : 'add'](msg.id);
  return found;
};
const lost = new Set(); // has a reference but is no longer there
/** Is this picture already in the gallery? Then there is nothing to save. */
export const inGallery = (ctx, msg) => { const now = ctx.m.message(msg.id) ?? msg; return (msg.type === 'image' || !!msg.took) && !!now.saved && !lost.has(msg.id); };
/** Calls fn once as soon as a relay or a nearby contact is available again. alive() → false unsubscribes. */
export function onceReachable(ctx, error, fn, alive = () => true) {
  if (!error.passing) return;
  const heard = ({ detail }) => {
    if (!alive()) return ctx.m.removeEventListener('change', heard);
    if (!(detail.type === 'near' && ctx.m.near?.peers().length || detail.type === 'relays' && [...ctx.m.relayMap.values()].some(r => r.connected))) return;
    ctx.m.removeEventListener('change', heard); setTimeout(() => { if (alive()) fn(); }, 300);
  };
  ctx.m.addEventListener('change', heard);
}
/** Show what was sent from here at once, without downloading it again. */
export const primeFile = (id, blob) => cache.set(id, Promise.resolve(link(blob)));

/** Is there a photo here that can go onto the clipboard? */
export const canCopy = (ctx, msg) => msg.type === 'image' && !msg.deleted && isThere(msg) && !!ctx.platform.copyImage;
export async function copyPhoto(ctx, msg) {
  try { await ctx.platform.copyImage(fileUrl(ctx, msg).then(url => blobs.get(url))); toast(t('Copied')); } catch (e) { console.warn('Copy', e.message); toast(t('Couldn’t copy that')); }
}

/** Can this file be opened here with a tap? */
export const canOpen = (ctx, msg) => msg.type === 'file' && !msg.deleted && isThere(msg) && ctx.platform.opens(msg.file.name, msg.file.mime);
/** Only call it directly on the tap, see platform/open.js */
export async function openFile(ctx, msg) {
  try { if (!await ctx.platform.openFile(fileName(msg), msg.file.mime, async () => new Uint8Array(await fileBytes(ctx, msg)), t('Loading…'))) toast(t('Your browser blocked the new tab.')); }
  catch (e) { console.warn('Open', e.message); toast(t(e.message), 5000); }
}

/** What was taken over from another messenger is on no server: its file is in the gallery or nowhere. */
export const isThere = msg => !msg.took || !!msg.saved;
/** The bytes from the gallery or the server */
export async function loadPhoto(ctx, msg) { const there = await fromGallery(ctx, msg); return there ? new Uint8Array(await there.arrayBuffer()) : ctx.m.fetchFile(msg); }
/** Into the gallery, unless it is still there */
export async function keepPhoto(ctx, msg, bytes) {
  if (inGallery(ctx, msg)) return;
  const ref = await ctx.platform.gallery.save(fileName(msg), bytes, msg.file.mime); lost.delete(msg.id); await ctx.m.setSaved(msg.id, ref);
}

/** Save a file on request (share menu or download). */
export const saveFile = (ctx, msg) => saveFiles(ctx, [msg]);
export async function saveFiles(ctx, list) {
  let done = '';
  try { for (const msg of list) {
    const bytes = await loadPhoto(ctx, msg);
    if (msg.type === 'image' && await ctx.platform.gallery.state() === 'ready') { await keepPhoto(ctx, msg, bytes); done = 'gallery'; continue; }
    done = await ctx.platform.saveManually(fileName(msg), bytes, msg.file.mime) || done;
  } } catch (e) { return toast(t(e.message)); }
  sayWhere(done);
}
/** done: as saveManually returns it */
export function sayWhere(done) {
  const where = { gallery: t('Saved to your gallery'), folder: t('Saved in the “Downloads/Accanto” folder'), files: t('Saved in the Files app, in the “Accanto” folder'), download: t('Saved in your downloads folder') }[done];
  if (where) toast(where, 5000);
}

/**
 * Taken with the camera: if sent, the photo goes into the gallery as it is, otherwise nothing of it remains. Returns the reference or null.
 * Android puts it there as soon as it is taken, everywhere else it is only in memory up to this point.
 */
export async function settlePhoto({ platform: { native, gallery } }, file, keep) {
  if (native?.photo) return native.photo(keep);
  if (!keep || await gallery.state() !== 'ready') return null;
  return gallery.save(fileName({ ts: Date.now() / 1000, file: { mime: file.type } }), new Uint8Array(await file.arrayBuffer()), file.type);
}

/** Neither load nor save pictures from strangers: that would reveal the IP and fill up the gallery. */
export const trusted = (ctx, msg) => msg.mine || !!msg.took || ctx.m.isContact(msg.from);

/** Sent from here? Then the picture comes from this gallery. What another of the user's own devices sent carries no sending status. */
export const sentHere = msg => msg.mine && !!msg.status;
/** Pictures from contacts and from my other devices go into the gallery by themselves, those from strangers as soon as they are viewed. */
export function startAutoSave(ctx) {
  const { gallery } = ctx.platform;
  ctx.m.album = {
    save: async (bytes, mime) => await gallery.state() === 'ready' ? gallery.save(fileName({ ts: Date.now() / 1000, file: { mime } }), bytes, mime) : null,
    read: async ref => { const f = await gallery.read(ref); return f && new Uint8Array(await f.arrayBuffer()); },
  };
  let queue = Promise.resolve(); const tries = new Map();
  const save = (old, bytes) => { queue = queue.then(async () => {
    const msg = ctx.m.message(old.id) ?? old;
    if (msg.type !== 'image' || msg.took || sentHere(msg) || msg.saved || msg.deleted || msg.gone || !(bytes || trusted(ctx, msg)) || await gallery.state() !== 'ready') return; // deleted means deleted: saved stays set
    try { await ctx.m.setSaved(msg.id, await gallery.save(fileName(msg), bytes ?? await ctx.m.fetchFile(msg), msg.file.mime)); } catch (e) { console.warn('Gallery', e.message); const tried = tries.get(msg.id) ?? 0; tries.set(msg.id, tried + 1); if (tried < 10) onceReachable(ctx, e, () => save(msg)); }
  }); };
  ctx.keepImage = save;
  ctx.m.addEventListener('change', e => { if (e.detail.type === 'message' && e.detail.isNew) save(e.detail.message); });
  /** After the folder is chosen or access granted, catch up on everything outstanding. */
  ctx.saveOpenImages = async () => { if (ctx.m.me && await ctx.platform.gallery.state() === 'ready') for (const msg of await ctx.m.unsaved()) save(msg); };
  ctx.saveOpenImages();
}
