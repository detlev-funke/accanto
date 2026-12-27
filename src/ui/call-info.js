// Im Anruf: Latenz und Datenraten der letzten Minute, dazu die Datenmenge. Die Werte misst core/meter.js, gezeichnet wird von Hand als SVG.
import { ceiling, runs } from '../core/meter.js';
import { fmtSize, h, iconBtn } from './dom.js';
import { num, t } from './lang.js';

const NS = 'http://www.w3.org/2000/svg', HIGH = 56, EDGE = 6, SIDE = 18, NONE = '–';
const svg = (tag, props = {}, ...kids) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(props)) el.setAttribute(k, v); el.append(...kids); return el; };
export const fmtRate = bits => bits === null ? NONE : bits < 1e6 ? t('{n} kbit/s', { n: num(Math.round(bits / 1000)) }) : t('{n} Mbit/s', { n: num(bits / 1e6, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
const fmtMs = ms => ms === null ? NONE : t('{n} ms', { n: num(Math.round(ms)) });

/** Eine Fläche mit Kurven; lines: [{ key, sign }] */
function plot(lines, format, least) {
  const top = h('span', { class: 'info-top small' }), canvas = svg('svg', { role: 'img', height: HIGH }), el = h('div', { class: 'info-plot' }, top, canvas);
  el.draw = (points, now, span, label, probe) => {
    const wide = Math.max(60, canvas.clientWidth) - SIDE, all = points.flatMap(p => lines.map(l => p[l.key])).filter(x => x !== null), max = ceiling(Math.max(0, ...all), least);
    const x = at => wide * (1 - (now - at) / span), y = v => HIGH - EDGE - (HIGH - 2 * EDGE) * v / max, f = n => n.toFixed(1), kids = [0, max].map(v => svg('line', { class: 'info-grid', x1: 0, x2: wide, y1: y(v), y2: y(v) }));
    top.textContent = format(max);
    if (probe) kids.push(svg('line', { class: 'info-cross', x1: x(probe.at), x2: x(probe.at), y1: EDGE, y2: HIGH - EDGE }));
    const ends = [];
    for (const { key, sign } of lines) {
      const parts = runs(points, key), end = probe ?? points.at(-1);
      kids.push(svg('path', { class: `info-line ${key}`, d: parts.map(r => r.length > 1 ? `M${r.map(p => `${f(x(p.at))} ${f(y(p[key]))}`).join('L')}` : `M${f(x(r[0].at))} ${f(y(r[0][key]))}h.1`).join('') }));
      if (end && end[key] !== null) { kids.push(svg('circle', { class: `info-dot ${key}`, cx: x(end.at), cy: y(end[key]), r: 4 })); if (sign && !probe) ends.push({ sign, y: y(end[key]) }); }
    }
    // Treffen sich die Enden, stehen die Zeichen übereinander statt ineinander
    ends.sort((a, b) => a.y - b.y);
    if (ends.length > 1 && ends[1].y - ends[0].y < 13) { const mid = Math.min(HIGH - 12, Math.max(12, (ends[0].y + ends[1].y) / 2)); ends[0].y = mid - 6.5; ends[1].y = mid + 6.5; }
    for (const e of ends) { const s = svg('text', { class: 'info-sign', x: wide + 8, y: e.y + 4 }); s.textContent = e.sign; kids.push(s); }
    canvas.setAttribute('aria-label', t('{what} in den letzten 60 Sekunden, höchstens {max}', { what: label, max: all.length ? format(Math.max(...all)) : NONE }));
    canvas.replaceChildren(...kids);
  };
  /** Zeitpunkt unter dem Finger oder Zeiger */
  el.at = (clientX, now, span) => { const r = canvas.getBoundingClientRect(); return now - span * (1 - (clientX - r.left) / (r.width - SIDE)); };
  return el;
}

/** people() → [{ id, name, v }]; close: Fläche zu */
export function infoPanel({ meter, people, close }) {
  const big = () => h('b', { class: 'info-now' }), key = kind => svg('svg', { class: 'info-key', width: 18, height: 10, 'aria-hidden': 'true' }, svg('path', { class: `info-line ${kind}`, d: 'M1 5H17' }));
  const rtt = big(), down = big(), up = big(), when = h('span'), sum = h('p', { class: 'info-sum' }), list = h('ul', { class: 'info-people small' });
  const delay = plot([{ key: 'rtt' }], fmtMs, 50), rates = plot([{ key: 'down', sign: '↓' }, { key: 'up', sign: '↑' }], fmtRate, 100_000);
  let finger = null;
  const el = h('section', { class: 'call-info', 'aria-label': t('Verbindungsdaten') },
    h('div', { class: 'info-head' }, h('h2', {}, t('Verbindungsdaten')), iconBtn('close', t('Schließen'), close)),
    h('div', { class: 'info-row' }, h('div', { class: 'info-side' }, h('span', { class: 'small' }, t('Latenz')), rtt), delay),
    h('div', { class: 'info-row' }, h('div', { class: 'info-side' }, h('span', { class: 'small' }, key('down'), '↓ ', t('Empfangen|Daten')), down, h('span', { class: 'small' }, key('up'), '↑ ', t('Senden|Daten')), up), rates),
    h('div', { class: 'info-axis small', 'aria-hidden': 'true' }, h('span', {}, t('vor {n} s', { n: 60 })), when), sum, list);
  const draw = () => {
    const now = meter.points.at(-1)?.at ?? Date.now(), span = meter.keep, probe = finger && meter.points.length ? meter.points.reduce((a, b) => Math.abs(b.at - finger.at(now)) < Math.abs(a.at - finger.at(now)) ? b : a) : null, p = probe ?? meter.points.at(-1) ?? { rtt: null, up: null, down: null };
    delay.draw(meter.points, now, span, t('Latenz'), probe); rates.draw(meter.points, now, span, t('Datenrate'), probe);
    rtt.textContent = fmtMs(p.rtt); down.textContent = fmtRate(p.down); up.textContent = fmtRate(p.up); when.textContent = probe ? t('vor {n} s', { n: Math.round((now - probe.at) / 1000) }) : t('jetzt');
    const { total } = meter;
    sum.replaceChildren(t('Datenmenge'), ' ', h('b', {}, fmtSize(total.up + total.down)), ' ', h('span', { class: 'small' }, `↓ ${fmtSize(total.down)} ↑ ${fmtSize(total.up)}`));
    const all = people();
    list.replaceChildren(...all.filter(x => meter.people.has(x.id)).map(x => {
      const q = meter.people.get(x.id);
      return h('li', {}, all.length > 1 && h('span', { class: 'grow ellipsis' }, x.name), [all.length > 1 && fmtMs(q.rtt), q.relay ? t('über TURN-Server') : t('direkt verbunden'), x.v && q.width > 0 && t('Bild {w} × {h}', { w: String(q.width), h: String(q.height) })].filter(Boolean).join(' · '));
    }));
  };
  // Mit Zeiger oder Finger in den Kurven zurückschauen
  for (const area of [delay, rates]) {
    area.addEventListener('pointermove', e => { const { clientX } = e; finger = { at: now => area.at(clientX, now, meter.keep) }; draw(); });
    for (const type of ['pointerleave', 'pointercancel', 'pointerup']) area.addEventListener(type, e => { if (type !== 'pointerup' || e.pointerType !== 'mouse') { finger = null; draw(); } });
  }
  meter.onpoint = () => { if (el.isConnected) draw(); };
  return { el, draw };
}
