// Live location: a map with everyone currently sharing, plus direction and distance. The compass works without a map server.
import { PACES } from '../core/find.js';
import { avatar, fmtTime, h, hueVar, icon, iconBtn, sheet } from './dom.js';
import { num, t, tk } from './lang.js';
import { createMap, mapLinks } from './map.js';
import { guard, live, topBar } from './parts.js';

const TIMES = [15, 60, 240, 480];
const REACH = [50, 100, 250, 500, 1000, 2500, 5000, 10_000, 25_000, 100_000, 1_000_000, 25_000_000];
const AROUND = [tk('ahead of you'), tk('ahead to your right'), tk('to your right'), tk('behind you to the right'), tk('behind you'), tk('behind you to the left'), tk('to your left'), tk('ahead to your left')];
const COMPASS = [tk('to the north'), tk('to the northeast'), tk('to the east'), tk('to the southeast'), tk('to the south'), tk('to the southwest'), tk('to the west'), tk('to the northwest')];
const NEAR = 15;

const unit = (n, u) => num(n, { style: 'unit', unit: u }), brief = minutes => minutes < 60 ? unit(minutes, 'minute') : unit(minutes / 60, 'hour'), beat = s => s < 60 ? unit(s, 'second') : unit(s / 60, 'minute');
const metres = d => d < 1000 ? num(d, { style: 'unit', unit: 'meter' }) : num(d / 1000, { style: 'unit', unit: 'kilometer', maximumFractionDigits: d < 10_000 ? 1 : 0 });
const rough = d => d < 1000 ? Math.max(10, Math.round(d / 10) * 10) : d;
const eighth = deg => Math.round(((deg % 360) + 360) % 360 / 45) % 8;

// --- Location: runs as long as I am sharing anywhere, even when the screen is closed ---
let heading = null, blocked = false, running = false, pace = 0, fine = false, check = () => {};
const watchers = new Set(), changed = () => watchers.forEach(fn => fn());
const sharers = new Set(); // all profiles; one location serves them all
export function watchFinding({ m, platform: { place } }) {
  sharers.add(m); if (sharers.size > 1) return follow(m);
  check = () => {
    const live = [...sharers].filter(x => x.me && x.finding().length > 0), want = live.length > 0, livePace = Math.min(...live.map(x => x.settings.livePace));
    if (want === running) { const now = `${livePace} ${fine}`; if (want && pace !== now) { pace = now; place.pace(livePace, fine); } return; }
    running = want; pace = `${livePace} ${fine}`; heading = null; blocked = false;
    if (!want) return place.stop();
    place.start({ onfix: fix => { if (blocked) blocked = false; for (const x of sharers) if (x.me && x.finding().length) x.setPlace(fix); }, onheading: deg => { heading = deg; changed(); }, onblocked: off => { blocked = off ? 'off' : true; changed(); }, pace: livePace, fine })
      .catch(() => { blocked = true; changed(); });
  };
  follow(m);
}
function follow(m) {
  m.addEventListener('change', ({ detail: { type } }) => { if (type === 'find' || type === 'account') check(); });
  addEventListener('pagehide', () => m.finding().forEach(conv => m.stopFind(conv))); // the others should not wait for someone who is gone
}

