// Planned and silent messages: choosing a time, what is still waiting, and the shell's alarm. Sending happens in core/planned.js.
import { nextAt } from '../core/planned.js';
import { dayOf } from '../core/jots.js';
import { fmtTime, h, icon, menuSheet, sheet, toast } from './dom.js';
import { t, tn } from './lang.js';
import { far, planTime } from './lines.js';
import { secret } from './lock.js';
import { guard, live } from './parts.js';
import { swallowClick } from './message-actions.js';

const HOLD = 450, DAYS = 7; // how many evenings ahead the iPhone gives diary reminders if Accanto is never opened
const secs = () => Date.now() / 1000;
const local = ts => { const d = new Date(ts * 1000); return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const typed = field => field.value ? new Date(field.value).getTime() / 1000 : NaN;

/** A long press or right click on a button opens something other than a tap does. open(target) returns false if there is nothing at the moment. */
export function onHold(el, open) {
  let timer = 0, x = 0, y = 0, done = false;
  const end = () => { clearTimeout(timer); timer = 0; };
  el.addEventListener('pointerdown', e => { done = false; if (e.pointerType === 'mouse' || e.button) return; x = e.clientX; y = e.clientY; timer = setTimeout(() => { done = true; swallowClick(); if (open(e.target) !== false) navigator.vibrate?.(12); }, HOLD); });
  el.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 12) end(); });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(type, end);
  el.addEventListener('contextmenu', e => { e.preventDefault(); if (!done && !timer) open(e.target); }); // on the phone the context menu fires afterwards as well
}
export const silentItem = run => ({ icon: 'mute', label: t('Send silently'), run });
export const laterItem = run => ({ icon: 'clock', label: t('Send later …'), run });

let exact = true; // Android may wake to the exact minute
function promise({ native }, own) {
  if (!native) return own ? t('Accanto has to be open here at that time.') : t('Goes out as soon as it’s time and Accanto is open here.');
  if (native.staysAwake) return own ? t('Your phone reminds you, even if Accanto is closed.') : t('Goes out from this phone, even if Accanto is closed. The phone just has to be on and connected.');
  return own ? t('Your iPhone reminds you, even if Accanto is closed.') : t('If Accanto is closed by then, your iPhone lets you know, and one tap sends it.');
}
const about = (platform, own) => [h('p', { class: 'muted small' }, promise(platform, own)),
  platform.native?.staysAwake && !exact && h('button', { type: 'button', class: 'row', onclick: guard(() => platform.native.permitExact()) }, icon('clock'), h('span', { class: 'grow' }, t('Allow exact times'), h('span', { class: 'block muted small' }, t('Otherwise Android may be a few minutes late.'))))];
