// What can be done with a message: sheet with actions, plus the gestures (long press, swipe).
import { APPS } from '../core/past.js';
import { avatar, copyText, fmtDay, fmtTime, h, icon, menuSheet, sheet, toast } from './dom.js';
import { isPlain, reached, todoText } from './bubble.js';
import { canForward, canShare, forward, shareOut } from './forward.js';
import { canCopy, canOpen, copyPhoto, inGallery, isThere, openFile, saveFile } from './files.js';
import { dropExpense } from './expenses.js';
import { num, t, tn } from './lang.js';
import { pinItems } from './pins.js';
import { quickRow } from './quick.js';
import { canWrite, write } from './said.js';
import { canTag, tagSheet } from './tagging.js';
import { newTask } from './tasks.js';
import { translateItem } from './translate.js';
import { mayLoad } from './viewer.js';

/** on: { reply(msg), edit(msg), togglePlain(msg) } */
export function openActions(view, msg, on) {
  const { m, ctx } = view;
  const head = !msg.deleted && [!msg.took && quickRow(m, msg, () => menu.close()), delivery(m, [msg])];
  const text = msg.type === 'text' && !msg.deleted;
  const menu = menuSheet([
    !msg.deleted && { icon: 'reply', label: t('Reply'), run: () => on.reply(msg) },
    canForward(msg) && { icon: 'forward', label: t('Forward'), run: () => forward(ctx, [msg]) },
    canShare(ctx, msg) && { icon: 'share', label: t('Share'), run: () => shareOut(ctx, [msg]) },
    canCopy(ctx, msg) && mayLoad(ctx, msg) && { icon: 'copy', label: t('Copy photo'), run: () => copyPhoto(ctx, msg) },
    text && { icon: 'copy', label: t('Copy text'), run: () => copyText(msg.text) },
    translateItem(ctx, msg),
    m.uses('todos') && !msg.deleted && { icon: 'todo', label: t('Save as to-do'), run: () => m.addTodo({ text: todoText(msg, m), from: { conv: msg.conv, id: msg.id } }).then(() => toast(t('It’s on your to-do list')), e => toast(t(e.message))) },
    m.uses('tasks') && msg.type !== 'task' && !msg.deleted && !msg.took && msg.conv !== m.me.pubkey && { icon: 'tasks', label: t('Make it a shared task'), run: () => newTask(ctx, msg.conv, { title: todoText(msg, m).replace(/\s+/g, ' ').slice(0, 300) }, { replyTo: msg.id }) },
    m.uses('tags') && canTag(msg) && { icon: 'hash', label: t('Tags'), run: () => tagSheet(m, msg.conv, [msg]) },
    ...pinItems(m, msg),
    text && msg.mine && !msg.took && { icon: 'edit', label: t('Edit'), run: () => on.edit(msg) },
    text && msg.style && { icon: 'style', label: isPlain(view, msg) ? t('Show style') : t('Read plainly'), run: () => view.togglePlain(msg) },
    msg.said && { icon: 'copy', label: t('Copy text'), run: () => copyText(msg.said) },
    canWrite(msg) && { icon: 'edit', label: t('As text'), run: () => write(ctx, msg) },
    canOpen(ctx, msg) && { icon: 'file', label: t('Open'), run: () => openFile(ctx, msg) },
    msg.file && isThere(msg) && !inGallery(ctx, msg) && { icon: 'download', label: { image: t('Save photo'), audio: t('Save recording'), file: t('Save file') }[msg.type], run: () => saveFile(ctx, msg) },
    view.group && msg.mine && !msg.took && !msg.deleted && reached(msg, m).peers.some(reached(msg, m).level) && { icon: 'checks', label: t('Who has read it?'), run: () => showReached(m, msg) },
    msg.status === 'failed' && { icon: 'retry', label: t('Send again'), run: () => m.retry() },
    { icon: 'check', label: t('Select'), run: () => view.select([msg]) },
    counts(m, msg) ? msg.mine && { icon: 'trash', label: t('Delete'), danger: true, run: () => dropExpense(m, msg.id) } : { icon: 'trash', label: t('Delete'), danger: true, run: () => askRemove(m, msg) },
  ], { head });
  menu.el.setAttribute('aria-label', t('Message'));
}

/** When was that? Before today the day is included; without a value (older messages) nothing. */
const moment = ts => !ts ? '' : new Date(ts * 1000).toDateString() === new Date().toDateString() ? fmtTime(ts) : `${fmtDay(ts)}, ${fmtTime(ts)}`;

/** [delivered, read] or []. Whoever reads at once only acknowledges reading; then both happened within a few seconds. */
const timesOf = (msg, p) => { const [come, seen] = msg.gotAt?.[p] ?? []; return [come || seen, seen]; };

