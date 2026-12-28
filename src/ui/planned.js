// Geplante und lautlose Nachrichten: Zeit aussuchen, was noch wartet, und der Wecker der Hülle. Verschickt wird in core/planned.js.
import { nextAt } from '../core/planned.js';
import { dayOf } from '../core/jots.js';
import { fmtTime, h, icon, menuSheet, sheet, toast } from './dom.js';
import { date, t, tn } from './lang.js';
import { guard, live } from './parts.js';
import { swallowClick } from './message-actions.js';

const HOLD = 450, DAYS = 7; // so viele Abende im Voraus erinnert das iPhone ans Tagebuch, falls Accanto nie offen ist
const secs = () => Date.now() / 1000;
const far = ts => Math.round((new Date(ts * 1000).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
/** „Heute, 20:00“ */
export const planTime = ts => { const d = far(ts); return `${d === 0 ? t('Heute') : d === 1 ? t('Morgen') : date(ts, { weekday: 'short', day: 'numeric', month: 'short', ...(Math.abs(d) > 300 && { year: 'numeric' }) })}, ${fmtTime(ts)}`; };
const local = ts => { const d = new Date(ts * 1000); return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const typed = field => field.value ? new Date(field.value).getTime() / 1000 : NaN;

/** Langes Drücken oder Rechtsklick auf einen Knopf öffnet etwas anderes als das Tippen. open() liefert false, wenn es gerade nichts gibt. */
export function onHold(el, open) {
  let timer = 0, x = 0, y = 0, done = false;
  const end = () => { clearTimeout(timer); timer = 0; };
  el.addEventListener('pointerdown', e => { done = false; if (e.pointerType === 'mouse' || e.button) return; x = e.clientX; y = e.clientY; timer = setTimeout(() => { done = true; swallowClick(); if (open() !== false) navigator.vibrate?.(12); }, HOLD); });
  el.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 12) end(); });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(type, end);
  el.addEventListener('contextmenu', e => { e.preventDefault(); if (!done && !timer) open(); }); // auf dem Handy meldet sich danach auch noch das Kontextmenü
}
export const silentItem = run => ({ icon: 'mute', label: t('Lautlos senden'), run });
export const laterItem = run => ({ icon: 'clock', label: t('Später senden …'), run });

let exact = true; // Android darf auf die Minute genau wecken
function promise({ native }, own) {
  if (!native) return own ? t('Accanto muss dann hier offen sein.') : t('Geht raus, sobald es so weit ist und Accanto hier offen ist.');
  if (native.staysAwake) return own ? t('Dein Handy erinnert dich, auch wenn Accanto zu ist.') : t('Geht von diesem Handy raus, auch wenn Accanto zu ist. Es muss dann nur an sein und Netz haben.');
  return own ? t('Dein iPhone erinnert dich, auch wenn Accanto zu ist.') : t('Ist Accanto dann zu, meldet sich dein iPhone, und nach einem Tippen geht sie raus.');
}
const about = (platform, own) => [h('p', { class: 'muted small' }, promise(platform, own)),
  platform.native?.staysAwake && !exact && h('button', { type: 'button', class: 'row', onclick: guard(() => platform.native.permitExact()) }, icon('clock'), h('span', { class: 'grow' }, t('Genaue Uhrzeit erlauben'), h('span', { class: 'block muted small' }, t('Sonst kann Android sich um einige Minuten verspäten.'))))];
