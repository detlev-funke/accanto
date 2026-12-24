// Ringschrift: Die Zeichen schreiben sich glühend, Wort für Wort, und kühlen dann zur ruhigen Glut ab.
import { h } from './dom.js';

const still = matchMedia('(prefers-reduced-motion: reduce)');
const PACE = 26, LONGEST = 3600, COOLING = 1500; // ms je Zeichen, Obergrenze je Nachricht, Nachglühen
const started = new Map(); // Nachricht → Beginn; jede schreibt sich einmal je Sitzung von selbst

/** Schreibt die Nachricht, sobald sie wirklich zu sehen ist. Antippen wiederholt oder beendet das Glühen. */
export function glowOnSight(box, id, onSight, light) {
  const text = box.querySelector('.msg-text'), original = [...text.childNodes];
  let timer = 0, turn = 0;
  const rest = () => { turn++; clearTimeout(timer); timer = 0; text.replaceChildren(...original); text.classList.remove('glow-run', 'glow-wait'); light?.stop(); };
  const end = () => { started.set(id, 0); rest(); };
  const active = () => !started.has(id) || Date.now() - started.get(id) < LONGEST * 1.5 + COOLING;

  async function write() {
    const me = ++turn;
    text.classList.add('glow-wait');
    await document.fonts.load(getComputedStyle(text).font).catch(() => {}); // sonst glüht erst die Ersatzschrift
    if (me !== turn) return;
    if (!started.has(id)) started.set(id, Date.now());
    // Wird die Blase mittendrin neu gebaut (etwa „gesendet“), geht es an derselben Stelle weiter.
    const { parts, length } = split(original, started.get(id) - Date.now());
    if (length <= 0) return end();
    text.replaceChildren(...parts);
    box.style.setProperty('--write', `${Math.max(600, length - COOLING)}ms`); // so lange wandert das Seitenlicht mit
    text.classList.remove('glow-wait'); text.classList.add('glow-run'); light?.run();
    timer = setTimeout(end, length);
  }
  text.addEventListener('click', e => {
    if (still.matches || e.target.closest('a, button')) return;
    if (timer) end(); else { started.delete(id); write(); }
  });
  if (still.matches || !active()) return;
  text.classList.add('glow-wait');
  onSight(text, write);
}

/** Freier Text zerfällt in Wörter; Links und Hashtags bleiben ganz, Leerraum bleibt umbrechbar. */
function split(nodes, offset) {
  const total = nodes.reduce((n, x) => n + x.textContent.length, 0), pace = Math.min(PACE, LONGEST / Math.max(1, total));
  let at = offset, length = 0;
  const word = node => {
    const chars = Math.max(2, node.textContent.length), time = Math.max(180, chars * pace * 1.6);
    const span = h('span', { class: 'glow-word', vars: { '--at': `${Math.round(at)}ms`, '--time': `${Math.round(time)}ms` } }, node);
    span.pen = { at, time }; // für light.js
    length = Math.max(length, at + time + COOLING); at += chars * pace;
    return span;
  };
  const parts = nodes.flatMap(n => n.nodeType === Node.TEXT_NODE
    ? n.data.split(/(\s+)/).filter(Boolean).map(s => /^\s/.test(s) ? document.createTextNode(s) : word(document.createTextNode(s)))
    : [word(n.cloneNode(true))]);
  return { parts, length };
}