const quietly = on => { const box = h('input', { type: 'checkbox', role: 'switch', checked: !!on }); return { box, el: h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Silent'), h('span', { class: 'block muted small' }, t('Arrives without a sound.'))), box) }; };

function quick() {
  const now = new Date(), on = (plus, hour) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + plus, hour).getTime() / 1000, monday = (8 - now.getDay()) % 7 || 7;
  return [[t('In an hour'), Math.floor(secs()) + 3600], now.getHours() < 19 && [t('This evening'), on(0, 20)], [t('Tomorrow morning'), on(1, 8)], monday > 1 && [t('Monday morning'), on(monday, 8)]].filter(Boolean);
}
/** When? Tapping a suggestion plans it at once. plan(at, silent) may fail, then the sheet stays open. choices: other suggestions [[label, at]], until: no later than this, more: what else to offer */
export function pickTime(ctx, { own, plan, choices, until, more }) {
  const { box, el } = quietly(false), go = at => guard(async () => { await plan(typeof at === 'function' ? at() : at, !own && box.checked); s.close(); });
  const field = h('input', { type: 'datetime-local', class: 'input', min: local(secs() + 60), ...(until && { max: local(until) }), value: local(until ? Math.max(secs() + 60, Math.min(secs() + 7200, until)) : secs() + 7200), 'aria-label': t('Day and time') });
  const s = sheet(h('div', { class: 'stack' }, h('div', { class: 'rows' }, (choices ?? quick()).map(([label, at]) => h('button', { type: 'button', class: 'row', onclick: go(at) }, icon('clock'), h('span', { class: 'grow' }, label), h('span', { class: 'muted' }, choices || far(at) > 1 ? planTime(at) : fmtTime(at))))),
    h('form', { class: 'inline', onsubmit: go(() => typed(field)) }, field, h('button', { class: 'btn primary' }, own ? t('Remind me') : t('Schedule'))), !own && h('div', { class: 'rows' }, el), more?.(() => s.close()), about(ctx.platform, own)), { title: own ? t('When should I remind you?') : t('When should it be sent?') });
}
/** Text, time and sound of a waiting message */
function change(ctx, row) {
  const { m } = ctx, own = row.conv === m.me.pubkey, { box, el } = quietly(row.silent);
  const text = h('textarea', { class: 'input', rows: 4, 'aria-label': t('Message'), value: row.text }), field = h('input', { type: 'datetime-local', class: 'input', min: local(secs() + 60), value: local(row.late ? secs() + 3600 : row.at), 'aria-label': t('Day and time') });
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { await m.replan(row.id, { at: typed(field), text: text.value, silent: !own && box.checked }); s.close(); }) },
    text, field, !own && h('div', { class: 'rows' }, el), h('button', { class: 'btn primary' }, t('Save'))), { title: t('Scheduled message') });
}
function openList(ctx, conv) {
  const { m } = ctx, rows = h('div', { class: 'rows' });
  const actions = row => menuSheet([{ icon: 'send', label: t('Send now'), run: guard(() => m.sendPlanned(row.id)) }, { icon: 'edit', label: t('Change'), run: () => change(ctx, row) },
    { icon: 'trash', label: t('Delete'), danger: true, run: guard(async () => { await m.unplan(row.id); toast(t('Deleted')); }) }], { title: planTime(row.at) });
  const s = sheet(h('div', { class: 'stack' }, rows, about(ctx.platform, conv === m.me.pubkey)), { title: t('Scheduled'), onclose: () => off() });
  const draw = () => {
    const all = m.planned(conv);
    if (!all.length) return s.close();
    rows.replaceChildren(...all.map(r => h('button', { type: 'button', class: 'row planned', onclick: () => r.meetup ? (s.close(), ctx.go(`meetup/${r.meetup}`)) : actions(r) }, icon(r.meetup ? 'meetup' : r.late ? 'warn' : 'clock'), h('span', { class: 'grow' }, h('span', { class: 'planned-text' }, r.text), h('span', { class: `block small ${r.late ? 'danger' : 'muted'}` }, state(r), r.silent && icon('mute', t('Silent')))), icon(r.meetup ? 'next' : 'more'))));
  };
  const off = live(ctx, ['planned'], draw); draw();
}
const state = r => r.failed ? t('Not sent: {time}', { time: planTime(r.at) }) : r.late ? t('Missed: {time}', { time: planTime(r.at) }) : planTime(r.at);

/** Row above the input while something is waiting in this chat */
export function createPlanStrip(ctx, conv) {
  const name = h('span', { class: 'grow ellipsis' }), sign = h('span', { class: 'plan-sign' }), el = h('button', { type: 'button', class: 'play-strip plan-strip', hidden: true, onclick: () => openList(ctx, conv) }, sign, name, icon('next'));
  const draw = () => {
    const all = ctx.m.planned(conv), late = all.filter(r => r.late), next = all.find(r => !r.late);
    el.hidden = !all.length; el.classList.toggle('late', late.length > 0);
    if (!all.length) return;
    sign.replaceChildren(icon(late.length ? 'warn' : 'clock'));
    name.replaceChildren(...late.length ? [state(late[0])] : [h('b', {}, tn(all.length, '{n} scheduled', '{n} scheduled')), ` · ${planTime(next.at)}`]);
  };
  draw(); const off = live(ctx, ['planned'], draw), timer = setInterval(draw, 60_000);
  return { el, destroy() { off(); clearInterval(timer); } };
}
/** On the home screen only what cannot continue without me */
export function overdueRow({ m, go }) {
  const name = h('span', { class: 'grow' }), el = h('button', { class: 'notice action', hidden: true, onclick: () => { const [first] = m.planned().filter(r => r.late); if (first) go(`chat/${first.conv}`); } }, icon('clock'), name, icon('down'));
  const draw = () => { const n = m.planned().filter(r => r.late).length; el.hidden = !n; name.textContent = tn(n, '{n} scheduled message is waiting for you', '{n} scheduled messages are waiting for you'); };
  return { el, draw };
}

