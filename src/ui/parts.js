// Gemeinsame Bausteine der Bildschirme außerhalb des Chats.
import { h, icon, iconBtn, sheet, toast } from './dom.js';
import { chosenLang, deviceLang, lang, LANGS, setLang, t, tn } from './lang.js';

/** Zwei Gestalten Schulter an Schulter, Maße wie person() in intro.js; dev/symbole.mjs liest die Pfade von hier. */
export function logo(view = '3 6 42 36') {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', view); svg.setAttribute('class', 'logo'); svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M4.92 39.3v-9.36a9 9 0 0 1 18 0v9.36zM8.16 14.46a5.76 5.76 0 1 1 11.52 0 5.76 5.76 0 0 1-11.52 0z', 'M25.08 39.3v-9.36a9 9 0 0 1 18 0v9.36zM28.32 14.46a5.76 5.76 0 1 1 11.52 0 5.76 5.76 0 0 1-11.52 0z']) {
    const path = document.createElementNS(ns, 'path'); path.setAttribute('d', d); svg.append(path);
  }
  return svg;
}

/** Kopfleiste eines Bildschirms in der rechten Spalte. */
export const topBar = (ctx, title) => h('header', { class: 'bar' }, iconBtn('back', t('Zurück'), () => ctx.back()),
  h('div', { class: 'title' }, h('h1', { class: 'ellipsis' }, title)));

/** Rollbereich mit lesbarer Spaltenbreite. */
export const page = (...children) => h('div', { class: 'scroll' }, h('div', { class: 'page' }, children));
export const section = (title, ...children) => h('section', {}, title && h('h2', {}, title), children);

/** Schalter für eine Einstellung: toggle(key, Titel, Erklärung, danach?) */
export const settingToggle = m => (key, label, hint, also) => {
  const box = h('input', { type: 'checkbox', role: 'switch', checked: !!m.settings[key], onchange: () => m.setSettings({ [key]: box.checked }).then(() => also?.(box.checked)).catch(e => toast(t(e.message))) });
  return h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, label, h('span', { class: 'block muted small' }, hint)), box);
};

/** „Ben tippt …“; leer, wenn gerade niemand schreibt. */
export function typingText(m, conv) {
  const who = conv.typing.map(p => m.displayName(p).split(' ')[0]);
  return !who.length ? '' : !conv.group ? t('tippt …') : who.length === 1 ? t('{name} tippt …', { name: who[0] }) : who.length === 2 ? t('{a} und {b} tippen …', { a: who[0], b: who[1] }) : t('Mehrere tippen …');
}
/** „3 Nachrichten“; im Wörterbuch steht das unter '{n} Nachrichten'. */
export const plural = (n, one, many) => tn(n, `{n} ${one}`, `{n} ${many}`);

/** Für Schaltflächen: Fehler als Hinweis zeigen, währenddessen nicht doppelt auslösen. */
export const guard = fn => {
  let busy = false;
  return async e => {
    e?.preventDefault?.();
    if (busy) return;
    busy = true;
    try { await fn(e); } catch (err) { toast(t(err.message)); } finally { busy = false; }
  };
};

/** Solange niemand hinsieht, wird nicht gezeichnet; beim Zurückkommen einmal. Mit off() abmelden. */
export function whenSeen(draw) {
  let missed = false;
  const run = () => { if (document.hidden) missed = true; else draw(); }, back = () => { if (!document.hidden && missed) { missed = false; draw(); } };
  document.addEventListener('visibilitychange', back);
  return Object.assign(run, { off() { missed = false; document.removeEventListener('visibilitychange', back); } });
}
/** Alle ms neu zeichnen, solange es jemand sieht. Liefert Abmeldefunktion. */
export function every(ms, draw) { const run = whenSeen(draw), timer = setInterval(run, ms); return () => { clearInterval(timer); run.off(); }; }
/** Zeichnet bei passenden Änderungen neu, gebündelt (beim Nachladen kommen viele auf einmal). Liefert Abmeldefunktion. */
export function live(ctx, types, draw, ms = 80) {
  let timer;
  const run = whenSeen(draw), on = e => { if (types.includes(e.detail.type)) timer ??= setTimeout(() => { timer = null; run(); }, ms); };
  ctx.m.addEventListener('change', on);
  return () => { clearTimeout(timer); run.off(); ctx.m.removeEventListener('change', on); };
}

const typing = () => document.activeElement?.matches('textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file])');
/**
 * iOS verkleinert die Seite nicht, wenn die Tastatur kommt, sondern schiebt sie weg; Android verkleinert sie. Solange die Tastatur da ist, trägt root die Klasse „keys“.
 * Dass sie da ist, sagt einem niemand: Jemand ist in einem Textfeld, und die Seite ist deutlich niedriger als zuvor bei gleicher Breite. Liefert Abmeldefunktion.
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
  if (await ctx.platform.gallery.unlock()) { ctx.saveOpenImages(); toast(t('Galerie ist wieder freigegeben')); }
  galleryChanged();
}
export const galleryChanged = () => window.dispatchEvent(new Event('gallerychange'));

/** Sprachwahl. Jede Sprache steht mit ihrem eigenen Namen da, sonst fände niemand zurück. */
export const langName = (id = lang()) => LANGS.find(l => l.id === id).name;
export function pickLang() {
  const row = (id, tag, ...label) => h('button', { type: 'button', class: 'row', lang: tag, 'aria-pressed': String(chosenLang() === id), onclick: () => { s.close(); setLang(id); } }, h('span', { class: 'grow' }, label), chosenLang() === id && icon('check'));
  const s = sheet(h('div', { class: 'rows' }, row(null, null, t('Wie das Gerät'), h('span', { class: 'block muted small' }, langName(deviceLang()))), LANGS.map(l => row(l.id, l.id, l.name))), { title: t('Sprache') });
}