/** Sent, delivered, read and every edit. In groups: by how many, showReached shows the times per person. */
export function delivery(m, msgs) {
  const msg = msgs.at(-1), rows = [], add = (sign, label, value, cls = '') => rows.push(h('div', { class: `delivery-step ${cls}` }, icon(sign), h('span', {}, h('b', {}, label), value && h('span', { class: 'block' }, value))));
  if (msg.took) add('archive', t('Brought over from {app}', { app: APPS[msg.took] }), moment(msg.ts)); else if (msg.status === 'pending') add(...(msg.porters ? ['near', t('On its way with phones nearby')] : ['clock', t('Sending')]), moment(msg.ts)); else if (msg.status === 'failed') add('warn', t('Not delivered'), moment(msg.ts)); else add('check', t('Sent'), moment(msg.ts));
  if (msg.air) add('near', msg.air > 1 ? t('Passed on over Bluetooth') : t('Over Bluetooth'));
  if (msg.mine && !msg.took && msg.conv !== m.me.pubkey) for (const [n, label] of [[1, t('Delivered')], [2, t('Read')]]) {
    const all = msgs.map(x => reached(x, m)), { peers } = all[0], count = peers.filter(p => all.every(x => x.level(p) >= n)).length;
    if (!count) continue;
    const times = msgs.map(x => timesOf(x, peers[0])[n - 1]);
    if (peers.length > 1) add('checks', label, t('{n} of {all}', { n: num(count), all: num(peers.length) }), n > 1 ? 'read' : '');
    else if (n > 1 || times.every(Boolean) || all.some(x => x.level(peers[0]) < 2)) add('checks', label, times.every(Boolean) && moment(Math.max(...times)), n > 1 ? 'read' : '');
  }
  const edits = msgs.length === 1 ? m.editTimes(msg.id) : [];
  if (edits.length) add('edit', edits.length > 1 ? `${t('Edited')} (${num(edits.length)})` : t('Edited'), edits.map(ts => h('span', {}, moment(ts))), 'edits');
  return h('div', { class: 'delivery' }, rows);
}

function showReached(m, msg) {
  const { peers, level } = reached(msg, m);
  sheet(h('div', { class: 'rows' }, peers.toSorted((a, b) => level(b) - level(a)).map(p => { const [come, seen] = timesOf(msg, p), line = (label, ts) => h('span', { class: 'block' }, label, ts ? ` ${moment(ts)}` : '');
    return h('div', { class: 'row' }, avatar(p, m.displayName(p), { small: true }), h('span', { class: 'grow ellipsis' }, m.displayName(p)),
      h('span', { class: 'muted small reached-when' }, !level(p) ? t('Not delivered yet') : [(level(p) < 2 || come) && line(t('Delivered'), come), level(p) > 1 && line(t('Read'), seen)])); })), { title: t('Read by') });
}

/** An expense that is part of the sums does not just disappear */
const counts = (m, msg) => !!msg.expense && !msg.deleted && !m.expenseOf(msg).off;
/** list: one message or several; done: afterwards, not on cancel */
export function askRemove(m, list, done) {
  const msgs = [list].flat().filter(x => !counts(m, x)); if (!msgs.length) return toast(t('Expenses count for everyone in the chat. Only whoever entered one can delete it.'), 5000);
  const remove = (everyone, trace = true) => async () => {
    s.close();
    try { for (const x of msgs) if (!everyone || !trace || !x.deleted) await m.remove(x.id, { everyone, trace }); } catch (e) { toast(t(e.message)); }
    done?.();
  };
  const mine = msgs.every(x => x.mine && !x.took), all = mine && msgs.some(x => !x.deleted);
  const s = sheet(h('div', { class: 'stack' },
    h('p', { class: 'muted' }, all ? t('Taking it back removes it for everyone and leaves nothing behind in the chat. If you delete it, everyone sees “Message deleted”. Of course, anyone who already read or copied it still has that.')
      : mine ? t('Taking it back also removes the “Message deleted” note for everyone.') : msgs.length > 1 ? t('They only disappear from this device. Everyone else can still see them.') : t('It only disappears from this device. Everyone else can still see it.')),
    mine && h('button', { class: 'btn wide danger', onclick: remove(true, false) }, t('Take back')),
    all && h('button', { class: 'btn wide danger', onclick: remove(true) }, t('Delete for everyone')),
    h('button', { class: `btn wide ${mine ? '' : 'danger'}`, onclick: remove(false) }, t('Delete just for me')),
    h('button', { class: 'btn wide', onclick: () => s.close() }, t('Cancel'))), { title: msgs.length < 2 ? t('Delete message?') : done ? tn(msgs.length, 'Delete {n} message?', 'Delete {n} messages?') : t('Delete all photos?') });
}

const SWIPE = 56, HOLD = 450;
/** Long press and right click open the actions, swiping right replies. */
export function attachGestures(root, { open, reply }) {
  let press = null, held = false;
  const row = e => e.target.closest?.('.msg[data-id]');
  const itemOf = (e, el) => e.target.closest('[data-item]')?.dataset.item ?? el.dataset.id; // in a tile, the image under the finger counts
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
      // At the far left edge the gesture belongs to the system (Back).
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
    if (held) return e.preventDefault(); // Android reports both after a long press
    // With the mouse, links and selected text keep the browser's menu.
    if (!el || (e.pointerType === 'mouse' && (e.target.closest('a') || !getSelection().isCollapsed))) return;
    e.preventDefault();
    e.pointerType === 'touch' ? openHeld(el, itemOf(e, el)) : open(itemOf(e, el));
  });
  // After swiping, the click underneath should not trigger anything.
  root.addEventListener('click', e => { if (held) { held = false; e.preventDefault(); e.stopPropagation(); } }, true);
}

/** On release after a long press the sheet is already under the finger: this one click does not count. */
export function swallowClick() {
  const stop = e => { e.preventDefault(); e.stopPropagation(); };
  const done = () => setTimeout(() => document.removeEventListener('click', stop, true), 60);
  document.addEventListener('click', stop, true);
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, done, { once: true, capture: true });
  // The browser notices the long press on its own, perhaps only now: it would mark a word wherever the finger is, in the sheet too
  const root = document.documentElement, still = e => e.preventDefault(), free = () => setTimeout(() => { root.classList.remove('holding'); document.removeEventListener('contextmenu', still, true); }, 300);
  root.classList.add('holding'); if (!getSelection().isCollapsed) getSelection().removeAllRanges(); document.addEventListener('contextmenu', still, true);
  for (const type of ['touchend', 'touchcancel', 'pointerup']) window.addEventListener(type, free, { once: true, capture: true });
}
