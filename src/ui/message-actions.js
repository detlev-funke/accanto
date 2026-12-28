// Was man mit einer Nachricht tun kann: Blatt mit Aktionen, dazu die Gesten (lang drücken, wischen).
import { avatar, copyText, h, icon, menuSheet, sheet, toast } from './dom.js';
import { isPlain, reached } from './bubble.js';
import { emojiPanel } from './emoji-picker.js';
import { inGallery, saveFile } from './files.js';
import { t } from './lang.js';
import { canWrite, write } from './said.js';

const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

/** on: { reply(msg), edit(msg), togglePlain(msg) } */
export function openActions(view, msg, on) {
  const { m, ctx } = view, mine = msg.reactions[m.me.pubkey];
  const react = emoji => { menu.close(); m.react(msg.id, emoji === mine ? null : emoji).catch(e => toast(t(e.message))); };
  const head = !msg.deleted && h('div', { class: 'quick' },
    QUICK.map(e => h('button', { type: 'button', 'aria-label': t('Mit {emoji} reagieren', { emoji: e }), 'aria-pressed': String(e === mine), onclick: () => react(e) }, e)),
    h('button', { type: 'button', class: 'quick-more', 'aria-label': t('Anderes Emoji wählen'), onclick: () => { menu.close(); pickReaction(react); } }, icon('plus')));
  const text = msg.type === 'text' && !msg.deleted;
  const menu = menuSheet([
    !msg.deleted && { icon: 'reply', label: t('Antworten'), run: () => on.reply(msg) },
    text && { icon: 'copy', label: t('Text kopieren'), run: () => copyText(msg.text) },
    text && { icon: 'todo', label: t('Als To-do merken'), run: () => m.addTodo({ text: msg.text, from: { conv: msg.conv, id: msg.id } }).then(() => toast(t('Steht auf deiner To-do-Liste')), e => toast(t(e.message))) },
    text && msg.mine && { icon: 'edit', label: t('Bearbeiten'), run: () => on.edit(msg) },
    text && msg.style && { icon: 'style', label: isPlain(view, msg) ? t('Im Stil zeigen') : t('Klar lesen'), run: () => view.togglePlain(msg) },
    msg.said && { icon: 'copy', label: t('Text kopieren'), run: () => copyText(msg.said) },
    canWrite(msg) && { icon: 'edit', label: t('Als Text'), run: () => write(ctx, msg) },
    msg.file && !inGallery(ctx, msg) && { icon: 'download', label: { image: t('Bild sichern'), audio: t('Aufnahme sichern'), file: t('Datei sichern') }[msg.type], run: () => saveFile(ctx, msg) },
    view.group && Object.keys(msg.got ?? {}).length > 0 && !msg.deleted && { icon: 'checks', label: t('Wer hat sie gelesen?'), run: () => showReached(m, msg) },
    msg.status === 'failed' && { icon: 'retry', label: t('Erneut senden'), run: () => m.retry() },
    { icon: 'trash', label: t('Löschen'), danger: true, run: () => askRemove(m, msg) },
  ], { head });
  menu.el.setAttribute('aria-label', t('Nachricht'));
}

function showReached(m, msg) {
  const { peers, level } = reached(msg, m);
  sheet(h('div', { class: 'rows' }, peers.toSorted((a, b) => level(b) - level(a)).map(p => h('div', { class: 'row' }, avatar(p, m.displayName(p), { small: true }), h('span', { class: 'grow ellipsis' }, m.displayName(p)),
    h('span', { class: 'muted small' }, [t('Noch nicht angekommen'), t('Angekommen'), t('Gelesen')][level(p)])))), { title: t('Gelesen von') });
}

function pickReaction(react) {
  const s = sheet(emojiPanel(e => { s.close(); react(e); }), { title: t('Reagieren') });
}

