// Messages into one's own language, only with translation that runs on the device itself. Never through an online service: if it is not possible here, info() returns null.
// In the apps the shell does it (Tongue.java, Tongue.swift), in the browser the Translator API. Its specification leaves open whether a browser computes online,
// so only those count that promise not to: Chrome (developer.chrome.com/docs/ai/translator-api) and Edge (learn.microsoft.com/microsoft-edge/web-ai/translator-api).
import { native } from './native.js';

const LOCAL = ['Google Chrome', 'Microsoft Edge'], MOST = 1000, LONGEST = 60_000, IDLE = 120_000; // characters in one go; ms for a piece of work, and until a translator nobody needs is let go
const KNOWN = 'ar be bg bn ca cs da de el en es et fi fr he hi hr hu id it ja kn ko lt lv mk mr nb nl pl pt ro ru sk sl sq sv ta te th tr uk vi zh'.split(' ');
const STATE = { available: 'ready', downloading: 'missing', downloadable: 'missing' };
const fail = code => Object.assign(new Error(code), { code });
/** en-GB → en; the two written forms of Norwegian are one. null: not a language */
export function base(id) {
  try { const { language } = new Intl.Locale(String(id).replaceAll('_', '-')); return !language || language === 'und' ? null : ['no', 'nn'].includes(language) ? 'nb' : language; } catch { return null; }
}
/** Chrome says “no” */
const spelled = id => id === 'nb' ? ['no', 'nb'] : [id];

let pairs = new Map(); // language → { from, to: as the device spells them }, for the target asked about last

/** What can become the language `to`? → { langs: [{ id, state: 'ready' | 'missing' }], load: where language packs come from: 'here', 'settings' of the phone, or '' } or null. Downloads nothing. */
export async function info(to) {
  const found = await (native ? native.translate('info', { to }) : browserInfo(to)), langs = new Map(); pairs = new Map();
  for (const { id: from, to: as = to, state } of found?.langs ?? []) {
    const id = base(from);
    if (!id || id === to || langs.get(id) === 'ready' || (langs.has(id) && state !== 'ready')) continue;
    langs.set(id, state); pairs.set(id, { from, to: as });
  }
  return langs.size ? { load: found.load, langs: [...langs].map(([id, state]) => ({ id, state })) } : null;
}

/** → { id, sure: 0…1 } or null */
export async function detect(text) {
  const found = await (native ? native.translate('detect', { text: text.slice(0, 2000) }) : hear(text.slice(0, 2000))), id = base(found?.lang);
  return id ? { id, sure: found.sure } : null;
}

/** Translators lose line breaks and have limits: every line on its own, long ones at the end of a sentence. → [{ say: for the translator, or '', keep: goes along unchanged, after it }] */
export function pieces(text) {
  const out = [];
  for (const [i, part] of text.split(/(\s*\n\s*)/).entries()) {
    if (i % 2) { out.push({ say: '', keep: part }); continue; }
    for (let rest = part; rest;) {
      const bit = rest.slice(0, cut(rest)), say = /\p{L}/u.test(bit) ? bit.trimEnd() : '';
      out.push({ say, keep: bit.slice(say.length) }); rest = rest.slice(bit.length);
    }
  }
  return out;
}
function cut(text) {
  if (text.length <= MOST) return text.length;
  const head = text.slice(0, MOST), ends = [...head.matchAll(/[.!?…。！？]+["”’»)]*\s+|[。！？]/g)].at(-1), space = head.lastIndexOf(' ');
  return ends ? ends.index + ends[0].length : space > 0 ? space + 1 : /[\uD800-\uDBFF]$/.test(head) ? MOST - 1 : MOST;
}

/**
 * Into the language info() was asked about. ready: the language pack is there, otherwise it is downloaded first if that is possible from here; onLoad then hears 0…1.
 * Errors with code: “lang” (language pack missing), otherwise “failed”. When cancelled it throws signal.reason.
 */
export async function run(text, from, { ready, onLoad, signal }) {
  signal.throwIfAborted();
  const pair = pairs.get(from), parts = pieces(text), list = parts.filter(x => x.say).map(x => x.say), late = ready ? AbortSignal.timeout(LONGEST) : null;
  if (!pair) throw fail('failed');
  try {
    const done = (list.length ? await (native ? inShell : inBrowser)(list, pair, { onLoad, signal: late ? AbortSignal.any([signal, late]) : signal }) : []).values();
    return parts.map(x => (x.say && done.next().value) + x.keep).join('');
  } catch (e) { signal.throwIfAborted(); throw e.code === 'lang' ? e : Object.assign(fail('failed'), { cause: e }); }
}
/** Android: language packs are loaded in the phone's settings */
export const settings = () => native.translate('settings');

/** The work itself may not know about cancelling */
const until = (work, signal) => new Promise((ok, no) => { signal.throwIfAborted(); const stop = () => no(signal.reason); signal.addEventListener('abort', stop, { once: true }); work.then(ok, no).finally(() => signal.removeEventListener('abort', stop)); });

// --- Shell ---
let count = 0;
async function inShell(list, { from, to }, { signal }) {
  const job = `t${++count}`;
  try { return (await until(native.translate('run', { job, from, to, texts: list }), signal)).texts; } catch (e) { if (signal.aborted) native.translate('stop', { job }).catch(() => {}); throw e; }
}

// --- Browser ---
const { Translator, LanguageDetector } = globalThis;
const able = !native && !!Translator?.availability && !!LanguageDetector?.availability && !!globalThis.navigator?.userAgentData?.brands.some(b => LOCAL.includes(b.brand));
let tool = null, idle, ear = null; // tool: { from, to, made } the translator used last

async function browserInfo(goal) {
  if (!able) return null;
  const state = async (from, to) => STATE[await Translator.availability({ sourceLanguage: from, targetLanguage: to }).catch(() => '')];
  for (const to of spelled(goal)) {
    const langs = (await Promise.all(KNOWN.filter(id => id !== goal).flatMap(spelled).map(async id => ({ id, to, state: await state(id, to) })))).filter(x => x.state);
    if (langs.length) return { load: 'here', langs };
  }
  return null;
}
/** Without a tap, a download that is still needed is refused; then nothing is known. */
async function hear(text) {
  try {
    ear ??= LanguageDetector.create();
    const [best] = await (await ear).detect(text); return best && { lang: best.detectedLanguage, sure: best.confidence };
  } catch (e) { ear = null; if (e.name !== 'NotAllowedError') console.warn('Language', e); return null; }
}
async function inBrowser(list, { from, to }, { onLoad, signal }) {
  clearTimeout(idle);
  if (tool?.from !== from || tool.to !== to) {
    letGo();
    const made = Translator.create({ sourceLanguage: from, targetLanguage: to, monitor: m => m.addEventListener('downloadprogress', e => onLoad?.(e.loaded)) }), mine = tool = { from, to, made };
    made.catch(() => { if (tool === mine) tool = null; });
  }
  try {
    const { made } = tool, translator = await until(made, signal), out = [];
    for (const say of list) out.push(await translator.translate(say, { signal }));
    return out;
  } catch (e) { throw e.name === 'NotAllowedError' ? fail('lang') : e; } finally { clearTimeout(idle); idle = setTimeout(letGo, IDLE); idle.unref?.(); }
}
function letGo() { tool?.made.then(t => t.destroy(), () => {}); tool = null; }
