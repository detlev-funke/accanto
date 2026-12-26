// Entfernung und Richtung zwischen zwei Orten. Ort: { lat, lon, acc: Meter }
const R = 6_371_000, rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
export const isPlace = p => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
/** Meter */
export function distance(a, b) {
  const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}
/** Richtung von a nach b in Grad, 0 = Norden, im Uhrzeigersinn */
export function bearing(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat)), x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
/** Grober Ort: Mitte eines Feldes von etwa 11 km. An der Grenze bleibt es beim alten Feld, sonst verriete das Springen den genauen Ort. */
export function region({ lat, lon }, old) {
  const y = Math.round(lat * 10) / 10, step = 0.1 / Math.max(.1, Math.cos(rad(y))), cell = { lat: Number(y.toFixed(1)), lon: Number(Math.max(-180, Math.min(180, Math.round(lon / step) * step)).toFixed(2)) };
  return isPlace(old) && distance({ lat, lon }, old) < 10_000 ? { lat: old.lat, lon: old.lon } : cell;
}
