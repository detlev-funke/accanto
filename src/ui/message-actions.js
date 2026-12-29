// Was man mit einer Nachricht tun kann: Blatt mit Aktionen, dazu die Gesten (lang drücken, wischen).
import { avatar, copyText, h, icon, menuSheet, sheet, toast } from './dom.js';
import { isPlain, reached, todoText } from './bubble.js';
import { emojiPanel } from './emoji-picker.js';
import { canForward, forward } from './forward.js';
import { inGallery, saveFile } from './files.js';
import { t, tn } from './lang.js';
import { canWrite, write } from './said.js';

const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

/** on: { reply(msg), edit(msg), togglePlain(msg) } */
export function openActions(view, msg, on) {
  const { m, ctx } = view, mine = msg.reactions[m.me.pubkey];
  const react = emoji => { menu.close(); m.react(msg.id, emoji === mine ? null : emoji).catch(e => toast(t(e.message))); };
  const head = !msg.deleted && h('div', { class: 'quick' },
    QUICK.map(e => h('button', { type: 'button', 'aria-label': t('React with {emoji}', { emoji: e }), 'aria-pressed': String(e === mine), onclick: () => react(e) }, e)),
    h('button', { type: 'button', class: 'quick-more', 'aria-label': t('Choose another emoji'), onclick: () => { menu.close(); pickReaction(react); } }, icon('plus')));
  const text = msg.type === 'text' && !msg.deleted;
  const menu = menuSheet([
    !msg.deleted && { icon: 'reply', label: t('Reply'), run: () => on.reply(msg) },
    canForward(msg) && { icon: 'forward', label: t('Forward'), run: () => forward(ctx, [msg]) },
    text && { icon: 'copy', label: t('Copy text'), run: () => copyText(msg.text) },
    !msg.deleted && { icon: 'todo', label: t('Save as to-do'), run: () => m.addTodo({ text: todoText(msg, m), from: { conv: msg.conv, id: msg.id } }).then(() => toast(t('It’s on your to-do list')), e => toast(t(e.message))) },
    text && msg.mine && { icon: 'edit', label: t('Edit'), run: () => on.edit(msg) },
    text && msg.style && { icon: 'style', label: isPlain(view, msg) ? t('Show style') : t('Read plainly'), run: () => view.togglePlain(msg) },
    msg.said && { icon: 'copy', label: t('Copy text'), run: () => copyText(msg.said) },
    canWrite(msg) && { icon: 'edit', label: t('As text'), run: () => write(ctx, msg) },
    msg.file && !inGallery(ctx, msg) && { icon: 'download', label: { image: t('Save photo'), audio: t('Save recording'), file: t('Save file') }[msg.type], run: () => saveFile(ctx, msg) },
    view.group && Object.keys(msg.got ?? {}).length > 0 && !msg.deleted && { icon: 'checks', label: t('Who has read it?'), run: () => showReached(m, msg) },
    msg.status === 'failed' && { icon: 'retry', label: t('Send again'), run: () => m.retry() },
    { icon: 'check', label: t('Select'), run: () => view.select([msg]) },
    { icon: 'trash', label: t('Delete'), danger: true, run: () => askRemove(m, msg) },
  ], { head });
  menu.el.setAttribute('aria-label', t('Message'));
}

function showReached(m, msg) {
  const { peers, level } = reached(msg, m);
  sheet(h('div', { class: 'rows' }, peers.toSorted((a, b) => level(b) - level(a)).map(p => h('div', { class: 'row' }, avatar(p, m.displayName(p), { small: true }), h('span', { class: 'grow ellipsis' }, m.displayName(p)),
    h('span', { class: 'muted small' }, [t('Not delivered yet'), t('Delivered'), t('Read')][level(p)])))), { title: t('Read by') });
}

function pickReaction(react) {
  const s = sheet(emojiPanel(e => { s.close(); react(e); }), { title: t('React') });
}

/** list: eine Nachricht oder mehrere; done: danach, nicht beim Abbrechen */
export function askRemove(m, list, done) {
  const msgs = [list].flat();
  const remove = (everyone, trace = true) => async () => {
    s.close();
    try { for (const x of msgs) if (!everyone || !trace || !x.deleted) await m.remove(x.id, { everyone, trace }); } catch (e) { toast(t(e.message)); }
    done?.();
  };
  const mine = msgs.every(x => x.mine), all = mine && msgs.some(x => !x.deleted);
  const s = sheet(h('div', { class: 'stack' },
    h('p', { class: 'muted' }, all ? t('Taking it back removes it for everyone and leaves nothing behind in the chat. If you delete it, everyone sees “Message deleted”. Of course, anyone who already read or copied it still has that.')
      : mine ? t('Taking it back also removes the “Message deleted” note for everyone.') : msgs.length > 1 ? t('They only disappear from this device. Everyone else can still see them.') : t('It only disappears from this device. Everyone else can still see it.')),
    mine && h('button', { class: 'btn wide danger', onclick: remove(true, false) }, t('Take back')),
    all && h('button', { class: 'btn wide danger', onclick: remove(true) }, t('Delete for everyone')),
    h('button', { class: `btn wide ${mine ? '' : 'danger'}`, onclick: remove(false) }, t('Delete just for me')),
    h('button', { class: 'btn wide', onclick: () => s.close() }, t('Cancel'))), { title: msgs.length < 2 ? t('Delete message?') : done ? tn(msgs.length, 'Delete {n} message?', 'Delete {n} messages?') : t('Delete all photos?') });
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
    if (!el || root.closest('.selecting') || e.pointerType === 'mouse' || e.target.closest('input')) return;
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
