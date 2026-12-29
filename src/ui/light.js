// Ring paper: behind the surface a fire moves from one side to the other (--side in glow.css).
// Its light only gets through the letters, as if through cut-out metal. For this a canvas draws the words in their place and stretches them away from the fire.
import { h } from './dom.js';

const PIXELS = 400_000, MOVING = 90_000; // Pixels at rest and while writing
const ROUNDS = 7, KEEP = .71, REACH = .2; // Rays: stretches, brightness per stretch, reach
const FIRE = ['#ffb84a', '#ff8a24', '#ff5208'];
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;
const buffer = document.createElement('canvas'), smear = buffer.getContext('2d');

export function lightThrough(box) {
  const text = box.querySelector('.msg-text'), canvas = h('canvas', { class: 'light', 'aria-hidden': 'true' }), ctx = canvas.getContext('2d');
  if (!text || !ctx) return null;
  box.append(canvas);
  let frame = 0, start = 0;

  function draw() {
    const area = box.getBoundingClientRect();
    if (!area.width || !area.height) return;
    const scale = Math.min(devicePixelRatio, 2, Math.sqrt((frame ? MOVING : PIXELS) / (area.width * area.height)));
    const w = Math.round(area.width * scale), ht = Math.round(area.height * scale);
    if (canvas.width !== w || canvas.height !== ht) { canvas.width = w; canvas.height = ht; }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, ht);
    if (text.classList.contains('glow-wait')) return;
    const css = getComputedStyle(box), value = (name, or) => { const n = parseFloat(css.getPropertyValue(name)); return Number.isFinite(n) ? n : or; };
    const heat = value('--heat', .55), now = performance.now() - start;
    words(ctx, text, area, scale, start ? now : Infinity);

    // Rays: the image is repeatedly stretched away from the fire and added to itself; each round doubles their length.
    const x = w * (.5 - value('--side', -1) * .7), y = ht / 2;
    if (buffer.width !== w || buffer.height !== ht) { buffer.width = w; buffer.height = ht; }
    let from = ctx, to = smear;
    for (let i = 0, s = 1.004; i < ROUNDS; i++, s *= s) {
      to.globalCompositeOperation = 'copy'; to.globalAlpha = KEEP; to.drawImage(from.canvas, 0, 0);
      to.globalCompositeOperation = 'lighter'; to.globalAlpha = KEEP * s ** (-1 / REACH); to.drawImage(from.canvas, x - x * s, y - y * s, w * s, ht * s);
      [from, to] = [to, from];
    }
    if (from !== ctx) { ctx.globalCompositeOperation = 'copy'; ctx.globalAlpha = 1; ctx.drawImage(buffer, 0, 0); }

    // Colour only now, otherwise rounding faint rays distorts the hue: bright near the fire, darker further away
    const ink = box.classList.contains('ink-glut') ? FIRE : Array(3).fill(getComputedStyle(text).color);
    const fire = ctx.createRadialGradient(x, y, 0, x, y, w * 1.15);
    ink.forEach((c, i) => fire.addColorStop([.1, .5, 1][i], c));
    ctx.globalCompositeOperation = 'source-in'; ctx.globalAlpha = 1; ctx.fillStyle = fire; ctx.fillRect(0, 0, w, ht);
    canvas.style.opacity = Math.min(1, heat);
  }

  const loop = () => { frame = requestAnimationFrame(loop); draw(); }; // fewer pixels while moving, which keeps it smooth
  const settle = () => document.fonts.load(getComputedStyle(text).font).catch(() => {}).then(() => { if (!frame) draw(); });
  new ResizeObserver(() => { if (!frame) settle(); }).observe(box);
  return {
    /** Light follows the pen and the fire until stop() leaves the resting glow in place. */
    run() { cancelAnimationFrame(frame); start = performance.now(); loop(); },
    stop() { cancelAnimationFrame(frame); frame = start = 0; draw(); },
  };
}

/** Draws all words exactly where the browser has placed them; those not written yet are missing. */
function words(ctx, text, area, scale, now) {
  const range = document.createRange(), walk = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic';
  for (let node; (node = walk.nextNode());) {
    const style = getComputedStyle(node.parentElement), size = parseFloat(style.fontSize);
    const font = px => `${style.fontStyle} ${style.fontWeight} ${px}px ${style.fontFamily}`;
    ctx.font = font(size);
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ctx.measureText('x');
    const { at, time } = node.parentElement.closest('.glow-word')?.pen ?? { at: 0, time: 1 };
    const done = Math.min(1, (now - at - 80) / time); // just behind the pen
    if (done <= 0) continue;
    for (const { 0: word, index } of node.data.matchAll(/\S+/g)) {
      if (EMOJI.test(word)) continue;
      for (const [from, to] of lines(range, node, index, index + word.length)) {
        range.setStart(node, from); range.setEnd(node, to);
        const r = range.getBoundingClientRect();
        if (r.bottom < area.top || r.top > area.bottom) continue;
        const zoom = r.height / (up + down) * scale, x = (r.left - area.left) * scale, y = (r.top - area.top) * scale;
        ctx.save();
        if (done < 1) { ctx.beginPath(); ctx.rect(x - size * zoom, 0, size * zoom + r.width * scale * done, ctx.canvas.height); ctx.clip(); }
        ctx.font = font(size * zoom); ctx.fillText(node.data.slice(from, to), x, y + up * zoom);
        ctx.restore();
      }
    }
  }
}

/** Overlong words wrap in the middle: pieces per line. */
function lines(range, node, from, to) {
  range.setStart(node, from); range.setEnd(node, to);
  if (range.getClientRects().length < 2) return [[from, to]];
  const parts = [];
  for (let i = from, top; i < to; i++) {
    range.setStart(node, i); range.setEnd(node, i + 1);
    const y = Math.round(range.getBoundingClientRect().top);
    if (y === top) parts.at(-1)[1] = i + 1; else { parts.push([i, i + 1]); top = y; }
  }
  return parts;
}
