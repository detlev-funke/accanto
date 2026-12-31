// Several messages at once: tapping selects, the header shows what can be done with them.
import { copyText, h, icon, iconBtn, isNote } from './dom.js';
import { canCopy, copyPhoto } from './files.js';
import { canForward, forward } from './forward.js';
import { t, tn } from './lang.js';
import { askRemove } from './message-actions.js';
import { canTag, tagSheet } from './tagging.js';
import { mayLoad } from './viewer.js';

const EDGE = 30;
/** may(): is selecting possible right now? begin(ids): start it from outside; albumOf(msg): the images of the same tile; closed(): header and footer as before again */
export function createSelect({ ctx, id, root, head, foot, scroller, timeline, albumOf, may, begin, closed }) {
  const { m } = ctx, self = { active: false, start, mark, destroy }, picked = new Set();
  const chosen = () => [...picked].map(x => m.message(x)).filter(Boolean).sort((a, b) => a.ts - b.ts);
  const count = h('h1', { class: 'ellipsis', role: 'status' });
  /** Exactly one photo: that one goes onto the clipboard, otherwise the texts */
  const photo = list => list.length === 1 && canCopy(ctx, list[0]) && mayLoad(ctx, list[0]) && list[0];
  const copy = iconBtn('copy', t('Copy text'), async () => {
    const one = photo(chosen()); if (one) { await copyPhoto(ctx, one); return stop(); }
    const list = chosen().filter(x => x.type === 'text' && !x.deleted), several = new Set(list.map(x => x.from)).size > 1;
    await copyText(list.map(x => several ? `${x.mine ? t('You') : m.displayName(x.from)}: ${x.text}` : x.text).join(several ? '\n' : '\n\n')); stop();
  });
  const send = iconBtn('forward', t('Forward'), () => forward(ctx, chosen(), conv => conv && conv !== id ? ctx.go(`chat/${conv}`, { replace: true }) : stop()));
  const label = iconBtn('hash', t('Tags'), () => tagSheet(m, id, chosen(), stop));
  const trash = iconBtn('trash', t('Delete'), () => askRemove(m, chosen(), stop));

  /** Which messages does this spot mean? In a tile the image under the finger, “+n” stands for all the others. */
  function idsAt(el, cell) {
    const msg = m.message(el.dataset.id.replace('+', ''));
    if (!msg || isNote(msg)) return [];
    if (el.dataset.id[0] !== '+') return [msg.id];
    const all = albumOf(msg).filter(x => !x.deleted).map(x => x.id), at = cell ? all.indexOf(cell.dataset.item) : -1;
    return at < 0 ? all : cell.querySelector('.album-more') ? all.slice(at) : [all[at]];
  }
  function toggle(ids) { const on = ids.every(x => picked.has(x)); for (const x of ids) if (on) picked.delete(x); else picked.add(x); mark(); }
  /** Ticks on everything currently shown; also after every redraw */
  function mark() {
    for (const x of picked) if (!m.message(x)) picked.delete(x);
    for (const el of timeline.querySelectorAll('.msg[data-id]')) {
      let tick = el.querySelector(':scope > .select-tick');
      const ids = self.active ? idsAt(el) : [];
      if (!ids.length) { tick?.remove(); el.classList.remove('picked'); continue; }
      const n = ids.filter(x => picked.has(x)).length;
      if (!tick) el.prepend(tick = h('button', { type: 'button', class: 'select-tick', role: 'checkbox', 'aria-label': t('Select') }, h('span', { class: 'tick' }, icon('check'))));
      tick.setAttribute('aria-checked', !n ? 'false' : n === ids.length ? 'true' : 'mixed'); el.classList.toggle('picked', n === ids.length);
      for (const cell of el.querySelectorAll('.album-cell[data-item]')) cell.classList.toggle('picked', idsAt(el, cell).every(x => picked.has(x)));
    }
    if (!self.active) return timeline.querySelectorAll('.album-cell.picked').forEach(x => x.classList.remove('picked'));
    const list = chosen();
    count.replaceChildren(h('span', { 'aria-hidden': 'true' }, String(list.length)), h('span', { class: 'visually-hidden' }, tn(list.length, '{n} selected', '{n} selected')));
    copy.disabled = !photo(list) && !list.some(x => x.type === 'text' && !x.deleted); copy.title = photo(list) ? t('Copy photo') : t('Copy text'); copy.setAttribute('aria-label', copy.title); send.disabled = !list.some(canForward); label.disabled = !list.some(canTag); trash.disabled = !list.length;
  }
  function onClick(e) {
    if (!self.active) return;
    e.preventDefault(); e.stopPropagation();
    if (dragged) { dragged = false; return; }
    const el = e.target.closest?.('.msg[data-id]') ?? (atEdge(e) ? rowAt(e.clientY) : null);
    if (!el) return;
    if (e.shiftKey && anchor) { getSelection().removeAllRanges(); return range(anchor, el, picked, true); }
    anchor = el.dataset.id; toggle(idsAt(el, e.target.closest('.album-cell[data-item]')));
  }

  // --- The left edge: a tap there starts selecting, dragging along it takes everything in between, Shift does the same with the mouse. ---
  let anchor = '', drag = null, dragged = false;
  const rowsNow = () => [...timeline.querySelectorAll('.msg[data-id]')].filter(el => idsAt(el).length);
  const atEdge = e => e.clientX < timeline.getBoundingClientRect().left + EDGE && !e.target.closest('a, button:not(.select-tick), input');
  const rowAt = y => rowsNow().find(el => { const r = el.getBoundingClientRect(); return y >= r.top - 5 && y <= r.bottom + 5; });
  /** Everything from one row to the other, on top of what was there before */
  function range(from, to, before, on) {
    const all = rowsNow(), a = all.findIndex(el => el.dataset.id === from), b = all.indexOf(to), next = new Set(before);
    if (a < 0 || b < 0) return;
    for (const x of all.slice(Math.min(a, b), Math.max(a, b) + 1).flatMap(el => idsAt(el))) if (on) next.add(x); else next.delete(x);
    picked.clear(); next.forEach(x => picked.add(x)); mark();
  }
  function onDown(e) {
    dragged = false; drag = null;
    if (e.button || !atEdge(e) || !(self.active ? e.target.closest('.select-tick') || e.pointerType === 'mouse' : e.pointerType === 'mouse')) return;
    const el = rowAt(e.clientY); if (el) drag = { from: el.dataset.id, y: e.clientY, id: e.pointerId, before: new Set(picked), on: !idsAt(el).every(x => picked.has(x)) };
  }
  function onMove(e) {
    if (e.pointerType === 'mouse' && !drag) edge(!self.active && atEdge(e) ? rowAt(e.clientY) : null);
    if (drag?.id !== e.pointerId || (!dragged && Math.abs(e.clientY - drag.y) < 8)) return;
    if (!dragged) { dragged = true; edge(null); scroller.setPointerCapture(e.pointerId); if (!self.active) start([]); anchor = drag.from; }
    const box = scroller.getBoundingClientRect(), up = box.top + 48 - e.clientY, down = e.clientY - box.bottom + 48;
    if (up > 0 || down > 0) scroller.scrollBy(0, down > 0 ? down / 3 : -up / 3);
    const to = rowAt(e.clientY); if (to) range(drag.from, to, drag.before, drag.on);
  }
  const onUp = () => { drag = null; };
  /** With the mouse, an empty tick shows that something can be selected here. */
  let shown = null; const edge = el => { if (shown === el) return; shown?.classList.remove('edge'); (shown = el)?.classList.add('edge'); };
  function onEdge(e) {
    if (self.active || !atEdge(e) || !getSelection().isCollapsed || !may()) return;
    const el = rowAt(e.clientY); if (!el) return;
    e.preventDefault(); e.stopImmediatePropagation(); edge(null); anchor = el.dataset.id; begin(idsAt(el));
  }
  const onPop = () => end(), onKey = e => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.preventDefault(); stop(); } };
  function start(ids) {
    picked.clear(); ids.forEach(x => picked.add(x));
    if (!self.active) {
      self.active = true; root.classList.add('selecting'); foot.inert = true; foot.style.visibility = 'hidden'; document.activeElement?.blur(); // the footer keeps its place, otherwise the messages would slide away under the finger
      head.replaceChildren(iconBtn('close', t('Stop selecting'), stop), h('div', { class: 'title' }, count), copy, send, m.uses('tags') ? label : '', trash);
      history.pushState({ inside: true, picking: true }, ''); window.addEventListener('popstate', onPop); document.addEventListener('keydown', onKey); // “Back” only ends the selection
    }
    mark();
  }
  function end() { if (!self.active) return; destroy(); self.active = false; picked.clear(); root.classList.remove('selecting'); foot.inert = false; foot.style.visibility = ''; mark(); closed(); }
  function stop() { end(); if (history.state?.picking) history.back(); }
  function destroy() { window.removeEventListener('popstate', onPop); document.removeEventListener('keydown', onKey); }
  scroller.addEventListener('click', onEdge, true); scroller.addEventListener('click', onClick, true);
  scroller.addEventListener('pointerdown', onDown); scroller.addEventListener('mousedown', e => { if (drag) e.preventDefault(); }); scroller.addEventListener('pointermove', onMove); scroller.addEventListener('pointerup', onUp); scroller.addEventListener('pointercancel', onUp); scroller.addEventListener('pointerleave', () => edge(null));
  return self;
}
