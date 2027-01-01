// What is known about a photo: file, camera, when and where it was taken. Read on this device from the file itself, nothing is looked up.
import { readExif } from '../core/exif.js';
import { landOf } from '../core/land.js';
import { townNear, townsIn } from '../core/towns.js';
import { fmtDay, fmtSize, fmtTime, h, icon, sheet } from './dom.js';
import { fileBytes } from './files.js';
import { lang, landName, num, t } from './lang.js';
import { createMap, mapLinks } from './map.js';
import { worldMap } from './world.js';

const fact = (label, ...value) => h('div', { class: 'photo-fact' }, h('span', { class: 'muted small' }, label), h('span', {}, value));
const unit = (n, u, digits = 0) => num(n, { style: 'unit', unit: u, maximumFractionDigits: digits });

export async function photoInfo(ctx, msg) {
  const { file } = msg, x = readExif(new Uint8Array(await fileBytes(ctx, msg))), rows = [];
  if (x?.taken) rows.push(fact(t('Taken|Photo'), takenText(x.taken)));
  const spot = x && x.lat !== null && { lat: x.lat, lon: x.lon };
  if (spot) {
    const name = h('span', { class: 'block' }, t('Show map')), at = h('button', { type: 'button', class: 'row photo-place', onclick: () => showSpot(ctx, spot, name.textContent) }, icon('find'), h('span', { class: 'grow' }, name, h('span', { class: 'block muted small' }, [`${num(x.lat, { maximumFractionDigits: 5 })}; ${num(x.lon, { maximumFractionDigits: 5 })}`, x.altitude !== null && t('Altitude: {height}', { height: unit(x.altitude, 'meter') })].filter(Boolean).join(' · '))), icon('next'));
    rows.push(at); placeName(spot).then(text => { if (text) name.textContent = text; }, () => {});
  }
  if (x?.model) rows.push(fact(t('Camera'), x.model));
  if (x?.lens) rows.push(fact(t('Lens'), x.lens));
  const light = x && [x.exposure && (x.exposure < .5 ? `1/${num(Math.round(1 / x.exposure))} s` : unit(x.exposure, 'second', 1)), x.aperture && `ƒ/${num(x.aperture, { maximumFractionDigits: 1 })}`, x.iso && `ISO ${x.iso}`, (x.focal35 ?? x.focal) && `${num(x.focal35 ?? x.focal, { maximumFractionDigits: 0 })} mm`, x.flash && t('with flash')].filter(Boolean).join(' · ');
  if (light) rows.push(fact(t('Exposure'), light));
  rows.push(fact(t('File'), [file.w && file.h && `${num(file.w, { useGrouping: false })} × ${num(file.h, { useGrouping: false })}`, file.size && fmtSize(file.size), file.mime.replace('image/', '').toUpperCase()].filter(Boolean).join(' · ')));
  sheet(h('div', { class: 'stack photo-info' }, rows, x ? h('details', { class: 'topic' }, h('summary', {}, h('span', { class: 'grow' }, t('All EXIF data ({n})', { n: num(x.all.length) })), icon('down')), h('div', { class: 'photo-all small' }, x.all.map(([name, value]) => h('div', {}, h('span', { class: 'muted' }, name), h('span', {}, value)))))
    : h('p', { class: 'muted small' }, t('This photo has no EXIF data. It only comes along when a photo is sent as “Original”.'))), { title: t('Info') });
}
/** As the camera's clock said; the time zone only if it is a different one here */
function takenText({ day: [y, m, d], time: [hour, minute], zone }) {
  const at = new Date(y, m - 1, d, hour, minute), off = -at.getTimezoneOffset(), here = `${off < 0 ? '-' : '+'}${String(Math.floor(Math.abs(off) / 60)).padStart(2, '0')}:${String(Math.abs(off) % 60).padStart(2, '0')}`, ts = at / 1000;
  return `${fmtDay(ts)}, ${fmtTime(ts)}${zone && zone !== here ? ` (UTC${zone})` : ''}`;
}
async function placeName(spot) { const [land, towns] = await Promise.all([landOf(spot), townsIn(lang())]); return [townNear(spot, towns).name, land && landName(land)].filter(Boolean).join(', '); }

/** The same map as for the live location; the one without a network for whoever has switched that off */
async function showSpot({ m }, spot, title) {
  const map = m.settings.liveMap && createMap({ label: title }), el = map ? map.el : worldMap({ ...spot, land: await landOf(spot) });
  sheet(h('div', { class: 'stack photo-map' }, el, mapLinks(spot)), { title, onclose: () => map && map.destroy() });
  if (map) map.set([{ id: 'photo', ...spot, el: h('span', { class: 'find-me', role: 'img', 'aria-label': title }) }]);
}
