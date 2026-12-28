// Live-Standort: eine Karte mit allen, die gerade teilen, dazu Richtung und Entfernung. Der Kompass kommt ohne Kartenserver aus.
import { PACES } from '../core/find.js';
import { avatar, fmtTime, h, hueVar, icon, iconBtn } from './dom.js';
import { num, t, tk } from './lang.js';
import { createMap } from './map.js';
import { guard, live, topBar } from './parts.js';

const TIMES = [15, 60, 240, 480];
const REACH = [50, 100, 250, 500, 1000, 2500, 5000, 10_000, 25_000, 100_000, 1_000_000, 25_000_000];
const AROUND = [tk('vor dir'), tk('rechts vor dir'), tk('rechts von dir'), tk('rechts hinter dir'), tk('hinter dir'), tk('links hinter dir'), tk('links von dir'), tk('links vor dir')];
const COMPASS = [tk('im Norden'), tk('im Nordosten'), tk('im Osten'), tk('im Südosten'), tk('im Süden'), tk('im Südwesten'), tk('im Westen'), tk('im Nordwesten')];
const NEAR = 15;

const unit = (n, u) => num(n, { style: 'unit', unit: u }), brief = minutes => minutes < 60 ? unit(minutes, 'minute') : unit(minutes / 60, 'hour'), beat = s => s < 60 ? unit(s, 'second') : unit(s / 60, 'minute');
const metres = d => d < 1000 ? num(d, { style: 'unit', unit: 'meter' }) : num(d / 1000, { style: 'unit', unit: 'kilometer', maximumFractionDigits: d < 10_000 ? 1 : 0 });
const rough = d => d < 1000 ? Math.max(10, Math.round(d / 10) * 10) : d;
const eighth = deg => Math.round(((deg % 360) + 360) % 360 / 45) % 8;

// --- Standort: läuft, solange ich irgendwo teile, auch wenn der Bildschirm zu ist ---
let heading = null, blocked = false, running = false, pace = 0, fine = false, check = () => {};
const watchers = new Set(), changed = () => watchers.forEach(fn => fn());
export function watchFinding({ m, platform: { place } }) {
  check = () => {
    const want = !!m.me && m.finding().length > 0;
    if (want === running) { const now = `${m.settings.livePace} ${fine}`; if (want && pace !== now) { pace = now; place.pace(m.settings.livePace, fine); } return; }
    running = want; pace = `${m.settings.livePace} ${fine}`; heading = null; blocked = false;
    if (!want) return place.stop();
    place.start({ onfix: fix => { if (blocked) blocked = false; m.setPlace(fix); }, onheading: deg => { heading = deg; changed(); }, onblocked: off => { blocked = off ? 'off' : true; changed(); }, pace: m.settings.livePace, fine })
      .catch(() => { blocked = true; changed(); });
  };
  m.addEventListener('change', ({ detail: { type } }) => { if (type === 'find' || type === 'account') check(); });
  addEventListener('pagehide', () => m.finding().forEach(conv => m.stopFind(conv))); // die anderen sollen nicht auf jemanden warten, der weg ist
}

/** Zeile für Liste, Zitat und Benachrichtigung */
export const findText = msg => t('Live-Standort bis {time}', { time: fmtTime(msg.until) });
/** Einladung im Chat; teile ich selbst, mit einer kleinen Karte */
export function findCard(msg, { m, ctx }) {
  const over = msg.until * 1000 <= Date.now(), view = m.find(msg.conv), here = view.people.filter(p => p.here).length;
  const state = over ? t('Vorbei') : view.on ? here ? t('Ihr seht euch') : t('Du teilst deinen Standort') : msg.mine ? t('Du teilst gerade nicht') : t('Tippe, um die Karte zu sehen');
  const card = h('button', { type: 'button', class: `game-card find-card ${!over && !view.on ? 'turn' : ''}`, disabled: over, onclick: () => ctx.go(`find/${msg.conv}`) },
    h('span', { class: 'game-sign' }, icon('find')), h('span', { class: 'grow' }, h('b', {}, over ? t('Live-Standort') : findText(msg)), h('span', { class: 'block small' }, state)), !over && icon('next'));
  if (over || !view.on || !m.settings.liveMap || m.openFind(msg.conv)?.id !== msg.id || !points(m, view).length) return card;
  return h('div', { class: 'find-preview' }, preview(m, msg.conv, view, () => ctx.go(`find/${msg.conv}`)), card);
}
// Die Blase wird bei jeder Meldung neu gebaut, die Karte darin nicht
let small = null;
function preview(m, conv, view, open) {
  if (small?.conv !== conv) { small?.map.destroy(); small = { conv, faces: new Map(), map: createMap({ label: t('Karte'), still: true }) }; }
  small.map.set(points(m, view, small.faces));
  const { map } = small;
  setTimeout(() => { if (small?.map === map && !map.el.isConnected) { map.destroy(); small = null; } }, 5000);
  return h('div', { class: 'find-shot', onclick: open }, small.map.el);
}
/** Alle mit Ort, ich auch. faces hält ihre Bilder fest, damit sie nicht bei jeder Meldung neu entstehen. */
function points(m, view, faces = new Map()) {
  const face = (id, make) => faces.get(id) ?? faces.set(id, make()).get(id);
  const ink = id => { const hue = hueVar(id)['--h']; return `light-dark(hsl(${hue} 70% 40%), hsl(${hue} 75% 70%))`; };
  return [...view.people.filter(p => p.lat !== null).map(p => ({ id: p.id, lat: p.lat, lon: p.lon, acc: p.acc, trail: p.trail, ink: ink(p.id), stale: !p.here, el: face(p.id, () => h('span', { class: 'find-dot' }, avatar(p.id, m.displayName(p.id), { small: true }))) })),
    ...(view.me ? [{ id: 'me', lat: view.me.lat, lon: view.me.lon, acc: view.me.acc, trail: view.me.trail, ink: 'var(--brand)', el: face('me', () => h('span', { class: 'find-me', role: 'img', 'aria-label': t('Du') })) }] : [])];
}

