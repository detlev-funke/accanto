// Ring script: the characters write themselves glowing, word by word, then cool down to calm embers.
import { h } from './dom.js';

const still = matchMedia('(prefers-reduced-motion: reduce)');
const PACE = 26, LONGEST = 3600, COOLING = 1500; // ms per character, upper limit per message, afterglow
const started = new Map(); // message → start; each writes itself once per session on its own

/** Writes the message as soon as it is really in view. Tapping repeats or ends the glow. */
export function glowOnSight(box, id, onSight, light) {
  const text = box.querySelector('.msg-text'), original = [...text.childNodes];
  let timer = 0, turn = 0;
  const rest = () => { turn++; clearTimeout(timer); timer = 0; text.replaceChildren(...original); text.classList.remove('glow-run', 'glow-wait'); light?.stop(); };
  const end = () => { started.set(id, 0); rest(); };
  const active = () => !started.has(id) || Date.now() - started.get(id) < LONGEST * 1.5 + COOLING;

  async function write() {
    const me = ++turn;
    text.classList.add('glow-wait');
    await document.fonts.load(getComputedStyle(text).font).catch(() => {}); // otherwise the fallback font glows first
    if (me !== turn) return;
    if (!started.has(id)) started.set(id, Date.now());
    // If the bubble is rebuilt midway (for instance “sent”), it continues from the same point.
    const { parts, length } = split(original, started.get(id) - Date.now());
    if (length <= 0) return end();
    text.replaceChildren(...parts);
    box.style.setProperty('--write', `${Math.max(600, length - COOLING)}ms`); // this is how long the side light moves along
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

/** Free text is split into words; links and hashtags stay whole, whitespace stays breakable. */
function split(nodes, offset) {
  const total = nodes.reduce((n, x) => n + x.textContent.length, 0), pace = Math.min(PACE, LONGEST / Math.max(1, total));
  let at = offset, length = 0;
  const word = node => {
    const chars = Math.max(2, node.textContent.length), time = Math.max(180, chars * pace * 1.6);
    const span = h('span', { class: 'glow-word', vars: { '--at': `${Math.round(at)}ms`, '--time': `${Math.round(time)}ms` } }, node);
    span.pen = { at, time }; // for light.js
    length = Math.max(length, at + time + COOLING); at += chars * pace;
    return span;
  };
  const parts = nodes.flatMap(n => n.nodeType === Node.TEXT_NODE
    ? n.data.split(/(\s+)/).filter(Boolean).map(s => /^\s/.test(s) ? document.createTextNode(s) : word(document.createTextNode(s)))
    : [word(n.cloneNode(true))]);
  return { parts, length };
}
