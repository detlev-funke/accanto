// Which country is a place in? Worked out on the device from simplified borders, nobody is asked.
import { distance, isPlace } from './geo.js';

const COAST = 25_000; // metres; the simplified coast cuts off harbours and small islands
let lands = null;
/** [{ id, points: [[lon, lat], …], box: [west, east, south, north] }], one per ring; a hole is a ring too */
export const shapes = async () => lands ??= await load();
async function load() {
  const { scale, offset, lines, rings } = await import('./land-shapes.js');
  const arcs = lines.split(' ').map(text => {
    const points = []; let x = 0, y = 0, i = 0;
    const next = () => { let n = 0, shift = 0, c; do { c = text.charCodeAt(i++) - 63; n |= (c & 31) << shift; shift += 5; } while (c >= 32); return n & 1 ? ~(n >> 1) : n >> 1; };
    while (i < text.length) { x += next(); y += next(); points.push([x * scale[0] + offset[0], y * scale[1] + offset[1]]); }
    return points;
  });
  return rings.split('|').flatMap(row => row.slice(2).split(';').map(ring => {
    const points = ring.split(',').flatMap((n, k) => (n < 0 ? arcs[~n].toReversed() : arcs[n]).slice(k ? 1 : 0)), xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    return { id: row.slice(0, 2), points, box: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] };
  }));
}
const inside = (points, x, y) => { let on = false; for (let i = 0, j = points.length - 1; i < points.length; j = i++) { const [a, b] = points[i], [c, d] = points[j]; if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) on = !on; } return on; };
/** Code of the country such as “DE”, '' far out at sea */
export async function landOf(place) {
  if (!isPlace(place)) return '';
  const { lat, lon } = place, count = new Map(); await shapes();
  for (const { id, points, box: [w, e, s, n] } of lands) if (lon >= w && lon <= e && lat >= s && lat <= n && inside(points, lon, lat)) count.set(id, (count.get(id) ?? 0) + 1); // a hole in a country is a ring too
  const hit = [...count].find(([, n]) => n % 2); if (hit) return hit[0];
  const wide = .3 / Math.max(.1, Math.cos(lat * Math.PI / 180)); let best = COAST, land = '';
  for (const { id, points, box: [w, e, s, n] } of lands) if (lon >= w - wide && lon <= e + wide && lat >= s - .3 && lat <= n + .3) for (const [x, y] of points) if (Math.abs(x - lon) < wide && Math.abs(y - lat) < .3) { const d = distance(place, { lat: y, lon: x }); if (d < best) { best = d; land = id; } }
  return land;
}
export const isLand = x => typeof x === 'string' && /^[A-Z]{2}$/.test(x);
