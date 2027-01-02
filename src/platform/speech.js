// Voice messages to text, only with recognition that runs on the device itself. Never through an online service: if it is not possible here, info() returns null.
// In the apps the shell does it (Speech.java, Dictation.swift), in the browser the Web Speech API with processLocally.
import { toBase64 } from '../core/bytes.js';
import { log } from '../core/trace.js';
import { native } from './native.js';
import { hearAll } from './pieces.js';

const RATE = 16000, STEP = 2 * RATE; // The shell gets two seconds at a time and only confirms once it has room for more
const fail = code => Object.assign(new Error(code), { code });
let count = 0;

/** wishes: languages as BCP 47. → { load: packs can be downloaded from here, langs: [{ id, state: 'ready' | 'loading' | 'missing', better?, load? }] }; better: works, but a pack for a better recognition can be downloaded; load false: not for this language; langs is empty if the device does not reveal it. */
export const info = wishes => native ? native.speech('info', { langs: wishes }).catch(() => null) : browserInfo(wishes);

/** Audio file → 16 kHz mono. decodeAudioData converts to the context's rate right away, which saves two thirds of the memory for long recordings. */
export async function decode(buffer) {
  let audio;
  try { audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(buffer); } catch { throw fail('broken'); }
  const out = audio.getChannelData(0), n = audio.numberOfChannels;
  for (let c = 1; c < n; c++) { const more = audio.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += more[i]; }
  if (n > 1) for (let i = 0; i < out.length; i++) out[i] /= n;
  return out;
}
/** −1…1 → 16 bit, lowest byte first */
export function pcm16(samples) {
  const out = new DataView(new ArrayBuffer(samples.length * 2));
  samples.forEach((s, i) => out.setInt16(i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Uint8Array(out.buffer);
}

/**
 * Recognises samples (from decode). onText continuously receives everything understood so far, onProgress 0…1.
 * Errors with code: “lang” (language pack missing), “nothing” (nothing understood), “denied” and “mic” (no permission), otherwise “failed”. When cancelled it throws signal.reason.
 */
export async function run(samples, lang, { onText, onProgress, signal }) {
  signal.throwIfAborted();
  const text = (await (native ? native.staysAwake ? inParts : inShell : inBrowser)(samples, lang, { onText, onProgress, signal })).replace(/\s+/g, ' ').trim();
  if (!text) throw fail('nothing');
  return text;
}

/** Downloads a language pack; the operating system or the browser does that. → 'ready' or 'later' (arrives at some point, without notice) */
export async function load(lang, onProgress) {
  if (!native) return await api.install({ langs: [lang], processLocally: true }) ? 'ready' : Promise.reject(new Error('Couldn’t download the language pack.'));
  loading = onProgress;
  try { return (await native.speech('load', { lang })).state; } finally { loading = null; }
}

// --- Shell ---
let heard = null, loading = null; // Only one recognition ever runs at a time.
native?.on('speech', e => { if (e.job !== heard?.job) return; if (e.text != null) heard.onText(e.text); if (e.at != null) heard.onProgress(e.at); });
native?.on('speechLoad', e => loading?.(e.percent / 100));

/** Android: a separate recognition for each piece. The iPhone does its own cutting, see Pieces.swift. If a piece fails twice, everything fails: better an error message than a text with a gap. */
function inParts(samples, lang, { onText, onProgress, signal }) {
  const once = (part, told) => inShell(part, lang, { onText: told, onProgress() {}, signal });
  const hear = (part, told) => once(part, told).catch(async e => { if (signal.aborted || ['lang', 'mic', 'denied'].includes(e.code)) throw e; await new Promise(r => setTimeout(r, 500)); signal.throwIfAborted(); return once(part, told); });
  return hearAll(samples, hear, { onText, onProgress, told: (n, seconds, words) => log('As text', () => `Piece ${n}: ${seconds.toFixed(1)} s, ${words} words`) });
}
async function inShell(samples, lang, { onText, onProgress, signal }) {
  const job = `s${++count}`, stop = () => native.speech('stop', { job }).catch(() => {});
  heard = { job, onText, onProgress };
  signal.addEventListener('abort', stop);
  try {
    const paced = (await native.speech('start', { job, lang }))?.paced; // takes everything at once and says itself how far it is
    for (let at = 0; at < samples.length; at += STEP) {
      signal.throwIfAborted();
      await native.speech('feed', { job, data: toBase64(pcm16(samples.subarray(at, at + STEP))) });
      if (!paced) onProgress(Math.min(1, (at + STEP) / samples.length));
    }
    return (await native.speech('end', { job })).text;
  } catch (e) {
    signal.throwIfAborted();
    stop(); throw e;
  } finally { signal.removeEventListener('abort', stop); if (heard?.job === job) heard = null; }
}

// --- Browser: only if it promises that the sound does not leave the device, and accepts an audio track instead of the microphone (both exist only together with processLocally) ---
const api = !native && globalThis.document && !/Headless/.test(navigator.userAgent) && [globalThis.SpeechRecognition, globalThis.webkitSpeechRecognition].find(x => x && 'processLocally' in x.prototype && x.available && x.install) || null;
const STATE = { available: 'ready', downloading: 'loading', downloadable: 'missing' }, ASKED = 'accanto-text-frage';

async function browserInfo(wishes) {
  if (!api) return null;
  // Headless Chromium has the interface but nothing behind it, and asking about it kills the page. In case anyone else has this problem, do not ask again for a day.
  try { if (Date.now() - localStorage.getItem(ASKED) < 864e5) return null; localStorage.setItem(ASKED, Date.now()); } catch { return null; }
  const langs = [];
  for (const id of wishes) { const state = STATE[await api.available({ langs: [id], processLocally: true }).catch(() => '')]; if (state) langs.push({ id, state }); }
  localStorage.removeItem(ASKED);
  return langs.length ? { load: true, langs } : null;
}

/** The browser listens to an audio track only in real time; nothing can be heard while it does. If it ends in between, the recording pauses until it listens again. */
async function inBrowser(samples, lang, { onText, onProgress, signal }) {
  const audio = new AudioContext(), out = audio.createMediaStreamDestination(), sound = audio.createBufferSource(), [track] = out.stream.getAudioTracks();
  sound.buffer = audio.createBuffer(1, samples.length, RATE); sound.buffer.copyToChannel(samples, 0); sound.connect(out);
  let before = '', now = '', over = false, rec, timer, idle = 0;
  await audio.suspend(); sound.start();
  try {
    return await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      const finish = () => resolve(`${before} ${now}`);
      sound.onended = () => { over = true; clearInterval(timer); onProgress(1); setTimeout(() => rec.stop(), 700); setTimeout(finish, 15_000); };
      const listen = () => {
        rec = new api(); rec.lang = lang; rec.continuous = rec.interimResults = rec.processLocally = true;
        if (rec.processLocally !== true) return reject(fail('failed'));
        rec.onstart = () => audio.resume();
        rec.onresult = e => { idle = 0; now = Array.from(e.results, r => r[0].transcript).join(' '); onText(`${before} ${now}`.trim()); };
        rec.onerror = ({ error }) => { if (error === 'language-not-supported') reject(fail('lang')); else if (!['no-speech', 'aborted'].includes(error)) reject(fail('failed')); };
        rec.onend = () => {
          before = `${before} ${now}`; now = '';
          if (over) return finish();
          if (++idle > 5) return reject(fail('failed'));
          audio.suspend().then(listen);
        };
        rec.start(track);
      };
      timer = setInterval(() => onProgress(Math.min(1, audio.currentTime / sound.buffer.duration)), 500);
      listen();
    });
  } finally { clearInterval(timer); if (rec) { rec.onend = rec.onerror = rec.onresult = null; rec.abort(); } sound.onended = null; audio.close(); }
}
