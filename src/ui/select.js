// Several messages at once: tapping selects, the header shows what can be done with them.
import { copyText, h, icon, iconBtn } from './dom.js';
import { canCopy, copyPhoto } from './files.js';
import { canForward, forward } from './forward.js';
import { t, tn } from './lang.js';
import { askRemove } from './message-actions.js';
import { mayLoad } from './viewer.js';

/** albumOf(msg): the images of the same tile; closed(): header and footer as before again */
export function createSelect({ ctx, id, root, head, foot, timeline, albumOf, closed }) {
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
  const trash = iconBtn('trash', t('Delete'), () => askRemove(m, chosen(), stop));

  /** Which messages does this spot mean? In a tile the image under the finger, “+n” stands for all the others. */
  function idsAt(el, cell) {
    const msg = m.message(el.dataset.id.replace('+', ''));
    if (!msg || msg.type === 'love') return [];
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
    copy.disabled = !photo(list) && !list.some(x => x.type === 'text' && !x.deleted); copy.title = photo(list) ? t('Copy photo') : t('Copy text'); copy.setAttribute('aria-label', copy.title); send.disabled = !list.some(canForward); trash.disabled = !list.length;
  }
  function onClick(e) {
    if (!self.active) return;
    e.preventDefault(); e.stopPropagation();
    const el = e.target.closest?.('.msg[data-id]');
    if (el) toggle(idsAt(el, e.target.closest('.album-cell[data-item]')));
  }
  const onPop = () => end(), onKey = e => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.preventDefault(); stop(); } };
  function start(ids) {
    picked.clear(); ids.forEach(x => picked.add(x));
    if (!self.active) {
      self.active = true; root.classList.add('selecting'); foot.hidden = true; document.activeElement?.blur();
      head.replaceChildren(iconBtn('close', t('Stop selecting'), stop), h('div', { class: 'title' }, count), copy, send, trash);
      history.pushState({ inside: true, picking: true }, ''); window.addEventListener('popstate', onPop); document.addEventListener('keydown', onKey); // “Back” only ends the selection
    }
    mark();
  }
  function end() { if (!self.active) return; destroy(); self.active = false; picked.clear(); root.classList.remove('selecting'); foot.hidden = false; mark(); closed(); }
  function stop() { end(); if (history.state?.picking) history.back(); }
  function destroy() { window.removeEventListener('popstate', onPop); document.removeEventListener('keydown', onKey); }
  timeline.addEventListener('click', onClick, true);
  return self;
}