/** Line for list, quote and notification */
export const findText = msg => t('Live location until {time}', { time: fmtTime(msg.until) });
/** Invite in the chat; with a small map if I am sharing myself */
export function findCard(msg, { m, ctx }) {
  const over = msg.until * 1000 <= Date.now(), view = m.find(msg.conv), here = view.people.filter(p => p.here).length;
  const state = over ? t('It’s over') : view.on ? here ? t('You can see each other') : t('You’re sharing your location') : msg.mine ? t('You’re not sharing right now') : t('Tap to see the map');
  const card = h('button', { type: 'button', class: `game-card find-card ${!over && !view.on ? 'turn' : ''}`, disabled: over, onclick: () => ctx.go(`find/${msg.conv}`) },
    h('span', { class: 'game-sign' }, icon('find')), h('span', { class: 'grow' }, h('b', {}, over ? t('Live location') : findText(msg)), h('span', { class: 'block small' }, state)), !over && icon('next'));
  if (over || !view.on || !m.settings.liveMap || m.openFind(msg.conv)?.id !== msg.id || !points(m, view).length) return card;
  return h('div', { class: 'find-preview' }, preview(m, msg.conv, view, () => ctx.go(`find/${msg.conv}`)), card);
}
// The bubble is rebuilt on every update, the map in it is not
let small = null;
function preview(m, conv, view, open) {
  if (small?.conv !== conv) { small?.map.destroy(); small = { conv, faces: new Map(), map: createMap({ label: t('Map'), still: true }) }; }
  small.map.set(points(m, view, small.faces));
  const { map } = small;
  setTimeout(() => { if (small?.map === map && !map.el.isConnected) { map.destroy(); small = null; } }, 5000);
  return h('div', { class: 'find-shot', onclick: open }, small.map.el);
}
/** Everyone with a location, me included. faces holds on to their pictures so they are not created anew on every update. */
function points(m, view, faces = new Map()) {
  const face = (id, make) => faces.get(id) ?? faces.set(id, make()).get(id);
  const ink = id => { const hue = hueVar(id)['--h']; return `light-dark(hsl(${hue} 70% 40%), hsl(${hue} 75% 70%))`; };
  return [...view.people.filter(p => p.lat !== null).map(p => ({ id: p.id, lat: p.lat, lon: p.lon, acc: p.acc, trail: p.trail, ink: ink(p.id), stale: !p.here, el: face(p.id, () => h('span', { class: 'find-dot' }, avatar(p.id, m.displayName(p.id), { small: true }))) })),
    ...(view.me ? [{ id: 'me', lat: view.me.lat, lon: view.me.lon, acc: view.me.acc, trail: view.me.trail, ink: 'var(--brand)', el: face('me', () => h('span', { class: 'find-me', role: 'img', 'aria-label': t('You') })) }] : [])];
}

