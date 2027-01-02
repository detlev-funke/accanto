// Distance to a contact: can be turned on per contact, then my rough location (a cell of about 11 km) goes to this person (messenger.js, shareArea).
import { h, icon, toast } from './dom.js';
import { placeIn } from '../core/places.js';
import { townNear, townsIn } from '../core/towns.js';
import { lang, landName, num, t, tk } from './lang.js';
import { guard } from './parts.js';

const EVERY = 60 * 60_000, SAME = 15_000, OLD = 2 * 86400;
/** As rough as the location: 10 km, from 100 km 50 km, from 1000 km 100 km */
const km = d => { const n = d / 1000, step = n < 100 ? 10 : n < 1000 ? 50 : 100; return num(Math.round(n / step) * step, { style: 'unit', unit: 'kilometer' }); };
/** “about 500 km away” or empty */
export function farText(m, id) {
  const x = m.distanceTo(id);
  if (!x || x.distance === null) return '';
  const old = x.at < Date.now() / 1000 - OLD;
  if (x.distance < SAME) return old ? t('last seen in the same area') : t('in the same area');
  return old ? t('last about {distance} away', { distance: km(x.distance) }) : t('about {distance} away', { distance: km(x.distance) });
}

// The names are loaded the first time someone shares a place
let towns = null;
const names = () => { if (!towns) { towns = []; townsIn(lang()).then(list => { towns = list; document.dispatchEvent(new CustomEvent('towns')); }, e => console.warn('Towns', e.message)); } return towns; };
/** “Allotment, Cologne, Germany”: a name someone gave it, the town, the country. short: only the first of them if the person is in the same country as I am */
export function placeText(m, id, short) {
  const x = m.placeOf(id); if (!x) return '';
  const town = townNear(x, names()), own = x.name || (id && !town.inside && placeIn(x, m.settings.places)?.name), land = x.land && landName(x.land);
  const all = [...new Set([own, town.name].filter(Boolean))], here = short ? all.slice(0, 1) : all;
  return [...here, !(short && here.length && m.placeOf()?.land === x.land) && land].filter(Boolean).join(', ');
}

/** Where I am right now, as exactly as possible, for naming a place. Null if that does not work out. */
export async function here(ctx) {
  const fix = await ctx.platform.place.once(true); if (!fix || fix.acc > VAGUE) return null;
  return fix;
}
const VAGUE = 3000;
/** The same for someone who has just tapped it: what stands in the way, in words */
export async function exactly(ctx) {
  let fix; try { fix = await here(ctx); } catch (e) { throw new Error(e.code === 'off' ? tk('Your location is turned off. Turn it on in your device settings.') : tk('Accanto isn’t allowed to see your location. Allow it in your device settings.')); }
  if (!fix) throw new Error(tk('Your location is too vague right now. Try again in a moment, preferably outdoors.'));
  return fix;
}
/** The place has just been named: everyone who may see it hears about it */
export const arrived = fix => { looked(); return Promise.all([...all].filter(m => m.me).map(m => m.setArea(fix))); };

const all = new Set(); // every profile gets the same location
let running = null, refused = false, last = 0;
// When it last tried, kept beyond a restart: the page goes to sleep in the background and starts anew each time Accanto is opened.
const TRIED = 'accanto-geortet';
const looked = () => { last = Date.now(); try { localStorage.setItem(TRIED, last); } catch { /* full */ } };
const rested = () => { try { last = Math.max(last, Number(localStorage.getItem(TRIED)) || 0); } catch { /* not allowed */ } return Math.abs(Date.now() - last) >= EVERY; };
/** Get my location, at most once an hour, whether that works or not. asked: someone has just tapped it. */
function locate({ platform: { place } }, asked) {
  const mine = [...all].filter(m => m.me && m.wantsArea());
  if (running) return running;
  if (!asked && (refused || document.hidden || !mine.length || !rested())) return null;
  looked();
  return running = (async () => {
    try { const fix = await place.once(); refused = false; if (fix) await Promise.all([...all].filter(m => m.me && m.wantsArea()).map(m => m.setArea(fix))); return !!fix; }
    catch (e) { refused = true; throw e; } finally { running = null; }
  })();
}
export function watchArea(ctx) {
  all.add(ctx.m);
  const check = () => { locate(ctx, false)?.catch(() => {}); };
  document.addEventListener('visibilitychange', check);
  setInterval(check, 5 * 60_000); check();
}
/** Locate right after turning it on; says what the problem is. */
async function first(ctx) {
  try { if (!await locate(ctx, true)) toast(t('No location available right now. Accanto will try again later.'), 5000); return true; } catch (e) {
    toast(e.code === 'off' ? t('Your location is turned off. Turn it on in your device settings.') : t('Accanto isn’t allowed to see your location. Allow it in your device settings.'), 6000); return false;
  }
}

/** Rows on the contact page */
export function areaRows(ctx, id, name) {
  const { m } = ctx, x = m.distanceTo(id);
  const box = h('input', { type: 'checkbox', role: 'switch', checked: m.sharesArea(id), onchange: guard(async () => {
    const on = box.checked;
    try { await m.shareArea(id, on); if (on && !await first(ctx)) await m.shareArea(id, false); } finally { box.checked = m.sharesArea(id); }
  }) });
  return [
    x && x.distance === null && h('button', { class: 'row', onclick: guard(async () => { await m.setSettings({ distance: true }); if (!await first(ctx)) await m.setSettings({ distance: false }); }) }, icon('find'),
      h('span', { class: 'grow' }, t('Show distance'), h('span', { class: 'block muted small' }, t('{name} shares their rough location with you. To compare, Accanto needs yours. It stays on this device.', { name })))),
    h('label', { class: 'row toggle' }, icon('find'), h('span', { class: 'grow' }, t('Share rough location'), h('span', { class: 'block muted small' }, t('{name} then sees roughly where you are, such as the city and country, and how far apart you are. Only the area is shared, accurate to about 10 km, while you use Accanto.', { name }))), box),
  ];
}
