// Im Anruf: Latenz, Datenraten der letzten Minute als kleine Balken und die Datenmenge. Steht nach Möglichkeit neben dem Bild statt darauf. Gemessen wird in core/meter.js.
import { bins, ceiling } from '../core/meter.js';
import { fmtSize, h } from './dom.js';
import { num, t } from './lang.js';

const NS = 'http://www.w3.org/2000/svg', N = 30, HIGH = 26, NONE = '–';
const svg = (tag, props = {}, ...kids) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(props)) el.setAttribute(k, v); el.append(...kids); return el; };
const fmtRate = bits => bits === null ? NONE : bits < 1e6 ? t('{n} kbit/s', { n: num(Math.round(bits / 1000)) }) : t('{n} Mbit/s', { n: num(bits / 1e6, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
export const fmtMs = ms => ms === null ? NONE : t('{n} ms', { n: num(Math.round(ms)) });

/** Name, jetziger Wert, Balken */
function cell(key, sign, name, format) {
  const now = h('b', { class: 'info-now' }), canvas = svg('svg', { class: `info-bars ${key}`, role: 'img', viewBox: `0 0 ${N * 4 - 1} ${HIGH}`, preserveAspectRatio: 'none' });
  return { key, canvas, el: h('div', { class: 'info-cell' }, h('span', { class: 'info-name' }, sign, name), now, canvas),
    draw(values, max, at, value) {
      now.textContent = format(at === null ? value : values[at]);
      canvas.replaceChildren(...values.flatMap((v, i) => { if (v === null) return []; const y = Math.max(1, HIGH * v / max); return [svg('rect', { x: i * 4, y: HIGH - y, width: 3, height: y, ...(at === i && { class: 'on' }) })]; }));
      const all = values.filter(x => x !== null);
      canvas.setAttribute('aria-label', t('{what} in den letzten 60 Sekunden, höchstens {max}', { what: name, max: format(all.length ? Math.max(...all) : null) }));
    } };
}

/** Freie Flächen neben einem Hindernis */
const cut = (a, b) => b.left >= a.right || b.right <= a.left || b.top >= a.bottom || b.bottom <= a.top ? [a]
  : [{ ...a, top: b.bottom }, { ...a, bottom: b.top }, { ...a, right: b.left }, { ...a, left: b.right }].filter(r => r.right > r.left && r.bottom > r.top);
/** Wo das Bild wirklich liegt: Passt sein Format nicht zum Schirm, bleiben Ränder frei. */
function picture(video) {
  const r = video.getBoundingClientRect(), { videoWidth: w, videoHeight: hi } = video;
  if (!video.classList.contains('whole') || !w || !hi) return r;
  const k = Math.min(r.width / w, r.height / hi), x = (r.width - w * k) / 2, y = (r.height - hi * k) / 2;
  return { left: r.left + x, right: r.right - x, top: r.top + y, bottom: r.bottom - y };
}
const ROW = { w: 280, h: 90 }, COLUMN = { w: 118, h: 216 }; // so viel Platz braucht es nebeneinander und untereinander

/** people() → [{ id, name, v }]; stage: { screen, head, keys, me, tile() } */
export function infoStrip({ meter, people, stage }) {
  const cells = [cell('rtt', '', t('Latenz'), fmtMs), cell('down', '↓ ', t('Empfangen|Daten'), fmtRate), cell('up', '↑ ', t('Senden|Daten'), fmtRate)], sum = h('p', { class: 'info-sum' });
  let at = null;
  const el = h('section', { class: 'call-info', 'aria-label': t('Verbindungsdaten') }, h('div', { class: 'info-cells' }, cells.map(c => c.el)), sum);
  function draw() {
    const last = meter.points.at(-1) ?? { rtt: null, up: null, down: null }, [rtt, down, up] = cells.map(c => bins(meter.points, c.key, meter.keep, N)), top = list => Math.max(0, ...list.filter(x => x !== null));
    const rate = ceiling(top([...down, ...up]), 100_000); // beide Richtungen im selben Maßstab
    cells[0].draw(rtt, ceiling(top(rtt), 50), at, last.rtt); cells[1].draw(down, rate, at, last.down); cells[2].draw(up, rate, at, last.up);
    const { total } = meter, all = people().flatMap(x => meter.people.get(x.id) ?? []);
    sum.replaceChildren(...at === null ? [t('Datenmenge'), ' ', h('b', {}, fmtSize(total.up + total.down)), h('span', { class: 'ways' }, ` · ↓ ${fmtSize(total.down)} ↑ ${fmtSize(total.up)}`), all.length > 0 && h('span', {}, ` · ${all.some(q => q.relay) ? t('über TURN-Server') : t('direkt verbunden')}`)].filter(Boolean)
      : [t('vor {n} s', { n: (N - 1 - at) * meter.keep / N / 1000 })]);
    place();
  }
  /** Neben, über oder unter das Bild; nur wenn dort nichts frei ist, durchscheinend darauf */
  function place() {
    const { screen, head, keys, me, tile } = stage;
    if (screen.classList.contains('crowd')) { el.classList.remove('over', 'tall'); return; } // in der Gruppe eine eigene Zeile zwischen Bildern und Knöpfen
    const all = screen.getBoundingClientRect(), k = keys.getBoundingClientRect(), side = k.top < all.height / 3 && k.left > all.width / 2, box = tile(), seen = box?.classList.contains('seen');
    const area = { left: 8, right: side ? k.left : all.width - 8, top: head.getBoundingClientRect().bottom, bottom: side ? all.height - 8 : k.top + 12 };
    const rects = list => list.filter(x => x && !x.hidden).map(x => x.getBoundingClientRect()), own = rects([me]), taken = !box ? [] : seen ? [picture(box.querySelector('video'))] : rects([box.querySelector('.avatar'), box.querySelector('.call-quiet')]);
    const free = list => list.reduce((areas, x) => areas.flatMap(a => cut(a, x)), [area]), fits = (r, s) => r.right - r.left >= s.w && r.bottom - r.top >= s.h, big = (a, b) => (b.right - b.left) * (b.bottom - b.top) - (a.right - a.left) * (a.bottom - a.top);
    const open = free([...taken, ...own]).sort(big), row = open.filter(r => fits(r, ROW)).sort((a, b) => b.top - a.top)[0], column = !row && open.find(r => fits(r, COLUMN)), over = !row && !column;
    const spot = row || column || free(own).filter(r => fits(r, ROW)).sort((a, b) => b.bottom - a.bottom || big(a, b))[0] || area, wide = Math.min(column ? 190 : 440, spot.right - spot.left - 8);
    el.classList.toggle('over', over && seen); el.classList.toggle('tall', !!column);
    el.classList.toggle('narrow', wide < 330);
    el.style.setProperty('--w', `${Math.round(wide)}px`); el.style.setProperty('--x', `${Math.round((spot.left + spot.right - wide) / 2)}px`);
    el.style.setProperty('--y', `${Math.round(over ? spot.bottom - el.offsetHeight : (spot.top + spot.bottom - el.offsetHeight) / 2)}px`);
  }
  // Mit Finger oder Zeiger zurückschauen
  el.addEventListener('pointermove', e => { const bars = cells.find(c => c.el.contains(e.target))?.canvas.getBoundingClientRect(); at = bars ? Math.max(0, Math.min(N - 1, Math.floor((e.clientX - bars.left) / bars.width * N))) : null; draw(); });
  for (const type of ['pointerleave', 'pointercancel', 'pointerup']) el.addEventListener(type, e => { if (type !== 'pointerup' || e.pointerType !== 'mouse') { at = null; draw(); } });
  const sizes = new ResizeObserver(place); sizes.observe(stage.screen); sizes.observe(stage.keys);
  meter.onpoint = () => { if (el.isConnected) draw(); };
  return { el, draw, end() { sizes.disconnect(); meter.onpoint = null; el.remove(); } };
}