export function render(root, { id }, ctx) {
  const { m, platform: { native, place } } = ctx, conv = m.conversation(id);
  if (!conv || !m.canFind(id)) { ctx.go('', { replace: true }); return; }
  const screen = h('div', { class: 'find' }), bar = topBar(ctx, t('Live-Standort')), stage = h('div', { class: 'find-stage' }), side = h('div', { class: 'find-side' });
  const rows = h('ul', { class: 'find-list' }), note = h('p', { class: 'small center find-note', role: 'status' }), foot = h('div', { class: 'footer stack' });
  const swap = iconBtn('compass', '', guard(async () => { await m.setSettings({ liveMap: !m.settings.liveMap }); show(); draw(); }));
  bar.append(swap); const empty = h('div', { class: 'find-empty' }, h('div', { class: 'find-sign' }, icon('find')));
  side.append(h('div', { class: 'scroll' }, note, rows), foot); screen.append(empty, stage, side); root.append(bar, screen);
  const faces = new Map();
  let field = null, listed = '', mode = '', frame = 0;
  function show() {
    const map = m.settings.liveMap, label = map ? t('Kompass zeigen') : t('Karte zeigen');
    field?.destroy(); field = map ? mapField() : compass(m);
    stage.replaceChildren(field.el); stage.classList.toggle('round', !map);
    swap.replaceChildren(icon(map ? 'compass' : 'map')); swap.setAttribute('aria-label', label); swap.title = label; fine = !map; check();
  }
  function mapField() {
    const all = h('button', { type: 'button', class: 'chip find-all', hidden: true, onclick: () => map.fit() }, icon('find'), t('Alle zeigen'));
    const map = createMap({ label: t('Karte'), onmove: moved => { all.hidden = !moved; } });
    return { el: h('div', { class: 'find-map' }, map.el, h('div', { class: 'find-zoom' }, iconBtn('plus', t('Vergrößern'), () => map.zoom(1)), iconBtn('minus', t('Verkleinern'), () => map.zoom(-1))), all), update: view => map.set(points(m, view, faces)), destroy: () => map.destroy() };
  }
  const draw = () => {
    if (document.hidden) m.unwatchFind(id); else if (!m.find(id).on) m.watchFind(id); // Wer die App weglegt, sieht nicht mehr zu
    const view = m.find(id), open = m.openFind(id);
    // Ohne Ort gibt es nichts zu zeigen, dann fragt auch niemand den Kartenserver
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
      if (p.left) return t('teilt nicht mehr');
      if (p.heat > .7) return t('gleich neben dir');
      if (p.lat === null) return p.heat !== null ? t('in Funkweite') : t('noch kein Standort');
      if (p.distance === null) return view.on ? t('Warte auf deinen Standort') : t('auf der Karte');
      if (p.distance < Math.max(NEAR, (p.acc + view.me.acc) / 2)) return t('ganz in der Nähe');
      return t('etwa {distance} {direction}', { distance: metres(rough(p.distance)), direction: t(heading === null ? COMPASS[eighth(p.bearing)] : AROUND[eighth(p.bearing - heading)]) });
    };
    const old = p => p.left ? '' : p.at && Date.now() / 1000 - p.at > 60 ? t('Stand {time}', { time: fmtTime(p.at) }) : !p.here ? t('meldet sich gerade nicht') : '';
    const lines = [...people.map(p => [p.id, m.displayName(p.id), where(p), old(p)]), ...view.watchers.map(pid => [pid, m.displayName(pid), t('sieht zu'), ''])], now = JSON.stringify(lines);
    if (now === listed) return;
    listed = now;
    rows.replaceChildren(...lines.map(([pid, name, place, since]) => h('li', { class: 'row' }, avatar(pid, name), h('span', { class: 'grow' }, h('b', { class: 'block ellipsis' }, name), h('span', { class: 'block' }, place), since && h('span', { class: 'block muted small' }, since)))));
  }
  function say(view, open) {
    const text = view.on && blocked === 'off' ? t('Dein Standort ist ausgeschaltet. Schalte ihn in den Einstellungen deines Geräts ein, dann geht es von selbst weiter.')
      : view.on && blocked ? t('Accanto darf deinen Standort nicht sehen. Erlaube ihn in den Einstellungen deines Geräts, sonst können dich die anderen nicht finden.')
      : view.on && !view.me ? t('Dein Standort wird gesucht …')
      : view.on && view.me.acc > 100 ? t('Dein Standort ist gerade ungenau. Draußen wird es besser.')
      : !open && !view.on ? conv.group ? t('Teile deinen Standort. Alle in der Gruppe sehen ihn dann live auf der Karte.') : t('Teile deinen Standort. {name} sieht ihn dann live auf der Karte.', { name: conv.name })
      : !view.on && !view.people.some(p => !p.left) ? t('Gerade teilt niemand den Standort.') : '';
    if (note.textContent !== text) note.textContent = text;
    note.hidden = !text; note.classList.toggle('danger', view.on && !!blocked);
  }
  function footer(view) {
    const next = view.on ? 'on' : 'off';
    if (next === mode) { if (view.on) foot.querySelector('.find-until').textContent = until(view); for (const b of foot.querySelectorAll('[data-pace]')) b.setAttribute('aria-checked', String(Number(b.dataset.pace) === m.settings.livePace)); return; }
    const focus = foot.contains(document.activeElement);
    mode = next;
    const start = minutes => guard(async () => { const asked = place.askCompass(); await m.startFind(id, minutes); await asked; });
    const paces = h('div', { class: 'find-pace' }, h('p', { class: 'small muted', id: 'find-pace' }, t('Aktualisieren alle')),
      h('div', { class: 'find-times', role: 'radiogroup', 'aria-labelledby': 'find-pace' }, PACES.map(s => h('button', { type: 'button', class: 'chip', role: 'radio', 'data-pace': s, 'aria-checked': String(s === m.settings.livePace), onclick: guard(() => m.setPace(s)) }, beat(s)))),
      h('p', { class: 'small muted' }, t('Seltener schont den Akku.')));
    foot.replaceChildren(...view.on ? [paces, h('button', { class: 'btn wide', onclick: guard(() => m.endFind(id)) }, t('Nicht mehr teilen')), h('p', { class: 'muted small center find-until' }, until(view))]
      : [paces, h('div', {}, h('p', { class: 'small muted', id: 'find-for' }, t('Meinen Standort teilen für')), h('div', { class: 'find-times', role: 'group', 'aria-labelledby': 'find-for' }, TIMES.map(minutes => h('button', { class: 'btn primary', onclick: start(minutes) }, brief(minutes))))),
        conv.group && conv.peers.some(p => m.contact(p)?.status === 'blocked') && h('p', { class: 'small muted' }, t('In dieser Gruppe ist jemand, den du blockiert hast. Die Person sieht, dass du teilst, aber nicht, wo du bist.'))].filter(Boolean));
    if (focus) foot.querySelector('.btn')?.focus();
  }
  function until(view) { return native?.staysAwake ? t('Du teilst bis {time}, auch wenn das Handy in der Tasche steckt.', { time: fmtTime(view.until) }) : t('Du teilst bis {time}, solange Accanto offen ist.', { time: fmtTime(view.until) }); }
}

/** Richtung und Entfernung im Kreis, mit mir in der Mitte. */
function compass(m) {
  const field = h('div', { class: 'find-field', role: 'img', 'aria-label': t('Kompass') }), north = h('span', { class: 'find-north' }, t('N|Norden')), half = h('span', { class: 'find-ring half' }, h('b')), full = h('span', { class: 'find-ring' }, h('b')), dots = new Map();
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
