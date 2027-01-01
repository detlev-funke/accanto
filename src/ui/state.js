// Status: what I am up to, seen by all contacts of this profile. And the quiet times in which it does not notify.
import { fmtTime, h, icon, sheet, toast } from './dom.js';
import { date, firstDay, list, t } from './lang.js';
import { every, guard, live, section } from './parts.js';

const LOOKS = { free: ['star', () => t('Up for anything')], away: ['clock', () => t('Away')], dnd: ['minus', () => t('Do not disturb')], meeting: ['users', () => t('In a meeting')], vacation: ['sun', () => t('On vacation')] };
const HOUR = 3600, WEEK = 7 * 24 * HOUR, secs = () => Math.floor(Date.now() / 1000), local = ts => new Date(ts * 1000 - new Date(ts * 1000).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
const sameDay = ts => new Date(ts * 1000).toDateString() === new Date().toDateString();
const untilText = ts => t('until {day}', { day: sameDay(ts) ? fmtTime(ts) : date(ts, ts - secs() < WEEK ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'long' }) });

const read = (m, id) => m.uses('presence') ? m.state(id) : null;
const words = s => [s.s && LOOKS[s.s][1](), s.text, s.until && untilText(s.until)].filter(Boolean).join(' · ');
/** “In a meeting · back soon · until 15:00”, empty without a status. id: of a contact, otherwise my own */
export const stateText = (m, id) => { const s = read(m, id); return s ? words(s) : ''; };
const when = ms => Number.isFinite(ms) ? untilText(ms / 1000) : '';
/** Status of a contact, or that they have quiet time right now */
export const restText = (m, id) => { const x = m.away(id); return stateText(m, id) || (x ? [t('Quiet time'), when(x.until)].filter(Boolean).join(' · ') : ''); };
export const mark = s => h('span', { class: `state-mark ${s}`, role: 'img', 'aria-label': LOOKS[s][1](), title: LOOKS[s][1]() }, icon(LOOKS[s][0]));
/** A picture with the sign of the status at its edge, or a green dot for whoever is online. dot: false where “Online” is written next to it, sign: false where the status is */
export function faced(face, m, id, { dot = true, sign = true } = {}) { const s = sign && read(m, id)?.s; return s || (dot && id && m.online(id)) ? h('span', { class: 'faced' }, face, s ? mark(s) : h('span', { class: 'state-mark online', role: 'img', 'aria-label': t('Online'), title: t('Online') })) : face; }

/** Next to the name in the overview: the sign and what it says, or null */
export function stateNote(m, id) { const text = restText(m, id), s = read(m, id)?.s; return text ? h('span', { class: 'who-state', title: text }, s ? mark(s) : !read(m, id) && icon('moon'), h('span', { class: 'ellipsis' }, text)) : null; }

