// Übersichten: Bilder, Links, Dateien, Audio – über alle Chats oder für einen.
import { tokenize } from '../core/text.js';
import { fmtDuration, fmtSize, fmtWhen, h, icon, iconBtn, toast } from './dom.js';
import { fileName, fileUrl, saveFile } from './files.js';
import { capital, date, t, tk } from './lang.js';
import { chunked, guard, live, topBar } from './parts.js';
import { allowLoad, mayLoad, openViewer } from './viewer.js';

const TABS = [['image', tk('Bilder'), 'image'], ['link', tk('Links'), 'link'], ['file', tk('Dateien'), 'file'], ['audio', tk('Audio'), 'mic']];
const EMPTY = {
  image: tk('Hier sammeln sich alle Bilder, die ihr euch schickt.'), link: tk('Hier sammeln sich alle Links aus euren Nachrichten.'),
  file: tk('Hier sammeln sich alle Dateien, die ihr euch schickt.'), audio: tk('Hier sammeln sich alle Sprachnachrichten.'),
};
const monthName = ts => capital(date(ts, { month: 'long', year: 'numeric' }));

export function render(root, { type, convId }, ctx) {
  const { m, go } = ctx, conv = convId && m.conversation(convId);
  const body = h('div', { class: 'scroll', role: 'tabpanel', 'aria-label': t(TABS.find(([id]) => id === type)[1]) });
  root.append(topBar(ctx, conv ? conv.name : t('Alle Chats')),
    h('div', { class: 'tabs', role: 'tablist' }, TABS.map(([id, label, name]) => h('button', { role: 'tab', 'aria-selected': String(id === type), onclick: () => id !== type && go(`media/${id}${convId ? `/${convId}` : ''}`, { replace: true }) }, icon(name), t(label)))),
    body);

  let items, stop = () => {}, shown = null;
  async function draw() {
    items = await m.media({ conv: convId, type });
    const key = items.map(x => `${x.id}${x.editedAt ?? ''}`).join();
    if (key === shown || !body.isConnected && shown !== null) return;
    shown = key; stop(); body.replaceChildren();
    if (!items.length) { body.append(h('div', { class: 'empty' }, h('p', {}, t(EMPTY[type])))); return; }
    stop = { image: images, link: links, file: files, audio }[type](ctx, body, items, !convId);
  }
  draw();
  const off = live(ctx, ['message'], draw, 300);
  return () => { off(); stop(); };
}

const where = (ctx, msg, showConv) => {
  const name = ctx.m.displayName(msg.from), conv = showConv && ctx.m.conversation(msg.conv), chat = conv?.name;
  const who = !conv || !(conv.group || msg.mine) ? msg.mine ? t('Du') : name : !msg.mine ? t('{name} in {chat}', { name, chat }) : conv.group ? t('Du in {chat}', { chat }) : t('Du an {chat}', { chat });
  return `${who} · ${fmtWhen(msg.ts)}`;
};
const toChat = (ctx, msg) => iconBtn('reply', t('Im Chat zeigen'), () => ctx.go(`chat/${msg.conv}/m/${msg.id}`));

// --- Bilder ---
function images(ctx, body, items) {
  const tiles = thumbnails(ctx); let month, grid;
  const off = chunked(body, items, part => {
    const out = [];
    for (const msg of part) {
      const name = monthName(msg.ts);
      if (name !== month) { month = name; out.push(h('h2', { class: 'month' }, name), grid = h('div', { class: 'grid' })); }
      grid.append(tiles.tile(msg, () => openViewer(ctx, items, items.indexOf(msg))));
    }
    return out;
  }, 90);
  return () => { off(); tiles.stop(); };
}

