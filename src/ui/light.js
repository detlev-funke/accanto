// Ringpapier: Hinter der Fläche brennt links ein Feuer. Sein Licht dringt nur durch die Buchstaben, wie durch ausgeschnittenes Metall.
// Dafür zeichnet eine Leinwand die Wörter an ihre Stelle und zieht sie vom Feuer weg in die Länge.
import { h } from './dom.js';

const PIXELS = 400_000, MOVING = 90_000, STEPS = 7, FIRST = 1.003; // Strahllänge: FIRST hoch 2^STEPS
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
    const heat = value('--heat', .55), gleam = value('--gleam', -40) / 100, now = performance.now() - start;
    words(ctx, text, area, scale, start ? now : Infinity);

    // Hinter jeder Öffnung brennt es gleich, nur wo der Glanz gerade vorbeizieht, heller
    if (gleam > -.2 && gleam < 1.2) {
      const x = gleam * w, band = ctx.createLinearGradient(x - w * .22, 0, x + w * .14, 0);
      band.addColorStop(0, '#0009'); band.addColorStop(.6, '#000'); band.addColorStop(1, '#0009');
      ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = band; ctx.fillRect(0, 0, w, ht);
    }

    // Strahlen: Das Bild wird wiederholt um das Feuer gestreckt und zu sich addiert; jede Runde verdoppelt ihre Länge.
    const x = -w * .22, y = ht * (.5 + value('--ray', 0) * .06);
    if (buffer.width < w || buffer.height < ht) { buffer.width = Math.max(buffer.width, w); buffer.height = Math.max(buffer.height, ht); }
    for (let i = 0, s = FIRST; i < STEPS; i++, s *= s) {
      smear.clearRect(0, 0, w, ht); smear.drawImage(canvas, 0, 0);
      ctx.globalCompositeOperation = 'copy'; ctx.globalAlpha = i ? .74 : .5; ctx.drawImage(buffer, 0, 0, w, ht, 0, 0, w, ht);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = i ? .5 : .4;
      ctx.setTransform(s, 0, 0, s, x - x * s, y - y * s); ctx.drawImage(buffer, 0, 0, w, ht, 0, 0, w, ht); ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    // Farbe erst jetzt, sonst verfälscht das Runden schwacher Strahlen den Ton: am Feuer hell, nach rechts dunkler
    const ink = box.classList.contains('ink-glut') ? FIRE : Array(3).fill(getComputedStyle(text).color);
    const fire = ctx.createLinearGradient(0, 0, w, 0);
    ink.forEach((c, i) => fire.addColorStop([0, .4, 1][i], c));
    ctx.globalCompositeOperation = 'source-in'; ctx.globalAlpha = 1; ctx.fillStyle = fire; ctx.fillRect(0, 0, w, ht);
    canvas.style.opacity = Math.min(1, heat);
  }

  const loop = () => { frame = requestAnimationFrame(loop); draw(); }; // bewegt mit weniger Bildpunkten, das bleibt flüssig
  const settle = () => document.fonts.load(getComputedStyle(text).font).catch(() => {}).then(() => { if (!frame) draw(); });
  new ResizeObserver(() => { if (!frame) settle(); }).observe(box);
  return {
    /** Licht folgt der Feder, bis stop() die Ruheglut stehen lässt. */
    run() { cancelAnimationFrame(frame); start = performance.now(); loop(); },
    stop() { cancelAnimationFrame(frame); frame = start = 0; draw(); },
  };
}

/** Zeichnet alle Wörter genau dorthin, wo der Browser sie gesetzt hat; noch ungeschriebene fehlen. */
function words(ctx, text, area, scale, now) {
  const range = document.createRange(), walk = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic';
  for (let node; (node = walk.nextNode());) {
    const style = getComputedStyle(node.parentElement), size = parseFloat(style.fontSize);
    const font = px => `${style.fontStyle} ${style.fontWeight} ${px}px ${style.fontFamily}`;
    ctx.font = font(size);
    const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ctx.measureText('x');
    const { at, time } = node.parentElement.closest('.glow-word')?.pen ?? { at: 0, time: 1 };
    const done = Math.min(1, (now - at) / time - .12); // knapp hinter der Feder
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

/** Überlange Wörter brechen mitten im Wort um: Stücke je Zeile. */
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