/** Row on my profile page: { el, draw } */
export function stateRow(ctx) {
  const sign = h('span', { class: 'state-sign' }), now = h('span', { class: 'block muted small' }), el = h('button', { type: 'button', class: 'row', onclick: () => choose(ctx) }, sign, h('span', { class: 'grow' }, t('My status'), now), icon('next'));
  const draw = () => { const s = read(ctx.m); el.hidden = !ctx.m.uses('presence'); sign.replaceChildren(s?.s ? mark(s.s) : icon('user')); now.textContent = s ? [words(s), s.auto && t('from your calendar')].filter(Boolean).join(' · ') : t('Online – all your contacts can see it when you change this.'); };
  draw(); return { el, draw };
}
function choose(ctx) {
  const { m } = ctx, now = m.state(); let s = now?.s ?? '', ends = now?.until ? 'at' : '';
  const text = h('input', { class: 'input', maxLength: 80, autocomplete: 'off', value: now?.text ?? '', placeholder: t('e.g. back at three') }), at = h('input', { type: 'datetime-local', class: 'input', min: local(secs() + 60), value: local(now?.until || secs() + 24 * HOUR), 'aria-label': t('Day and time') });
  let hold = now?.hold ?? false; // away keeps notifying, on vacation only the work profile stops
  const holds = h('input', { type: 'checkbox', role: 'switch', onchange: () => { hold = holds.checked; } }), note = h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Hold back notifications'), h('span', { class: 'block muted small' }, t('During this time, this profile doesn’t notify you either. Messages still arrive.'))), holds);
  const states = h('div', { class: 'rows', role: 'radiogroup', 'aria-label': t('My status') }, ['', ...Object.keys(LOOKS)].map(id => h('label', { class: 'row' }, id ? mark(id) : h('span', { class: 'state-mark online' }), h('span', { class: 'grow' }, id ? LOOKS[id][1]() : t('Online')),
    h('input', { type: 'radio', name: 'state', checked: id === s, onchange: () => { s = id; hold = ['dnd', 'meeting'].includes(id) || (id === 'vacation' && ctx.profile.kind === 'work'); if (text.value === now?.text) text.value = ''; draw(); } })))); // what was said belonged to the previous status
  const day = new Date(), chips = h('div', { class: 'chips wrap', role: 'group', 'aria-label': t('How long?') }, [['', t('Until I change it back')], ['1', t('1 hour')], ['4', t('4 hours')], ['day', t('Today')], ['at', t('Until …')]].map(([id, label]) => h('button', { type: 'button', class: 'chip', 'data-ends': id, onclick: () => { ends = id; draw(); if (id === 'at') at.focus(); } }, label)));
  const time = h('div', { class: 'field' }, h('span', {}, t('How long?')), chips, at);
  function draw() { note.hidden = !s; holds.checked = hold; time.hidden = !s && !text.value.trim(); at.hidden = ends !== 'at'; for (const c of chips.children) c.setAttribute('aria-pressed', String(c.dataset.ends === ends)); }
  text.addEventListener('input', draw);
  const until = () => ends === 'day' ? new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime() / 1000 : ends === 'at' ? Math.floor(new Date(at.value).getTime() / 1000) || 0 : ends ? secs() + ends * HOUR : 0;
  const box = sheet(h('form', { class: 'stack', onsubmit: guard(async () => {
    const end = until(); if (end && end <= secs()) return toast(t('This time has already passed'));
    await m.setState({ s, text: text.value, until: end, hold: !!s && hold }); box.close();
  }) }, states, note, h('label', { class: 'field' }, h('span', {}, t('Say more (optional)')), text), time, h('button', { class: 'btn primary wide' }, t('Done'))), { title: t('My status') });
  draw();
}