/** Diary reminder in the evening: row and sheet */
export function diaryReminder(ctx) {
  const { m, platform } = ctx, value = h('span', { class: 'block muted small' }), el = h('button', { type: 'button', class: 'row diary-bell', onclick: open }, icon('bell'), h('span', { class: 'grow' }, t('Diary reminder'), value), icon('next'));
  const clockTime = clock => fmtTime(nextAt(clock, secs()));
  const draw = () => { value.textContent = m.diaryClock ? t('Daily at {time}', { time: clockTime(m.diaryClock) }) : t('Off'); };
  function open() {
    const field = h('input', { type: 'time', class: 'input', required: true, value: m.diaryClock || '21:00', 'aria-label': t('Time|Clock') });
    const set = clock => guard(async () => {
      const at = clock ?? field.value; await m.remindDiary(at, t('How was your day?')); s.close();
      if (at) { platform.native?.allowNotify().catch(() => {}); toast(t('Daily at {time}', { time: clockTime(at) })); } else toast(t('No more reminders'));
    });
    const s = sheet(h('form', { class: 'stack', onsubmit: set() }, h('p', {}, t('If there’s nothing written for today yet, the question about your day arrives as a message in your notes.')), h('div', { class: 'inline' }, field, h('button', { class: 'btn primary' }, m.diaryClock ? t('Save') : t('Remind me'))),
      m.diaryClock && h('button', { type: 'button', class: 'btn', onclick: set('') }, t('Stop reminding me')), about(platform, true)), { title: t('Diary reminder') });
  }
  draw();
  return { el, draw };
}

/** Tells when something was due and keeps the shell's alarm up to date. */
const lists = new Map(); let told = ''; // profile → { at, list }: the shell has only one alarm for all of them
export function startPlanned(ctx, up) {
  const { m, platform: { native, desk } } = ctx, { tag, link, label: named } = ctx.outside, shell = native ?? desk, looking = () => !document.hidden && (!shell || shell.visible);
  let timer = 0;
  const label = conv => m.conversation(conv)?.name ?? '', open = (conv, meetup) => m.settings.noteText && !secret(ctx, conv) && !(meetup && secret(ctx, m.message(meetup)?.conv));
  function dues() {
    const out = [], add = (at, title, text, path) => out.push({ at: at * 1000, title: named(title), text, path: link(path) });
    for (const r of m.dues()) {
      if (!r.clock) { r.conv === m.me.pubkey ? add(r.at, t('Reminder'), open(r.conv, r.meetup) ? r.text : t('Notes to self'), r.meetup ? `meetup/${r.meetup}` : `chat/${r.conv}`) : add(r.at, label(r.conv), t('Your scheduled message is due. Tap to send it.'), `chat/${r.conv}`); continue; }
      let at = r.at;
      for (let i = 0; i < DAYS; i++, at = nextAt(r.clock, at)) if (!m.diary().some(x => x.day === dayOf(at))) add(at, t('Diary'), t('How was your day?'), 'diary/neu');
    }
    return out.sort((a, b) => a.at - b.at);
  }
  const wake = async () => {
    if (!native) return;
    lists.set(m, { at: (m.me && m.dues()[0]?.at * 1000) || 0, list: m.me ? dues() : [] });
    const all = [...lists.values()], list = all.flatMap(x => x.list).sort((a, b) => a.at - b.at), at = Math.min(...all.map(x => x.at).filter(Boolean)), sig = JSON.stringify([at, list]);
    if (sig === told) return;
    told = sig;
    try { ({ exact = true } = await native.due(Number.isFinite(at) ? at : 0, list) ?? {}); } catch (e) { told = ''; console.warn('Alarm', e.message); }
  };
  const soon = () => { clearTimeout(timer); timer = setTimeout(wake, 200); };
  m.addEventListener('change', async ({ detail: { type, message: msg, meetup } }) => {
    if (['planned', 'diary', 'settings', 'account'].includes(type)) soon();
    if (type !== 'planned' || !msg) return;
    const { conv, text, diary } = msg, own = conv === m.me.pubkey;
    if (looking()) { if (!location.hash.startsWith(`#/chat/${conv}`)) toast(own ? text : t('Scheduled message to {name} has gone out', { name: label(conv) }), 5000); return; }
    await up;
    if (own && shell && m.settings.notes) shell.notify(tag(diary ? 'tagebuch' : conv), named(diary ? t('Diary') : t('Reminder')), diary || open(conv, meetup) ? text : t('Notes to self'), link(diary ? 'diary/neu' : meetup ? `meetup/${meetup}` : `chat/${conv}`)).catch(() => {});
  });
  // This uses up the alarm, even if nothing changes in the list
  native?.on('due', () => { told = ''; m.wake().catch(() => {}); soon(); });
  native?.on('visible', () => { told = ''; soon(); }); // perhaps the exact time has just been allowed
  document.addEventListener('lock', soon); up?.then(soon, () => {});
}
