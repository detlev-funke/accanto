// Below a voice message: what is said in it. Recognition happens on the device (platform/speech.js); where that is not possible, none of this appears.
import { copyText, h, icon, iconBtn, sheet } from './dom.js';
import { fileBytes } from './files.js';
import { capital, displayLang, lang, LANGS, t, tk } from './lang.js';
import { matchRanges } from '../core/text.js';
import { languageName } from './names.js';
import { guard } from './parts.js';
import { highlight } from './richtext.js';

const CHOICE = 'accanto-text-sprache', LONG = 600; // characters; longer texts are collapsed at first
const WHY = { nothing: tk('Nothing could be made out.'), denied: tk('Accanto can’t use speech recognition right now. Allow it in your phone’s settings.'), mic: tk('Android requires the microphone permission for this. Allow it in your phone’s settings.'), broken: tk('Your device can’t play this recording'), failed: tk('That didn’t work') };
const jobs = new Map(), folds = new Map(), draws = new WeakMap(); // Message → job, expanded or collapsed; node → draw
let able, asking, turn = Promise.resolve(); // able: what the device can do, null = nothing; turn: one recording after the other

const redraw = id => { for (const el of document.querySelectorAll('.said')) if (!id || el.dataset.of === id) draws.get(el)?.(); };
/** Is something running right now? Then the page stays awake. */
export const writing = () => [...jobs.values()].some(j => !j.why);
export const canWrite = msg => !!able && msg.type === 'audio' && !msg.deleted && !msg.said && (!jobs.has(msg.id) || !!jobs.get(msg.id).why);
export function stopWriting(id) { const job = jobs.get(id); if (!job) return; jobs.delete(id); job.stop.abort(); redraw(id); }

// --- Languages ---
const base = id => id.split('-')[0], nameOf = id => capital(languageName(base(id)) ?? displayLang(id) ?? id);
/** de → de-DE; recognisers want a region. The device's own takes precedence. */
function wishes(m) {
  const own = navigator.languages.filter(id => id.includes('-')), ids = [...LANGS.map(l => l.id), ...m.settings.languages];
  return [...new Set([...own, ...ids.map(id => { try { const l = new Intl.Locale(id).maximize(); return l.region && `${l.language}-${l.region}`; } catch { return null; } }).filter(Boolean)])];
}
/** Only one region per language, preferably one that is already there */
async function ask({ m, platform: { speech } }) {
  const wanted = wishes(m), found = await speech.info(wanted), byLang = new Map();
  if (!found) { able = null; return; }
  for (const x of (found.langs.length ? found.langs : wanted.map(id => ({ id })))) { const old = byLang.get(base(x.id)); if (!old || (old.state !== 'ready' && x.state === 'ready')) byLang.set(base(x.id), x); }
  able = { load: found.load, langs: [...byLang.values()] };
}
const look = ctx => asking ??= ask(ctx).catch(e => { console.warn('Speech recognition', e); able = null; }).then(() => redraw());
/** Last chosen, otherwise the language of the app */
function chosen() {
  let last; try { last = localStorage.getItem(CHOICE); } catch { /* blocked */ }
  return able.langs.find(l => base(l.id) === last) ?? able.langs.find(l => base(l.id) === lang()) ?? able.langs[0];
}
function pick(ctx, msg) {
  const now = chosen(), s = sheet(h('div', { class: 'rows' }, now.better && h('button', { type: 'button', class: 'row', onclick: () => { s.close(); improve(ctx, msg, now); } }, icon('download'),
    h('span', { class: 'grow' }, t('Download language pack'), h('span', { class: 'block muted small' }, t('{language}, for more accurate text', { language: nameOf(now.id) })))), able.langs.toSorted((a, b) => nameOf(a.id).localeCompare(nameOf(b.id), lang())).map(l => h('button', { type: 'button', class: 'row', 'aria-pressed': String(l === now), onclick: () => {
    try { localStorage.setItem(CHOICE, base(l.id)); } catch { /* blocked */ }
    s.close(); redraw(); write(ctx, msg);
  } }, h('span', { class: 'grow' }, nameOf(l.id), l.state === 'missing' && h('span', { class: 'block muted small' }, t('Language pack not installed yet'))), l === now && icon('check')))), { title: t('Language of the recording') });
}