// --- Quiet times: for each day of the week, apply to one profile on all of the user's own devices ---
const clock = min => fmtTime(new Date(2026, 0, 5, 0, min).getTime() / 1000), field = min => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`, minutes = value => { const [a, b] = value.split(':'); return a * 60 + +b; };
const dayName = (d, weekday) => date(new Date(2026, 0, 4 + d, 12).getTime() / 1000, { weekday }); // 4 January 2026 was a Sunday
const inOrder = days => { const first = firstDay() % 7; return [...days].sort((a, b) => (a - first + 7) % 7 - (b - first + 7) % 7); };
const EVERY = [0, 1, 2, 3, 4, 5, 6], NIGHT = { days: EVERY, from: 22 * 60, to: 7 * 60 }, AFTER = { days: [1, 2, 3, 4, 5], from: 18 * 60, to: 8 * 60 }, WEEKEND = { days: [0, 6], from: 0, to: 0 };
const spanText = ({ from, to }) => from === to && !from ? t('All day') : `${clock(from)} – ${clock(to)}`;
const daysText = days => days.length === 7 ? t('Every day') : list(inOrder(days).map(d => dayName(d, days.length > 2 ? 'short' : 'long')));
/** For the notifications page: { el, off } */
export function quietPart(ctx) {
  const { m } = ctx, box = h('div', { class: 'rows' }), note = h('p', { class: 'muted small' });
  const save = quiet => m.setSettings({ quiet: { ...m.settings.quiet, ...quiet } });
  const draw = () => {
    const { on, times } = m.settings.quiet, end = m.hushed();
    // Switched on for the first time: something that fits is already there
    const start = () => times.length ? {} : { times: ctx.profile.kind === 'work' ? [AFTER, WEEKEND] : [NIGHT] };
    const toggle = h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: guard(async () => { try { await save({ on: toggle.checked, ...(toggle.checked && start()) }); } finally { draw(); } }) });
    box.replaceChildren(h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Keep quiet at certain times'), h('span', { class: 'block muted small' }, t('No notifications and no ringing. Afterwards you’ll see what came in.'))), toggle),
      ...on ? times.map((x, i) => h('button', { type: 'button', class: 'row', onclick: () => edit(x, next => save({ times: next ? times.with(i, next) : times.toSpliced(i, 1) })) }, icon('moon'), h('span', { class: 'grow' }, daysText(x.days), h('span', { class: 'block muted small' }, spanText(x))), icon('edit', t('Edit')))) : [],
      on && times.length < 10 ? h('button', { type: 'button', class: 'row', onclick: () => edit(null, x => save({ times: [...times, x] })) }, icon('plus'), h('span', { class: 'grow' }, t('Add a time'))) : '');
    const urgent = h('input', { type: 'checkbox', role: 'switch', checked: m.settings.urgent, onchange: guard(async () => { try { await m.setSettings({ urgent: urgent.checked }); } finally { draw(); } }) });
    box.append(h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Let urgent messages through'), h('span', { class: 'block muted small' }, t('In quiet times and during your status, contacts can still reach you with a message they mark as urgent. If you answer “Can’t right now”, that person can’t do this again for a day. If you turn this off, your contacts see that.'))), urgent));
    note.hidden = !end; note.textContent = !end ? '' : Number.isFinite(end) ? t('Quiet right now, {until}.', { until: untilText(end / 1000) }) : t('Quiet right now, because of your status.');
  };
  draw(); return { el: section(ctx.all.filter(c => c.m?.me).length > 1 ? t('Quiet times of this profile') : t('Quiet times'), box, note), off: live(ctx, ['settings', 'state'], draw) };
}
function edit(x, save) {
  const now = x ?? { days: [], from: 12 * 60, to: 13 * 60 }, days = new Set(now.days), time = (label, value) => { const el = h('input', { type: 'time', class: 'input', required: true, value: field(value) }); return { el: h('label', { class: 'field grow' }, h('span', {}, label), el), read: () => minutes(el.value) }; };
  const from = time(t('From|Clock'), now.from), to = time(t('To|Clock'), now.to);
  const chips = h('div', { class: 'chips wrap weekdays', role: 'group', 'aria-label': t('Days') }, inOrder(EVERY).map(d => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(days.has(d)), 'aria-label': dayName(d, 'long'), onclick: e => { if (!days.delete(d)) days.add(d); e.currentTarget.setAttribute('aria-pressed', String(days.has(d))); } }, dayName(d, 'short'))));
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { if (!days.size) return toast(t('Choose at least one day')); await save({ days: [...days], from: from.read(), to: to.read() }); s.close(); }) },
    chips, h('div', { class: 'times' }, from.el, to.el), h('p', { class: 'muted small' }, t('If it ends earlier than it starts, it runs into the next day. The same time twice means the whole day.')), h('button', { class: 'btn primary wide' }, t('Save')),
    x && h('button', { type: 'button', class: 'btn wide danger', onclick: guard(async () => { await save(null); s.close(); }) }, t('Delete'))), { title: x ? t('Edit') : t('Add a time') });
}

// --- Writing to someone who is holding back notifications: say so, and offer to get through anyway ---
/** Above the input field: { el, urgent(): is the next message, spent(), off } */
export function restStrip(ctx, id) {
  const { m } = ctx, text = h('span', { class: 'grow' }), el = h('div', { class: 'rest-strip', hidden: true, 'aria-live': 'polite' }); let on = false;
  const button = h('button', { type: 'button', class: 'chip', onpointerdown: e => { if (document.activeElement?.matches('textarea')) e.preventDefault(); }, onclick: () => { on = !on; draw(); } }, icon('warn'), t('Urgent'));
  el.append(icon('moon'), text, button);
  function draw() {
    const x = m.away(id); el.hidden = !x; if (!x) { on = false; return; }
    if (x.why) on = false;
    button.hidden = !!x.why; button.setAttribute('aria-pressed', String(on)); el.classList.toggle('urgent', on);
    text.textContent = on ? t('Your next message gets through anyway.') : [t('{name} isn’t getting notifications right now.', { name: m.displayName(id) }), x.why === 'closed' ? t('Urgent messages are turned off there.') : x.why && t('Urgent works again {from}.', { from: from(x.again / 1000) })].filter(Boolean).join(' ');
  }
  draw(); const stops = [live(ctx, ['state', 'contacts'], draw), every(20_000, draw)];
  return { el, urgent: () => on, spent() { on = false; draw(); }, off() { stops.forEach(f => f()); } };
}
const from = ts => t('from {time}', { time: sameDay(ts) ? fmtTime(ts) : date(ts, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) });
