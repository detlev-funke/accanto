// Plays voice messages like an audio element. In the apps the sound moves to the earpiece as soon as someone holds the phone to their ear, and back when they lower it.
// The page itself cannot do that: so at the ear the shell plays (Earpiece.java, Earpiece.swift) and gets the sound from here, from the current position on.
import { toBase64 } from '../core/bytes.js';
import { native } from './native.js';
import { decode, pcm16 } from './speech.js';

const RATE = 16000, PIECE = 3 * RATE, AGAIN = .7; // seconds that are repeated at the ear: they passed while the phone was on its way up
let jobs = 0;

/** bytes: whoever sets src also sets here where the file comes from, → Promise<ArrayBuffer>. In the browser this is simply an audio element. */
export function createPlayer(ear = native?.ear, audio = new Audio(), read = decode) {
  if (!ear) return audio;
  const out = new EventTarget(), tell = type => out.dispatchEvent(new Event(type));
  let held = null, samples = null, awake = false, close = false; // held: at the ear right now { job, from, since }; since: when it could first be heard there
  const length = () => Number.isFinite(audio.duration) ? audio.duration : Infinity;
  const at = () => held ? Math.min(length(), held.from + (held.since ? (Date.now() - held.since) / 1000 * audio.playbackRate : 0)) : audio.currentTime;
  const watch = on => { if (awake !== on) { awake = on; close = false; ear.watch(on).catch(e => console.warn('Earpiece', e.message)); } };
  const quit = () => { const { job } = held; held = null; return ear.stop(job).catch(() => null); };

  /** From this position on through the earpiece */
  async function raise(from) {
    if (held) quit();
    const mine = held = { job: `o${++jobs}`, from, since: 0 };
    audio.pause(); // quiet at once, nobody wants the loudspeaker at their ear
    try {
      samples ??= audio.bytes().then(read);
      const all = await samples; if (held !== mine) return;
      await ear.start(mine.job, audio.playbackRate);
      for (let i = Math.floor(from * RATE); held === mine; i += PIECE) {
        const last = i + PIECE >= all.length;
        await ear.feed(mine.job, toBase64(pcm16(all.subarray(i, i + PIECE))), last);
        mine.since ||= Date.now(); if (last) return;
      }
    } catch (e) { samples = null; if (held === mine) { console.warn('Earpiece', e.message); lower(true); } }
  }
  /** Back to the loudspeaker, exactly where the earpiece stopped */
  async function lower(broken = false) {
    const mine = held, guess = at(), done = await ear.stop(mine.job).catch(() => null);
    if (held !== mine) return;
    held = null; audio.currentTime = done?.at >= 0 ? Math.min(length(), mine.from + done.at) : guess;
    audio.play().catch(e => { console.warn('Loudspeaker', e.message); watch(false); tell('pause'); });
    if (close && !broken) raise(audio.currentTime); // already back at the ear
  }

  ear.on('near', ({ on }) => {
    close = on;
    if (on && !held && !audio.paused) raise(Math.max(0, audio.currentTime - AGAIN)); else if (!on && held) lower();
  });
  /** played: everything was heard. Otherwise a call or another app needs the sound, then it stays paused. */
  ear.on('ear', ({ job, played, at: sofar }) => {
    if (held?.job !== job) return;
    const { from } = held; held = null; watch(false);
    if (played) return tell('ended');
    audio.currentTime = Math.min(length(), from + sofar); tell('pause');
  });
  for (const type of ['play', 'pause', 'timeupdate', 'ended']) audio.addEventListener(type, () => { if (held) return; if (type === 'play') watch(true); if (type === 'pause') watch(false); tell(type); });

  return Object.defineProperties(out, {
    paused: { get: () => !held && audio.paused }, duration: { get: () => audio.duration },
    currentTime: { get: at, set: v => { if (held) raise(v); else audio.currentTime = v; } },
    playbackRate: { get: () => audio.playbackRate, set: v => { const now = at(); audio.playbackRate = v; if (held) raise(now); } },
    defaultPlaybackRate: { get: () => audio.defaultPlaybackRate, set: v => { audio.defaultPlaybackRate = v; } },
    src: { get: () => audio.src, set: v => { if (held) { quit(); watch(false); } samples = null; audio.src = v; } }, bytes: { set: v => { audio.bytes = v; } },
    play: { value: async () => { if (!held) await audio.play(); } },
    pause: { value: () => { if (!held) return audio.pause(); const now = at(); quit(); audio.currentTime = now; watch(false); tell('pause'); } },
    removeAttribute: { value: name => audio.removeAttribute(name) },
  });
}
