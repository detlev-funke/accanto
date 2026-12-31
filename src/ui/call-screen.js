// A shared screen in a call: too small to read on a phone, so a tap enlarges the spot, two fingers do it freely, and one finger moves it.
const MOST = 5, STEP = 2.5;

/** box is the tile, film its picture; active() says whether a screen is in it. → reset() */
export function zoomable(box, film, active) {
  let z = { s: 1, x: 0, y: 0 }, from = null, moved = false;
  const points = new Map();
  const set = (s, x, y) => {
    s = Math.min(MOST, Math.max(1, s));
    const lx = box.clientWidth * (s - 1) / 2, ly = box.clientHeight * (s - 1) / 2;
    z = { s, x: Math.min(lx, Math.max(-lx, x)), y: Math.min(ly, Math.max(-ly, y)) };
    film.style.setProperty('transform', s === 1 ? 'none' : `translate(${z.x}px, ${z.y}px) scale(${s})`);
  };
  /** Middle and distance of the fingers, measured from the middle of the tile */
  const hold = () => { const r = box.getBoundingClientRect(), [a, b = a] = [...points.values()]; return { x: (a.x + b.x) / 2 - r.left - r.width / 2, y: (a.y + b.y) / 2 - r.top - r.height / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }; };
  const begin = () => { from = points.size ? { ...z, at: hold() } : null; };
  /** The spot under a stays under b */
  const pull = (s, a, b, was = z) => { const k = Math.min(MOST, Math.max(1, s)) / was.s; set(s, b.x - (a.x - was.x) * k, b.y - (a.y - was.y) * k); };
  box.addEventListener('pointerdown', e => { if (!active() || points.size > 1) return; if (!points.size) moved = false; points.set(e.pointerId, e); box.setPointerCapture(e.pointerId); begin(); });
  box.addEventListener('pointermove', e => {
    if (!points.has(e.pointerId)) return;
    points.set(e.pointerId, e);
    const now = hold(); if (Math.hypot(now.x - from.at.x, now.y - from.at.y) > 6 || points.size > 1) moved = true;
    if (moved) pull(from.at.d && now.d ? from.s * now.d / from.at.d : from.s, from.at, now, from);
  });
  for (const type of ['pointerup', 'pointercancel']) box.addEventListener(type, e => {
    if (!points.has(e.pointerId)) return;
    const at = hold(); points.delete(e.pointerId);
    if (type === 'pointerup' && !moved && !points.size) pull(z.s > 1 ? 1 : STEP, at, at);
    begin();
  });
  box.addEventListener('wheel', e => { if (!active()) return; e.preventDefault(); points.set('wheel', e); const at = hold(); points.delete('wheel'); pull(z.s * Math.exp(-e.deltaY / 400), at, at); }, { passive: false });
  return () => { if (z.s !== 1) set(1, 0, 0); };
}
