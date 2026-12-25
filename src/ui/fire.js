// Lagerfeuer: Wer in Bluetooth-Reichweite auch am Feuer sitzt, erscheint als Funke. Näher heißt wärmer, mehr Gemeinsames heißt heller.
// Dazu die Karte für den Startbildschirm und das Blatt „Es hat gefunkt“.
import { avatar, h, icon, iconBtn, sheet, toast } from './dom.js';
import { capital, list, t, tn, tnx, tx } from './lang.js';
import { interestName, languageName } from './names.js';
import { guard, live, page, plural, topBar } from './parts.js';

const HOURS = 2 * 3600, FRAME = 30; // volle Brenndauer in Sekunden, Mindestabstand zweier Bilder in Millisekunden
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const now = () => Date.now() / 1000;
const burning = fire => fire.on && fire.until > now();

const SVG = 'http://www.w3.org/2000/svg';
const PATHS = {
  heart: 'M12 19.5C7 15.8 4 12.9 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3c0 3.6-3 6.5-8 10.2z',
  flame: 'M12 3.5c.6 3.4 5.7 5.6 5.7 10.7a5.7 5.7 0 0 1-11.4 0c0-2 .9-3.5 2.1-4.7.3 1.5 1 2.3 1.9 2.7-.3-3.3.2-6.3 1.7-8.7z',
  bolt: 'M13.5 3.5L6 13.5h5l-1.5 7 8-10.5h-5.2z', talk: 'M6 5h12a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 18 16h-6.5L7 19.5V16H6a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 6 5zM8.5 9h7M8.5 12h4.5',
  hidden: 'M4 12c2-3.7 4.7-5.5 8-5.5s6 1.8 8 5.5c-2 3.7-4.7 5.5-8 5.5S6 15.7 4 12zM12 9.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6zM5 5l14 14',
};
function sign(name) {
  const svg = document.createElementNS(SVG, 'svg'), path = document.createElementNS(SVG, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', `icon sign-${name}`); svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', PATHS[name]); svg.append(path);
  return svg;
}

// --- Was man über einen Funken sagen kann ---
const shared = n => n ? plural(n, 'gemeinsames Interesse', 'gemeinsame Interessen') : t('Noch nichts Gemeinsames gefunden');
const dares = n => tn(n, 'brennt für ein Thema, das dich herausfordert', 'brennt für {n} Themen, die dich herausfordern');
const speaks = ids => { const names = (ids ?? []).map(languageName).filter(Boolean); return names.length ? t('ihr sprecht beide {languages}', { languages: list(names) }) : ''; };
const near = heat => heat == null || heat < .25 ? 0 : heat < .7 ? 1 : 2;
const sparkAt = heat => [t('Funke am Rand'), t('Funke in der Nähe'), t('Funke ganz in der Nähe')][near(heat)];
const friendAt = ({ name, heat }) => [t('{name}, dein Kontakt, am Rand. Chat öffnen', { name }), t('{name}, dein Kontakt, in der Nähe. Chat öffnen', { name }), t('{name}, dein Kontakt, ganz in der Nähe. Chat öffnen', { name })][near(heat)];
const warmth = heat => heat == null ? t('Kaum zu spüren') : heat < .25 ? t('Kühl') : heat < .5 ? t('Lau') : heat < .75 ? t('Warm') : t('Ganz warm');
const describe = p => p.contact ? friendAt(p)
  : [sparkAt(p.heat), p.warm ? shared(p.warm) : t('nichts Gemeinsames'), p.cold && dares(p.cold), speaks(p.languages), p.heart && t('du hast ein Herz gegeben')].filter(Boolean).join(', ');
const crowd = n => n ? tn(n, 'Ein Mensch an deinem Feuer', '{n} Menschen an deinem Feuer') : t('Noch niemand da');
/** Funke als Flämmchen: Größe und Helligkeit folgen der Zahl gemeinsamer Interessen. */
const flameSize = warm => Math.round(Math.min(46, warm ? 21 + 8 * Math.sqrt(warm) : 19));
const look = p => ({ class: `spark-flame ${p.warm ? '' : 'faint'} ${p.cold ? 'daring' : ''}`, vars: { '--size': `${flameSize(p.warm)}px`, '--glow': String(Math.min(1, .4 + p.warm * .1)) } });
const flame = p => h('span', look(p), p.warm > 0 && h('span', {}, String(p.warm)));

// --- Startbildschirm ---
/** Schmale Karte. Ohne die Android-App bleibt sie verborgen, denn dort gibt es kein Feuer. */
export function homeCard(ctx) {
  const title = h('strong', { class: 'block' }), text = h('span', { class: 'block small' });
  const el = h('a', { class: 'fire-card', href: '#/fire', hidden: !ctx.platform.native }, h('span', { class: 'fire-card-sign' }, sign('flame')), h('span', { class: 'grow' }, title, text), icon('next'));
  function draw() {
    const fire = ctx.m.fire(), on = burning(fire);
    el.classList.toggle('lit', on);
    title.textContent = on ? t('Dein Lagerfeuer brennt') : t('Ans Lagerfeuer setzen');
    text.textContent = on ? crowd(fire.people.length) : t('Schau, wer in deiner Nähe ist');
  }
  draw();
  const off = live(ctx, ['fire'], draw), timer = setInterval(draw, 60_000);
  return { el, destroy() { off(); clearInterval(timer); } };
}

