// Live mittippen: der Entwurf der anderen Seite als Geisterblase, dazu Schalter und Hinweis auf der eigenen Seite.
import { confirmSheet, h, icon, toast } from './dom.js';
import { t } from './lang.js';
import { guard } from './parts.js';
import { moodWord } from './mood.js';
import { applyStyle } from './style.js';

/** Blase unter dem Verlauf. draw() bei jedem Ereignis „typing“ oder „draft“. */
export function createGhost({ m }, conv, tag) {
  const text = h('span', {}), mood = h('span', {}), box = h('div', { class: 'bubble other' }, h('div', { class: 'msg-text' }, mood, text, h('span', { class: 'caret' })));
  // Vorleseprogramme erfahren im Kopf, dass jemand tippt; jeden Buchstaben ansagen hülfe niemandem.
  const msg = h('div', { class: 'msg other first last' }, h('div', { class: 'msg-line' }, box)), el = h('div', { class: 'ghost', hidden: true, 'aria-hidden': 'true' });
  let look = '';
  return { el, draw() {
    const d = m.draft(conv), show = !!d && (!tag || d.tag === tag), style = show && !m.settings.plainStyles ? d.style : null, sig = JSON.stringify(style);
    if (el.hidden === show) { el.hidden = !show; el.replaceChildren(...show ? [msg] : []); } text.textContent = show ? d.text : '';
    mood.replaceChildren(show && m.settings.plainStyles && moodWord(d.style) || '');
    if (sig !== look) { look = sig; applyStyle(box, style); }
  } };
}
/** Ein- und ausschalten aus dem Chat heraus. Vor dem Einschalten steht, was die andere Seite dann sieht. */
export async function toggleLive({ m }, id) {
  const name = m.displayName(id);
  if (m.livesTo(id)) { await m.setLive(id, false); return toast(t('{name} liest nicht mehr mit', { name })); }
  const text = [t('{name} sieht schon beim Schreiben, was du tippst, auch was du wieder löschst.', { name }), !m.settings.typing && t('Dafür schaltet Accanto auch „Tippt gerade“ ein, für alle Chats.')].filter(Boolean).join(' ');
  if (!await confirmSheet({ title: t('Live mittippen lassen?'), text, ok: t('Einschalten') })) return;
  if (!m.settings.typing) await m.setSettings({ typing: true });
  await m.setLive(id, true);
}
/** Zeile auf der Kontaktseite */
export function liveRow({ m }, id, name) {
  const off = !m.settings.typing, box = h('input', { type: 'checkbox', role: 'switch', checked: m.livesTo(id), disabled: off, onchange: guard(async () => { await m.setLive(id, box.checked); }) });
  return h('label', { class: 'row toggle' }, icon('live'), h('span', { class: 'grow' }, t('Live mittippen'), h('span', { class: 'block muted small' }, off ? t('Dafür muss „Tippt gerade“ in den Einstellungen an sein.') : t('{name} sieht schon beim Schreiben, was du tippst, auch was du wieder löschst.', { name }))), box);
}
/** Über dem Eingabefeld, damit man es beim Tippen nicht vergisst */
export function createLiveNote({ m }, id) {
  const text = h('span', { class: 'grow ellipsis' }), el = h('div', { class: 'live-note small', hidden: true }, icon('live'), text, h('button', { type: 'button', class: 'btn plain', onclick: guard(() => m.setLive(id, false)) }, t('Ausschalten')));
  return { el, draw() { el.hidden = !m.livesTo(id); if (!el.hidden) text.textContent = t('{name} liest live mit', { name: m.displayName(id) }); } };
}