export function render(root, { id }, ctx) {
  const { m, platform: { native, place } } = ctx, conv = m.conversation(id);
  if (!conv || !m.canFind(id)) { ctx.go('', { replace: true }); return; }
  const screen = h('div', { class: 'find' }), bar = topBar(ctx, t('Live location')), stage = h('div', { class: 'find-stage' }), side = h('div', { class: 'find-side' });
  const rows = h('ul', { class: 'find-list' }), note = h('p', { class: 'small center find-note', role: 'status' }), foot = h('div', { class: 'footer stack' });
  const swap = iconBtn('compass', '', guard(async () => { await m.setSettings({ liveMap: !m.settings.liveMap }); show(); draw(); }));
  bar.append(swap); const empty = h('div', { class: 'find-empty' }, h('div', { class: 'find-sign' }, icon('find')));
  side.append(h('div', { class: 'scroll' }, note, rows), foot); screen.append(empty, stage, side); root.append(bar, screen);
  const faces = new Map();
  let field = null, listed = '', mode = '', frame = 0;
  function show() {
    const map = m.settings.liveMap, label = map ? t('Show compass') : t('Show map');
    field?.destroy(); field = map ? mapField() : compass(m);
    stage.replaceChildren(field.el); stage.classList.toggle('round', !map);
    swap.replaceChildren(icon(map ? 'compass' : 'map')); swap.setAttribute('aria-label', label); swap.title = label; fine = !map; check();
  }
  function mapField() {
    const all = h('button', { type: 'button', class: 'chip find-all', hidden: true, onclick: () => map.fit() }, icon('find'), t('Show everyone'));
    const map = createMap({ label: t('Map'), onmove: moved => { all.hidden = !moved; } });
    return { el: h('div', { class: 'find-map' }, map.el, h('div', { class: 'find-zoom' }, iconBtn('plus', t('Zoom in'), () => map.zoom(1)), iconBtn('minus', t('Zoom out'), () => map.zoom(-1))), all), update: view => map.set(points(m, view, faces)), destroy: () => map.destroy() };
  }
  const draw = () => {
    if (document.hidden) m.unwatchFind(id); else if (!m.find(id).on) m.watchFind(id); // Anyone who puts the app away is no longer watching
    const view = m.find(id), open = m.openFind(id);
    // Without a location there is nothing to show, so nobody asks the map server either
    const some = view.on || view.people.some(p => p.lat !== null);
    empty.hidden = some; stage.hidden = swap.hidden = !some;
    field.update(view); list(view); footer(view, open); say(view, open);
  };
  const soon = () => { frame ||= requestAnimationFrame(() => { frame = 0; draw(); }); };
  show(); draw();
  watchers.add(soon); document.addEventListener('visibilitychange', draw);
  const off = live(ctx, ['find', 'message', 'contacts', 'groups', 'settings'], draw), timer = setInterval(draw, 5000);
  return () => { off(); clearInterval(timer); cancelAnimationFrame(frame); watchers.delete(soon); document.removeEventListener('visibilitychange', draw); m.unwatchFind(id); field.destroy(); fine = false; check(); };

  function list(view) {
    const people = [...view.people].sort((a, b) => b.here - a.here || (a.distance ?? 1e9) - (b.distance ?? 1e9));
    const where = p => {
      if (p.left) return t('no longer sharing');
      if (p.heat > .7) return t('right next to you');
      if (p.lat === null) return p.heat !== null ? t('within radio range') : t('no location yet');
      if (p.distance === null) return view.on ? t('Waiting for your location') : t('on the map');
      if (p.distance < Math.max(NEAR, (p.acc + view.me.acc) / 2)) return t('very close by');
      return t('about {distance} {direction}', { distance: metres(rough(p.distance)), direction: t(heading === null ? COMPASS[eighth(p.bearing)] : AROUND[eighth(p.bearing - heading)]) });
    };
    const old = p => p.left ? '' : p.at && Date.now() / 1000 - p.at > 60 ? t('As of {time}', { time: fmtTime(p.at) }) : !p.here ? t('no signal right now') : '';
    const lines = [...people.map(p => [p.id, m.displayName(p.id), where(p), old(p), p.lat !== null && !p.left]), ...view.watchers.map(pid => [pid, m.displayName(pid), t('is watching'), ''])], now = JSON.stringify(lines);
    if (now === listed) return;
    listed = now;
    rows.replaceChildren(...lines.map(([pid, name, place, since, spot]) => { const inner = [avatar(pid, name), h('span', { class: 'grow' }, h('b', { class: 'block ellipsis' }, name), h('span', { class: 'block' }, place), since && h('span', { class: 'block muted small' }, since))]; return h('li', { class: spot ? '' : 'row' }, spot ? h('button', { type: 'button', class: 'row', onclick: () => elsewhere(pid, name) }, inner, icon('next')) : inner); }));
  }
  /** To walk or drive there with another map */
  function elsewhere(pid, name) { const p = m.find(id).people.find(x => x.id === pid); if (p && p.lat !== null) sheet(h('div', { class: 'stack' }, h('p', { class: 'muted small' }, t('Opens where {name} is right now. The map service learns this place, but not who it is.', { name })), mapLinks(p)), { title: name }); }
  function say(view, open) {
    const text = view.on && blocked === 'off' ? t('Location is turned off. Turn it on in your device settings and this will pick up on its own.')
      : view.on && blocked ? t('Accanto can’t see your location. Allow it in your device’s settings, or the others won’t be able to find you.')
      : view.on && !view.me ? t('Finding your location…')
      : view.on && view.me.acc > 100 ? t('Your location is a bit vague right now. It gets better outdoors.')
      : !open && !view.on ? conv.group ? t('Share your location. Everyone in the group will then see it live on the map.') : t('Share your location. {name} will then see it live on the map.', { name: conv.name })
      : !view.on && !view.people.some(p => !p.left) ? t('Nobody is sharing their location right now.') : '';
    if (note.textContent !== text) note.textContent = text;
    note.hidden = !text; note.classList.toggle('danger', view.on && !!blocked);
  }
  function footer(view) {
    const next = view.on ? 'on' : 'off';
    if (next === mode) { if (view.on) foot.querySelector('.find-until').textContent = until(view); for (const b of foot.querySelectorAll('[data-pace]')) b.setAttribute('aria-checked', String(Number(b.dataset.pace) === m.settings.livePace)); return; }
    const focus = foot.contains(document.activeElement);
    mode = next;
    const start = minutes => guard(async () => { const asked = place.askCompass(); await m.startFind(id, minutes); await asked; });
    const paces = h('div', { class: 'find-pace' }, h('p', { class: 'small muted', id: 'find-pace' }, t('Update every')),
      h('div', { class: 'find-times', role: 'radiogroup', 'aria-labelledby': 'find-pace' }, PACES.map(s => h('button', { type: 'button', class: 'chip', role: 'radio', 'data-pace': s, 'aria-checked': String(s === m.settings.livePace), onclick: guard(() => m.setPace(s)) }, beat(s)))),
      h('p', { class: 'small muted' }, t('Less often saves battery.')));
    foot.replaceChildren(...view.on ? [paces, h('button', { class: 'btn wide', onclick: guard(() => m.endFind(id)) }, t('Stop sharing')), h('p', { class: 'muted small center find-until' }, until(view))]
      : [paces, h('div', {}, h('p', { class: 'small muted', id: 'find-for' }, t('Share my location for')), h('div', { class: 'find-times', role: 'group', 'aria-labelledby': 'find-for' }, TIMES.map(minutes => h('button', { class: 'btn primary', onclick: start(minutes) }, brief(minutes))))),
        conv.group && conv.peers.some(p => m.contact(p)?.status === 'blocked') && h('p', { class: 'small muted' }, t('Someone you’ve blocked is in this group. They can see that you’re sharing, but not where you are.'))].filter(Boolean));
    if (focus) foot.querySelector('.btn')?.focus();
  }
  function until(view) { return native?.staysAwake ? t('You’re sharing until {time}, even with your phone in your pocket.', { time: fmtTime(view.until) }) : t('You’re sharing until {time}, as long as Accanto stays open.', { time: fmtTime(view.until) }); }
}

