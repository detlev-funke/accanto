// Map with dots on it. It is drawn on a canvas slightly larger than the visible part: when panning, the canvas moves along until it is redrawn.
import { SIZE, cover, frame, metresPerPixel, project, unproject } from '../core/tiles.js';
import { h } from './dom.js';
import { num, t } from './lang.js';
import { COLORS, paint, write } from './map-paint.js';
import { supply } from './map-tiles.js';

const MIN = 1, MAX = 18.5, CLOSE = 16, EDGE = 80, DENSE = 2.5, GLIDE = 350, APART = 30;
const calm = matchMedia('(prefers-reduced-motion: reduce)'), dark = matchMedia('(prefers-color-scheme: dark)');
const NICE = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000, 1_000_000, 2_000_000];
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x)), ease = k => 1 - (1 - k) ** 3, mix = (a, b, k) => a + (b - a) * k;

/** Hand the place over to a map outside. Only whoever taps it tells that service which place it is. */
export const mapLinks = ({ lat, lon }) => { const at = [lat, lon].map(x => x.toFixed(6)); return h('div', { class: 'map-links' }, [['Google Maps', `https://www.google.com/maps/search/?api=1&query=${at.join('%2C')}`], ['OpenStreetMap', `https://www.openstreetmap.org/?mlat=${at[0]}&mlon=${at[1]}#map=16/${at.join('/')}`]].map(([name, href]) => h('a', { class: 'btn', href, target: '_blank', rel: 'noopener noreferrer' }, name))); };

/** still: view only, for example in a message. onmove(true): someone moved it themselves, it no longer follows; fit() follows again.
 *  set([{ id, el, lat, lon, acc, stale, trail, ink }]): the map centres el on the location, trail [{ lat, lon }] is drawn as a line to it in the colour ink. Without dots it loads nothing. */
