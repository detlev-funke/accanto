// Queue for files. Until the message exists, a provisional bubble is shown in the chat; the bytes are only in memory.
// The queue keeps running even if the chat is left.
import { inThread } from '../core/text.js';
import { fmtDuration, fmtSize, h, icon } from './dom.js';
import { imageBox } from './bubble-media.js';
import { primeFile } from './files.js';
import { t } from './lang.js';
import { applyStyle } from './style.js';
import { dressLetters } from './letters.js';

const entries = new Set(), listeners = new Set(), queues = new Map();
const changed = () => listeners.forEach(fn => fn());
export const onUploads = fn => { listeners.add(fn); return () => listeners.delete(fn); };
export const uploading = () => entries.size > 0;
export const uploadsFor = (m, conv, tag, play) => [...entries].filter(e => e.m === m && e.conv === conv && (!play || e.play === play) && (!tag || inThread([e.thread, ...(e.hashtags ?? [])].filter(Boolean), tag)));

/** job: { kind: 'image'|'audio'|'file'|'text', preview: Blob?, src: finished address instead of preview, label, w, h, duration, size, replyTo, thread, hashtags, play, silent, urgent, album, prepare() → data for sendFile or send }
 * album: the chat shows images with the same marker in one tile (album.js); node is then only the single image in it. */
export function enqueue(ctx, conv, jobs) {
  for (const job of jobs) {
    const entry = { ...job, m: ctx.m, conv, key: `up-${crypto.randomUUID()}` };
    entry.url = job.preview && URL.createObjectURL(job.preview); entry.src = entry.url || job.src;
    entry.node = entry.album ? cell(entry) : node(ctx, entry);
    entries.add(entry);
    run(ctx, entry);
  }
  changed();
}

export { run as retryUpload, drop as dropUpload };
function run(ctx, entry) {
  entry.show({ progress: 0 });
  const turn = (queues.get(entry.conv) ?? Promise.resolve()).then(async () => {
    if (!entries.has(entry)) return;
    let prime;
    try {
      const data = await entry.prepare(), to = { replyTo: entry.replyTo, about: entry.about, thread: entry.thread, hashtags: entry.hashtags, play: entry.play, silent: entry.silent, urgent: entry.urgent, album: entry.album };
      if (entry.kind === 'text') { await ctx.m.send(entry.conv, { ...data, ...to }); return drop(entry); }
      // The real message appears before sendFile is done: take over the image at once instead of downloading it again.
      prime = ({ detail: { type, isNew, message: msg } }) => {
        if (type !== 'message' || !isNew || !msg.mine || msg.conv !== entry.conv || msg.file?.size !== data.bytes.length || !entries.has(entry)) return;
        if (msg.type !== 'file') primeFile(msg.id, new Blob([data.bytes], { type: msg.file.mime }));
        drop(entry);
      };
      ctx.m.addEventListener('change', prime);
      await ctx.m.sendFile(entry.conv, { ...data, ...to }, p => entry.show({ progress: p }));
      drop(entry);
    } catch (e) { entry.show({ error: t(e.message) }); } finally { if (prime) ctx.m.removeEventListener('change', prime); }
  });
  queues.set(entry.conv, turn);
}
function drop(entry) {
  if (!entries.delete(entry)) return;
  if (entry.url) setTimeout(() => URL.revokeObjectURL(entry.url), 1000);
  changed();
}

function cell(entry) {
  const bar = h('div', { class: 'progress', role: 'progressbar', 'aria-label': t('Uploading'), 'aria-valuemin': '0', 'aria-valuemax': '100' }), img = entry.src ? h('img', { alt: '', src: entry.src }) : icon('image');
  img.onerror = () => img.replaceWith(icon('image'));
  const el = h('div', { class: 'album-picture' }, img, bar);
  entry.show = ({ progress = 0, error }) => {
    bar.hidden = !!error; bar.style.setProperty('--p', progress); bar.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
    el.querySelector('.album-state')?.remove();
    if (error) el.append(h('span', { class: 'album-state failed' }, icon('warn')));
    if (entry.error !== error) { entry.error = error; changed(); } // Reason and buttons are below the tile
  };
  return el;
}
function node(ctx, entry) {
  const bar = h('div', { class: 'progress', role: 'progressbar', 'aria-label': t('Uploading'), 'aria-valuemin': '0', 'aria-valuemax': '100' }), note = h('div', { class: 'upload-note' });
  const parts = {
    image: () => { const box = imageBox(h('div', { class: 'image' }), entry.w, entry.h), img = entry.src ? h('img', { alt: '', src: entry.src }) : icon('image'); img.onload = () => imageBox(box, img.naturalWidth, img.naturalHeight); img.onerror = () => img.replaceWith(icon('image')); box.append(img); return box; },
    audio: () => h('div', { class: 'file' }, h('span', { class: 'file-sign' }, icon('mic')), h('div', { class: 'grow' }, h('div', { class: 'file-name' }, t('Voice message')), h('div', { class: 'file-info' }, fmtDuration(entry.duration)))),
    file: () => h('div', { class: 'file' }, h('span', { class: 'file-sign' }, icon('file')), h('div', { class: 'grow' }, h('div', { class: 'file-name' }, entry.label), h('div', { class: 'file-info' }, fmtSize(entry.size)))),
    text: () => h('div', { class: 'msg-text' }, entry.label),
  };
  const box = h('div', { class: `bubble own type-${entry.kind}` }, parts[entry.kind](), entry.kind !== 'text' && bar, note);
  if (entry.style) { applyStyle(box, entry.style); dressLetters(box.querySelector('.msg-text'), entry.style); }
  entry.show = ({ progress = 0, error }) => {
    bar.hidden = !!error;
    bar.style.setProperty('--p', progress); bar.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
    box.classList.toggle('upload-failed', !!error);
    note.replaceChildren(...(error ? [h('p', {}, icon('warn'), error), h('div', { class: 'upload-actions' },
      h('button', { type: 'button', class: 'chip', onclick: () => run(ctx, entry) }, icon('retry'), t('Retry')),
      h('button', { type: 'button', class: 'chip', onclick: () => drop(entry) }, t('Discard')))] : [icon('clock', t('Sending'))]));
  };
  return h('div', { class: 'msg own first last upload' }, h('div', { class: 'msg-line' }, box));
}
