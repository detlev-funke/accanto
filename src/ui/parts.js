// Gemeinsame Bausteine der Bildschirme außerhalb des Chats.
import { h, iconBtn, toast } from './dom.js';

/** Zwei Formen dicht beieinander; dieselben Pfade stehen in icons/icon.svg. */
export function logo() {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '3 6 42 36'); svg.setAttribute('class', 'logo'); svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M14 8a9 9 0 0 1 9 9v14a9 9 0 0 1-9 9H7a2 2 0 0 1-2-2V17a9 9 0 0 1 9-9z', 'M34 17a9 9 0 0 1 9 9v12a2 2 0 0 1-2 2h-7a9 9 0 0 1-9-9v-5a9 9 0 0 1 9-9z']) {
    const path = document.createElementNS(ns, 'path'); path.setAttribute('d', d); svg.append(path);
  }
  return svg;
}

/** Kopfleiste eines Bildschirms in der rechten Spalte. */
export const topBar = (ctx, title) => h('header', { class: 'bar' }, iconBtn('back', 'Zurück', () => ctx.back()),
  h('div', { class: 'title' }, h('h1', { class: 'ellipsis' }, title)));

/** Rollbereich mit lesbarer Spaltenbreite. */
export const page = (...children) => h('div', { class: 'scroll' }, h('div', { class: 'page' }, children));
export const section = (title, ...children) => h('section', {}, title && h('h2', {}, title), children);

/** „Ben tippt …“; leer, wenn gerade niemand schreibt. */
export function typingText(m, conv) {
  const who = conv.typing.map(p => m.displayName(p).split(' ')[0]);
  return !who.length ? '' : !conv.group ? 'tippt …' : who.length === 1 ? `${who[0]} tippt …` : who.length === 2 ? `${who.join(' und ')} tippen …` : 'Mehrere tippen …';
}
export const plural = (n, one, many) => `${n.toLocaleString('de')} ${n === 1 ? one : many}`;

/** Für Schaltflächen: Fehler als Hinweis zeigen, währenddessen nicht doppelt auslösen. */
export const guard = fn => {
  let busy = false;
  return async e => {
    e?.preventDefault?.();
    if (busy) return;
    busy = true;
    try { await fn(e); } catch (err) { toast(err.message); } finally { busy = false; }
  };
};

/** Zeichnet bei passenden Änderungen neu, gebündelt (beim Nachladen kommen viele auf einmal). Liefert Abmeldefunktion. */
export function live(ctx, types, draw, ms = 80) {
  let timer;
  const on = e => { if (types.includes(e.detail.type)) timer ??= setTimeout(() => { timer = null; draw(); }, ms); };
  ctx.m.addEventListener('change', on);
  return () => { clearTimeout(timer); ctx.m.removeEventListener('change', on); };
}

/** Lange Listen stückweise anhängen, sobald man sich dem Ende nähert. render(teil) → Knoten. Liefert Abmeldefunktion. */
export function chunked(box, items, render, size = 60) {
  let pos = 0;
  const end = h('div', { class: 'list-end' });
  const more = () => { box.append(...render(items.slice(pos, pos + size)), end); pos += size; if (pos >= items.length) { io.disconnect(); end.remove(); } };
  const io = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    more(); io.unobserve(end); if (pos < items.length) io.observe(end); // erneut beobachten: meldet sich auch, wenn das Ende sichtbar bleibt
  }, { rootMargin: '800px' });
  more();
  if (pos < items.length) io.observe(end);
  return () => io.disconnect();
}

/** Galerie-Ordner nach einem Neustart wieder freigeben und Offenes nachholen. */
export async function unlockGallery(ctx) {
  if (await ctx.platform.gallery.unlock()) { ctx.saveOpenImages(); toast('Galerie ist wieder freigegeben'); }
  galleryChanged();
}
export const galleryChanged = () => window.dispatchEvent(new Event('gallerychange'));
