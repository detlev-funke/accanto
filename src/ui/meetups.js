// Meetups: card in the chat, the page with who is coming, and suggesting or changing one. What counts is worked out in core/meetup.js.
import { calendarFile, DATES, MAYBE, NO, NOTE_MAX, PLACE_MAX, TITLE_MAX, YES } from '../core/meetup.js';
import { utf8ToBytes } from '../core/bytes.js';
import { exactly } from './area.js';
import { confirmSheet, h, icon, iconBtn, sheet, toast } from './dom.js';
import { sayWhere } from './files.js';
import { t, tk } from './lang.js';
import { placeName, planTime, spanTime } from './lines.js';
import { createMap, mapLinks } from './map.js';
import { guard, live, page, topBar } from './parts.js';
import { pickTime } from './planned.js';
import { faces, names, steps } from './poll.js';
import { richText } from './richtext.js';

const LEVEL = { [YES]: tk('Coming'), [MAYBE]: tk('Maybe'), [NO]: tk('Can’t come') }, ORDER = [YES, MAYBE, NO];
const now = () => Date.now() / 1000;
/** A mark instead of a heading: the words on the buttons are about myself, in many languages they do not fit other people */
const mark = level => h('span', { class: 'meetup-mark', title: t(LEVEL[level]), role: 'img', 'aria-label': t(LEVEL[level]) }, level === MAYBE ? '?' : icon(level === YES ? 'check' : 'close'));
const fact = (sign, text) => h('span', { class: 'meetup-fact' }, icon(sign), h('span', {}, text));
/** Most who are coming, then most who might */
const best = x => { const worth = d => d.who[YES].length * 1000 + d.who[MAYBE].length, top = Math.max(...x.dates.map(worth)); return x.dates.filter(d => worth(d) === top).length < x.dates.length ? d => worth(d) === top : () => false; };

export function meetupCard(msg, { m, ctx }) {
  const x = m.meetupOf(msg), go = () => ctx.go(`meetup/${msg.id}`), level = x.set && x.mine?.[x.when[0].at];
  const coming = x.set ? x.dates[0].who[YES] : [...new Set(x.dates.flatMap(d => d.who[YES]))];
  return h('div', { class: `poll meetup ${x.open ? '' : 'past'}` },
    h('button', { type: 'button', class: 'poll-head', onclick: go }, h('span', { class: 'game-sign' }, icon('meetup')), h('span', { class: 'grow' }, h('span', { class: 'block small poll-kind' }, x.off ? t('Called off|Meetup') : x.over ? t('It’s over') : t('Meetup')), h('b', { class: 'meetup-title' }, x.title)), icon('next')),
    h('button', { type: 'button', class: 'meetup-facts', onclick: go }, x.dates.slice(0, 4).map(d => h('span', { class: 'meetup-when' }, fact('clock', spanTime(d)), !x.set && d.who[YES].length > 0 && h('b', { class: 'small' }, d.who[YES].length))), x.dates.length > 4 && h('span', {}, '…'), x.place && fact('find', placeName(x.place)),
      coming.length > 0 && !x.off && h('span', { class: 'meetup-who' }, mark(YES), faces(m, coming))),
    x.open && (!x.mine || x.dates.some(d => x.mine[d.at] === undefined)) ? h('button', { type: 'button', class: 'btn primary small wide', onclick: go }, t('Are you coming?'))
      : x.open && !x.host && x.set && level !== YES && h('span', { class: 'small' }, `${t('You')}: ${t(LEVEL[level])}`));
}

