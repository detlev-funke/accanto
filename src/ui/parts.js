// Shared building blocks of the screens outside the chat.
import { h, icon, iconBtn, toast } from './dom.js';
import { chosenLang, deviceLang, LANGS, setLang, t, tn } from './lang.js';

/** Two figures shoulder to shoulder, dimensions as person() in intro.js; dev/symbole.mjs reads the paths from here. */
export function logo(view = '3 6 42 36') {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', view); svg.setAttribute('class', 'logo'); svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M4.92 39.3v-9.36a9 9 0 0 1 18 0v9.36zM8.16 14.46a5.76 5.76 0 1 1 11.52 0 5.76 5.76 0 0 1-11.52 0z', 'M25.08 39.3v-9.36a9 9 0 0 1 18 0v9.36zM28.32 14.46a5.76 5.76 0 1 1 11.52 0 5.76 5.76 0 0 1-11.52 0z']) {
    const path = document.createElementNS(ns, 'path'); path.setAttribute('d', d); svg.append(path);
  }
  return svg;
}

/** Header bar of a screen in the right column. */
export const topBar = (ctx, title) => h('header', { class: 'bar' }, iconBtn('back', t('Back'), () => ctx.back()),
  h('div', { class: 'title' }, h('h1', { class: 'ellipsis' }, title)));

/** Scroll area with a readable column width. */
export const page = (...children) => h('div', { class: 'scroll' }, h('div', { class: 'page' }, children));
export const section = (title, ...children) => h('section', {}, title && h('h2', {}, title), children);

/** Before sending: the threads something will belong to, only to look at. */
export const tagMarks = tags => tags.length > 0 && h('div', { class: 'msg-threads' }, tags.map(tag => h('span', { class: 'msg-thread' }, `#${tag}`)));

/** Switch for a setting: toggle(key, title, explanation, afterwards?) */
export const settingToggle = m => (key, label, hint, also) => {
  const box = h('input', { type: 'checkbox', role: 'switch', checked: !!m.settings[key], onchange: () => m.setSettings({ [key]: box.checked }).then(() => also?.(box.checked)).catch(e => toast(t(e.message))) });
  return h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, label, h('span', { class: 'block muted small' }, hint)), box);
};

/** “Ben is typing…”; empty when nobody is typing. */
export function typingText(m, conv) {
  const who = conv.typing.map(p => m.displayName(p).split(' ')[0]);
  return !who.length ? '' : !conv.group ? t('typing…') : who.length === 1 ? t('{name} is typing…', { name: who[0] }) : who.length === 2 ? t('{a} and {b} are typing…', { a: who[0], b: who[1] }) : t('Several people are typing…');
}
/** “3 messages”; in the dictionary this is under '{n} messages'. */
export const plural = (n, one, many) => tn(n, `{n} ${one}`, `{n} ${many}`);

/** For buttons: show errors as a hint, do not trigger twice in the meantime. */
export const guard = fn => {
  let busy = false;
  return async e => {
    e?.preventDefault?.();
    if (busy) return;
    busy = true;
    try { await fn(e); } catch (err) { toast(t(err.message)); } finally { busy = false; }
  };
};

/** While nobody is looking nothing is drawn; once on return. Unsubscribe with off(). */
export function whenSeen(draw) {
  let missed = false;
  const run = () => { if (document.hidden) missed = true; else draw(); }, back = () => { if (!document.hidden && missed) { missed = false; draw(); } };
  document.addEventListener('visibilitychange', back);
  return Object.assign(run, { off() { missed = false; document.removeEventListener('visibilitychange', back); } });
}
/** Redraw every ms while someone can see it. Returns an unsubscribe function. */
export function every(ms, draw) { const run = whenSeen(draw), timer = setInterval(run, ms); return () => { clearInterval(timer); run.off(); }; }
/** Redraws on matching changes, batched (when catching up, many arrive at once). Returns an unsubscribe function. */
export function live(ctx, types, draw, ms = 80) {
  let timer;
  const run = whenSeen(draw), on = e => { if (types.includes(e.detail.type)) timer ??= setTimeout(() => { timer = null; run(); }, ms); };
  ctx.m.addEventListener('change', on);
  return () => { clearTimeout(timer); run.off(); ctx.m.removeEventListener('change', on); };
}

const typing = () => document.activeElement?.matches('textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file])');
/**
 * iOS does not shrink the page when the keyboard appears but pushes it away; Android shrinks it. While the keyboard is there, root has the class “keys”.
 * Nobody tells you that it is there: someone is in a text field, and the page is clearly shorter than before at the same width. Returns an unsubscribe function.
 */
export function fitKeyboard(root) {
  const vv = window.visualViewport;
  let width = 0, tall = 0;
  const fit = () => {
    if (vv.scale > 1.01) return;
    if (width !== window.innerWidth || !typing()) { width = window.innerWidth; tall = vv.height; }
    tall = Math.max(tall, vv.height); root.classList.toggle('keys', tall - vv.height > 100);
    const open = window.innerHeight - vv.height > 100;
    root.style.height = open ? `${vv.height}px` : '';
    if (open) window.scrollTo(0, 0);
  };
  if (vv) { fit(); vv.addEventListener('resize', fit); }
  return () => { vv?.removeEventListener('resize', fit); root.style.height = ''; };
}

/** Append long lists piece by piece as the end comes closer. render(part) → node. Returns an unsubscribe function. */
export function chunked(box, items, render, size = 60) {
  let pos = 0;
  const end = h('div', { class: 'list-end' });
  const more = () => { box.append(...render(items.slice(pos, pos + size)), end); pos += size; if (pos >= items.length) { io.disconnect(); end.remove(); } };
  const io = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    more(); io.unobserve(end); if (pos < items.length) io.observe(end); // observe again: also fires if the end stays visible
  }, { rootMargin: '800px' });
  more();
  if (pos < items.length) io.observe(end);
  return () => io.disconnect();
}

/** Re-grant access to the gallery folder after a restart and catch up on anything pending. */
export async function unlockGallery(ctx) {
  if (await ctx.platform.gallery.unlock()) { ctx.saveOpenImages(); toast(t('Gallery access is back')); }
  galleryChanged();
}
export const galleryChanged = () => window.dispatchEvent(new Event('gallerychange'));

/** Expandable language selection. Each language is listed under its own name, otherwise nobody would find their way back. */
export function langSelect() {
  const now = chosenLang(), name = id => LANGS.find(l => l.id === id).name;
  const select = h('select', { class: 'input', 'aria-label': t('Language'), onchange: () => setLang(select.value || null) },
    h('option', { value: '', selected: !now }, `${name(deviceLang())} (${t('Same as device')})`), LANGS.map(l => h('option', { value: l.id, lang: l.id, selected: l.id === now }, l.name)));
  return h('label', { class: 'lang-select' }, icon('globe'), select);
}