// --- Jobs ---
/** Is someone on a call here right now? Then microphone and computing time belong to the call. */
const talking = m => m.phone.busy && m.phone.view().state !== 'ring';
/** Waits until the call is over or (want) there is one. */
const until = (m, want, signal) => new Promise(ok => {
  if (talking(m) === want) return ok();
  const off = new AbortController(), look = () => { if (signal.aborted || talking(m) === want) { off.abort(); ok(); } };
  m.addEventListener('change', look, { signal: off.signal }); signal.addEventListener('abort', look, { signal: off.signal });
});
/** If a call comes in between, this recording starts again afterwards. */
async function heed({ m, platform: { speech } }, samples, lang, { signal, restart, ...on }) {
  for (;;) {
    await until(m, false, signal); signal.throwIfAborted();
    const pause = new AbortController(), done = new AbortController();
    until(m, true, AbortSignal.any([signal, done.signal])).then(() => { if (!done.signal.aborted && !signal.aborted) pause.abort(); });
    try { return await speech.run(samples, lang, { ...on, signal: AbortSignal.any([signal, pause.signal]) }); } catch (e) { if (signal.aborted || !pause.signal.aborted) throw e; restart(); } finally { done.abort(); }
  }
}
/** Keeps running even if the chat is left. */
export function write(ctx, msg) {
  const { id } = msg, { speech } = ctx.platform, language = chosen(), job = { stop: new AbortController(), language, text: '', at: null }, { signal } = job.stop, mine = () => jobs.get(id) === job;
  stopWriting(id);
  jobs.set(id, job); redraw(id);
  if (language.state === 'missing') { job.why = 'lang'; return redraw(id); }
  turn = turn.then(async () => {
    if (!mine()) return;
    try {
      const samples = await speech.decode(await fileBytes(ctx, msg));
      const text = await heed(ctx, samples, language.id, { signal, restart: () => { job.text = ''; job.at = null; if (mine()) redraw(id); }, onText: s => { job.text = s; if (mine()) redraw(id); }, onProgress: p => { job.at = p; if (mine()) redraw(id); } });
      if (!mine()) return;
      folds.set(id, true); await ctx.m.setSaid(id, text);
      if (mine()) jobs.delete(id);
    } catch (e) { if (!signal.aborted) { console.warn('As text', e); job.why = e.code === 'lang' || Object.hasOwn(WHY, e.code) ? e.code : 'failed'; } }
    redraw(id);
  });
}
/** It works already; the tap brings the pack for the better recognition and then writes again with it. */
function improve(ctx, msg, language) { const job = { stop: new AbortController(), language, text: '', at: null }; stopWriting(msg.id); jobs.set(msg.id, job); load(ctx, msg, job); }
const loadable = language => able.load && language.load !== false;
async function load(ctx, msg, job) {
  job.why = null; job.loading = true; job.at = null; redraw(msg.id);
  try {
    const state = await ctx.platform.speech.load(job.language.id, p => { job.at = p; redraw(msg.id); });
    await ask(ctx).catch(() => {});
    if (jobs.get(msg.id) !== job) return;
    job.loading = false;
    if (state === 'ready') { job.language.state = 'ready'; const now = able?.langs.find(l => l.id === job.language.id); if (now) now.state = 'ready'; write(ctx, msg); } else { job.why = 'later'; redraw(msg.id); }
  } catch (e) { job.loading = false; job.why = 'load'; redraw(msg.id); console.warn('Language pack', e); }
}
function reason({ why, language }) {
  const names = { language: nameOf(language.id) };
  if (why === 'lang') return loadable(language) ? t('The language pack for {language} is still missing.', names) : t('The language pack for {language} is still missing. It comes with Dictation, in Settings under “Keyboard”.', names);
  if (why === 'later') return t('The language pack for {language} is downloading in the background. Try again in a moment.', names);
  if (why === 'load') return t('Couldn’t download the language pack.');
  return t(WHY[why]);
}

// --- Display ---
export function saidNode(msg, view) {
  const { ctx } = view, el = h('div', { class: 'said', 'data-of': msg.id });
  const small = (label, onclick, props) => h('button', { type: 'button', class: 'said-btn', onclick, ...props }, label);
  const tongue = () => able.langs.length > 1 && small([base(chosen().id).toUpperCase(), icon('down')], () => pick(ctx, msg), { 'aria-label': t('Language of the recording: {language}', { language: nameOf(chosen().id) }) });
  let shown, parts;
  const draw = () => {
    const job = jobs.get(msg.id);
    if (job && !job.why) {
      // Only swap the texts so that “Cancel” stays under the finger
      if (shown !== job) { shown = job; parts = { text: h('p', { class: 'said-text' }), state: h('span', { class: 'grow' }) }; el.replaceChildren(parts.text, h('div', { class: 'said-foot' }, parts.state, small(t('Cancel'), () => stopWriting(msg.id)))); }
      parts.text.textContent = job.text; parts.text.hidden = !job.text;
      const what = job.loading ? t('Downloading language pack…') : t('Turning into text…');
      parts.state.textContent = job.at === null ? what : `${what} ${t('{n}%', { n: Math.round(job.at * 100) })}`;
      return;
    }
    shown = null;
    if (job) return el.replaceChildren(h('div', { class: 'said-why' }, h('p', { role: 'status' }, reason(job)), iconBtn('close', t('Close'), () => stopWriting(msg.id), { class: 'said-icon' })), h('div', { class: 'said-foot' },
      ['lang', 'load'].includes(job.why) && loadable(job.language) ? small(t('Download language pack'), () => load(ctx, msg, job)) : small(t('Try again'), () => write(ctx, msg)), tongue()));
    if (!msg.said) return el.replaceChildren(...(able ? [h('div', { class: 'said-foot' }, small(t('As text'), () => write(ctx, msg)), tongue())] : []));
    const open = view.query && matchRanges(msg.said, view.query).length > 0 || (folds.get(msg.id) ?? msg.said.length <= LONG);
    el.replaceChildren(...[open && h('p', { class: 'said-text' }, highlight(msg.said, view.query)), h('div', { class: 'said-foot' },
      small([open ? t('Collapse') : t('Show text'), icon('down')], () => { folds.set(msg.id, !open); draw(); el.querySelector('.said-btn').focus({ preventScroll: true }); }, { 'aria-expanded': String(open) }), open && h('span', { class: 'grow' }),
      open && able && tongue(), open && iconBtn('copy', t('Copy text'), guard(() => copyText(msg.said)), { class: 'said-icon' }))].filter(Boolean));
  };
  draws.set(el, draw); if (able === undefined) look(ctx); draw();
  return el;
}