// --- The page ---
export function render(root, { id }, ctx) {
  const { m } = ctx, box = h('div', { class: 'stack poll-page' }); let shown = '', gone = false;
  root.append(topBar(ctx, t('Meetup')), page(box));
  const draw = async () => {
    const x = m.meetupOf(await m.recall(id)); if (gone) return;
    const next = JSON.stringify([x, m.reminderOf(id), x?.dates.flatMap(d => d.who.flat()).concat(x.left).map(p => m.displayName(p))]); if (next === shown) return; shown = next;
    const { name, value } = document.activeElement ?? {}, focus = name && box.contains(document.activeElement);
    box.replaceChildren(...x ? content(ctx, x).flat().filter(Boolean) : [h('div', { class: 'empty' }, h('p', {}, t('This meetup no longer exists.')))]);
    if (focus) box.querySelector(`input[name="${CSS.escape(name)}"][value="${CSS.escape(value)}"]`)?.focus();
  };
  draw(); const off = live(ctx, ['message', 'conversations', 'contacts', 'planned'], draw, 60), timer = setInterval(draw, 60_000); return () => { gone = true; off(); clearInterval(timer); };
}
function content(ctx, x) {
  const { m } = ctx, asked = best(x), who = (d, level) => d.who[level].length > 0 && h('div', { class: 'meetup-who' }, mark(level), faces(m, d.who[level]), h('span', { class: 'muted small' }, names(m, d.who[level])));
  const answer = d => x.open && steps(`when-${d.at}`, ORDER.map(l => [l, t(LEVEL[l])]), x.mine?.[d.at], guard(l => m.answerMeetup(x.id, { [d.at]: l })));
  const row = (sign, label, run, { value, danger } = {}) => h('button', { type: 'button', class: `row ${danger ? 'danger' : ''}`, onclick: guard(run) }, icon(sign), h('span', { class: 'grow' }, label, value && h('span', { class: 'block muted small' }, value)));
  const [first] = x.dates, reminder = m.reminderOf(x.id), ahead = x.set && x.open && first.at > now();
  return [
    h('div', {}, h('h1', {}, x.title), x.off ? h('p', { class: 'meetup-off' }, t('Called off|Meetup')) : x.over && h('p', { class: 'muted small' }, t('It’s over'))),
    h('div', { class: 'meetup-facts' }, x.set && fact('clock', spanTime(first)), x.place && (x.place.lat === undefined ? fact('find', x.place.name) : h('button', { type: 'button', class: 'meetup-place', onclick: () => showPlace(x.place) }, fact('find', placeName(x.place)), icon('next')))),
    x.note && h('p', { class: 'meetup-note' }, richText(x.note)),
    x.open && h('h2', {}, t('Are you coming?')),
    x.set ? h('div', { class: 'stack', role: 'radiogroup', 'aria-label': t('Are you coming?') }, answer(first), !x.off && ORDER.map(l => who(first, l)))
      : x.dates.map(d => h('div', { class: 'poll-choice', role: 'radiogroup', 'aria-label': spanTime(d) }, h('div', { class: 'poll-choice-head' }, h('b', { class: 'grow' }, spanTime(d)), asked(d) && h('span', { class: 'poll-best small' }, icon('star'), t('Suits best'))), answer(d), ORDER.map(l => who(d, l)),
        x.host && x.open && d.at > now() && h('button', { type: 'button', class: 'btn small', onclick: guard(() => m.changeMeetup(x.id, { when: [{ at: d.at, end: d.end }] })) }, icon('check'), t('Pick this date')))),
    x.open && x.left.length > 0 && x.left.length <= 12 && h('p', { class: 'muted small' }, t('Still missing: {names}', { names: names(m, x.left) })),
    h('div', { class: 'rows meetup-do' }, ahead && x.mine?.[first.at] > NO && row('bell', t('Remind me'), () => remind(ctx, x, reminder), { value: reminder > 0 && planTime(reminder) }),
      ahead && row('calendar', t('Add to calendar'), () => toCalendar(ctx, x)),
      x.host && x.open && row('edit', t('Change'), () => form(ctx, x.conv, x)),
      x.host && x.open && row('close', t('Call it off'), async () => { if (await confirmSheet({ title: t('Call off this meetup?'), text: t('Everyone in the chat will see it.'), ok: t('Call it off'), danger: true })) await m.changeMeetup(x.id, { off: true }); }, { danger: true })),
  ];
}
function remind(ctx, { id, when: [{ at }] }, old) {
  const { m } = ctx, choices = [[t('When it starts'), at], [t('Half an hour before'), at - 1800], [t('Two hours before'), at - 7200], [t('A day before'), at - 86_400]].filter(([, x]) => x > now() + 60);
  pickTime(ctx, { own: true, choices, until: at, plan: async x => { await m.remindMeetup(id, x); ctx.platform.native?.allowNotify().catch(() => {}); toast(`${t('Reminder')}: ${planTime(x)}`); },
    more: close => old > 0 && h('button', { type: 'button', class: 'btn', onclick: guard(async () => { await m.remindMeetup(id, 0); close(); }) }, t('Stop reminding me')) });
}
/** In the shells the calendar app opens the file, in the browser it is saved or shared */
async function toCalendar({ platform }, x) {
  const name = `${x.title}.ics`, type = 'text/calendar', bytes = utf8ToBytes(calendarFile(x.id, x, now()));
  if (platform.native) try { return void await platform.openFile(name, type, async () => bytes); } catch (e) { console.warn('Calendar', e.message); } // no app for it
  sayWhere(await platform.saveManually(name, bytes, type));
}