/** Direction and distance in a circle, with me in the centre. */
function compass(m) {
  const field = h('div', { class: 'find-field', role: 'img', 'aria-label': t('Compass') }), north = h('span', { class: 'find-north' }, t('N|North')), half = h('span', { class: 'find-ring half' }, h('b')), full = h('span', { class: 'find-ring' }, h('b')), dots = new Map();
  field.append(full, half, north, h('span', { class: 'find-me', 'aria-hidden': 'true' }));
  const update = view => {
    const turn = heading ?? 0, placed = view.people.filter(p => p.distance !== null), far = Math.max(0, ...placed.map(p => p.distance)), reach = REACH.find(r => r >= far) ?? far;
    const at = (deg, r) => { const a = (deg - turn) * Math.PI / 180; return { '--x': (Math.sin(a) * r).toFixed(4), '--y': (-Math.cos(a) * r).toFixed(4) }; };
    const put = (el, vars) => { for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v); };
    full.firstChild.textContent = metres(reach); half.firstChild.textContent = metres(reach / 2); full.hidden = half.hidden = !placed.length;
    north.hidden = !placed.length; put(north, at(0, 1));
    for (const [pid, el] of dots) if (!placed.some(p => p.id === pid)) { el.remove(); dots.delete(pid); }
    for (const p of placed) {
      let el = dots.get(p.id);
      if (!el) { el = h('span', { class: 'find-dot' }, avatar(p.id, m.displayName(p.id), { small: true })); dots.set(p.id, el); field.append(el); }
      el.classList.toggle('stale', !p.here); put(el, at(p.bearing, p.distance / reach));
    }
  };
  return { el: field, update, destroy() {} };
}
