// Small map without a network: borders and larger towns are on the device. A tap changes between nearby and the whole world.
import { shapes } from '../core/land.js';
import { townsIn } from '../core/towns.js';
import { h } from './dom.js';
import { lang, t } from './lang.js';

const NEAR = 5.2, TOP = 84, BOTTOM = -58, LABELS = 14;
const up = lat => Math.asinh(Math.tan(lat * Math.PI / 180)) * 180 / Math.PI; // Mercator, like the big map
let wide = false; // stays as chosen while the page is redrawn
/** place: { lat, lon, land } or null; own: places with a name of their own, they come before the towns */
export function worldMap(place, own = []) {
  if (!place) return null;
  const canvas = h('canvas', { 'aria-hidden': 'true' }), probe = h('i', { hidden: true }), el = h('button', { type: 'button', class: 'world', 'aria-label': t('Map'), onclick: () => { wide = !wide; draw(); } }, canvas, probe);
  let lands = null, towns = null;
  const ink = name => { probe.style.setProperty('color', `var(--${name})`); return getComputedStyle(probe).color; };
  function draw() {
    const w = canvas.clientWidth, high = canvas.clientHeight, dpr = Math.min(3, devicePixelRatio || 1); if (!lands || !w) return;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(high * dpr);
    const pen = canvas.getContext('2d'), k = w / 360 * (wide ? 1 : 2 ** NEAR), mid = wide ? [0, (up(TOP - 6) + up(BOTTOM)) / 2] : [place.lon, up(place.lat)];
    const x = lon => w / 2 + (lon - mid[0]) * k, y = lat => high / 2 - (up(Math.min(TOP, Math.max(-TOP, lat))) - mid[1]) * k;
    pen.scale(dpr, dpr); pen.fillStyle = ink('map-water'); pen.fillRect(0, 0, w, high); pen.lineJoin = 'round'; pen.strokeStyle = ink('map-border'); pen.lineWidth = wide ? .4 : 1;
    const land = ink('map-land'), mine = ink('map-here');
    for (const [id, rings] of lands) {
      const near = rings.filter(({ box: [west, east, south, north] }) => x(east) > 0 && x(west) < w && y(south) > 0 && y(north) < high); if (!near.length) continue;
      pen.beginPath(); for (const { points } of near) { points.forEach(([a, b], i) => i ? pen.lineTo(x(a), y(b)) : pen.moveTo(x(a), y(b))); pen.closePath(); }
      pen.fillStyle = id === place.land ? mine : land; pen.fill('evenodd'); pen.stroke();
    }
    const at = [x(place.lon), y(place.lat)], taken = [[at[0] - 15, at[1] - 15, at[0] + 15, at[1] + 15]];
    if (!wide) {
      pen.font = `12px ${getComputedStyle(el).fontFamily}`; pen.textBaseline = 'middle'; pen.lineWidth = 3; pen.strokeStyle = ink('map-halo'); pen.fillStyle = ink('map-text'); let left = LABELS;
      for (const town of [...own, ...towns ?? []]) {
        const a = x(town.lon), b = y(town.lat); if (a < 8 || b < 10 || a > w - 8 || b > high - 10) continue;
        const long = pen.measureText(town.name).width, turn = a + long + 12 > w, box = turn ? [a - long - 10, b - 9, a + 4, b + 9] : [a - 4, b - 9, a + long + 10, b + 9];
        if (box[0] < 2 || taken.some(q => q[0] < box[2] && q[2] > box[0] && q[1] < box[3] && q[3] > box[1])) continue;
        taken.push(box); pen.beginPath(); pen.arc(a, b, 2.2, 0, 7); pen.fill(); const start = turn ? a - long - 6 : a + 6; pen.strokeText(town.name, start, b); pen.fillText(town.name, start, b); if (!--left) break;
      }
    }
    const dot = (r, color) => { pen.fillStyle = color; pen.beginPath(); pen.arc(...at, r, 0, 7); pen.fill(); }, brand = ink('brand');
    pen.globalAlpha = .22; dot(wide ? 9 : 16, brand); pen.globalAlpha = 1; dot(wide ? 4.5 : 7, '#fff'); dot(wide ? 3 : 5, brand);
  }
  Promise.all([shapes(), townsIn(lang())]).then(([all, names]) => { lands = Map.groupBy ? Map.groupBy(all, r => r.id) : all.reduce((map, r) => map.set(r.id, [...map.get(r.id) ?? [], r]), new Map()); towns = names; draw(); }, e => { console.warn('World', e.message); el.remove(); });
  const size = new ResizeObserver(() => el.isConnected ? draw() : size.disconnect()); size.observe(canvas);
  return el;
}
