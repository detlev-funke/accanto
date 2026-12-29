// Move rows of a list by their handle (.grip), with finger, mouse or arrow keys.

/** moved(from, to) runs once at the end. busy() says whether someone is dragging: do not redraw the list during that time. */
export function sortable(list, moved) {
  let run = null;
  list.addEventListener('pointerdown', e => {
    const grip = e.target.closest('.grip'), rows = [...list.children], from = rows.findIndex(r => r.contains(grip));
    if (!grip || run || e.button || rows.length < 2) return;
    e.preventDefault(); grip.focus({ preventScroll: true }); grip.setPointerCapture(e.pointerId);
    const scroll = list.closest('.scroll'), mids = rows.map(r => r.offsetTop + r.offsetHeight / 2), high = rows[from].offsetHeight;
    run = { grip, rows, from, to: from, y: e.clientY, top: scroll?.scrollTop ?? 0, last: e.clientY };
    list.classList.add('sorting'); rows[from].classList.add('lifted');
    const place = () => {
      const by = run.last - run.y + (scroll?.scrollTop ?? 0) - run.top, at = mids[from] + by;
      run.to = rows.reduce((n, _, i) => i < from && at < mids[i] ? Math.min(n, i) : i > from && at > mids[i] ? Math.max(n, i) : n, from);
      rows.forEach((r, i) => { r.style.transform = i === from ? `translateY(${by}px)` : i > from && i <= run.to ? `translateY(${-high}px)` : i < from && i >= run.to ? `translateY(${high}px)` : ''; });
    };
    // At the edge the page scrolls along
    const roll = () => {
      if (!run) return;
      const box = scroll?.getBoundingClientRect(), step = !box ? 0 : run.last < box.top + 60 ? -7 : run.last > box.bottom - 60 ? 7 : 0;
      if (step) { scroll.scrollTop += step; place(); }
      requestAnimationFrame(roll);
    };
    const move = x => { if (x.pointerId === e.pointerId) { run.last = x.clientY; place(); } };
    const end = x => {
      if (x.pointerId !== e.pointerId) return;
      const { to } = run; run = null;
      for (const [type, fn] of events) grip.removeEventListener(type, fn);
      rows.forEach(r => { r.style.transform = ''; }); list.classList.remove('sorting'); rows[from].classList.remove('lifted');
      if (x.type === 'pointerup' && to !== from) { list.insertBefore(rows[from], rows[to + (to > from ? 1 : 0)] ?? null); grip.focus({ preventScroll: true }); moved(from, to); }
    };
    const events = [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['lostpointercapture', x => run && end(x)]];
    for (const [type, fn] of events) grip.addEventListener(type, fn);
    requestAnimationFrame(roll);
  });
  list.addEventListener('keydown', e => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key], grip = e.target.closest('.grip'), from = [...list.children].findIndex(r => r.contains(grip)), to = from + step;
    if (!step || !grip || run) return;
    e.preventDefault();
    if (to >= 0 && to < list.children.length) moved(from, to);
  });
  return { busy: () => !!run };
}
