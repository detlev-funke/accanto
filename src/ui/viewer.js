// Images in full screen: swipe, zoom, save. Lies over the app as a dialog; “Back” closes it.
import { fmtDay, fmtTime, h, icon, iconBtn } from './dom.js';
import { BUBBLE, canCopy, copyPhoto, fileUrl, imageUrl, readyUrl, saveFile, screenSide, trusted } from './files.js';
import { canForward, forward } from './forward.js';
import { t } from './lang.js';
import { guard } from './parts.js';
import { photoInfo } from './photo-info.js';

const MAX_ZOOM = 6;
const allowed = new Set(); // Images from strangers that the user tapped themselves
export const mayLoad = (ctx, msg) => trusted(ctx, msg) || allowed.has(msg.id);
export const allowLoad = msg => allowed.add(msg.id);

/** own: images that are not messages (shots.js): { load(x) → url, preview(x), title(x), when(x), note(x), words(x) → Element | null, shown(x), closed() } */
export function openViewer(ctx, messages, index = 0, own) {
  const { m } = ctx, slides = new Map();
  let zoom = { s: 1, x: 0, y: 0 }, busy = false;
  const track = h('div', { class: 'viewer-track' }), title = h('strong', { class: 'ellipsis block' }), when = h('span', { class: 'small block ellipsis' }), note = h('div', { class: 'viewer-note', 'aria-live': 'polite' });
  const prev = iconBtn('back', t('Previous photo'), () => step(-1)), next = iconBtn('back', t('Next photo'), () => step(1));
  prev.classList.add('viewer-prev'); next.classList.add('viewer-next');
  const save = h('button', { class: 'icon-btn', 'aria-label': t('Save photo'), title: t('Save photo'), onclick: guard(() => saveFile(ctx, messages[index])) }, icon('download'));
  const send = iconBtn('forward', t('Forward'), () => forward(ctx, [messages[index]], conv => conv && (location.hash === `#/chat/${conv}` ? el.close() : ctx.go(`chat/${conv}`, { replace: true }))));
  const copy = iconBtn('copy', t('Copy photo'), () => copyPhoto(ctx, messages[index]));
  const info = iconBtn('info', t('Info'), guard(() => photoInfo(ctx, messages[index])));
  const showSave = () => { const msg = messages[index]; info.hidden = !!own || !mayLoad(ctx, msg); copy.hidden = !!own || !canCopy(ctx, msg) || !mayLoad(ctx, msg); send.hidden = !!own || !canForward(msg) || !mayLoad(ctx, msg); save.hidden = !!own || !mayLoad(ctx, msg); };
  const el = h('dialog', { class: 'viewer', 'aria-label': t('Photo viewer') }, track,
    h('header', { class: 'bar' }, iconBtn('close', t('Close'), () => el.close()), h('div', { class: 'title' }, title, when),
      info, copy, send, save),
    prev, next, h('footer', {}, own ? note : h('button', { class: 'btn', onclick: showInChat }, t('Show in chat'))));

  const picture = (msg, src, less) => {
    const img = h('img', { alt: (own ? own.note(msg) : msg.file.name) || t('Photo'), draggable: false, decoding: 'async', class: less ? 'less' : '' });
    img.onload = () => img.style.setProperty('--ar', img.naturalWidth / img.naturalHeight); img.src = src;
    return img;
  };
  /** A reduced version is shown. Only those who zoom in need the whole image. */
  async function sharpen(fig, msg) {
    if (own || fig.dataset.sharp || !fig.querySelector('img.less')) return;
    fig.dataset.sharp = '1';
    try { const img = picture(msg, await fileUrl(ctx, msg), true); await img.decode(); fig.replaceChildren(img); } catch { delete fig.dataset.sharp; }
  }
  function slide(i) {
    if (slides.has(i)) return slides.get(i);
    const msg = messages[i], fig = h('figure', {});
    slides.set(i, fig);
    const load = async () => {
      const early = own?.preview(msg), there = !own && readyUrl(msg, BUBBLE), current = messages[index] === msg;
      if (there) fig.replaceChildren(picture(msg, there, true)); // already there from the chat, about to get sharper
      else fig.replaceChildren(...[early && h('img', { class: 'viewer-early', src: early, alt: '', draggable: false, width: msg.w, height: msg.h }), h('p', {}, t('Loading…'))].filter(Boolean));
      try {
        const url = await (own ? own.load(msg) : imageUrl(ctx, msg, screenSide(), current)), img = picture(msg, url, !own && url !== await fileUrl(ctx, msg));
        await img.decode(); if (!fig.dataset.sharp) fig.replaceChildren(img); showSave();
      } catch (e) { fig.replaceChildren(h('p', {}, e.name === 'EncodingError' ? t('Couldn’t show this photo.') : t(e.message)), h('button', { class: 'btn', onclick: load }, t('Try again'))); }
    };
    if (own || mayLoad(ctx, msg)) load();
    else fig.replaceChildren(h('p', {}, t('This photo is from someone you don’t know.')), h('button', { class: 'btn', onclick: () => { allowLoad(msg); load(); } }, t('Load photo')));
    return fig;
  }
  function show() {
    const msg = messages[index];
    for (const i of slides.keys()) if (Math.abs(i - index) > 1) slides.delete(i);
    const figs = [0, 1, -1].filter(d => messages[index + d]).map(d => { const fig = slide(index + d); fig.className = ['before', 'current', 'after'][d + 1]; fig.style.removeProperty('transform'); return fig; });
    for (const old of [...track.children]) if (!figs.includes(old)) old.remove();
    for (const fig of figs) if (fig.parentNode !== track) track.append(fig); // what is already there stays, otherwise it would have to be redrawn
    zoom = { s: 1, x: 0, y: 0 }; move(0, 0);
    title.textContent = own ? own.title(msg) : msg.mine ? t('You') : m.displayName(msg.from);
    when.textContent = `${own ? own.when(msg) : `${fmtDay(msg.ts)}, ${fmtTime(msg.ts)}`}${messages.length > 1 ? ` · ${t('{n} of {max}', { n: index + 1, max: messages.length })}` : ''}`;
    if (own) { const words = own.words(msg); note.replaceChildren(...words ? [words] : []); note.hidden = !words; own.shown(msg); }
    showSave(); prev.hidden = index === 0; next.hidden = index === messages.length - 1;
  }
  function move(x, y) { track.style.setProperty('transform', `translate(${x}px, ${y}px)`); }
  async function step(d) {
    if (busy) return;
    if (!messages[index + d]) return glide(0);
    busy = true;
    await glide(-d * innerWidth);
    index += d; busy = false; show();
  }
  async function glide(x) {
    const to = `translate(${x}px, 0)`, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    await track.animate({ transform: [track.style.transform, to] }, { duration: still ? 0 : 180, easing: 'ease-out' }).finished.catch(() => {});
    move(x, 0);
  }

  // --- Zooming and swiping ---
  function setZoom(s, x, y) {
    const fig = track.querySelector('.current'), img = fig.querySelector('img');
    if (!img) return;
    s = Math.min(MAX_ZOOM, Math.max(1, s));
    const limit = (size, view) => Math.max(0, (size * s - view) / 2), lx = limit(img.offsetWidth, innerWidth), ly = limit(img.offsetHeight, innerHeight);
    zoom = { s, x: Math.min(lx, Math.max(-lx, x)), y: Math.min(ly, Math.max(-ly, y)) };
    fig.style.setProperty('transform', `translate(${zoom.x}px, ${zoom.y}px) scale(${s})`);
    if (s > 1.2) sharpen(fig, messages[index]);
  }
  /** The point under the finger stays in place. */
  function zoomAt(s, px, py, from = zoom) { s = Math.min(MAX_ZOOM, Math.max(1, s)); const k = s / from.s, cx = px - innerWidth / 2, cy = py - innerHeight / 2; setZoom(s, cx - (cx - from.x) * k, cy - (cy - from.y) * k); }

  const points = new Map(); let start, axis, lastTap = 0;
  const pinch = () => { const [a, b] = [...points.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  const begin = () => { const [p] = points.values(); axis = null; start = { ...zoom, px: p?.x, py: p?.y, t: Date.now(), pinch: points.size > 1 ? pinch() : null }; };
  track.addEventListener('pointerdown', e => {
    if (busy || e.target.closest('button') || e.button) return;
    track.setPointerCapture(e.pointerId); points.set(e.pointerId, { x: e.clientX, y: e.clientY }); begin();
  });
  track.addEventListener('pointermove', e => {
    if (!points.has(e.pointerId)) return;
    points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (start.pinch) { const p = pinch(); move(0, 0); zoomAt(start.s * p.d / start.pinch.d, p.x, p.y, { s: start.s, x: start.x + p.x - start.pinch.x, y: start.y + p.y - start.pinch.y }); return; }
    const dx = e.clientX - start.px, dy = e.clientY - start.py;
    if (!axis && Math.hypot(dx, dy) < 8) return;
    if (zoom.s > 1) { axis = 'pan'; return setZoom(zoom.s, start.x + dx, start.y + dy); }
    axis ??= Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (axis === 'x') move(messages[index - Math.sign(dx)] ? dx : dx / 4, 0); else move(0, Math.max(0, dy));
  });
  const end = e => {
    if (!points.delete(e.pointerId)) return;
    if (points.size || start.pinch) return begin();
    const dx = e.clientX - start.px, dy = e.clientY - start.py, quick = Date.now() - start.t < 250;
    if (e.type === 'pointercancel') return void glide(0);
    if (!axis) {
      if (Date.now() - lastTap < 300) { lastTap = 0; zoom.s > 1 ? setZoom(1, 0, 0) : zoomAt(2.5, e.clientX, e.clientY); } else lastTap = Date.now();
    } else if (axis === 'x') Math.abs(dx) > (quick ? 40 : innerWidth / 3) ? step(-Math.sign(dx)) : glide(0);
    else if (axis === 'y') dy > (quick ? 60 : 140) ? el.close() : glide(0);
  };
  track.addEventListener('pointerup', end); track.addEventListener('pointercancel', end);
  track.addEventListener('wheel', e => { e.preventDefault(); zoomAt(zoom.s * Math.exp(-e.deltaY / 400), e.clientX, e.clientY); }, { passive: false });
  el.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); if (messages[index + d]) step(d); } });

  // --- Opening and closing: a history entry of its own so that the Back button only closes the view ---
  function showInChat() {
    const msg = messages[index], path = `chat/${msg.conv}/m/${msg.id}`;
    location.hash === `#/${path}` ? el.close() : ctx.go(path, { replace: true });
  }
  const onPop = () => el.close(), onSaved = e => { if (e.detail.type === 'message' && e.detail.message.id === messages[index].id) showSave(); };
  m.addEventListener('change', onSaved);
  el.addEventListener('close', () => {
    m.removeEventListener('change', onSaved); window.removeEventListener('popstate', onPop); el.remove(); own?.closed();
    if (history.state?.viewer) history.back();
  });
  history.pushState({ inside: true, viewer: true }, '');
  window.addEventListener('popstate', onPop);
  document.body.append(el);
  show(); el.showModal();
}
