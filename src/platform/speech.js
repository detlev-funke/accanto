// Sprachnachrichten in Text, nur mit einer Erkennung, die auf dem Gerät selbst läuft. Nie über einen Dienst im Netz: Geht es hier nicht, liefert info() null.
// In den Apps macht es die Hülle (Speech.java, Speech.swift), im Browser die Web Speech API mit processLocally.
import { toBase64 } from '../core/bytes.js';
import { log } from '../core/trace.js';
import { native } from './native.js';
import { hearAll } from './pieces.js';

const RATE = 16000, STEP = 2 * RATE; // Die Hülle bekommt zwei Sekunden auf einmal und bestätigt erst, wenn sie Platz für mehr hat
const fail = code => Object.assign(new Error(code), { code });
let count = 0;

/** wishes: Sprachen als BCP 47. → { load: Pakete lassen sich von hier aus laden, langs: [{ id, state: 'ready' | 'loading' | 'missing' }] }; langs ist leer, wenn das Gerät es nicht verrät. */
export const info = wishes => native ? native.speech('info', { langs: wishes }).catch(() => null) : browserInfo(wishes);

/** Tondatei → 16 kHz mono. decodeAudioData rechnet gleich auf die Rate des Kontexts um, das spart bei langen Aufnahmen zwei Drittel des Speichers. */
export async function decode(buffer) {
  let audio;
  try { audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(buffer); } catch { throw fail('broken'); }
  const out = audio.getChannelData(0), n = audio.numberOfChannels;
  for (let c = 1; c < n; c++) { const more = audio.getChannelData(c); for (let i = 0; i < out.length; i++) out[i] += more[i]; }
  if (n > 1) for (let i = 0; i < out.length; i++) out[i] /= n;
  return out;
}
/** −1…1 → 16 Bit, niedrigstes Byte zuerst */
export function pcm16(samples) {
  const out = new DataView(new ArrayBuffer(samples.length * 2));
  samples.forEach((s, i) => out.setInt16(i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Uint8Array(out.buffer);
}

/**
 * Erkennt samples (aus decode). onText bekommt laufend alles bisher Verstandene, onProgress 0…1.
 * Fehler mit code: „lang“ (Sprachpaket fehlt), „nothing“ (nichts verstanden), „denied“ und „mic“ (kein Recht), sonst „failed“. Bei Abbruch wirft es signal.reason.
 */
export async function run(samples, lang, { onText, onProgress, signal }) {
  signal.throwIfAborted();
  const text = (await (native ? native.staysAwake ? inParts : inShell : inBrowser)(samples, lang, { onText, onProgress, signal })).replace(/\s+/g, ' ').trim();
  if (!text) throw fail('nothing');
  return text;
}

/** Lädt ein Sprachpaket; das macht das Betriebssystem oder der Browser. → 'ready' oder 'later' (kommt irgendwann, ohne Bescheid) */
export async function load(lang, onProgress) {
  if (!native) return await api.install({ langs: [lang], processLocally: true }) ? 'ready' : Promise.reject(new Error('Das Sprachpaket ließ sich nicht laden.'));
  loading = onProgress;
  try { return (await native.speech('load', { lang })).state; } finally { loading = null; }
}

// --- Hülle ---
let heard = null, loading = null; // Es läuft immer nur eine Erkennung.
native?.on('speech', e => { if (e.job === heard?.job) heard.onText(e.text); });
native?.on('speechLoad', e => loading?.(e.percent / 100));

/** Android: jedes Stück eine eigene Erkennung. Das iPhone schneidet selbst, siehe Pieces.swift. Scheitert ein Stück zweimal, scheitert alles: lieber eine Meldung als ein Text mit Loch. */
function inParts(samples, lang, { onText, onProgress, signal }) {
  const once = (part, told) => inShell(part, lang, { onText: told, onProgress() {}, signal });
  const hear = (part, told) => once(part, told).catch(async e => { if (signal.aborted || ['lang', 'mic', 'denied'].includes(e.code)) throw e; await new Promise(r => setTimeout(r, 500)); signal.throwIfAborted(); return once(part, told); });
  return hearAll(samples, hear, { onText, onProgress, told: (n, seconds, words) => log('Als Text', () => `Stück ${n}: ${seconds.toFixed(1)} s, ${words} Wörter`) });
}
async function inShell(samples, lang, { onText, onProgress, signal }) {
  const job = `s${++count}`, stop = () => native.speech('stop', { job }).catch(() => {});
  heard = { job, onText };
  signal.addEventListener('abort', stop);
  try {
    await native.speech('start', { job, lang });
    for (let at = 0; at < samples.length; at += STEP) {
      signal.throwIfAborted();
      await native.speech('feed', { job, data: toBase64(pcm16(samples.subarray(at, at + STEP))) });
      onProgress(Math.min(1, (at + STEP) / samples.length));
    }
    return (await native.speech('end', { job })).text;
  } catch (e) {
    signal.throwIfAborted();
    stop(); throw e;
  } finally { signal.removeEventListener('abort', stop); if (heard?.job === job) heard = null; }
}

// --- Browser: nur, wenn er zusagt, dass der Ton das Gerät nicht verlässt, und statt des Mikrofons eine Tonspur annimmt (beides gibt es nur zusammen mit processLocally) ---
const api = !native && globalThis.document && !/Headless/.test(navigator.userAgent) && [globalThis.SpeechRecognition, globalThis.webkitSpeechRecognition].find(x => x && 'processLocally' in x.prototype && x.available && x.install) || null;
const STATE = { available: 'ready', downloading: 'loading', downloadable: 'missing' }, ASKED = 'accanto-text-frage';

async function browserInfo(wishes) {
  if (!api) return null;
  // Chromium ohne Fenster hat die Schnittstelle, aber nichts dahinter, und die Frage danach beendet die Seite. Falls es noch jemandem so geht, einen Tag lang nicht noch einmal fragen.
  try { if (Date.now() - localStorage.getItem(ASKED) < 864e5) return null; localStorage.setItem(ASKED, Date.now()); } catch { return null; }
  const langs = [];
  for (const id of wishes) { const state = STATE[await api.available({ langs: [id], processLocally: true }).catch(() => '')]; if (state) langs.push({ id, state }); }
  localStorage.removeItem(ASKED);
  return langs.length ? { load: true, langs } : null;
}

/** Der Browser hört eine Tonspur nur in Echtzeit; zu hören ist dabei nichts. Endet er zwischendurch, hält die Aufnahme an, bis er wieder zuhört. */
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
