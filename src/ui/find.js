// Freunde finden: Richtung und Entfernung zu allen, die gerade auch mitmachen. Ohne Landkarte, denn deren Server erführe, wo man ist.
import { avatar, fmtTime, h, icon } from './dom.js';
import { num, t, tk } from './lang.js';
import { guard, live, page, topBar } from './parts.js';

const TIMES = [[15, tk('15 Minuten')], [60, tk('1 Stunde')], [240, tk('4 Stunden')]];
const REACH = [50, 100, 250, 500, 1000, 2500, 5000, 10_000, 25_000, 100_000, 1_000_000, 25_000_000];
const AROUND = [tk('vor dir'), tk('rechts vor dir'), tk('rechts von dir'), tk('rechts hinter dir'), tk('hinter dir'), tk('links hinter dir'), tk('links von dir'), tk('links vor dir')];
const COMPASS = [tk('im Norden'), tk('im Nordosten'), tk('im Osten'), tk('im Südosten'), tk('im Süden'), tk('im Südwesten'), tk('im Westen'), tk('im Nordwesten')];
const NEAR = 15;

const metres = d => d < 1000 ? num(d, { style: 'unit', unit: 'meter' }) : num(d / 1000, { style: 'unit', unit: 'kilometer', maximumFractionDigits: d < 10_000 ? 1 : 0 });
const rough = d => d < 1000 ? Math.max(10, Math.round(d / 10) * 10) : d;
const eighth = deg => Math.round(((deg % 360) + 360) % 360 / 45) % 8;

// --- Standort: läuft, solange ich irgendwo teile, auch wenn der Bildschirm zu ist ---
let heading = null, blocked = false, running = false;
const watchers = new Set(), changed = () => watchers.forEach(fn => fn());
export function watchFinding({ m, platform: { place } }) {
  const check = () => {
    const want = !!m.me && m.finding().length > 0;
    if (want === running) return;
    running = want; heading = null; blocked = false;
    if (!want) return place.stop();
    place.start({ onfix: fix => { if (blocked) blocked = false; m.setPlace(fix); }, onheading: deg => { heading = deg; changed(); }, onblocked: off => { blocked = off ? 'off' : true; changed(); } })
      .catch(() => { blocked = true; changed(); });
  };
  m.addEventListener('change', ({ detail: { type } }) => { if (type === 'find' || type === 'account') check(); });
  addEventListener('pagehide', () => m.finding().forEach(conv => m.stopFind(conv))); // die anderen sollen nicht auf jemanden warten, der weg ist
}

/** Zeile für Liste, Zitat und Benachrichtigung */
export const findText = msg => t('Zueinander finden bis {time}', { time: fmtTime(msg.until) });
/** Einladung im Chat */
export function findCard(msg, { m, ctx }) {
  const over = msg.until * 1000 <= Date.now(), { on, people } = m.find(msg.conv), here = people.filter(p => p.here).length;
  const state = over ? t('Vorbei') : on ? here ? t('Ihr seht euch') : t('Du bist dabei') : msg.mine ? t('Du teilst gerade nicht') : t('Tippe, um mitzumachen');
  return h('button', { type: 'button', class: `game-card find-card ${!over && !on ? 'turn' : ''}`, disabled: over, onclick: () => ctx.go(`find/${msg.conv}`) },
    h('span', { class: 'game-sign' }, icon('find')), h('span', { class: 'grow' }, h('b', {}, over ? t('Zueinander finden') : findText(msg)), h('span', { class: 'block small' }, state)), !over && icon('next'));
}

export function render(root, { id }, ctx) {
  const { m, platform: { place } } = ctx, conv = m.conversation(id);
  if (!conv) { ctx.go('', { replace: true }); return; }
  const box = h('div', { class: 'find' });
  root.append(topBar(ctx, t('Zueinander finden')), box);
  let screen = null, frame = 0;
  const draw = () => {
    const view = m.find(id), name = view.on ? 'on' : 'off';
    if (screen?.name !== name) { box.replaceChildren(); screen = { name, update: (view.on ? sharing : invite)(box, ctx, id) }; }
    screen.update(view);
  };
  const soon = () => { frame ||= requestAnimationFrame(() => { frame = 0; draw(); }); };
  draw();
  watchers.add(soon);
  const off = live(ctx, ['find', 'contacts', 'groups'], draw), timer = setInterval(draw, 5000);
  return () => { off(); clearInterval(timer); cancelAnimationFrame(frame); watchers.delete(soon); };

  function invite(box) {
    const open = m.openFind(id), who = conv.group ? t('Nur wer in der Gruppe auch mitmacht, sieht dich, und du siehst nur sie.') : t('{name} sieht dich nur, solange ihr beide mitmacht.', { name: conv.name });
    const start = minutes => guard(async () => { const asked = place.askCompass(); await m.startFind(id, minutes); await asked; });
    const blocked = conv.group && conv.peers.some(p => m.contact(p)?.status === 'blocked');
    const left = open && Math.max(1, Math.ceil((open.until - Date.now() / 1000) / 60));
    box.append(page(h('div', { class: 'stack' }, h('div', { class: 'find-sign' }, icon('find')), h('h2', {}, t('Wo steckt ihr?')), h('p', {}, t('Ihr seht Richtung und Entfernung zueinander, zum Beispiel auf einem Festival.')),
      h('ul', { class: 'fire-points' }, point('users', t('Nur gegenseitig'), who), point('clock', t('Nur auf Zeit'), t('Danach endet es von selbst. Aufhören geht jederzeit.')),
        point('key', t('Niemand liest mit'), t('Dein Standort ist verschlüsselt und wird nirgends gespeichert. Eine Landkarte gibt es nicht, denn ihr Anbieter wüsste sonst, wo du bist.'))),
      blocked && h('p', { class: 'small muted' }, t('In dieser Gruppe ist jemand, den du blockiert hast. Die Person sieht, dass du mitmachst, aber nicht, wo du bist.')))),
    h('div', { class: 'footer stack' }, open && h('button', { class: 'btn primary wide', onclick: start(left) }, t('Mitmachen bis {time}', { time: fmtTime(open.until) })),
      h('p', { class: 'muted small center' }, open ? t('oder nur für') : t('Standort teilen für')),
      h('div', { class: 'find-times' }, TIMES.map(([minutes, label]) => h('button', { class: `btn ${open ? '' : 'primary'}`, onclick: start(minutes) }, t(label))))));
    return () => {};
  }
}
const point = (sign, title, text) => h('li', {}, icon(sign), h('div', {}, h('strong', {}, title), h('p', { class: 'muted small' }, text)));

