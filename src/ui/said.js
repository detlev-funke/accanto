// Unter einer Sprachnachricht: was darin gesagt wird. Erkannt wird auf dem Gerät (platform/speech.js); wo das nicht geht, erscheint nichts davon.
import { copyText, h, icon, iconBtn, sheet } from './dom.js';
import { fileBytes } from './files.js';
import { capital, displayLang, lang, LANGS, t, tk } from './lang.js';
import { matchRanges } from '../core/text.js';
import { languageName } from './names.js';
import { guard } from './parts.js';
import { highlight } from './richtext.js';

const CHOICE = 'accanto-text-sprache', LONG = 600; // Zeichen; längere Texte sind erst einmal eingeklappt
const WHY = { nothing: tk('Darin war nichts zu verstehen.'), denied: tk('Accanto darf die Spracherkennung gerade nicht benutzen. Erlaube es in den Einstellungen deines Handys.'), mic: tk('Android verlangt dafür das Recht für das Mikrofon. Erlaube es in den Einstellungen deines Handys.'), broken: tk('Diese Aufnahme kann dein Gerät nicht abspielen'), failed: tk('Das hat nicht geklappt') };
const jobs = new Map(), folds = new Map(), draws = new WeakMap(); // Nachricht → Auftrag, auf- oder zugeklappt; Knoten → zeichnen
let able, asking, turn = Promise.resolve(); // able: was das Gerät kann, null = nichts; turn: eine Aufnahme nach der anderen

const redraw = id => { for (const el of document.querySelectorAll('.said')) if (!id || el.dataset.of === id) draws.get(el)?.(); };
/** Läuft gerade etwas? Dann bleibt die Seite wach. */
export const writing = () => [...jobs.values()].some(j => !j.why);
export const canWrite = msg => !!able && msg.type === 'audio' && !msg.deleted && !msg.said && (!jobs.has(msg.id) || !!jobs.get(msg.id).why);
export function stopWriting(id) { const job = jobs.get(id); if (!job) return; jobs.delete(id); job.stop.abort(); redraw(id); }

// --- Sprachen ---
const base = id => id.split('-')[0], nameOf = id => capital(languageName(base(id)) ?? displayLang(id) ?? id);
/** de → de-DE; Erkennungen wollen eine Gegend. Die des Geräts geht vor. */
function wishes(m) {
  const own = navigator.languages.filter(id => id.includes('-')), ids = [...LANGS.map(l => l.id), ...m.settings.languages];
  return [...new Set([...own, ...ids.map(id => { try { const l = new Intl.Locale(id).maximize(); return l.region && `${l.language}-${l.region}`; } catch { return null; } }).filter(Boolean)])];
}
/** Je Sprache nur eine Gegend, möglichst eine, die schon da ist */
async function ask({ m, platform: { speech } }) {
  const wanted = wishes(m), found = await speech.info(wanted), byLang = new Map();
  if (!found) { able = null; return; }
  for (const x of (found.langs.length ? found.langs : wanted.map(id => ({ id })))) { const old = byLang.get(base(x.id)); if (!old || (old.state !== 'ready' && x.state === 'ready')) byLang.set(base(x.id), x); }
  able = { load: found.load, langs: [...byLang.values()] };
}
const look = ctx => asking ??= ask(ctx).catch(e => { console.warn('Spracherkennung', e); able = null; }).then(() => redraw());
/** Zuletzt gewählt, sonst die Sprache der App */
function chosen() {
  let last; try { last = localStorage.getItem(CHOICE); } catch { /* gesperrt */ }
  return able.langs.find(l => base(l.id) === last) ?? able.langs.find(l => base(l.id) === lang()) ?? able.langs[0];
}
function pick(ctx, msg) {
  const now = chosen(), s = sheet(h('div', { class: 'rows' }, able.langs.toSorted((a, b) => nameOf(a.id).localeCompare(nameOf(b.id), lang())).map(l => h('button', { type: 'button', class: 'row', 'aria-pressed': String(l === now), onclick: () => {
    try { localStorage.setItem(CHOICE, base(l.id)); } catch { /* gesperrt */ }
    s.close(); redraw(); write(ctx, msg);
  } }, h('span', { class: 'grow' }, nameOf(l.id), l.state === 'missing' && h('span', { class: 'block muted small' }, t('Sprachpaket fehlt noch'))), l === now && icon('check')))), { title: t('Sprache der Aufnahme') });
}