export function createMap({ label = '', still = false, onmove = () => {} } = {}) {
  const canvas = h('canvas', { 'aria-hidden': 'true' }), ctx = canvas.getContext('2d', { alpha: false }), pins = h('div', { class: 'map-pins' }), probe = h('i', { hidden: true });
  const bar = h('span', { class: 'map-scale', 'aria-hidden': 'true' }), out = (href, text) => still ? h('span', {}, text) : h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
  const credits = h('small', { class: 'map-credits' }, out('https://openfreemap.org', 'OpenFreeMap'), ' ', out('https://www.openmaptiles.org/', '© OpenMapTiles'), ' ', out('https://www.openstreetmap.org/copyright', '© OpenStreetMap'));
  const el = h('div', { class: `map ${still ? 'still' : ''}`, role: still ? 'img' : 'application', 'aria-label': label || t('Map'), ...(!still && { tabindex: '0' }) }, canvas, pins, bar, credits, probe);
  const edge = still ? 0 : EDGE, dots = new Map();
  let width = 0, height = 0, cam = null, shot = null, colors = null, family = '', dirty = true, follow = true, glide = null, held = false, seen = !still, request = 0, cost = 0, last = 0, before = 0, closed = false;
  const store = supply(() => { dirty = true; soon(); });
  const world = zoom => SIZE * 2 ** zoom, soon = () => { if (!closed) request ||= requestAnimationFrame(step); };

  // --- Drawing ---
  const inks = new Map();
  function tune() { inks.clear(); const c = {}, style = getComputedStyle(probe); for (const k of COLORS) { probe.style.setProperty('color', `var(--map-${k})`); c[k] = style.color; } colors = c; family = style.fontFamily; dirty = true; soon(); }
  function draw() {
    const w = width + 2 * edge, high = height + 2 * edge, dpr = Math.min(DENSE, devicePixelRatio || 1), scale = world(cam.zoom), left = cam.x * scale - w / 2, top = cam.y * scale - high / 2;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(high * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(high * dpr); canvas.style.setProperty('width', `${w}px`); canvas.style.setProperty('height', `${high}px`); }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = colors.land; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const need = cover({ ...cam, width: w, height: high }), labels = [];
    store.want(need);
    for (const n of need) {
      const side = scale / 2 ** n.z, snap = v => Math.round(v * dpr), x0 = snap(n.x * side - left), y0 = snap(n.y * side - top), x1 = snap((n.x + 1) * side - left), y1 = snap((n.y + 1) * side - top), got = store.get(n);
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
      if (!got) { // nothing there yet: fine grid
        ctx.strokeStyle = colors.grid; ctx.lineWidth = dpr; ctx.beginPath();
        for (let i = 0; i < 8; i++) { const gx = x0 + (x1 - x0) * i / 8, gy = y0 + (y1 - y0) * i / 8; ctx.moveTo(gx, y0); ctx.lineTo(gx, y1); ctx.moveTo(x0, gy); ctx.lineTo(x1, gy); }
        ctx.stroke(); ctx.restore(); continue;
      }
      const unit = scale / 2 ** got.z, ox = got.x * unit - left, oy = got.y * unit - top;
      ctx.setTransform(unit * dpr, 0, 0, unit * dpr, ox * dpr, oy * dpr);
      paint(ctx, got.tile, cam.zoom, unit, colors); ctx.restore();
      for (const l of got.tile.labels) {
        if (cam.zoom < l.from || cam.zoom > l.to) continue;
        const r = l.run, x = ox + (r ? (r[0] + r[2]) / 2 : l.x) * unit, y = oy + (r ? (r[1] + r[3]) / 2 : l.y) * unit;
        if (x * dpr >= x0 && x * dpr < x1 && y * dpr >= y0 && y * dpr < y1) labels.push({ label: l, x, y, run: r && [ox + r[0] * unit, oy + r[1] * unit, ox + r[2] * unit, oy + r[3] * unit] });
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    trails(scale, left, top);
    write(ctx, labels, { width: w, height: high, family, colors, zoom: cam.zoom, pins: [...dots.values()].map(d => on(d.to).map(v => v + edge)) });
    shot = { ...cam }; dirty = false;
  }
  /** Trails: light edge, on top the person's colour, a dot at the start */
  function trails(scale, left, top) {
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const { trail, ink, to, pin } of dots.values()) {
      if (!trail?.length) continue;
      if (!inks.has(ink)) { probe.style.setProperty('color', ink); inks.set(ink, getComputedStyle(probe).color); }
      const shift = Math.round(cam.x - to.x); let before = to.x; // from back to front, the shorter way across the date line
      const line = [...trail, to].reverse().map(p => { before = p.x + Math.round(before - p.x); return [(before + shift) * scale - left, p.y * scale - top]; });
      const path = new Path2D(), start = new Path2D(), [sx, sy] = line.at(-1);
      line.forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y)); start.arc(sx, sy, 3.5, 0, 7);
      ctx.globalAlpha = pin.classList.contains('stale') ? .5 : 1;
      ctx.strokeStyle = colors.halo; ctx.lineWidth = 8; ctx.stroke(path);
      ctx.strokeStyle = inks.get(ink); ctx.lineWidth = 4; ctx.stroke(path);
      ctx.fillStyle = colors.land; ctx.fill(start); ctx.lineWidth = 2.5; ctx.stroke(start);
      ctx.globalAlpha = 1;
    }
  }
  function step(now) {
    request = 0;
    if (closed || !cam || !width || !height || !seen) return;
    let moving = held;
    if (last && last === before && now - before > 25 && now - before < 500) cost = Math.max(cost, now - before); // the graphics could not keep up
    before = now;
    if (glide) { const k = clamp((now - glide.at) / GLIDE, 0, 1), e = ease(k); glide.go(e); if (k >= 1) glide = null; else moving = true; }
    for (const d of dots.values()) if (d.move) { const k = clamp((now - d.move.at) / GLIDE, 0, 1), e = ease(k); d.x = mix(d.move.x, d.to.x, e); d.y = mix(d.move.y, d.to.y, e); if (k >= 1) d.move = null; else soon(); }
    if (dirty || !shot || shot.x !== cam.x || shot.y !== cam.y || shot.zoom !== cam.zoom) {
      // If drawing takes long, the canvas at first only follows the hand while moving
      if (!shot || !moving || now - last > (cost < 7 ? 0 : cost * 4)) { const t0 = performance.now(); draw(); cost = performance.now() - t0; last = now; } else soon();
    }
    const k = world(cam.zoom) / world(shot.zoom);
    canvas.style.setProperty('transform', `translate(-50%, -50%) translate(${(shot.x - cam.x) * world(cam.zoom)}px, ${(shot.y - cam.y) * world(cam.zoom)}px) scale(${k})`);
    place(); ruler();
    if (glide) soon();
  }
  /** Pixel of a location, the shorter way across the date line */
  const on = p => { let dx = p.x - cam.x; dx -= Math.round(dx); return [width / 2 + dx * world(cam.zoom), height / 2 + (p.y - cam.y) * world(cam.zoom)]; };
  function place() {
    const list = [...dots.values()].map(d => ({ d, at: on(d) }));
    for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) { // Those on top of each other move apart far enough for both to be seen
      const a = list[i].at, b = list[j].at, gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (gap >= APART) continue;
      const [ux, uy] = gap > 1 ? [(a[0] - b[0]) / gap, (a[1] - b[1]) / gap] : [1, 0], push = (APART - gap) / 2;
      list[i].at = [a[0] + ux * push, a[1] + uy * push]; list[j].at = [b[0] - ux * push, b[1] - uy * push];
    }
    for (const { d, at } of list) {
      const [x, y] = on(d), r = d.acc / metresPerPixel(d.y, cam.zoom);
      d.pin.style.setProperty('transform', `translate(${at[0]}px, ${at[1]}px) translate(-50%, -50%)`);
      d.ring.hidden = !(r > 26 && r < 4 * Math.max(width, height));
      if (!d.ring.hidden) { d.ring.style.setProperty('--d', `${2 * r}px`); d.ring.style.setProperty('transform', `translate(${x}px, ${y}px) translate(-50%, -50%)`); }
    }
  }
  function ruler() {
    const m = metresPerPixel(cam.y, cam.zoom), most = Math.min(110, width / 3), long = NICE.findLast(n => n / m <= most) ?? NICE[0], text = long < 1000 ? num(long, { style: 'unit', unit: 'meter' }) : num(long / 1000, { style: 'unit', unit: 'kilometer' });
    bar.style.setProperty('width', `${long / m}px`); if (bar.textContent !== text) bar.textContent = text;
  }

  // --- View ---
  const tidy = c => { const room = Math.log2(Math.max(width, height, 200) / SIZE); c.zoom = clamp(c.zoom, Math.max(MIN, room), MAX); const half = Math.min(.5, height / 2 / world(c.zoom)); c.y = clamp(c.y, half, 1 - half); c.x -= Math.floor(c.x); return c; };
  function fly(to, smooth = true) {
    to = tidy({ ...to });
    if (!cam || !smooth || calm.matches) { cam = to; glide = null; return soon(); }
    const from = { ...cam }; let dx = to.x - from.x; dx -= Math.round(dx);
    const far = Math.max(Math.abs(dx) * world(from.zoom) / width, Math.abs(to.y - from.y) * world(from.zoom) / height);
    if (far > 4) { cam = to; glide = null; return soon(); }
    glide = { at: performance.now(), go: k => { cam = k >= 1 ? to : tidy({ x: from.x + dx * k, y: mix(from.y, to.y, k), zoom: mix(from.zoom, to.zoom, k) }); } }; soon();
  }
  /** While following, the view stays still as long as everyone can be seen well. */
  function chase(force) {
    if (!dots.size || !width || !height) return;
    const pad = still ? 34 : Math.min(72, width / 5, height / 5), first = dots.values().next().value.to, points = [...dots.values()].map(({ to }) => ({ x: to.x - Math.round(to.x - first.x), y: to.y }));
    const best = frame(points, { width, height, pad, max: points.length > 1 ? CLOSE + .5 : CLOSE - .5 });
    if (!force && cam && !glide) {
      const scale = world(cam.zoom), out = points.some(p => { let dx = p.x - cam.x; dx -= Math.round(dx); return Math.abs(dx * scale) > width / 2 - pad * .7 || Math.abs((p.y - cam.y) * scale) > height / 2 - pad * .7; });
      if (!out && best.zoom - cam.zoom < .8) return;
    }
    fly(best, !force || !!cam);
  }
  const own = () => { glide = null; if (follow) { follow = false; onmove(true); } };
  /** Zooms so that the pixel (x, y) stays in place. */
  function about(x, y, zoom, smooth) {
    if (!cam) return;
    zoom = clamp(zoom, MIN, MAX);
    const a = world(cam.zoom), b = world(zoom), px = x - width / 2, py = y - height / 2;
    fly({ x: cam.x + px / a - px / b, y: cam.y + py / a - py / b, zoom }, smooth);
  }

  const resize = new ResizeObserver(([{ contentRect: r }]) => { if (r.width === width && r.height === height) return; width = r.width; height = r.height; dirty = true; if (!width || !height) return; if (follow) { const had = cam; cam = null; chase(true); cam ??= had; } else if (cam) tidy(cam); soon(); });
  const look = new MutationObserver(tune), sight = still && new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) soon(); }, { rootMargin: '200px' });
  resize.observe(el); look.observe(document.documentElement, { attributes: true, attributeFilter: ['data-look', 'class'] }); dark.addEventListener('change', tune); if (sight) sight.observe(el);
  const arrive = () => { if (el.isConnected) tune(); else if (!closed) requestAnimationFrame(arrive); };
  requestAnimationFrame(arrive);

  if (!still) {
    const fingers = new Map(); let tap = null, travelled = 0;
    const local = e => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, middle = () => { const p = [...fingers.values()].slice(0, 2); return { x: (p[0][0] + p.at(-1)[0]) / 2, y: (p[0][1] + p.at(-1)[1]) / 2, far: Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]) }; };
    el.addEventListener('pointerdown', e => {
      if (e.button || e.target.closest('a')) return;
      fingers.set(e.pointerId, local(e)); el.setPointerCapture(e.pointerId); held = true; if (fingers.size === 1) travelled = 0; else travelled = 99;
    });
    el.addEventListener('pointermove', e => {
      if (!fingers.has(e.pointerId) || !cam) return;
      const was = fingers.get(e.pointerId), old = middle(); fingers.set(e.pointerId, local(e)); const now = middle();
      if (travelled < 6 && (travelled = Math.hypot(now.x - old.x, now.y - old.y)) < 6) { fingers.set(e.pointerId, was); return; } // a tap wobbles
      own();
      const zoom = clamp(cam.zoom + (old.far > 10 && now.far > 10 ? Math.log2(now.far / old.far) : 0), MIN, MAX), a = world(cam.zoom), b = world(zoom);
      cam = tidy({ x: cam.x + (old.x - width / 2) / a - (now.x - width / 2) / b, y: cam.y + (old.y - height / 2) / a - (now.y - height / 2) / b, zoom }); soon();
    });
    const up = e => {
      if (!fingers.delete(e.pointerId)) return;
      held = fingers.size > 0; soon();
      if (held || e.type !== 'pointerup' || travelled >= 6) { if (!held) tap = null; return; }
      const [x, y] = local(e);
      if (tap && e.timeStamp - tap.at < 320 && Math.hypot(tap.x - x, tap.y - y) < 32) { tap = null; own(); about(x, y, Math.round(cam.zoom + 1.1), true); } else tap = { at: e.timeStamp, x, y };
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    let rest = null;
    el.addEventListener('wheel', e => { e.preventDefault(); if (!cam) return; own(); held = true; clearTimeout(rest); rest = setTimeout(() => { held = fingers.size > 0; soon(); }, 120); const [x, y] = local(e); about(x, y, cam.zoom - clamp(e.deltaY * (e.deltaMode ? 20 : 1) * (e.ctrlKey ? .012 : .004), -.6, .6), false); }, { passive: false });
    el.addEventListener('keydown', e => {
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!cam || e.ctrlKey || e.metaKey || e.altKey || !(way || ['+', '=', '-', '0'].includes(e.key))) return;
      e.preventDefault();
      if (e.key === '0') return map.fit();
      if (!way) return map.zoom(e.key === '-' ? -1 : 1);
      own(); fly({ x: cam.x + way[0] * 90 / world(cam.zoom), y: cam.y + way[1] * 90 / world(cam.zoom), zoom: cam.zoom });
    });
  }

  const map = {
    el,
    set(points) {
      const now = performance.now();
      for (const [id, d] of dots) if (!points.some(p => p.id === id)) { d.pin.remove(); d.ring.remove(); dots.delete(id); }
      for (const p of points) {
        const to = project(p); let d = dots.get(p.id);
        if (!d) { d = { ...to, to, pin: h('div', { class: 'map-pin' }), ring: h('div', { class: 'map-ring', hidden: true }) }; dots.set(p.id, d); pins.prepend(d.ring); pins.append(d.pin); }
        else if (d.to.x !== to.x || d.to.y !== to.y) { const near = cam && Math.hypot(to.x - d.x, to.y - d.y) * world(cam.zoom) < 400; if (near && !calm.matches) d.move = { x: d.x, y: d.y, at: now }; else { Object.assign(d, to); d.move = null; } d.to = to; }
        if (d.pin.firstChild !== p.el) d.pin.replaceChildren(p.el);
        const way = p.trail?.length ? `${p.trail.length} ${p.ink} ${p.stale} ${to.x} ${to.y}` : '';
        if (d.way !== way) { Object.assign(d, { way, ink: p.ink, trail: p.trail?.map(project) }); dirty = true; }
        d.acc = Math.max(0, Number(p.acc) || 0); for (const x of [d.pin, d.ring]) x.classList.toggle('stale', !!p.stale);
      }
      if (follow) chase(!cam);
      soon();
    },
    /** Where the middle of the map is, and going there without a dot */
    middle: () => cam && unproject(cam), look(place, zoom) { follow = false; fly({ ...project(place), zoom }, !!cam && width > 0); },
    fit() { if (!follow) { follow = true; onmove(false); } chase(true); },
    zoom(by) { if (cam) { own(); about(width / 2, height / 2, (glide ? Math.round(cam.zoom) : cam.zoom) + by, true); } },
    destroy() { closed = true; cancelAnimationFrame(request); store.close(); resize.disconnect(); look.disconnect(); if (sight) sight.disconnect(); dark.removeEventListener('change', tune); el.remove(); },
  };
  return map;
}
