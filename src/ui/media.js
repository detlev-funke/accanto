// Overviews: images, links, files, audio – across all chats or for one.
import { tokenize } from '../core/text.js';
import { createPlayer } from '../platform/player.js';
import { fmtDuration, fmtSize, fmtWhen, h, icon, iconBtn, toast } from './dom.js';
import { TILE, canOpen, fileBytes, fileName, fileUrl, imageUrl, openFile, readyUrl, saveFile } from './files.js';
import { capital, date, t, tk } from './lang.js';
import { chunked, guard, live, topBar } from './parts.js';
import { saveAllButton } from './save-all.js';
import { allowLoad, mayLoad, openViewer } from './viewer.js';

const TABS = [['image', tk('Photos'), 'image'], ['link', tk('Links'), 'link'], ['file', tk('Files'), 'file'], ['audio', tk('Audio'), 'mic']];
const EMPTY = {
  image: tk('All the photos you send each other end up here.'), link: tk('All the links from your messages end up here.'),
  file: tk('All the files you send each other end up here.'), audio: tk('All your voice messages end up here.'),
};
const monthName = ts => capital(date(ts, { month: 'long', year: 'numeric' }));

export function render(root, { type, convId }, ctx) {
  const { m, go } = ctx, conv = convId && m.conversation(convId);
  const body = h('div', { class: 'scroll', role: 'tabpanel', 'aria-label': t(TABS.find(([id]) => id === type)[1]) });
  const every = type === 'image' && saveAllButton(ctx, () => items), bar = topBar(ctx, conv ? conv.name : t('All chats')); if (every) { every.hidden = true; bar.append(every); }
  root.append(bar,
    h('div', { class: 'tabs', role: 'tablist' }, TABS.map(([id, label, name]) => h('button', { role: 'tab', 'aria-selected': String(id === type), onclick: () => id !== type && go(`media/${id}${convId ? `/${convId}` : ''}`, { replace: true }) }, icon(name), t(label)))),
    body);

  let items, stop = () => {}, shown = null;
  async function draw() {
    items = await m.media({ conv: convId, type });
    const key = items.map(x => `${x.id}${x.editedAt ?? ''}`).join();
    if (key === shown || !body.isConnected && shown !== null) return;
    if (every) every.hidden = !items.some(x => mayLoad(ctx, x));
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
  const who = !conv || !(conv.group || msg.mine) ? msg.mine ? t('You') : name : !msg.mine ? t('{name} in {chat}', { name, chat }) : conv.group ? t('You in {chat}', { chat }) : t('You to {chat}', { chat });
  return `${who} · ${fmtWhen(msg.ts)}`;
};
const toChat = (ctx, msg) => iconBtn('reply', t('Show in chat'), () => ctx.go(`chat/${msg.conv}/m/${msg.id}`));

// --- Images ---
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

/** Tiles only load when they come into view, and only three at a time. */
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
      const el = h('button', { class: 'tile', 'aria-label': `${msg.mine ? t('Photo from you') : t('Photo from {name}', { name: ctx.m.displayName(msg.from) })}, ${fmtWhen(msg.ts)}` }, icon('image'));
      const paint = url => el.replaceChildren(h('img', { src: url, alt: '' }), ...msg.file.mime === 'image/gif' ? [h('span', { class: 'gif' }, 'GIF')] : []);
      jobs.set(el, async () => {
        try { paint(await imageUrl(ctx, msg, TILE)); } catch { el.replaceChildren(icon('warn')); el.title = t('Photo not available'); }
      });
      const open = mayLoad(ctx, msg), there = readyUrl(msg, TILE);
      if (there && open) paint(there); else if (open) io.observe(el);
      else el.replaceChildren(icon('download'), h('span', { class: 'small' }, t('Load')));
      el.addEventListener('click', () => { if (mayLoad(ctx, msg)) return onclick(); allowLoad(msg); el.replaceChildren(icon('image')); io.observe(el); });
      return el;
    },
    stop() { io.disconnect(); waiting.clear(); },
  };
}