/** list: eine Nachricht oder die Bilder einer Kachel */
export function askRemove(m, list) {
  const msgs = [list].flat();
  const remove = (everyone, trace = true) => async () => {
    s.close();
    try { for (const x of msgs) if (!everyone || !trace || !x.deleted) await m.remove(x.id, { everyone, trace }); } catch (e) { toast(t(e.message)); }
  };
  const { mine } = msgs[0], all = mine && msgs.some(x => !x.deleted);
  const s = sheet(h('div', { class: 'stack' },
    h('p', { class: 'muted' }, all ? t('Zurücknehmen entfernt sie bei allen, ohne dass etwas davon im Chat stehen bleibt. Beim Löschen sehen alle „Nachricht gelöscht“. Wer sie schon gelesen oder kopiert hat, behält das natürlich.')
      : mine ? t('Zurücknehmen entfernt auch den Hinweis „Nachricht gelöscht“ bei allen.') : msgs.length > 1 ? t('Sie verschwinden nur auf diesem Gerät. Die anderen sehen sie weiterhin.') : t('Sie verschwindet nur auf diesem Gerät. Die anderen sehen sie weiterhin.')),
    mine && h('button', { class: 'btn wide danger', onclick: remove(true, false) }, t('Zurücknehmen')),
    all && h('button', { class: 'btn wide danger', onclick: remove(true) }, t('Für alle löschen')),
    h('button', { class: `btn wide ${mine ? '' : 'danger'}`, onclick: remove(false) }, t('Nur bei mir löschen')),
    h('button', { class: 'btn wide', onclick: () => s.close() }, t('Abbrechen'))), { title: msgs.length > 1 ? t('Alle Bilder löschen?') : t('Nachricht löschen?') });
}

const SWIPE = 56, HOLD = 450;
/** Langes Drücken und Rechtsklick öffnen die Aktionen, Wischen nach rechts antwortet. */
export function attachGestures(root, { open, reply }) {
  let press = null, held = false;
  const row = e => e.target.closest?.('.msg[data-id]');
  const itemOf = (e, el) => e.target.closest('[data-item]')?.dataset.item ?? el.dataset.id; // in einer Kachel zählt das Bild unter dem Finger
  const end = () => {
    if (!press) return;
    clearTimeout(press.timer);
    press.el.classList.remove('swiping'); press.el.style.removeProperty('--dx');
    press = null;
  };
  const openHeld = (el, item) => { end(); held = true; swallowClick(); navigator.vibrate?.(12); open(item); };

  root.addEventListener('pointerdown', e => {
    held = false; end();
    const el = row(e);
    if (!el || e.pointerType === 'mouse' || e.target.closest('input')) return;
    press = { el, item: itemOf(e, el), id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, timer: setTimeout(() => openHeld(el, press.item), HOLD) };
  });
  root.addEventListener('pointermove', e => {
    if (press?.id !== e.pointerId) return;
    const dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (Math.hypot(dx, dy) > 10) clearTimeout(press.timer);
    if (!press.swipe) {
      if (Math.abs(dy) > 10 || dx < -10) return end();
      // Ganz links am Rand gehört die Geste dem System (Zurück).
      if (dx < 12 || press.x < 24) return;
      press.swipe = true; press.el.classList.add('swiping');
      root.setPointerCapture(e.pointerId);
    }
    press.dx = Math.max(0, Math.min(84, dx - 12));
    press.el.style.setProperty('--dx', `${press.dx}px`);
    press.el.classList.toggle('ready', press.dx >= SWIPE);
  });
  root.addEventListener('pointerup', e => {
    if (press?.id !== e.pointerId) return;
    const { el, item, dx, swipe } = press;
    end(); el.classList.remove('ready');
    if (swipe) held = true;
    if (dx >= SWIPE) { navigator.vibrate?.(12); reply(item); }
  });
  root.addEventListener('pointercancel', end);
  root.addEventListener('contextmenu', e => {
    const el = row(e);
    if (held) return e.preventDefault(); // Android meldet nach dem langen Drücken beides
    // Mit der Maus bleiben Links und markierter Text beim Menü des Browsers.
    if (!el || (e.pointerType === 'mouse' && (e.target.closest('a') || !getSelection().isCollapsed))) return;
    e.preventDefault();
    e.pointerType === 'touch' ? openHeld(el, itemOf(e, el)) : open(itemOf(e, el));
  });
  // Nach dem Wischen soll der Klick darunter nichts auslösen.
  root.addEventListener('click', e => { if (held) { held = false; e.preventDefault(); e.stopPropagation(); } }, true);
}

/** Beim Loslassen nach langem Drücken liegt das Blatt schon unter dem Finger: Dieser eine Klick zählt nicht. */
export function swallowClick() {
  const stop = e => { e.preventDefault(); e.stopPropagation(); };
  const done = () => setTimeout(() => document.removeEventListener('click', stop, true), 60);
  document.addEventListener('click', stop, true);
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, done, { once: true, capture: true });
}