const small = new Map(); // Nachricht → verkleinertes Vorschaubild, nur im Arbeitsspeicher
async function shrink(url) {
  const img = new Image(); img.src = url; await img.decode();
  const side = 320, scale = side / Math.min(img.naturalWidth, img.naturalHeight), w = img.naturalWidth * scale, hgt = img.naturalHeight * scale;
  const canvas = h('canvas', { width: side, height: side }), c = canvas.getContext('2d');
  c.imageSmoothingQuality = 'high'; c.drawImage(img, (side - w) / 2, (side - hgt) / 2, w, hgt);
  return URL.createObjectURL(await new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error(t('Bild zu groß'))), 'image/webp', 0.8)));
}

/** Kacheln laden erst, wenn sie in Sicht kommen, und nur drei gleichzeitig. */
export function thumbnails(ctx) {
  const jobs = new Map(), waiting = new Set(); let running = 0;
  const io = new IntersectionObserver(entries => {
    for (const e of entries) e.isIntersecting ? waiting.add(e.target) : waiting.delete(e.target);
    next();
  }, { rootMargin: '300px' });
  function next() {
    for (const el of waiting) {
      if (running >= 3) return;
      waiting.delete(el); io.unobserve(el); running++;
      jobs.get(el)().finally(() => { running--; next(); });
    }
  }
  return {
    tile(msg, onclick) {
      const el = h('button', { class: 'tile', 'aria-label': `${msg.mine ? t('Bild von dir') : t('Bild von {name}', { name: ctx.m.displayName(msg.from) })}, ${fmtWhen(msg.ts)}` }, icon('image'));
      const paint = url => el.replaceChildren(h('img', { src: url, alt: '' }), ...msg.file.mime === 'image/gif' ? [h('span', { class: 'gif' }, 'GIF')] : []);
      jobs.set(el, async () => {
        try { if (!small.has(msg.id)) small.set(msg.id, await shrink(await fileUrl(ctx, msg))); paint(small.get(msg.id)); } catch { el.replaceChildren(icon('warn')); el.title = t('Bild nicht verfügbar'); }
      });
      const open = mayLoad(ctx, msg);
      if (small.has(msg.id) && open) paint(small.get(msg.id)); else if (open) io.observe(el);
      else el.replaceChildren(icon('download'), h('span', { class: 'small' }, t('Laden')));
      el.addEventListener('click', () => { if (mayLoad(ctx, msg)) return onclick(); allowLoad(msg); el.replaceChildren(icon('image')); io.observe(el); });
      return el;
    },
    stop() { io.disconnect(); waiting.clear(); },
  };
}

// --- Links: jeder einzeln, auch wenn mehrere in einer Nachricht stehen ---
function links(ctx, body, items, all) {
  const list = h('ul', { class: 'entries' }); body.append(list);
  return chunked(list, items.flatMap(msg => msg.links.map(href => ({ msg, href }))), part => part.map(({ msg, href }) => h('li', { class: 'entry' },
    h('div', { class: 'grow' }, linkText(href), context(msg.text, href), h('span', { class: 'block muted small' }, where(ctx, msg, all))), toChat(ctx, msg))));
}
function linkText(href) {
  const url = new URL(href), rest = decodeSafe(url.pathname + url.search + url.hash);
  return h('a', { class: 'link', href, target: '_blank', rel: 'noopener noreferrer' }, h('strong', {}, url.host.replace(/^www\./, '')), rest !== '/' && h('span', { class: 'address' }, rest));
}
const decodeSafe = s => { try { return decodeURI(s).replace(/[\s\p{C}]/gu, encodeURIComponent); } catch { return s; } };
/** Text rund um den Link; steht der Link allein, gibt es nichts zu zeigen. */
function context(text, href) {
  const tokens = tokenize(text), at = tokens.findIndex(x => x.href === href), clean = part => part.map(x => x.value).join('').replace(/\s+/g, ' ');
  const before = clean(tokens.slice(0, at)).trimStart(), after = clean(tokens.slice(at + 1)).trimEnd();
  if (!before.trim() && !after.trim()) return null;
  return h('p', { class: 'around' }, before.length > 80 ? `…${before.slice(-80)}` : before, h('span', { class: 'muted' }, icon('link', t('Link'))), after.length > 100 ? `${after.slice(0, 100)}…` : after);
}

