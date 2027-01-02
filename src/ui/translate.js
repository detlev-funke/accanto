// Below a message: the same in the language of the app. Translated on the device (platform/translate.js); where that is not possible, none of this appears.
// Kept in memory only: it is quickly made again, and nothing is left behind when a message is changed or deleted or someone picks another language for the app.
import { plainText } from '../core/markdown.js';
import { h, icon, iconBtn, sheet, toast } from './dom.js';
import { capital, displayLang, lang, t } from './lang.js';
import { languageName } from './names.js';

const SURE = .6, MOST = 400; // from here on a guess counts; translations kept
const made = new Map(), shut = new Set(), usual = new Map(), pleas = new Map(), watchers = new Set(); // message → job; hidden by hand; conversation → language others write there; language → the one message that asks for its pack
let able, asking, turn = Promise.resolve(); // able: what the device can do, null = nothing; turn: one after the other

const tell = id => watchers.forEach(fn => fn(id));
/** fn(id of the message, or nothing: all of them) when something has changed */
export const onTranslated = fn => { watchers.add(fn); return () => watchers.delete(fn); };
const nameOf = id => capital(languageName(id) ?? displayLang(id) ?? id);
const look = ({ platform: { translate } }, again) => asking = (!again && asking) || translate.info(lang()).catch(e => { console.warn('Translation', e); return null; }).then(x => { able = x; tell(); });
/** Can this device do it? undefined: not known yet; then(): once it is */
export const translator = { get able() { return able === undefined ? undefined : !!able; }, look };

const textOf = msg => msg.deleted ? '' : msg.type === 'text' ? msg.md ? plainText(msg.text) : msg.text : msg.type === 'audio' ? msg.said ?? '' : '';
const bare = text => text.replace(/https?:\/\/\S+/g, ' ').trim();
/** What others wrote, and what was passed on to them */
const foreign = msg => (!msg.mine || msg.forwarded) && /\p{L}{2}/u.test(bare(textOf(msg)));
const always = ({ m }, msg) => m.translates(msg.conv) && !msg.mine;
const jobOf = (ctx, msg) => { const job = made.get(msg.id); return job && job.of === textOf(msg) && (!job.auto || always(ctx, msg)) ? job : null; };

/** Entry among the actions of a message */
export function translateItem(ctx, msg) {
  if (!ctx.m.uses('translate') || !able || !foreign(msg)) return null;
  const job = jobOf(ctx, msg), on = job && (job.text || !job.auto);
  return { icon: 'translate', label: on ? t('Hide translation') : t('Translate'), run: () => on ? hide(msg.id) : start(ctx, msg) };
}
function hide(id) { drop(id); shut.add(id); tell(id); }
function drop(id) { const job = made.get(id); made.delete(id); job?.stop.abort(); for (const [from, who] of pleas) if (who === id) pleas.delete(from); }