// --- Aufträge ---
/** Telefoniert hier gerade jemand? Dann gehören Mikrofon und Rechenzeit dem Anruf. */
const talking = m => m.phone.busy && m.phone.view().state !== 'ring';
/** Wartet, bis der Anruf vorbei oder (want) einer da ist. */
const until = (m, want, signal) => new Promise(ok => {
  if (talking(m) === want) return ok();
  const off = new AbortController(), look = () => { if (signal.aborted || talking(m) === want) { off.abort(); ok(); } };
  m.addEventListener('change', look, { signal: off.signal }); signal.addEventListener('abort', look, { signal: off.signal });
});
/** Kommt ein Anruf dazwischen, fängt diese Aufnahme danach noch einmal an. */
async function heed({ m, platform: { speech } }, samples, lang, { signal, restart, ...on }) {
  for (;;) {
    await until(m, false, signal); signal.throwIfAborted();
    const pause = new AbortController(), done = new AbortController();
    until(m, true, AbortSignal.any([signal, done.signal])).then(() => { if (!done.signal.aborted && !signal.aborted) pause.abort(); });
    try { return await speech.run(samples, lang, { ...on, signal: AbortSignal.any([signal, pause.signal]) }); } catch (e) { if (signal.aborted || !pause.signal.aborted) throw e; restart(); } finally { done.abort(); }
  }
}
/** Läuft weiter, auch wenn man den Chat verlässt. */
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
    } catch (e) { if (!signal.aborted) { console.warn('Als Text', e); job.why = e.code === 'lang' || Object.hasOwn(WHY, e.code) ? e.code : 'failed'; } }
    redraw(id);
  });
}
async function load(ctx, msg, job) {
  job.why = null; job.loading = true; job.at = null; redraw(msg.id);
  try {
    const state = await ctx.platform.speech.load(job.language.id, p => { job.at = p; redraw(msg.id); });
    await ask(ctx).catch(() => {});
    if (jobs.get(msg.id) !== job) return;
    job.loading = false;
    if (state === 'ready') { job.language.state = 'ready'; const now = able?.langs.find(l => l.id === job.language.id); if (now) now.state = 'ready'; write(ctx, msg); } else { job.why = 'later'; redraw(msg.id); }
  } catch (e) { job.loading = false; job.why = 'load'; redraw(msg.id); console.warn('Sprachpaket', e); }
}
function reason({ why, language }) {
  const names = { language: nameOf(language.id) };
  if (why === 'lang') return able.load ? t('Für {language} fehlt noch das Sprachpaket.', names) : t('Für {language} fehlt noch das Sprachpaket. Es kommt mit der Diktierfunktion, in den Einstellungen unter „Tastatur“.', names);
  if (why === 'later') return t('Das Sprachpaket für {language} wird im Hintergrund geladen. Versuch es gleich noch einmal.', names);
  if (why === 'load') return t('Das Sprachpaket ließ sich nicht laden.');
  return t(WHY[why]);
}

// --- Anzeige ---
export function saidNode(msg, view) {
  const { ctx } = view, el = h('div', { class: 'said', 'data-of': msg.id });
  const small = (label, onclick, props) => h('button', { type: 'button', class: 'said-btn', onclick, ...props }, label);
  const tongue = () => able.langs.length > 1 && small([base(chosen().id).toUpperCase(), icon('down')], () => pick(ctx, msg), { 'aria-label': t('Sprache der Aufnahme: {language}', { language: nameOf(chosen().id) }) });
  let shown, parts;
  const draw = () => {
    const job = jobs.get(msg.id);
    if (job && !job.why) {
      // Nur die Texte tauschen, damit „Abbrechen“ unter dem Finger bleibt
      if (shown !== job) { shown = job; parts = { text: h('p', { class: 'said-text' }), state: h('span', { class: 'grow' }) }; el.replaceChildren(parts.text, h('div', { class: 'said-foot' }, parts.state, small(t('Abbrechen'), () => stopWriting(msg.id)))); }
      parts.text.textContent = job.text; parts.text.hidden = !job.text;
      const what = job.loading ? t('Sprachpaket wird geladen …') : t('Wird zu Text …');
      parts.state.textContent = job.at === null ? what : `${what} ${t('{n} %', { n: Math.round(job.at * 100) })}`;
      return;
    }
    shown = null;
    if (job) return el.replaceChildren(h('div', { class: 'said-why' }, h('p', { role: 'status' }, reason(job)), iconBtn('close', t('Schließen'), () => stopWriting(msg.id), { class: 'said-icon' })), h('div', { class: 'said-foot' },
      ['lang', 'load'].includes(job.why) && able.load ? small(t('Sprachpaket laden'), () => load(ctx, msg, job)) : small(t('Nochmal versuchen'), () => write(ctx, msg)), tongue()));
    if (!msg.said) return el.replaceChildren(...(able ? [h('div', { class: 'said-foot' }, small(t('Als Text'), () => write(ctx, msg)), tongue())] : []));
    const open = view.query && matchRanges(msg.said, view.query).length > 0 || (folds.get(msg.id) ?? msg.said.length <= LONG);
    el.replaceChildren(...[open && h('p', { class: 'said-text' }, highlight(msg.said, view.query)), h('div', { class: 'said-foot' },
      small([open ? t('Einklappen') : t('Text zeigen'), icon('down')], () => { folds.set(msg.id, !open); draw(); el.querySelector('.said-btn').focus({ preventScroll: true }); }, { 'aria-expanded': String(open) }), open && h('span', { class: 'grow' }),
      open && able && tongue(), open && iconBtn('copy', t('Text kopieren'), guard(() => copyText(msg.said)), { class: 'said-icon' }))].filter(Boolean));
  };
  draws.set(el, draw); if (able === undefined) look(ctx); draw();
  return el;
}
