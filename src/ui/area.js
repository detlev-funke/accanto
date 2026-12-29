// Entfernung zu einem Kontakt: Je Kontakt einschaltbar geht mein grober Ort (Feld von etwa 11 km) an diese Person (messenger.js, shareArea).
import { h, icon, toast } from './dom.js';
import { num, t } from './lang.js';
import { guard } from './parts.js';

const EVERY = 30 * 60_000, SAME = 15_000, OLD = 2 * 86400;
/** So grob wie der Ort: 10 km, ab 100 km 50 km, ab 1000 km 100 km */
const km = d => { const n = d / 1000, step = n < 100 ? 10 : n < 1000 ? 50 : 100; return num(Math.round(n / step) * step, { style: 'unit', unit: 'kilometer' }); };
/** „etwa 500 km entfernt“ oder leer */
export function farText(m, id) {
  const x = m.distanceTo(id);
  if (!x || x.distance === null) return '';
  const old = x.at < Date.now() / 1000 - OLD;
  if (x.distance < SAME) return old ? t('last seen in the same area') : t('in the same area');
  return old ? t('last about {distance} away', { distance: km(x.distance) }) : t('about {distance} away', { distance: km(x.distance) });
}

let last = 0, running = null, refused = false;
/** Meinen Ort holen, höchstens alle halbe Stunde. asked: Gerade hat jemand darauf getippt. */
function locate({ m, platform: { place } }, asked) {
  if (running) return running;
  if (!asked && (refused || document.hidden || !m.wantsArea() || Date.now() - last < EVERY)) return null;
  return running = (async () => {
    try { const fix = await place.once(); refused = false; if (fix) { last = Date.now(); await m.setArea(fix); } return !!fix; }
    catch (e) { refused = true; throw e; } finally { running = null; }
  })();
}
export function watchArea(ctx) {
  const check = () => { locate(ctx, false)?.catch(() => {}); };
  ctx.m.addEventListener('change', ({ detail: { type } }) => { if (type === 'account') last = 0; });
  document.addEventListener('visibilitychange', check);
  setInterval(check, 5 * 60_000); check();
}
/** Nach dem Einschalten gleich orten; sagt, woran es hängt. */
async function first(ctx) {
  try { if (!await locate(ctx, true)) toast(t('No location available right now. Accanto will try again later.'), 5000); return true; } catch (e) {
    toast(e.code === 'off' ? t('Your location is turned off. Turn it on in your device settings.') : t('Accanto isn’t allowed to see your location. Allow it in your device settings.'), 6000); return false;
  }
}

/** Zeilen auf der Kontaktseite */
export function areaRows(ctx, id, name) {
  const { m } = ctx, x = m.distanceTo(id);
  const box = h('input', { type: 'checkbox', role: 'switch', checked: m.sharesArea(id), onchange: guard(async () => {
    const on = box.checked;
    try { await m.shareArea(id, on); if (on && !await first(ctx)) await m.shareArea(id, false); } finally { box.checked = m.sharesArea(id); }
  }) });
  return [
    x && x.distance === null && h('button', { class: 'row', onclick: guard(async () => { await m.setSettings({ distance: true }); if (!await first(ctx)) await m.setSettings({ distance: false }); }) }, icon('find'),
      h('span', { class: 'grow' }, t('Show distance'), h('span', { class: 'block muted small' }, t('{name} shares their rough location with you. To compare, Accanto needs yours. It stays on this device.', { name })))),
    h('label', { class: 'row toggle' }, icon('find'), h('span', { class: 'grow' }, t('Share rough location'), h('span', { class: 'block muted small' }, t('{name} can then see roughly how far apart you are. Only the area is shared, accurate to about 10 km, while you use Accanto.', { name }))), box),
  ];
}