// --- Bildschirm ---
export function render(root, _params, ctx) {
  const { m, platform: { native } } = ctx;
  let mode = '', view = null;
  function draw() {
    const fire = native && m.fire(), next = !native ? 'none' : burning(fire) ? 'on' : 'off';
    if (next !== mode) {
      const focus = root.contains(document.activeElement);
      view?.destroy(); root.replaceChildren();
      mode = next; view = { none: missing, off: unlit, on: lit }[mode](root, ctx, draw);
      if (focus) { const head = root.querySelector('h1'); head.tabIndex = -1; head.focus(); }
    }
    view.update?.(fire);
  }
  draw();
  const off = live(ctx, ['fire', 'contacts', 'settings'], draw), timer = setInterval(draw, 15_000);
  if (native) native.radio.onstate = draw;
  return () => { off(); clearInterval(timer); view.destroy(); if (native) native.radio.onstate = null; };
}

const point = (sign, title, text) => h('li', {}, sign, h('span', {}, h('strong', { class: 'block' }, title), h('span', { class: 'muted small' }, text)));

/** Nachtbild mit kaltem Holz, für alles, was noch nicht brennt. */
function hero() {
  const sky = h('canvas'), wood = h('canvas', { class: 'fire-canvas' }), el = h('div', { class: 'fire-hero', 'aria-hidden': 'true' }, sky, h('span', { class: 'fire-light' }), wood,
    [[16, 34, 3], [80, 26, 1], [82, 60, 5], [9, 70, 0]].map(([x, y, warm]) => h('span', { class: 'fire-sample', vars: { '--x': `${x}%`, '--y': `${y}%` } }, h('span', look({ warm, cold: x === 80 })))));
  const watch = new ResizeObserver(([{ contentRect: { width, height } }]) => { if (width) { paintNight(sky, width, height, .52); createFire(wood, .8).draw(0, 0); } });
  watch.observe(el);
  return { el, destroy: () => watch.disconnect() };
}

function missing(root, ctx) {
  const picture = hero();
  root.append(topBar(ctx, t('Lagerfeuer')), page(picture.el, h('div', { class: 'stack center' }, h('h2', { class: 'fire-title' }, t('Das Lagerfeuer brennt nur in der Android-App')),
    h('p', { class: 'muted' }, t('Dort finden sich Menschen, die gerade in deiner Nähe sind, über Bluetooth. Im Browser geht das leider nicht. Alles andere in Accanto kannst du hier ganz normal benutzen.')))));
  return picture;
}

function unlit(root, ctx, draw) {
  const { m, platform: { native } } = ctx, picture = hero(), mine = h('div');
  let shown = '';
  const light = h('button', { class: 'btn primary wide', onclick: guard(async () => {
    if (!await native.radio.permit()) return toast(t('Dafür braucht Accanto Bluetooth. Schalte es ein und erlaube es.'), 5000);
    await m.lightFire();
    draw();
  }) }, sign('flame'), t('Feuer anzünden'));
  root.append(topBar(ctx, t('Lagerfeuer')), page(picture.el,
    h('div', { class: 'stack' }, h('h2', { class: 'fire-title' }, t('Wer sitzt hier noch?')), h('p', {}, t('Menschen in deiner Nähe, die auch am Feuer sitzen, erscheinen als Funken. Je mehr ihr teilt, desto heller leuchten sie. Gebt ihr euch beide ein Herz, werdet ihr Kontakte und könnt euch schreiben.'))),
    mine,
    h('section', {}, h('h2', {}, t('Was andere erfahren')), h('ul', { class: 'fire-points' },
      point(icon('user'), t('Deinen Namen nicht'), t('Fremde sehen nur, wie viele Interessen ihr teilt und welche Sprachen ihr beide sprecht. Nur deine Kontakte erkennen dich.')),
      point(sign('heart'), t('Dein Herz bleibt geheim'), t('Die andere Person erfährt davon nur, wenn sie dir auch eins gibt.')),
      point(sign('flame'), t('Nur solange dein Feuer brennt'), t('So lange kann ein Gerät, das dich schon am Feuer gesehen hat, dich wiedererkennen. Danach nicht mehr.'))))),
  h('div', { class: 'footer' }, light, h('p', { class: 'muted small center' }, t('Es brennt zwei Stunden. Löschen geht jederzeit.'))));
  return { destroy: picture.destroy, update() {
    const likes = m.settings.interests?.length ?? 0, talks = m.settings.languages?.length ?? 0;
    if (shown === `${likes} ${talks}`) return;
    shown = `${likes} ${talks}`;
    mine.replaceChildren(likes ? h('div', { class: 'rows' }, h('a', { class: 'row', href: '#/interests' }, icon('edit'), h('span', { class: 'grow' }, t('Meine Interessen'),
      h('span', { class: 'block muted small' }, [plural(likes, 'Interesse', 'Interessen'), talks ? plural(talks, 'Sprache', 'Sprachen') : t('noch keine Sprache')].join(', '))), icon('next')))
      : h('div', { class: 'fire-first' }, h('strong', {}, t('Erzähl dem Feuer, was du magst')), h('p', { class: 'small' }, t('Du hast noch keine Interessen gewählt. Ohne sie findet ihr nicht heraus, was euch verbindet, und du bleibst für andere ein blasser Funke.')),
        h('a', { class: 'btn primary wide', href: '#/interests' }, t('Interessen wählen'))));
  } };
}

