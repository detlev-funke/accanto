// My places: name where I am, so that it has a name here and, if wanted, for contacts who see my rough location.
import { PLACE_NAME, PLACES } from '../core/places.js';
import { arrived, here, placeText } from './area.js';
import { h, icon, sheet, toast } from './dom.js';
import { t } from './lang.js';
import { guard, live, page, topBar } from './parts.js';
import { worldMap } from './world.js';

export function render(root, _params, ctx) {
  const { m } = ctx, now = h('div'), list = h('div', { class: 'rows' });
  const add = h('button', { type: 'button', class: 'btn primary wide', onclick: guard(async () => {
    if (m.settings.places.length >= PLACES) throw new Error(t('That’s as many places as you can add'));
    add.disabled = true; let fix;
    try { fix = await here(ctx); } catch (e) { throw new Error(e.code === 'off' ? t('Your location is turned off. Turn it on in your device settings.') : t('Accanto isn’t allowed to see your location. Allow it in your device settings.')); } finally { add.disabled = false; }
    if (!fix) return toast(t('Your location is too vague right now. Try again in a moment, preferably outdoors.'), 5000);
    edit(ctx, { lat: fix.lat, lon: fix.lon, show: true }, fix);
  }) }, icon('plus'), t('Name this place'));
  root.append(topBar(ctx, t('My places')), page(h('p', { class: 'muted small' }, t('Give places that matter to you a name, such as your village or your allotment. When you’re there, the contacts you share your rough location with see the name. If a contact is in that area, you see it for them too.')), add, now, list));
  const draw = () => {
    const mine = m.placeOf(), first = mine ?? m.settings.places[0];
    now.replaceChildren(...[worldMap(first, m.settings.places), mine && h('p', { class: 'muted small state-line' }, t('Right now: {place}', { place: placeText(m) }))].filter(Boolean));
    list.replaceChildren(...m.settings.places.toSorted((a, b) => a.name.localeCompare(b.name)).map(p => h('button', { type: 'button', class: 'row', onclick: () => edit(ctx, p) }, icon('find'), h('span', { class: 'grow' }, p.name, h('span', { class: 'block muted small' }, p.show ? t('Contacts can see the name') : t('Only for you'))), icon('next'))));
  };
  draw(); document.addEventListener('towns', draw); const off = live(ctx, ['settings', 'contacts'], draw);
  return () => { off(); document.removeEventListener('towns', draw); };
}

function edit({ m }, p, fix) {
  const name = h('input', { class: 'input', maxLength: PLACE_NAME, required: true, autocomplete: 'off', value: p.name ?? '', placeholder: t('e.g. allotment'), 'aria-label': t('Name of the place') }), show = h('input', { type: 'checkbox', role: 'switch', checked: p.show });
  const others = () => m.settings.places.filter(x => x.id !== p.id);
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => {
    await m.setSettings({ places: [...others(), { ...p, id: p.id ?? crypto.randomUUID(), name: name.value, show: show.checked }] }); s.close(); if (fix) await arrived(fix);
  }) }, name, h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Contacts can see the name'), h('span', { class: 'block muted small' }, t('Only those you share your rough location with, and only while you’re there.'))), show),
  h('button', { class: 'btn primary wide' }, t('Save')), p.id && h('button', { type: 'button', class: 'btn wide danger', onclick: guard(async () => { await m.setSettings({ places: others() }); s.close(); }) }, t('Delete'))), { title: p.id ? t('Edit place') : t('Name this place') });
}
