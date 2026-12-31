// The larger towns of the world: for the map without a network and for “in Cologne”. Everything is on the device.
import { distance } from './geo.js';

const CLOSE = 25_000; // metres; beyond that the country alone says enough
let all = null, named = {};
/** [{ name, lat, lon, zoom: from which level it is worth showing }], the largest first */
export async function townsIn(lang) {
  const { towns, names } = await import('./town-names.js');
  all ??= towns.split('|').map(row => { const [name, x, y, z] = row.split('\t'); return { name, lon: x / 100, lat: y / 100, zoom: z / 10 }; });
  return named[lang] ??= names[lang] ? (() => { const own = new Map(names[lang].split('|').map(row => { const [i, name] = row.split('\t'); return [parseInt(i, 36), name]; })); return all.map((x, i) => own.has(i) ? { ...x, name: own.get(i) } : x); })() : all;
}
/** Name of the nearest one, '' if none is close */
export function townNear(place, towns) {
  let best = CLOSE, name = '';
  for (const x of towns) if (Math.abs(x.lat - place.lat) < .3) { const d = distance(place, x); if (d < best) { best = d; name = x.name; } }
  return name;
}
