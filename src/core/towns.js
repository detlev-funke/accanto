// Towns of the world with at least 50,000 people, and all capitals: for the map without a network and for “in Cologne”. Everything is on the device.
import { distance } from './geo.js';

const CLOSE = 15_000; // metres from the edge; beyond that the country alone says enough
/** Rough size of a town: a circle, the more people the larger. A million make about 11 km. */
const radius = people => 11_000 * (people / 1e6) ** .4;
let all = null, english = null;
/** [{ name, lat, lon, radius in metres }], the largest first. Names as in the country itself, in English for English. */
export async function townsIn(lang) {
  const data = await import('./town-names.js');
  all ??= data.towns.split('|').map(row => { const [name, x, y, n] = row.split('\t'); return { name, lon: x / 100, lat: y / 100, radius: radius(10 ** (n / 10)) }; });
  if (lang !== 'en') return all;
  const other = new Map(english ? [] : data.english.split('|').map(row => { const [i, name] = row.split('\t'); return [parseInt(i, 36), name]; }));
  return english ??= all.map((x, i) => other.has(i) ? { ...x, name: other.get(i) } : x);
}
/** The town whose edge is closest or that the place lies furthest inside: { name: '' if none is close, inside } */
export function townNear(place, towns) {
  let best = CLOSE, name = '';
  for (const x of towns) if (Math.abs(x.lat - place.lat) < .5) { const d = distance(place, x) - x.radius; if (d < best) { best = d; name = x.name; } }
  return { name, inside: best < 0 };
}