function lit(root, ctx, draw) {
  const { m, platform: { native } } = ctx, nodes = new Map();
  const status = h('div', { class: 'small muted ellipsis', role: 'status' }), left = h('p', { class: 'fire-left' });
  const sky = h('canvas', { 'aria-hidden': 'true' }), canvas = h('canvas', { class: 'fire-canvas', 'aria-hidden': 'true' }), glow = h('span', { class: 'fire-light', 'aria-hidden': 'true' });
  const alone = h('p', { class: 'fire-alone' }, h('strong', { class: 'block' }, t('Noch bist du allein hier.')), t('Setzt sich in deiner Nähe jemand ans Feuer, taucht hier ein Funke auf. Das kann ein wenig dauern.'));
  const people = h('div', { class: 'fire-people', role: 'group', 'aria-label': t('Menschen an deinem Feuer') });
  const more = h('button', { class: 'chip fire-more', hidden: true, onclick: () => crowdSheet() });
  const stage = h('div', { class: 'fire-stage' }, sky, glow, canvas, h('span', { class: 'fire-me' }, t('Du')), alone, people, more);
  const trouble = h('p', { class: 'fire-trouble small', role: 'alert', hidden: true });
  const act = (label, run, cls = '', ...signs) => h('button', { class: `btn ${cls}`, onclick: guard(async () => { await run(); draw(); }) }, signs, label);
  root.append(h('div', { class: 'fire-screen' },
    h('header', { class: 'bar' }, iconBtn('back', t('Zurück'), () => ctx.back()), h('div', { class: 'title' }, h('h1', { class: 'ellipsis', tabIndex: -1 }, t('Lagerfeuer')), status), iconBtn('edit', t('Meine Interessen'), () => ctx.go('interests'))),
    trouble, stage,
    h('div', { class: 'fire-foot' }, left, h('div', { class: 'actions' },
      act(t('Holz nachlegen'), async () => { await m.feedFire(); flare = 1; paint?.burst(18); toast(t('Dein Feuer brennt wieder zwei Stunden')); }, 'primary', sign('flame')), act(t('Feuer löschen'), () => m.leaveFire())))));

  let fire = m.fire(), paint = null, size = null, rest = [], frame = 0, last = 0, flare = 1, level = 1;

  /** Neue Größe: Bild und Plätze neu berechnen, ohne Wandern. */
  const watch = new ResizeObserver(([{ contentRect: { width, height } }]) => {
    if (!width || !height) return;
    const scale = Math.max(.72, Math.min(1.5, width / 360, height / 430));
    size = { width, height, scale };
    stage.style.setProperty('--scale', scale);
    paintNight(sky, width, height, .27);
    paint = createFire(canvas, scale);
    settle(true); wake();
  });
  watch.observe(stage);

  function settle(jump) {
    if (!size) return;
    const spots = seats([...nodes.values()].map(n => n.p), size);
    rest = [];
    for (const n of nodes.values()) {
      const spot = spots.get(n.p.id);
      n.el.hidden = !spot;
      if (!spot) { rest.push(n.p); continue; }
      if (n.x === undefined) { const out = Math.hypot(spot.x - size.width / 2, spot.y - size.height / 2) || 1; n.x = spot.x + (spot.x - size.width / 2) / out * 36; n.y = spot.y + (spot.y - size.height / 2) / out * 36; }
      Object.assign(n, { to: spot }, jump && { x: spot.x, y: spot.y });
    }
    more.hidden = !rest.length;
    more.textContent = t('Noch {n} zeigen', { n: rest.length });
  }

  function update(state) {
    fire = state;
    const ids = new Set(fire.people.map(p => p.id));
    for (const [id, n] of nodes) if (!ids.has(id)) {
      nodes.delete(id);
      if (n.el === document.activeElement) root.querySelector('h1').focus();
      n.el.disabled = true; n.el.classList.add('gone'); setTimeout(() => n.el.remove(), calm.matches ? 0 : 700);
    }
    for (const p of fire.people) {
      let n = nodes.get(p.id);
      if (!n) {
        n = { el: h('button', { type: 'button', class: 'spark', onclick: () => tap(p.id) }), phase: hash(p.id) / 2 ** 32 * 6.283, sig: '' };
        nodes.set(p.id, n); people.append(n.el);
      }
      n.p = p;
      const sig = JSON.stringify([p.contact, p.name, p.warm, p.cold, p.heart]), label = describe(p);
      if (sig !== n.sig) {
        n.sig = sig;
        n.el.classList.toggle('known', p.contact);
        const box = footprint(p);
        n.el.style.setProperty('--size', `${flameSize(p.warm)}px`); n.el.style.width = `${box.w}px`; n.el.style.height = `${box.h}px`;
        n.el.replaceChildren(...p.contact ? [avatar(p.id, p.name), h('span', { class: 'spark-name ellipsis' }, p.name.split(' ')[0])] : [flame(p), p.heart ? h('span', { class: 'spark-heart' }, sign('heart')) : '']);
      }
      if (n.el.getAttribute('aria-label') !== label) n.el.setAttribute('aria-label', label);
    }
    const n = fire.people.length, text = crowd(n), minutes = Math.max(1, Math.ceil((fire.until - now()) / 60)), hrs = Math.floor(minutes / 60);
    if (status.textContent !== text) status.textContent = text;
    alone.hidden = n > 0;
    left.textContent = t('Brennt noch {time}', { time: list([hrs && plural(hrs, 'Stunde', 'Stunden'), minutes % 60 && plural(minutes % 60, 'Minute', 'Minuten')].filter(Boolean)) });
    level = .68 + .32 * Math.min(1, (fire.until - now()) / HOURS); // brennt langsam herunter
    const why = { off: t('Bluetooth ist aus. Schalte es ein, sonst findet dein Feuer niemanden.'), denied: t('Accanto darf Bluetooth gerade nicht benutzen. Erlaube es in den Einstellungen deines Handys.') }[native.radio.state];
    trouble.hidden = !why; if (why && trouble.textContent !== why) trouble.textContent = why;
    settle(); wake();
  }
  function tap(id) { const p = nodes.get(id)?.p; if (p) p.contact ? ctx.go(`chat/${id}`) : sparkSheet(ctx, id); }
  function crowdSheet() {
    const s = sheet(h('div', { class: 'rows' }, rest.map(p => h('button', { class: 'row', onclick: () => { s.close(); tap(p.id); } }, p.contact ? avatar(p.id, p.name, { small: true }) : h('span', { class: 'fire-row-sign' }, flame(p)),
      h('span', { class: 'grow' }, p.contact ? p.name : shared(p.warm), !p.contact && h('span', { class: 'block muted small' }, sparkAt(p.heat)))))), { title: t('Auch am Feuer') });
    s.el.classList.add('fire-sheet');
  }

  const put = (n, x, y) => { n.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`; };
  /** Ein Bild. Nur bei sichtbarer Seite; wer wenig Bewegung möchte, bekommt ein Standbild. */
  function tick(time) {
    frame = 0;
    if (!paint) return;
    if (calm.matches) { for (const n of nodes.values()) if (n.to) { n.x = n.to.x; n.y = n.to.y; put(n, n.x, n.y); } paint.draw(4.2, level); return; }
    frame = requestAnimationFrame(tick);
    const step = time - last;
    if (step < FRAME || native.visible === false) return;
    last = time;
    const s = time / 1000, pull = 1 - Math.exp(-Math.min(step, 100) / 850);
    flare *= .985;
    for (const n of nodes.values()) if (n.to) {
      n.x += (n.to.x - n.x) * pull; n.y += (n.to.y - n.y) * pull;
      put(n, n.x + Math.sin(s * .5 + n.phase) * 2.5, n.y + Math.sin(s * .8 + n.phase * 2) * 3.5);
    }
    paint.draw(s, level + flare * .22);
    glow.style.opacity = (.8 + .1 * Math.sin(s * 2.3) + .06 * Math.sin(s * 5.9 + 1) + flare * .1).toFixed(3);
  }
  const wake = () => { if (!document.hidden && (!frame || calm.matches)) { cancelAnimationFrame(frame); frame = requestAnimationFrame(tick); } };
  const onShow = () => { if (document.hidden) { cancelAnimationFrame(frame); frame = 0; } else wake(); };
  document.addEventListener('visibilitychange', onShow); calm.addEventListener('change', wake);
  return { update, destroy() { cancelAnimationFrame(frame); watch.disconnect(); document.removeEventListener('visibilitychange', onShow); calm.removeEventListener('change', wake); openSpark?.close(); } };
}

// --- Plätze am Feuer ---
function hash(text) { let n = 2166136261; for (const c of String(text)) n = Math.imul(n ^ c.codePointAt(0), 16777619); n = Math.imul(n ^ n >>> 15, 2246822507); return (n ^ n >>> 13) >>> 0; }
const footprint = p => p.contact ? { w: 80, h: 70 } : { w: Math.max(48, flameSize(p.warm) + 12), h: Math.max(48, flameSize(p.warm) + 14) };

/** Jede id hat ihren festen Winkel, die Wärme bestimmt den Abstand. Ist der Platz besetzt, gilt der nächste freie. Ohne Platz fehlt der Eintrag. */
function seats(people, size, gap = 5) {
  const { width, height, scale } = size;
  const cx = width / 2, half = Math.min(cx, height * .72), cy = height * FIRE_Y, fire = { x: cx, y: cy - 10 * scale, w: 104 * scale, h: 180 * scale }, spots = new Map();
  const taken = [fire, { x: cx, y: cy + 24 * scale, w: 160 * scale, h: 60 * scale }]; // Flamme mit „Du“, dazu die Scheite
  if (people.length > 12) taken.push({ x: width - 84, y: height - 32, w: 160, h: 48 }); // Knopf für alle ohne Platz
  const free = (x, y, { w, h }) => Math.abs(x - cx) + w / 2 <= half - 6 && y - h / 2 >= 8 && y + h / 2 <= height - 8
    && taken.every(t => Math.abs(t.x - x) >= (t.w + w) / 2 + gap || Math.abs(t.y - y) >= (t.h + h) / 2 + gap);
  for (const p of people) {
    const box = footprint(p), angle = hash(p.id) / 2 ** 32 * 2 * Math.PI, dx = Math.cos(angle), dy = Math.sin(angle);
    const reach = (hw, hh) => Math.min(hw / Math.abs(dx || 1e-6), hh / Math.abs(dy || 1e-6));
    const near = reach((fire.w + box.w) / 2 + 6, (fire.h + box.h) / 2 + 8), far = Math.max(near, reach(half - box.w / 2 - 8, (dy < 0 ? fire.y : height - fire.y) - box.h / 2 - 10));
    const cold = p.heat == null ? 1 : 1 - Math.round(Math.min(1, Math.max(0, p.heat)) * 20) / 20; // kleines Zittern des Signals bewegt niemanden
    const r = near + (far - near) * cold, x0 = cx + dx * r, y0 = fire.y + dy * r;
    search: for (let d = 0; d < Math.max(width, height); d += 7) for (let i = 0, n = Math.max(1, Math.round(d * .9)); i < n; i++) {
      const a = angle + i / n * 2 * Math.PI, x = x0 + Math.cos(a) * d, y = y0 + Math.sin(a) * d;
      if (!free(x, y, box)) continue;
      const spot = { x, y, w: box.w, h: box.h };
      spots.set(p.id, spot); taken.push(spot);
      break search;
    }
  }
  return spots.size < people.length && gap ? seats(people, size, 0) : spots; // notfalls enger zusammenrücken
}

/** Jemand hat ein Herz gegeben, sich danach aber nicht zu erkennen gegeben. */
export const watchHearts = m => m.addEventListener('change', ({ detail: { type } }) => { if (type === 'refused') toast(t('Das hat nicht geklappt: Die andere Person hat dein Herz erwidert, ist aber kein Kontakt geworden. Deinen Namen kennt sie jetzt vielleicht.'), 9000); });

// --- Ein Funke ---
let openSpark = null;
function sparkSheet(ctx, id) {
  const { m } = ctx, box = h('div', { class: 'stack' }), find = () => { const fire = m.fire(); return burning(fire) ? fire.people.find(p => p.id === id) : null; };
  const sign1 = h('div', { class: 'spark-big', 'aria-hidden': 'true' }), warm = h('p', { class: 'spark-warmth', role: 'status' }), facts = h('ul', { class: 'spark-facts' }), note = h('p', { class: 'small muted' });
  const heartText = h('span'), heart = h('button', { class: 'btn wide heart-btn', onclick: guard(async () => { await m.giveHeart(id, !find()?.heart); draw(); }) }, sign('heart'), heartText);
  const hide = h('button', { class: 'btn plain wide', onclick: guard(async () => { await m.hideSpark(id); s.close(); toast(t('Dieser Funke ist ausgeblendet')); }) }, sign('hidden'), t('Ausblenden'));
  box.append(sign1, warm, facts, heart, note, hide);
  let shown = '', lost = false;
  function draw() {
    const p = find();
    if (p?.contact) return s.close();
    if (!p) {
      if (lost) return;
      lost = true; shown = '';
      box.replaceChildren(h('div', { class: 'spark-big', 'aria-hidden': 'true' }, h('span', look({ warm: 0 }))), h('p', { class: 'center', role: 'status' }, h('strong', { class: 'block' }, t('Der Funke ist weitergezogen.')), t('Vielleicht ist die Person aufgestanden oder gerade etwas zu weit weg. Kommt sie zurück, siehst du sie wieder am Feuer.')),
        h('button', { class: 'btn primary wide', onclick: () => s.close() }, t('Zurück ans Feuer')));
      return;
    }
    if (lost) { lost = false; box.replaceChildren(sign1, warm, facts, heart, note, hide); }
    const feel = warmth(p.heat);
    if (warm.textContent !== feel) warm.textContent = feel;
    const sig = JSON.stringify([p.warm, p.cold, p.languages, p.heart]);
    if (sig === shown) return;
    shown = sig;
    sign1.replaceChildren(h('span', look(p)));
    const talk = speaks(p.languages);
    facts.replaceChildren(h('li', {}, sign('flame'), h('span', {}, p.warm ? tnx(p.warm, '{n} gemeinsames Interesse', '{n} gemeinsame Interessen', { n: h('strong', {}, String(p.warm)) }) : shared(0))),
      p.cold ? h('li', { class: 'daring' }, sign('bolt'), h('span', {}, capital(dares(p.cold)))) : '',
      h('li', {}, sign('talk'), h('span', {}, talk ? capital(talk) : t('Keine gemeinsame Sprache angegeben'))));
    heart.setAttribute('aria-pressed', String(!!p.heart));
    heartText.textContent = p.heart ? t('Herz gegeben') : t('Herz geben');
    note.textContent = p.heart ? t('Die Person erfährt davon nur, wenn sie dir auch eins gibt. Dann funkt es in wenigen Sekunden. Tipp noch einmal, um es zurückzunehmen.')
      : t('Die Person erfährt davon nur, wenn sie dir auch eins gibt. Dann werdet ihr Kontakte und könnt euch schreiben.');
  }
  const off = live(ctx, ['fire', 'contacts'], draw), timer = setInterval(draw, 15_000);
  const s = sheet(box, { title: t('Jemand am Feuer'), onclose: () => { off(); clearInterval(timer); if (openSpark === s) { openSpark = null; m.lookAtSpark?.(null); } } });
  s.el.classList.add('fire-sheet');
  openSpark = s; m.lookAtSpark?.(id);
  draw();
}

/** Beide haben sich ein Herz gegeben: festliches Blatt mit den gemeinsamen Themen. */
export function celebrate(ctx, { conv, warm = [], cold = [] }) {
  openSpark?.close();
  const name = ctx.m.displayName(conv), tags = items => h('div', { class: 'tags' }, items.map(x => h('span', { class: 'chip' }, h('span', { class: 'ellipsis' }, interestName(x)))));
  const s = sheet(h('div', { class: 'stack fire-joy' }, iconBtn('close', t('Schließen'), () => s.close()),
    h('div', { class: 'joy-art', 'aria-hidden': 'true' }, [...Array(18).keys()].map(i => h('i', { vars: { '--a': `${i * 20 + (i % 3) * 7}deg`, '--r': `${56 + (i * 37) % 32}px`, '--d': `${(i % 4) * 60}ms` } })), h('span', { class: 'spark-flame one' }), h('span', { class: 'spark-flame two' })),
    h('h2', { class: 'fire-title' }, t('Es hat gefunkt')), h('p', {}, tx('Du und {name} habt euch beide ein Herz gegeben. Jetzt seid ihr Kontakte.', { name: h('strong', {}, name) })),
    warm.length > 0 && [h('h3', {}, t('Das mögt ihr beide')), tags(warm)], cold.length > 0 && [h('h3', {}, t('Hier könnt ihr euch herausfordern')), tags(cold)],
    h('button', { class: 'btn primary wide', onclick: () => { s.close(); ctx.go(`chat/${conv}`); } }, icon('send'), t('Schreiben|Knopf'))));
  s.el.classList.add('fire-sheet'); s.el.setAttribute('aria-label', t('Es hat gefunkt'));
  return s;
}

// --- Gemalt: Nacht, Holz und Flammen ---
const FIRE_Y = .56; // Höhe der Glut im Bild
function random(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32; }; }
function prepare(canvas, width, height, limit = 2) {
  const scale = Math.min(devicePixelRatio || 1, limit), c = canvas.getContext('2d');
  canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
  c.setTransform(scale, 0, 0, scale, 0, 0);
  return c;
}

/** Himmel, Sterne, Waldrand und Lichtung; horizon = Höhe des Waldrands (0 bis 1). */
function paintNight(canvas, width, height, horizon) {
  const c = prepare(canvas, width, height), rnd = random(7), line = height * horizon;
  const fill = (stops, y0, y1) => { const g = c.createLinearGradient(0, y0, 0, y1); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
  c.fillStyle = fill(['#0c0814', '#1b0f26', '#3b1b3c'], 0, line); c.fillRect(0, 0, width, line + 2);
  for (let i = 0, n = width * line / 900; i < n; i++) {
    const y = rnd() ** 1.3 * line * .74;
    c.fillStyle = `rgb(255 ${225 + Math.round(rnd() * 25)} 225 / ${.25 + rnd() * .6})`;
    c.beginPath(); c.arc(rnd() * width, y, .4 + rnd() ** 3 * 1.1, 0, 7); c.fill();
  }
  c.fillStyle = fill(['#170c1b', '#140b15', '#0b070c'], line, height); c.fillRect(0, line, width, height - line);
  for (const [color, tall, gap, drop] of [['#24132b', .3, 15, 1], ['#150b19', .2, 21, 7]]) {
    c.fillStyle = color;
    c.fillRect(0, line - 3 + drop, width, 6);
    for (let x = -10; x < width + 20; x += gap * (.55 + rnd() * .7)) {
      const ht = Math.min(130, line * tall + 26) * (.55 + rnd() * .75), w = ht * (.19 + rnd() * .07), y = line + drop;
      c.beginPath(); c.moveTo(x, y - ht);
      for (let k = 1; k <= 5; k++) { const yy = y - ht + ht * k / 5; c.lineTo(x + w * k / 5, yy); if (k < 5) c.lineTo(x + w * k / 5 * .55, yy - ht * .025); }
      for (let k = 5; k >= 1; k--) { const yy = y - ht + ht * k / 5; if (k < 5) c.lineTo(x - w * k / 5 * .55, yy - ht * .025); c.lineTo(x - w * k / 5, yy); }
      c.fill();
    }
  }
}

/** Kachelbares Rauschen: daraus entstehen die Zungen der Flamme. */
const NOISE = 128, noise = (() => {
  const rnd = random(23), out = new Float32Array(NOISE * NOISE);
  for (const [cells, share] of [[8, .55], [16, .3], [32, .15]]) {
    const grid = Float32Array.from({ length: cells * cells }, rnd), step = NOISE / cells, ease = t => t * t * (3 - 2 * t);
    for (let y = 0; y < NOISE; y++) for (let x = 0; x < NOISE; x++) {
      const gx = Math.floor(x / step), gy = Math.floor(y / step), fx = ease(x / step - gx), fy = ease(y / step - gy), at = (i, j) => grid[(j % cells) * cells + i % cells];
      out[y * NOISE + x] += share * ((at(gx, gy) * (1 - fx) + at(gx + 1, gy) * fx) * (1 - fy) + (at(gx, gy + 1) * (1 - fx) + at(gx + 1, gy + 1) * fx) * fy);
    }
  }
  return out;
})();
const smooth = (x, y) => { // zwischen den Punkten gemittelt, damit nichts springt
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, m = NOISE - 1, a = (y0 & m) * NOISE, b = (y0 + 1 & m) * NOISE;
  return (noise[a + (x0 & m)] * (1 - fx) + noise[a + (x0 + 1 & m)] * fx) * (1 - fy) + (noise[b + (x0 & m)] * (1 - fx) + noise[b + (x0 + 1 & m)] * fx) * fy;
};
/** Farben der Flamme von außen nach innen: Pflaume, Rot, Orange, Gold, fast weiß. */
const COLORS = (() => {
  const stops = [[0, 122, 46, 99, 0], [.1, 150, 42, 84, 90], [.24, 206, 62, 52, 200], [.42, 238, 112, 44, 240], [.66, 243, 178, 78, 252], [.86, 255, 222, 140, 255], [1, 255, 246, 214, 255]], out = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) { const t = i / 255, k = Math.max(1, stops.findIndex(s => s[0] >= t)), a = stops[k - 1], b = stops[k], f = (t - a[0]) / (b[0] - a[0]); for (let j = 0; j < 4; j++) out[i * 4 + j] = a[j + 1] + (b[j + 1] - a[j + 1]) * f; }
  return out;
})();

const WIDE = 220, HIGH = 330, BASE = 268; // Fläche und Höhe der Glut in Bildpunkten bei Größe 1
function createFire(canvas, scale) {
  const c = prepare(canvas, WIDE * scale, HIGH * scale), dots = [], rnd = random(41);
  c.scale(scale, scale);
  const low = document.createElement('canvas'), W = low.width = 80, H = low.height = 120, lc = low.getContext('2d'), image = lc.createImageData(W, H), px = image.data;
  const back = document.createElement('canvas'), front = document.createElement('canvas');
  for (const [cv, logs] of [[back, [[52, 20, 168, -14, 11], [164, 26, 54, -10, 11]]], [front, [[38, 38, 128, 14, 12.5], [184, 40, 96, 18, 12.5]]]]) {
    const lctx = prepare(cv, WIDE * scale, HIGH * scale); lctx.scale(scale, scale);
    for (const l of logs) log(lctx, l, rnd);
  }
  const stamp = cv => c.drawImage(cv, 0, 0, WIDE, HIGH);

  function flames(t, power) {
    for (let j = 0, o = 0; j < H; j++) {
      const v = 1 - (j + .5) / H, high = v / power, slim = Math.max(0, 1 - high);
      const width = .66 * Math.min(1, .62 + high * 2.4) * slim ** .8 * (.75 + power * .25);
      for (let i = 0; i < W; i++, o += 4) {
        const u = (i + .5) / W * 2 - 1;
        const sway = (smooth(u * 9 + 40, v * 20 - t * 17) - .5) * high * .95 + Math.sin(t * 1.3 + v * 3) * high * .05;
        const x = u + sway, tongue = smooth(x * 26 + 9, v * 19 - t * 30) - .5, fine = smooth(x * 52 + 70, v * 36 - t * 52) - .5;
        const body = width > .004 ? 1 - Math.abs(x) / width : -1;
        const heat = body * (1.05 - high * .35) + tongue * (.5 + high * 2.1) + fine * .7 * high - high * high * .62;
        const k = Math.max(0, Math.min(255, heat * 240 * Math.min(1, v * 14, (1 - v) * 7) | 0)) * 4;
        px[o] = COLORS[k]; px[o + 1] = COLORS[k + 1]; px[o + 2] = COLORS[k + 2]; px[o + 3] = COLORS[k + 3];
      }
    }
    lc.putImageData(image, 0, 0);
    c.drawImage(low, WIDE / 2 - 86, BASE + 24 - 206, 172, 206);
  }
  function embers(strength, t) {
    const g = c.createRadialGradient(WIDE / 2, BASE + 14, 2, WIDE / 2, BASE + 14, 58), beat = .75 + .25 * Math.sin(t * 1.7);
    g.addColorStop(0, `rgb(255 170 80 / ${.8 * strength * beat + .12})`); g.addColorStop(.45, `rgb(220 70 40 / ${.5 * strength * beat + .1})`); g.addColorStop(1, 'rgb(150 40 60 / 0)');
    c.save(); c.globalCompositeOperation = 'lighter'; c.translate(0, (BASE + 14) * .5); c.scale(1, .5); c.fillStyle = g; c.fillRect(0, BASE - 80, WIDE, 200); c.restore();
  }
  const spawn = lift => dots.push({ x: WIDE / 2 + (Math.random() - .5) * 46, y: BASE - 20 - Math.random() * 50, vx: (Math.random() - .5) * 14, vy: -(34 + Math.random() * 46) * lift, age: 0, life: 1.4 + Math.random() * 1.9, r: .7 + Math.random() * 1.2 });
  let before = 0;
  return {
    /** power 0: kaltes Holz mit etwas Restglut */
    draw(t, power) {
      const dt = Math.min(.1, Math.max(0, t - before)); before = t;
      c.clearRect(0, 0, WIDE, HIGH);
      stamp(back); embers(power ? 1 : .35, t);
      if (power) flames(t, Math.min(1.08, power * .92));
      stamp(front); embers(power ? .55 : .12, t);
      if (!power) return;
      if (dt && dots.length < 40 && Math.random() < dt * 5 * power) spawn(1);
      c.globalCompositeOperation = 'lighter';
      for (let i = dots.length - 1; i >= 0; i--) {
        const d = dots[i]; d.age += dt;
        if (d.age > d.life) { dots.splice(i, 1); continue; }
        d.x += (d.vx + Math.sin(t * 3 + i) * 9) * dt; d.y += d.vy * dt;
        c.fillStyle = `rgb(255 ${Math.round(200 - 90 * d.age / d.life)} 90 / ${(1 - d.age / d.life) * .95})`;
        c.beginPath(); c.arc(d.x, d.y, d.r, 0, 7); c.fill();
      }
      c.globalCompositeOperation = 'source-over';
    },
    burst(n) { for (let i = 0; i < n; i++) spawn(1.5); },
  };
}

/** Ein Holzscheit von (x1, y1) nach (x2, y2), Höhen ab der Glut; das erste Ende zeigt die Schnittfläche. */
function log(c, [x1, y1, x2, y2, r], rnd) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  c.save(); c.translate(x1, BASE + y1); c.rotate(Math.atan2(y2 - y1, x2 - x1));
  const flip = x2 < x1 ? -1 : 1; c.scale(1, flip); // Licht kommt immer von oben
  const bark = c.createLinearGradient(0, -r, 0, r);
  for (const [at, color] of [[0, '#a4552f'], [.22, '#6b3626'], [.6, '#3a1d1d'], [1, '#1b0e14']]) bark.addColorStop(at, color);
  c.fillStyle = bark; c.beginPath(); c.roundRect(0, -r, len, r * 2, [0, r * .7, r * .7, 0]); c.fill();
  c.lineWidth = 1; c.lineCap = 'round';
  for (let i = 0; i < 11; i++) { const x = 6 + rnd() * (len - 26), y = (rnd() * 1.6 - .8) * r; c.strokeStyle = i % 3 ? 'rgb(20 8 14 / .5)' : 'rgb(224 130 74 / .28)'; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 7, y + rnd() * 2 - 1, x + 9 + rnd() * 12, y); c.stroke(); }
  const cut = c.createRadialGradient(0, 0, 1, 0, 0, r);
  cut.addColorStop(0, '#d59a63'); cut.addColorStop(.75, '#a5663f'); cut.addColorStop(1, '#5b2f24');
  c.fillStyle = cut; c.beginPath(); c.ellipse(0, 0, r * .55, r, 0, 0, 7); c.fill();
  c.strokeStyle = 'rgb(82 38 26 / .55)'; for (const k of [.68, .38]) { c.beginPath(); c.ellipse(0, 0, r * .55 * k, r * k, 0, 0, 7); c.stroke(); }
  c.restore();
}