// --- Places ---
const pin = () => h('span', { class: 'meetup-pin' }, icon('find'));
/** The map only loads once someone wants to see it */
function showPlace(place) {
  const map = createMap({ label: t('Map') }); map.set([{ id: 'place', lat: place.lat, lon: place.lon, el: pin() }]);
  sheet(h('div', { class: 'stack' }, h('div', { class: 'meetup-map' }, map.el), mapLinks(place)), { title: placeName(place), onclose: () => map.destroy() });
}
const WIDE = { lat: 49, lon: 10 }; // nothing known: Central Europe from far above
function pickPlace(ctx, place, done) {
  const { m } = ctx, map = createMap({ label: t('Map') }), known = m.settings.places, near = m.placeOf() ?? known[0]; let named = '';
  const at = (x, zoom, name = '') => { named = name; map.look(x, zoom); };
  const spot = iconBtn('compass', t('Your location'), guard(async () => { spot.disabled = true; try { at(await exactly(ctx), 16); } finally { spot.disabled = false; } }));
  at(place?.lat !== undefined ? place : near ?? WIDE, place?.lat !== undefined ? 16 : near ? 12 : 4);
  const s = sheet(h('div', { class: 'stack' }, known.length > 0 && h('div', { class: 'chips' }, known.map(p => h('button', { type: 'button', class: 'chip', onclick: () => at(p, 16, p.name) }, p.name))),
    h('div', { class: 'meetup-map' }, map.el, h('span', { class: 'meetup-pin middle', 'aria-hidden': 'true' }, icon('find')), h('div', { class: 'find-zoom' }, iconBtn('plus', t('Zoom in'), () => map.zoom(1)), iconBtn('minus', t('Zoom out'), () => map.zoom(-1)), spot)),
    h('p', { class: 'muted small' }, t('Move the map until the pin is in the right spot.')),
    h('button', { type: 'button', class: 'btn primary wide', onclick: () => { const { lat, lon } = map.middle(); s.close(); done({ lat, lon, name: named }); } }, t('Use this'))), { title: t('Pick on the map'), onclose: () => map.destroy() });
}

