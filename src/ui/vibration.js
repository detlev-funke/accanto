// How the phone vibrates for each kind of notification (Android, Notes.java). Android keeps the choice and can change it too, so it is always asked there.
import { h, icon, sheet, toast } from './dom.js';
import { t, tk } from './lang.js';
import { section } from './parts.js';

/** Milliseconds: pause, buzz, pause, buzz … Notes.java starts out with four of these. */
export const RHYTHMS = {
  [tk('Short')]: [0, 200], [tk('Two short')]: [0, 150, 120, 150], [tk('Three short')]: [0, 150, 120, 150, 120, 150],
  [tk('Long')]: [0, 700], [tk('Two long')]: [0, 600, 400, 600], [tk('Short and long')]: [0, 150, 150, 600], [tk('Off')]: [],
};
const KINDS = () => [['messages', 'user', t('Messages from contacts')], ['others', 'bell', t('Groups and everything else'), t('Also reminders, waves and new people nearby.')], ['games', 'game', t('Games'), t('Invites and moves')], ['calls', 'phone', t('Calls')]];
const nameOf = p => Object.keys(RHYTHMS).find(k => String(RHYTHMS[k]) === String(p)) ?? 'On'; // some phones have rhythms of their own
const feel = p => navigator.vibrate?.(p.length ? p.slice(1) : 0);

const picture = p => h('span', { class: 'rhythm', 'aria-hidden': 'true' }, p.slice(1).map((ms, i) => { const el = h('i', { class: i % 2 ? '' : 'buzz' }); el.style.width = `${ms / 25}px`; return el; }));

/** Trying them out only plays them; Android hears about the choice once the sheet closes. */
function choose(title, now, save) {
  let want = nameOf(now);
  sheet(h('div', { role: 'radiogroup', 'aria-label': title }, h('p', { class: 'muted small' }, t('Tap a rhythm to feel it.')),
    Object.entries(RHYTHMS).map(([name, p]) => h('label', { class: 'row pick' }, h('input', { type: 'radio', name: 'rhythm', checked: name === want, onclick: () => { want = name; feel(p); } }), h('span', { class: 'tick' }, icon('check')), h('span', { class: 'grow' }, t(name)), picture(p)))),
  { title, onclose: () => { feel([]); if (want !== nameOf(now)) save(RHYTHMS[want]); } });
}

/** For the notifications page: { el, off } */
export function vibrationPart({ native }) {
  const box = h('div', { class: 'rows' }), warn = e => console.warn('Vibration', e.message);
  const draw = async () => {
    const { vibration } = await native.reach();
    box.replaceChildren(...KINDS().map(([kind, sign, label, hint]) => {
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