function sharing(box, { m }, id) {
  const field = h('div', { class: 'find-field', role: 'img' }), north = h('span', { class: 'find-north' }, t('N|Norden')), half = h('span', { class: 'find-ring half' }, h('b')), full = h('span', { class: 'find-ring' }, h('b'));
  const note = h('p', { class: 'small center', role: 'status' }), rows = h('ul', { class: 'find-list' }), until = h('p', { class: 'muted small center' }), dots = new Map();
  field.append(full, half, north, h('span', { class: 'find-me', 'aria-hidden': 'true' }));
  box.append(page(field, note, rows), h('div', { class: 'footer stack' }, h('button', { class: 'btn wide', onclick: () => m.stopFind(id) }, t('Aufhören')), until));
  let listed = '';
  return view => {
    const turn = heading ?? 0, people = [...view.people].sort((a, b) => b.here - a.here || (a.distance ?? 1e9) - (b.distance ?? 1e9));
    const placed = people.filter(p => p.distance !== null), far = Math.max(0, ...placed.map(p => p.distance)), reach = REACH.find(r => r >= far) ?? far;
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
    const where = p => {
      if (p.left) return t('macht nicht mehr mit');
      if (p.heat > .7) return t('gleich neben dir');
      if (p.distance === null) return p.heat !== null ? t('in Funkweite') : view.me ? t('noch kein Standort') : t('Warte auf deinen Standort');
      if (p.distance < Math.max(NEAR, (p.acc + view.me.acc) / 2)) return t('ganz in der Nähe');
      return t('etwa {distance} {direction}', { distance: metres(rough(p.distance)), direction: t(heading === null ? COMPASS[eighth(p.bearing)] : AROUND[eighth(p.bearing - heading)]) });
    };
    const old = p => p.left ? '' : p.at && Date.now() / 1000 - p.at > 60 ? t('Stand {time}', { time: fmtTime(p.at) }) : !p.here ? t('meldet sich gerade nicht') : '';
    const lines = people.map(p => [p.id, m.displayName(p.id), where(p), old(p)]), now = JSON.stringify(lines);
    if (now !== listed) {
      listed = now;
      rows.replaceChildren(...lines.map(([pid, name, place, since]) => h('li', { class: 'row' }, avatar(pid, name), h('span', { class: 'grow' }, h('b', { class: 'block ellipsis' }, name), h('span', { class: 'block' }, place), since && h('span', { class: 'block muted small' }, since)))));
      field.setAttribute('aria-label', lines.map(l => `${l[1]}: ${l[2]}`).join('. ') || t('Noch niemand zu sehen'));
    }
    const text = blocked === 'off' ? t('Dein Standort ist ausgeschaltet. Schalte ihn in den Einstellungen deines Geräts ein, dann geht es von selbst weiter.')
      : blocked ? t('Accanto darf deinen Standort nicht sehen. Erlaube ihn in den Einstellungen deines Geräts, sonst können dich die anderen nicht finden.')
      : !people.some(p => !p.left) ? t('Warte, bis jemand mitmacht. Bis dahin erfährt niemand, wo du bist.')
      : !view.me ? t('Dein Standort wird gesucht …') : view.me.acc > 100 ? t('Dein Standort ist gerade ungenau. Draußen wird es besser.') : heading === null && placed.length ? t('Oben ist Norden.') : '';
    if (note.textContent !== text) note.textContent = text;
    note.classList.toggle('danger', !!blocked);
    until.textContent = t('Du teilst bis {time}, solange Accanto offen ist.', { time: fmtTime(view.until) });
  };
}
