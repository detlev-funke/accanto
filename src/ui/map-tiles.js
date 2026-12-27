// Kacheln holen: OpenFreeMap, ohne Kennung und Herkunft, wenige zugleich, nur im Arbeitsspeicher. Höchstens Zoom 14, so erfährt der Server nur Felder von etwa 2 km.
import { decode } from '../core/tiles.js';
import { prepare, wanted } from './map-paint.js';

const SOURCE = 'https://tiles.openfreemap.org/planet', FRESH = 6 * 3600_000, KEEP = 40, MOST = 4, WAIT = 12_000;
const tiles = new Map(), views = new Set(), busy = new Map(); // tiles: das zuletzt Gebrauchte steht hinten
let address = null, calm = 0, fails = 0, timer = null;
const options = signal => ({ credentials: 'omit', referrerPolicy: 'no-referrer', signal });
const key = t => `${t.z}/${t.col}/${t.y}`;

async function url(t) {
  if (!address || Date.now() - address.at > FRESH) {
    const { tiles: [pattern] } = await (await fetch(SOURCE, options(AbortSignal.timeout(WAIT)))).json();
    if (new URL(pattern).origin !== new URL(SOURCE).origin) throw new Error('tile: foreign address');
    address = { pattern, at: Date.now() };
  }
  return address.pattern.replace('{z}', t.z).replace('{x}', t.col).replace('{y}', t.y);
}
async function load(t, id, signal) {
  const r = await fetch(await url(t), options(AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(WAIT)]) : signal));
  if (!r.ok && r.status !== 404) throw new Error(`tile: ${r.status}`);
  const bytes = r.ok ? new Uint8Array(await r.arrayBuffer()) : new Uint8Array();
  let tile; try { tile = prepare(decode(bytes, wanted())); } catch { tile = { paths: {}, labels: [], broken: true }; } // noch einmal holen hülfe nicht
  tiles.set(id, tile);
  for (const old of tiles.keys()) { if (tiles.size <= KEEP) break; if (![...views].some(v => v.need.some(n => key(n) === old))) tiles.delete(old); }
}
function next() {
  if (Date.now() < calm || document.hidden) return;
  const need = [...views].flatMap(v => v.need.map((t, i) => [i, t])).sort((a, b) => a[0] - b[0]).map(([, t]) => t), ids = new Set(need.map(key));
  for (const [id, job] of busy) if (!ids.has(id)) job.abort(); // schon weitergezogen
  for (const t of need) {
    const id = key(t);
    if (busy.size >= MOST) return;
    if (tiles.has(id) || busy.has(id)) continue;
    const job = new AbortController(); busy.set(id, job);
    load(t, id, job.signal).then(() => { fails = 0; views.forEach(v => v.onload()); }, () => { if (!job.signal.aborted) later(Math.min(60_000, 3000 * 2 ** fails++)); }).finally(() => { busy.delete(id); next(); });
  }
}
function later(ms) { calm = Date.now() + ms; clearTimeout(timer); timer = setTimeout(again, ms); }
function again() { clearTimeout(timer); calm = 0; next(); }
addEventListener('online', () => { fails = 0; again(); });
document.addEventListener('visibilitychange', next);

/** Eine Karte meldet, was sie braucht; onload() heißt: neu zeichnen. */
export function supply(onload) {
  const view = { need: [], onload };
  views.add(view);
  return {
    want(list) { if (list.map(key).join() !== view.need.map(key).join()) { view.need = list; next(); } },
    /** Die Kachel selbst oder die nächstgröbere, die schon da ist: { tile, z, x, y } */
    get(t) {
      for (let z = t.z, x = t.x, y = t.y, col = t.col; z >= 0; z--, x = Math.floor(x / 2), y >>= 1, col >>= 1) {
        const id = `${z}/${col}/${y}`, tile = tiles.get(id);
        if (tile) { tiles.delete(id); tiles.set(id, tile); return { tile, z, x, y }; }
      }
      return null;
    },
    close() { views.delete(view); next(); },
  };
}