const quietly = on => { const box = h('input', { type: 'checkbox', role: 'switch', checked: !!on }); return { box, el: h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Lautlos'), h('span', { class: 'block muted small' }, t('Kommt ohne Ton an.'))), box) }; };

function quick() {
  const now = new Date(), on = (plus, hour) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + plus, hour).getTime() / 1000, monday = (8 - now.getDay()) % 7 || 7;
  return [[t('In einer Stunde'), Math.floor(secs()) + 3600], now.getHours() < 19 && [t('Heute Abend'), on(0, 20)], [t('Morgen früh'), on(1, 8)], monday > 1 && [t('Montag früh'), on(monday, 8)]].filter(Boolean);
}
/** Wann? Ein Tippen auf einen Vorschlag plant sofort. plan(at, silent) darf scheitern, dann bleibt das Blatt offen. */
export function pickTime(ctx, { own, plan }) {
  const { box, el } = quietly(false), go = at => guard(async () => { await plan(typeof at === 'function' ? at() : at, !own && box.checked); s.close(); });
  const field = h('input', { type: 'datetime-local', class: 'input', min: local(secs() + 60), value: local(secs() + 7200), 'aria-label': t('Tag und Uhrzeit') });
  const s = sheet(h('div', { class: 'stack' }, h('div', { class: 'rows' }, quick().map(([label, at]) => h('button', { type: 'button', class: 'row', onclick: go(at) }, icon('clock'), h('span', { class: 'grow' }, label), h('span', { class: 'muted' }, far(at) > 1 ? planTime(at) : fmtTime(at))))),
    h('form', { class: 'inline', onsubmit: go(() => typed(field)) }, field, h('button', { class: 'btn primary' }, own ? t('Erinnern') : t('Planen'))), !own && h('div', { class: 'rows' }, el), about(ctx.platform, own)), { title: own ? t('Wann erinnern?') : t('Wann senden?') });
}
/** Text, Zeit und Ton einer wartenden Nachricht */
function change(ctx, row) {
  const { m } = ctx, own = row.conv === m.me.pubkey, { box, el } = quietly(row.silent);
  const text = h('textarea', { class: 'input', rows: 4, 'aria-label': t('Nachricht'), value: row.text }), field = h('input', { type: 'datetime-local', class: 'input', min: local(secs() + 60), value: local(row.late ? secs() + 3600 : row.at), 'aria-label': t('Tag und Uhrzeit') });
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { await m.replan(row.id, { at: typed(field), text: text.value, silent: !own && box.checked }); s.close(); }) },
    text, field, !own && h('div', { class: 'rows' }, el), h('button', { class: 'btn primary' }, t('Speichern'))), { title: t('Geplante Nachricht') });
}
function openList(ctx, conv) {
  const { m } = ctx, rows = h('div', { class: 'rows' });
  const actions = row => menuSheet([{ icon: 'send', label: t('Jetzt senden'), run: guard(() => m.sendPlanned(row.id)) }, { icon: 'edit', label: t('Ändern'), run: () => change(ctx, row) },
    { icon: 'trash', label: t('Löschen'), danger: true, run: guard(async () => { await m.unplan(row.id); toast(t('Gelöscht')); }) }], { title: planTime(row.at) });
  const s = sheet(h('div', { class: 'stack' }, rows, about(ctx.platform, conv === m.me.pubkey)), { title: t('Geplant'), onclose: () => off() });
  const draw = () => {
    const all = m.planned(conv);
    if (!all.length) return s.close();
    rows.replaceChildren(...all.map(r => h('button', { type: 'button', class: 'row planned', onclick: () => actions(r) }, icon(r.late ? 'warn' : 'clock'), h('span', { class: 'grow' }, h('span', { class: 'planned-text' }, r.text), h('span', { class: `block small ${r.late ? 'danger' : 'muted'}` }, state(r), r.silent && icon('mute', t('Lautlos')))), icon('more'))));
  };
  const off = live(ctx, ['planned'], draw); draw();
}
const state = r => r.failed ? t('Ging nicht raus: {time}', { time: planTime(r.at) }) : r.late ? t('Verpasst: {time}', { time: planTime(r.at) }) : planTime(r.at);

/** Zeile über der Eingabe, solange in diesem Chat etwas wartet */
export function createPlanStrip(ctx, conv) {
  const name = h('span', { class: 'grow ellipsis' }), sign = h('span', { class: 'plan-sign' }), el = h('button', { type: 'button', class: 'play-strip plan-strip', hidden: true, onclick: () => openList(ctx, conv) }, sign, name, icon('next'));
  const draw = () => {
    const all = ctx.m.planned(conv), late = all.filter(r => r.late), next = all.find(r => !r.late);
    el.hidden = !all.length; el.classList.toggle('late', late.length > 0);
    if (!all.length) return;
    sign.replaceChildren(icon(late.length ? 'warn' : 'clock'));
    name.replaceChildren(...late.length ? [state(late[0])] : [h('b', {}, tn(all.length, '{n} geplant', '{n} geplant')), ` · ${planTime(next.at)}`]);
  };
  draw(); const off = live(ctx, ['planned'], draw), timer = setInterval(draw, 60_000);
  return { el, destroy() { off(); clearInterval(timer); } };
}
/** Auf dem Startbildschirm nur, was ohne mich nicht mehr weitergeht */
export function overdueRow({ m, go }) {
  const name = h('span', { class: 'grow' }), el = h('button', { class: 'notice action', hidden: true, onclick: () => { const [first] = m.planned().filter(r => r.late); if (first) go(`chat/${first.conv}`); } }, icon('clock'), name, icon('down'));
  const draw = () => { const n = m.planned().filter(r => r.late).length; el.hidden = !n; name.textContent = tn(n, 'Eine geplante Nachricht wartet auf dich', '{n} geplante Nachrichten warten auf dich'); };
  return { el, draw };
}