/** auto: because this chat is always translated; then only results are shown, and nothing is downloaded unasked */
function start(ctx, msg, { from, auto = false } = {}) {
  const { id, conv } = msg, { translate } = ctx.platform, job = { of: textOf(msg), auto, from, stop: new AbortController() }, { signal } = job.stop, mine = () => made.get(id) === job, show = () => mine() && tell(id);
  drop(id); shut.delete(id); made.set(id, job); if (made.size > MOST) drop(made.keys().next().value);
  if (!auto) tell(id);
  turn = turn.then(async () => {
    if (!mine()) return;
    try {
      const own = lang(), pair = () => able?.langs.find(l => l.id === job.from);
      if (!job.from) {
        const found = await translate.detect(bare(job.of)), sure = found?.sure >= SURE && found.id; if (!mine()) return;
        job.from = sure || (!auto && usual.get(conv)) || null;
        if (sure && sure !== own && pair()) usual.set(conv, sure);
      } else usual.set(conv, job.from);
      if (!pair()) { if (!auto) { drop(id); tell(id); pick(ctx, msg); } else if (!job.from) made.delete(id); return; } // unclear, the own language, or one the device does not know
      const ready = pair().state === 'ready';
      if (!ready && (auto || able.load !== 'here')) { job.why = 'lang'; if (!pleas.has(job.from)) pleas.set(job.from, id); return show(); }
      if (!ready) { job.at = 0; show(); }
      job.text = await translate.run(job.of, job.from, { ready, signal, onLoad: ready ? null : x => { job.at = x; show(); } });
      pair().state = 'ready'; job.at = undefined;
      for (const [other, x] of made) if (x.auto && x.why === 'lang' && x.from === job.from) { made.delete(other); tell(other); } // now the others can follow
      pleas.delete(job.from); show();
    } catch (e) { if (!signal.aborted) { console.warn('Translation', e); job.at = undefined; job.why = e.code === 'lang' ? 'lang' : 'failed'; show(); } }
  });
}
/** The language pack is missing and someone wants it. Android loads it in its settings; back from there it goes on by itself. */
async function load(ctx, msg, { from }) {
  if (able.load === 'here') return start(ctx, msg, { from });
  const back = async () => { if (document.hidden) return; document.removeEventListener('visibilitychange', back); await look(ctx, true); if (able) start(ctx, msg, { from }); };
  document.addEventListener('visibilitychange', back);
  try { await ctx.platform.translate.settings(); } catch (e) { document.removeEventListener('visibilitychange', back); toast(t(e.message)); }
}
function pick(ctx, msg) {
  const now = made.get(msg.id)?.from ?? usual.get(msg.conv), names = new Intl.Collator(lang()).compare;
  const s = sheet(h('div', { class: 'rows' }, able.langs.toSorted((a, b) => names(nameOf(a.id), nameOf(b.id))).map(l => h('button', { type: 'button', class: 'row', 'aria-pressed': String(l.id === now), onclick: () => { s.close(); start(ctx, msg, { from: l.id }); } },
    h('span', { class: 'grow' }, nameOf(l.id)), l.id === now && icon('check')))), { title: t('Which language is this?') });
}

/** What belongs below the message, or null. shown: does it take up room? */
export function translation(ctx, msg, view) {
  if (!ctx.m.uses('translate') || !foreign(msg)) return null;
  if (able === undefined) look(ctx);
  if (!able) return null;
  const job = jobOf(ctx, msg);
  if (!job) {
    if (!always(ctx, msg) || shut.has(msg.id)) return null;
    const wait = h('span', { class: 'told-wait' }); view.observe(wait, () => { if (!jobOf(ctx, msg) && !shut.has(msg.id)) start(ctx, msg, { auto: true }); }); return wait;
  }
  const small = (label, onclick) => h('button', { type: 'button', class: 'said-btn', onclick }, label), foot = (...x) => h('div', { class: 'said-foot' }, x);
  if (job.text) return h('div', { class: 'told' }, h('p', { class: 'told-text', lang: lang() }, job.text), !job.auto && foot(small([t('Original: {language}', { language: nameOf(job.from) }), icon('down')], () => pick(ctx, msg))));
  if (job.why) {
    if (job.auto && pleas.get(job.from) !== msg.id) return null;
    const pack = job.why === 'lang';
    return h('div', { class: 'told' }, h('div', { class: 'said-why' }, h('p', { role: 'status' }, pack ? t('The language pack for {language} is still missing.', { language: nameOf(job.from) }) : t('That didn’t work')), iconBtn('close', t('Close'), () => hide(msg.id), { class: 'said-icon' })),
      pack ? able.load && foot(small(t('Download language pack'), () => load(ctx, msg, job))) : foot(small(t('Try again'), () => start(ctx, msg, { from: job.from }))));
  }
  if (job.auto) return null;
  const what = job.at === undefined ? t('Translating…') : t('Downloading language pack…');
  return h('div', { class: 'told' }, foot(h('span', { class: 'grow', role: 'status' }, job.at ? `${what} ${t('{n}%', { n: Math.round(job.at * 100) })}` : what), small(t('Cancel'), () => hide(msg.id))));
}

/** Switch in the chat info */
export function translateRow(ctx, id) {
  const { m, platform: { translate } } = ctx; if (!m.uses('translate')) return null;
  const box = h('input', { type: 'checkbox', role: 'switch', checked: m.translates(id), onchange: () => {
    if (box.checked) translate.detect('Accanto').catch(() => {}); // browsers load what recognises languages only after a tap
    m.setTranslate(id, box.checked).catch(e => { box.checked = m.translates(id); toast(t(e.message)); });
  } }), el = h('label', { class: 'row toggle', hidden: !able }, icon('translate'), h('span', { class: 'grow' }, t('Always translate'), h('span', { class: 'block muted small' }, t('Shows what others write here in your language too.'))), box);
  if (able === undefined) look(ctx).then(() => { el.hidden = !able; });
  return el;
}