// --- Dateien ---
const KIND = { 'application/pdf': 'PDF', 'application/zip': 'ZIP', 'text/plain': tk('Text'), 'text/csv': 'CSV' };
const kindOf = file => t(KIND[file.mime] ?? file.name?.match(/\.([a-z0-9]{1,5})$/i)?.[1].toUpperCase() ?? (file.mime.startsWith('video/') ? tk('Video') : tk('Datei')));
function files(ctx, body, items, all) {
  const list = h('ul', { class: 'entries' }); body.append(list);
  return chunked(list, items, part => part.map(msg => h('li', { class: 'entry' }, h('span', { class: 'kind' }, kindOf(msg.file)),
    h('div', { class: 'grow' }, h('strong', { class: 'block name' }, msg.file.name || t('Datei ohne Namen')), h('span', { class: 'block muted small' }, [msg.file.size && `${fmtSize(msg.file.size)} · `, where(ctx, msg, all)].filter(Boolean).join(''))),
    h('button', { class: 'icon-btn', 'aria-label': t('{name} sichern', { name: fileName(msg) }), title: t('Sichern'), onclick: guard(() => saveFile(ctx, msg)) }, icon('download')), toChat(ctx, msg))));
}

// --- Audio: immer nur eine Aufnahme gleichzeitig ---
function audio(ctx, body, items, all) {
  const list = h('ul', { class: 'entries' }), player = new Audio(); let current;
  body.append(list);
  const paint = () => {
    if (!current) return;
    const playing = !player.paused, total = current.msg.file.duration || (Number.isFinite(player.duration) ? player.duration : 0);
    current.btn.replaceChildren(icon(playing ? 'pause' : 'play')); current.btn.setAttribute('aria-label', playing ? t('Anhalten') : t('Abspielen'));
    current.bar.style.setProperty('--p', total ? Math.min(1, player.currentTime / total) : 0);
    current.time.textContent = player.currentTime ? `${fmtDuration(player.currentTime)} / ${fmtDuration(total)}` : fmtDuration(total);
  };
  for (const type of ['play', 'pause', 'timeupdate']) player.addEventListener(type, paint);
  player.addEventListener('ended', () => { player.currentTime = 0; paint(); });
  const off = chunked(list, items, part => part.map(msg => {
    const time = h('span', { class: 'small time' }, msg.file.duration ? fmtDuration(msg.file.duration) : ''), bar = h('span', { class: 'play-bar' });
    const btn = h('button', { class: 'icon-btn play', 'aria-label': t('Abspielen'), onclick: guard(async () => {
      if (current?.msg === msg) return player.paused ? player.play() : player.pause();
      player.pause(); if (current) { player.currentTime = 0; paint(); }
      current = { msg, btn, bar, time };
      time.textContent = t('Lädt …');
      const url = await fileUrl(ctx, msg);
      if (current.msg !== msg) return;
      player.src = url;
      try { await player.play(); } catch (e) { current = null; time.textContent = ''; if (e.name !== 'AbortError') toast(t('Diese Aufnahme kann dein Gerät nicht abspielen')); }
    }) }, icon('play'));
    return h('li', { class: 'entry' }, btn, h('div', { class: 'grow' }, h('strong', { class: 'block ellipsis' }, msg.mine ? t('Du') : ctx.m.displayName(msg.from)), h('div', { class: 'sound' }, bar, time), h('span', { class: 'block muted small' }, fmtWhen(msg.ts), all && !msg.mine && ctx.m.conversation(msg.conv)?.group ? ` · ${ctx.m.conversation(msg.conv).name}` : '')), toChat(ctx, msg));
  }));
  return () => { off(); current = null; player.pause(); player.removeAttribute('src'); };
}