/** Abends ans Tagebuch erinnern: Zeile und Blatt */
export function diaryReminder(ctx) {
  const { m, platform } = ctx, value = h('span', { class: 'block muted small' }), el = h('button', { type: 'button', class: 'row diary-bell', onclick: open }, icon('bell'), h('span', { class: 'grow' }, t('Ans Tagebuch erinnern'), value), icon('next'));
  const clockTime = clock => fmtTime(nextAt(clock, secs()));
  const draw = () => { value.textContent = m.diaryClock ? t('Täglich um {time}', { time: clockTime(m.diaryClock) }) : t('Aus'); };
  function open() {
    const field = h('input', { type: 'time', class: 'input', required: true, value: m.diaryClock || '21:00', 'aria-label': t('Uhrzeit') });
    const set = clock => guard(async () => {
      const at = clock ?? field.value; await m.remindDiary(at, t('Wie war dein Tag?')); s.close();
      if (at) { platform.native?.allowNotify().catch(() => {}); toast(t('Täglich um {time}', { time: clockTime(at) })); } else toast(t('Keine Erinnerung mehr'));
    });
    const s = sheet(h('form', { class: 'stack', onsubmit: set() }, h('p', {}, t('Steht für heute noch nichts da, kommt die Frage nach deinem Tag als Nachricht in deine Notizen.')), h('div', { class: 'inline' }, field, h('button', { class: 'btn primary' }, m.diaryClock ? t('Speichern') : t('Erinnern'))),
      m.diaryClock && h('button', { type: 'button', class: 'btn', onclick: set('') }, t('Nicht mehr erinnern')), about(platform, true)), { title: t('Ans Tagebuch erinnern') });
  }
  draw();
  return { el, draw };
}

/** Sagt Bescheid, wenn etwas dran war, und hält den Wecker der Hülle aktuell. */
export function startPlanned(ctx, up) {
  const { m, platform: { native } } = ctx, looking = () => !document.hidden && (!native || native.visible);
  let told = '', timer = 0;
  const label = conv => m.conversation(conv)?.name ?? '';
  function dues() {
    const out = [], add = (at, title, text, path) => out.push({ at: at * 1000, title, text, path });
    for (const r of m.dues()) {
      if (!r.clock) { r.conv === m.me.pubkey ? add(r.at, t('Erinnerung'), m.settings.noteText ? r.text : t('Notizen an mich'), `chat/${r.conv}`) : add(r.at, label(r.conv), t('Deine geplante Nachricht ist dran. Tipp, damit sie rausgeht.'), `chat/${r.conv}`); continue; }
      let at = r.at;
      for (let i = 0; i < DAYS; i++, at = nextAt(r.clock, at)) if (!m.diary().some(x => x.day === dayOf(at))) add(at, t('Tagebuch'), t('Wie war dein Tag?'), 'diary/neu');
    }
    return out.sort((a, b) => a.at - b.at);
  }
  const wake = async () => {
    if (!native) return;
    const list = m.me ? dues() : [], at = (m.me && m.dues()[0]?.at * 1000) || 0, sig = JSON.stringify([at, list]);
    if (sig === told) return;
    told = sig;
    try { ({ exact = true } = await native.due(at, list) ?? {}); } catch (e) { told = ''; console.warn('Wecker', e.message); }
  };
  const soon = () => { clearTimeout(timer); timer = setTimeout(wake, 200); };
  m.addEventListener('change', async ({ detail: { type, message: msg } }) => {
    if (['planned', 'diary', 'settings', 'account'].includes(type)) soon();
    if (type !== 'planned' || !msg) return;
    const { conv, text, diary } = msg, own = conv === m.me.pubkey;
    if (looking()) { if (!location.hash.startsWith(`#/chat/${conv}`)) toast(own ? text : t('Geplante Nachricht an {name} ist raus', { name: label(conv) }), 5000); return; }
    await up;
    if (own && native && m.settings.notes) native.notify(diary ? 'tagebuch' : conv, diary ? t('Tagebuch') : t('Erinnerung'), diary || m.settings.noteText ? text : t('Notizen an mich'), diary ? 'diary/neu' : `chat/${conv}`).catch(() => {});
  });
  // Der Wecker ist damit verbraucht, auch wenn sich an der Liste nichts ändert
  native?.on('due', () => { told = ''; m.wake().catch(() => {}); soon(); });
  native?.on('visible', () => { told = ''; soon(); }); // vielleicht wurde die genaue Uhrzeit gerade erlaubt
  up?.then(soon, () => {});
}
