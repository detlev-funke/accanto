// Mikrofon und Kamera für Anrufe, dazu Klingelton und Freizeichen aus dem Rechner statt aus Dateien.

const SOUND = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const picture = facing => ({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 }, facingMode: facing });
const MIC = {
  NotAllowedError: 'Accanto darf dein Mikrofon nicht benutzen. Erlaube es in den Einstellungen deines Browsers.',
  NotFoundError: 'Es wurde kein Mikrofon gefunden.',
  NotReadableError: 'Das Mikrofon wird gerade von einer anderen App benutzt.',
}, CAMERA = {
  NotAllowedError: 'Accanto darf deine Kamera nicht benutzen. Erlaube es in den Einstellungen deines Browsers.',
  NotFoundError: 'Es wurde keine Kamera gefunden.',
};
const open = async (want, texts, other) => {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Anrufe gehen in diesem Browser nicht.');
  try { return await navigator.mediaDevices.getUserMedia(want); } catch (e) { throw new Error(texts[e.name] ?? other, { cause: e }); }
};
const mic = () => open({ audio: SOUND }, MIC, 'Das Mikrofon lässt sich nicht öffnen.');
export const openCamera = async (facing = 'user') => (await open({ video: picture(facing) }, CAMERA, 'Die Kamera lässt sich nicht öffnen.')).getVideoTracks()[0];
/** { audio, video, problem }: Ohne Kamera geht es trotzdem, dann sagt problem, warum. Ohne Mikrofon nicht. */
export async function openMedia(video) {
  if (video) try { const [audio, picture] = await both(); return { audio, video: picture }; } catch { /* einzeln versuchen, dann ist klar, woran es liegt */ }
  const [audio] = (await mic()).getAudioTracks();
  if (!video) return { audio, video: null };
  try { return { audio, video: await openCamera() }; } catch (e) { return { audio, video: null, problem: e.message }; }
}
async function both() { const s = await open({ audio: SOUND, video: picture('user') }, {}, 'Die Kamera lässt sich nicht öffnen.'); return [s.getAudioTracks()[0], s.getVideoTracks()[0]]; }
export const cameras = async () => (await navigator.mediaDevices?.enumerateDevices?.().catch(() => []) ?? []).filter(d => d.kind === 'videoinput').length;

// [Tonhöhe, Beginn, Länge] in Sekunden; danach von vorn
const TUNES = {
  ring: { every: 2.6, loud: .22, notes: [[659, 0, .16], [880, .18, .16], [1109, .36, .3], [880, .9, .16], [1109, 1.08, .4]] },
  wait: { every: 4, loud: .05, notes: [[425, 0, 1]] },
};
/** Spielt, bis die gelieferte Funktion gerufen wird. Bleibt stumm, solange der Browser ohne Berührung keinen Ton erlaubt. */
export function play(name) {
  if (!globalThis.AudioContext) return () => {};
  const audio = new AudioContext(), { every, loud, notes } = TUNES[name];
  audio.resume().catch(() => {});
  const round = () => {
    if (audio.state !== 'running') return;
    for (const [pitch, from, length] of notes) {
      const tone = audio.createOscillator(), level = audio.createGain(), at = audio.currentTime + .03 + from;
      tone.type = name === 'ring' ? 'triangle' : 'sine'; tone.frequency.value = pitch;
      level.gain.setValueAtTime(0, at); level.gain.linearRampToValueAtTime(loud, at + .02); level.gain.setValueAtTime(loud, at + length - .05); level.gain.linearRampToValueAtTime(0, at + length);
      tone.connect(level).connect(audio.destination); tone.start(at); tone.stop(at + length + .02);
    }
  };
  let begun = false; const begin = () => { if (audio.state === 'running' && !begun) { begun = true; round(); } };
  audio.onstatechange = begin; begin();
  const timer = setInterval(round, every * 1000);
  return () => { clearInterval(timer); audio.onstatechange = null; audio.close().catch(() => {}); };
}
