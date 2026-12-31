// Places someone has named themselves: [{ id, name, lat, lon, show: contacts I share my rough location with may see the name }]. Synced between own devices.
import { distance, isPlace, region } from './geo.js';
import { printable } from './text.js';

export const PLACE_NAME = 40, PLACES = 100;
const HERE = 1000, VAGUE = 2000; // metres: this close counts as being there, plus what the location itself leaves open
export const cleanPlaceName = name => printable(String(name ?? '')).replace(/\s+/g, ' ').trim().slice(0, PLACE_NAME).toWellFormed().trim();
const digits = x => Number(x.toFixed(4)); // about 10 metres
export const cleanPlaces = list => (Array.isArray(list) ? list : []).filter(p => isPlace(p) && /^[\w-]{1,40}$/.test(p.id) && cleanPlaceName(p.name)).slice(0, PLACES)
  .map(({ id, name, lat, lon, show }) => ({ id, name: cleanPlaceName(name), lat: digits(lat), lon: digits(lon), show: show === true }));
/** The one of them where a location { lat, lon, acc } is */
export function placeAt(fix, places) {
  let best = HERE + Math.min(fix.acc ?? 0, VAGUE), found = null;
  for (const p of places) { const d = distance(fix, p); if (d < best) { best = d; found = p; } }
  return found;
}
/** One in the same cell as a rough place; nothing more precise is known about contacts */
export const placeIn = (cell, places) => places.find(p => distance(region(p), cell) < 1000) ?? null;
