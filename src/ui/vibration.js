// How the phone vibrates for each kind of notification (Android, Notes.java). Android keeps the choice and can change it too, so it is always asked there.
import { h, icon, sheet, toast } from './dom.js';
import { t, tk } from './lang.js';
import { section } from './parts.js';

/** Milliseconds: pause, buzz, pause, buzz … Notes.java starts out with some of these. */
export const RHYTHMS = {
  [tk('Off')]: [],
  [tk('Short')]: [0, 200], [tk('Two short')]: [0, 150, 120, 150], [tk('Three short')]: [0, 150, 120, 150, 120, 150],
  [tk('Long')]: [0, 700], [tk('Two long')]: [0, 600, 400, 600], [tk('Short and long')]: [0, 150, 150, 600],
};
const KINDS = () => [['messages', 'user', t('Messages from contacts')], ['others', 'bell', t('Groups and everything else'), t('Also reminders and waves.')], ['nearby', 'near', t('New people nearby')], ['games', 'game', t('Games'), t('Invites and moves')], ['calls', 'phone', t('Calls')]];
const OWN = tk('Own rhythm'), KEPT = 'accanto-rhythm';
const nameOf = p => Object.keys(RHYTHMS).find(k => String(RHYTHMS[k]) === String(p)) ?? (p.length > 1 ? OWN : 'On'); // a phone may have a rhythm we do not know
const feel = p => navigator.vibrate?.(p.length ? p.slice(1) : 0);

const picture = (p, room = 70) => {
  const all = p.slice(1), scale = Math.max(25, all.reduce((a, b) => a + b, 0) / room);
  return h('span', { class: 'rhythm', 'aria-hidden': 'true' }, all.map((ms, i) => { const el = h('i', { class: i % 2 ? '' : 'buzz' }); el.style.width = `${ms / scale}px`; return el; }));
};

// --- A rhythm of one's own, knocked on a pad: every press and pause counts exactly as long as it was ---
const MOST = 20, LONGEST = 2000, SHORTEST = 30, STILL = 1200; // MOST and LONGEST: what Bridge.java takes; SHORTEST: a motor hardly moves in less; STILL: after that much silence it is complete
/** [[pressed, let go] …] in ms → rhythm */
export function rhythmOf(presses) {
  const fit = (ms, most) => Math.min(most, Math.max(SHORTEST, Math.round(ms)));
  return presses.slice(0, MOST).flatMap(([down, up], i) => [i ? fit(down - presses[i - 1][1], STILL) : 0, fit(up - down, LONGEST)]);
}
function pad(own, done) {
  let presses = [], down = 0, timer;
  const shown = h('span', { class: 'rhythm-shown' }), say = h('span', { role: 'status' });
  const draw = p => { shown.replaceChildren(p.length ? picture(p, 220) : ''); say.textContent = p.length && !presses.length ? t('Press again to start over.') : t('Press and hold here the way it should vibrate.'); };
  const finish = () => { const p = rhythmOf(presses); presses = []; draw(p); done(p); feel(p); };
  const press = () => { if (down || presses.length >= MOST) return; clearTimeout(timer); down = performance.now(); el.classList.add('held'); navigator.vibrate?.(LONGEST); };
  const release = () => {
    if (!down) return;
    presses.push([down, performance.now()]); down = 0; el.classList.remove('held'); navigator.vibrate?.(0); draw(rhythmOf(presses));
    timer = setTimeout(finish, presses.length < MOST ? STILL : 400);
  };
  const key = run => e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) run(); } };
  const el = h('button', { type: 'button', class: 'rhythm-pad', onpointerdown: e => { if (e.button) return; el.setPointerCapture(e.pointerId); press(); }, onpointerup: release, onpointercancel: release, onkeydown: key(press), onkeyup: key(release), onblur: release, oncontextmenu: e => e.preventDefault() }, say, shown);
  draw(own);
  return { el, /** Closed before the silence was over: what is there counts. */ end() { release(); clearTimeout(timer); if (presses.length) done(rhythmOf(presses)); } };
}

/** Trying them out only plays them; Android hears about the choice once the sheet closes. */
function choose(title, now, save) {
  let want = nameOf(now), own = want === OWN ? now : kept();
  const drawn = h('span', {}, picture(own)), mine = pad(own, p => { own = p; drawn.replaceChildren(picture(p)); });
  const pick = name => { want = name; mine.el.hidden = name !== OWN; };
  const row = (name, p, shape) => h('label', { class: 'row pick' }, h('input', { type: 'radio', name: 'rhythm', checked: name === want, onclick: () => { pick(name); feel(p()); if (name === OWN) mine.el.scrollIntoView({ block: 'nearest' }); } }), h('span', { class: 'tick' }, icon('check')), h('span', { class: 'grow' }, t(name)), shape);
  pick(want);
  sheet(h('div', { role: 'radiogroup', 'aria-label': title }, h('p', { class: 'muted small' }, t('Tap a rhythm to feel it.')),
    Object.entries(RHYTHMS).map(([name, p]) => row(name, () => p, picture(p))), row(OWN, () => own, drawn), mine.el),
  { title, onclose: () => {
    mine.end(); feel([]);
    if (want === OWN && own.length) try { localStorage.setItem(KEPT, JSON.stringify(own)); } catch { /* full */ }
    const next = want === OWN ? own.length ? own : now : RHYTHMS[want] ?? now; // nothing knocked yet: it stays as it was
    if (String(next) !== String(now)) save(next);
  } });
}
/** The last rhythm of one's own, on offer for the other kinds too */
function kept() { try { const p = JSON.parse(localStorage.getItem(KEPT)); return Array.isArray(p) && p.every(Number.isFinite) ? p : []; } catch { return []; } }

/** For the notifications page: { el, off } */
export function vibrationPart(ctx) {
  const { m, platform: { native } } = ctx;
  const box = h('div', { class: 'rows' }), warn = e => console.warn('Vibration', e.message);
  const draw = async () => {
    const { vibration } = await native.reach();
    box.replaceChildren(...KINDS().filter(([kind]) => ({ nearby: ctx.radio && m.uses('meet'), games: ctx.all.some(c => c.m?.uses('play')) })[kind] ?? true).map(([kind, sign, label, hint]) => {
      const now = vibration[kind], save = p => native.vibrate(kind, p).catch(e => { warn(e); toast(t('That didn’t work')); }).then(draw).catch(warn);
      return h('button', { class: 'row', onclick: () => choose(label, now, save) }, icon(sign), h('span', { class: 'grow' }, label, hint && h('span', { class: 'block muted small' }, hint)), h('span', { class: 'muted' }, t(nameOf(now))));
    }));
  };
  const look = () => { if (!document.hidden) draw().catch(warn); }; // back from Android's settings
  look(); document.addEventListener('visibilitychange', look);
  return { el: section(t('Vibration'), box), off: () => document.removeEventListener('visibilitychange', look) };
}

/** Android rings only while Accanto is not visible; otherwise the page vibrates itself, in the same rhythm. */
export const callBuzz = async native => native?.staysAwake ? (await native.reach()).vibration.calls.slice(1) : [400, 250, 400];