// --- Links: each on its own, even if a message contains several ---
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
/** Text around the link; if the link stands alone, there is nothing to show. */
function context(text, href) {
  const tokens = tokenize(text), at = tokens.findIndex(x => x.href === href), clean = part => part.map(x => x.value).join('').replace(/\s+/g, ' ');
  const before = clean(tokens.slice(0, at)).trimStart(), after = clean(tokens.slice(at + 1)).trimEnd();
  if (!before.trim() && !after.trim()) return null;
  return h('p', { class: 'around' }, before.length > 80 ? `…${before.slice(-80)}` : before, h('span', { class: 'muted' }, icon('link', t('Link'))), after.length > 100 ? `${after.slice(0, 100)}…` : after);
}

// --- Files ---
const KIND = { 'application/pdf': 'PDF', 'application/zip': 'ZIP', 'text/plain': tk('Text'), 'text/csv': 'CSV' };
const kindOf = file => t(KIND[file.mime] ?? file.name?.match(/\.([a-z0-9]{1,5})$/i)?.[1].toUpperCase() ?? (file.mime.startsWith('video/') ? tk('Video') : tk('File')));
function files(ctx, body, items, all) {
  const list = h('ul', { class: 'entries' }); body.append(list);
  return chunked(list, items, part => part.map(msg => h('li', { class: 'entry' }, h('span', { class: 'kind' }, kindOf(msg.file)),
    ((...x) => canOpen(ctx, msg) ? h('button', { type: 'button', class: 'grow name-open', title: t('Open'), onclick: guard(() => openFile(ctx, msg)) }, x) : h('div', { class: 'grow' }, x))(h('strong', { class: 'block name' }, msg.file.name || t('Unnamed file')), h('span', { class: 'block muted small' }, [msg.file.size && `${fmtSize(msg.file.size)} · `, where(ctx, msg, all)].filter(Boolean).join(''))),
    h('button', { class: 'icon-btn', 'aria-label': t('Save {name}', { name: fileName(msg) }), title: t('Save'), onclick: guard(() => saveFile(ctx, msg)) }, icon('download')), toChat(ctx, msg))));
}

// --- Audio: only ever one recording at a time ---
function audio(ctx, body, items, all) {
  const list = h('ul', { class: 'entries' }), player = createPlayer(); let current;
  body.append(list);
  const paint = () => {
    if (!current) return;
    const playing = !player.paused, total = current.msg.file.duration || (Number.isFinite(player.duration) ? player.duration : 0);
    current.btn.replaceChildren(icon(playing ? 'pause' : 'play')); current.btn.setAttribute('aria-label', playing ? t('Pause') : t('Play'));
    current.bar.style.setProperty('--p', total ? Math.min(1, player.currentTime / total) : 0);
    current.time.textContent = player.currentTime ? `${fmtDuration(player.currentTime)} / ${fmtDuration(total)}` : fmtDuration(total);
  };
  for (const type of ['play', 'pause', 'timeupdate']) player.addEventListener(type, paint);
  player.addEventListener('ended', () => { player.currentTime = 0; paint(); });
  const off = chunked(list, items, part => part.map(msg => {
    const time = h('span', { class: 'small time' }, msg.file.duration ? fmtDuration(msg.file.duration) : ''), bar = h('span', { class: 'play-bar' });
    const btn = h('button', { class: 'icon-btn play', 'aria-label': t('Play'), onclick: guard(async () => {
      if (current?.msg === msg) return player.paused ? player.play() : player.pause();
      player.pause(); if (current) { player.currentTime = 0; paint(); }
      current = { msg, btn, bar, time };
      time.textContent = t('Loading…');
      const url = await fileUrl(ctx, msg);
      if (current.msg !== msg) return;
      player.src = url; player.bytes = () => fileBytes(ctx, msg);
      try { await player.play(); } catch (e) { current = null; time.textContent = ''; if (e.name !== 'AbortError') toast(t('Your device can’t play this recording')); }
    }) }, icon('play'));
    return h('li', { class: 'entry' }, btn, h('div', { class: 'grow' }, h('strong', { class: 'block ellipsis' }, msg.mine ? t('You') : ctx.m.displayName(msg.from)), h('div', { class: 'sound' }, bar, time), h('span', { class: 'block muted small' }, fmtWhen(msg.ts), all && !msg.mine && ctx.m.conversation(msg.conv)?.group ? ` · ${ctx.m.conversation(msg.conv).name}` : '')), toChat(ctx, msg));
  }));
  return () => { off(); current = null; player.pause(); player.removeAttribute('src'); };
}