// --- Suggesting and changing ---
const two = n => String(n).padStart(2, '0'), dayText = ts => { const d = new Date(ts * 1000); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; }, clockText = ts => { const d = new Date(ts * 1000); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const labelled = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
/** The dates: one line each with day, start and end */
function dates(start) {
  const box = h('div', { class: 'stack' }), all = [], more = h('button', { type: 'button', class: 'btn plain wide', onclick: () => add().focus() }, icon('plus'), t('Another date'));
  const fit = () => { more.hidden = all.length >= DATES; for (const x of all) { x.drop.hidden = all.length < 2; x.el.classList.toggle('alone', all.length < 2); } };
  function add(x) {
    const day = h('input', { type: 'date', class: 'input', min: dayText(Math.min(now(), x?.at ?? Infinity)), value: x ? dayText(x.at) : all.at(-1)?.day.value ?? '' }), from = h('input', { type: 'time', class: 'input', value: x ? clockText(x.at) : all.at(-1)?.from.value ?? '' }), to = h('input', { type: 'time', class: 'input', value: x?.end ? clockText(x.end) : all.at(-1)?.to.value ?? '' });
    const drop = iconBtn('close', t('Remove'), () => { all.splice(all.indexOf(one), 1); el.remove(); fit(); }), el = h('div', { class: 'meetup-date' }, labelled(t('Day'), day), labelled(t('From|Clock'), from), labelled(t('To|Clock'), to), drop), one = { el, day, from, to, drop, was: x, kept: x && [day.value, from.value, to.value].join() };
    all.push(one); box.append(el); fit(); return day;
  }
  for (const x of start) add(x); if (!start.length) add(); // a long one keeps its end as long as nobody touches it
  return { el: h('div', { class: 'stack' }, box, more), value: () => all.map(x => {
    if (x.was && x.kept === [x.day.value, x.from.value, x.to.value].join()) return x.was;
    const empty = [x.day, x.from].find(f => !f.value); if (empty) { empty.focus(); throw new Error(t('Something is still missing')); }
    const at = new Date(`${x.day.value}T${x.from.value}`), end = x.to.value && new Date(`${x.day.value}T${x.to.value}`); if (end && end <= at) end.setDate(end.getDate() + 1); // past midnight
    return { at: at.getTime() / 1000, ...(end && { end: end.getTime() / 1000 }) };
  }) };
}
/** old: one that is there already */
function form(ctx, conv, old, { thread, done } = {}) {
  const { m } = ctx, title = h('input', { class: 'input', maxLength: TITLE_MAX, autocomplete: 'off', value: old?.title ?? '', placeholder: t('What are you up to?'), 'aria-label': t('What are you up to?') }), when = dates(old?.when ?? []);
  const where = h('input', { class: 'input', maxLength: PLACE_MAX, autocomplete: 'off', value: old?.place?.name ?? '', 'aria-label': t('Where') }), note = h('textarea', { class: 'input', rows: 2, maxLength: NOTE_MAX, value: old?.note ?? '', placeholder: t('What to bring, or anything else'), 'aria-label': t('Note') });
  let spot = old?.place?.lat !== undefined ? old.place : null; const marked = h('button', { type: 'button', class: 'chip meetup-spot', onclick: () => { spot = null; say(); } }, icon('find'), t('Place on the map'), icon('close', t('Remove'))), say = () => { marked.hidden = !spot; }; say();
  const map = iconBtn('map', t('Pick on the map'), () => pickPlace(ctx, spot, x => { spot = x; if (x.name) where.value = x.name; say(); }), { class: 'btn meetup-open' });
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => {
    if (!title.value.trim()) { title.focus(); throw new Error(t('Something is still missing')); }
    const x = { title: title.value, when: when.value(), place: { name: where.value, ...(spot && { lat: spot.lat, lon: spot.lon }) }, note: note.value };
    if (old) await m.changeMeetup(old.id, x); else { const msg = await m.suggestMeetup(conv, x, { thread }); done?.(msg); } s.close();
  }) }, title, when.el, h('div', { class: 'field' }, h('span', {}, t('Where')), h('div', { class: 'inline' }, where, map), marked), note, h('div', { class: 'meetup-go' }, h('button', { class: 'btn primary wide' }, old ? t('Save') : t('Send')))), { title: old ? t('Change') : t('Suggest a meetup') });
  if (!old) title.focus();
}
export const newMeetup = (ctx, conv, more) => form(ctx, conv, null, more);
