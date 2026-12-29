// Record voice notes.

// AAC first: iOS does not play WebM reliably.
const FORMATS = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4'];
const BARS = 48;

/** onLevel continuously receives the level (0..1), but not while paused. */
export async function startRecording({ onLevel } = {}) {
  if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) throw new Error('Your browser can’t record audio.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    throw new Error({
      NotAllowedError: 'Accanto isn’t allowed to use your microphone. Allow it in your browser’s settings.',
      NotFoundError: 'No microphone found.',
      NotReadableError: 'Another app is using the microphone right now.',
    }[e.name] ?? 'Couldn’t open the microphone.', { cause: e });
  }

  let audio, timer;
  const release = () => {
    clearInterval(timer);
    stream.getTracks().forEach(t => t.stop());
    if (audio && audio.state !== 'closed') audio.close();
  };
  try {
    const mimeType = FORMATS.find(f => MediaRecorder.isTypeSupported(f));
    const rec = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 48000 });
    const chunks = [], levels = [];
    let since = performance.now(), before = 0; // since: running since, null while paused and at the end; before: milliseconds from the parts before
    const length = () => before + (since === null ? 0 : performance.now() - since), hold = () => { before = length(); since = null; };
    const done = new Promise((resolve, reject) => {
      rec.onstart = () => { since = performance.now(); };
      rec.ondataavailable = e => chunks.push(e.data);
      rec.onerror = e => reject(new Error('The recording was interrupted.', { cause: e.error }));
      rec.onstop = resolve; // also if the microphone disappears midway
    }).finally(() => { hold(); release(); });
    done.catch(() => {}); // the error arrives at stop()

    audio = new AudioContext();
    audio.resume().catch(() => {});
    const analyser = audio.createAnalyser();
    analyser.fftSize = 1024;
    audio.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    timer = setInterval(() => {
      if (since === null) return;
      analyser.getFloatTimeDomainData(samples);
      const level = loudness(samples);
      levels.push(level);
      onLevel?.(level);
    }, 50);
    rec.start();

    const finish = () => { hold(); if (rec.state !== 'inactive') rec.stop(); };
    const listen = on => stream.getTracks().forEach(track => { track.enabled = on; }); // while paused, only silence comes from the microphone
    return {
      get seconds() { return length() / 1000; },
      get paused() { return rec.state === 'paused'; },
      pause() { if (rec.state === 'recording') { rec.pause(); hold(); listen(false); } },
      resume() { if (rec.state === 'paused') { listen(true); rec.resume(); since = performance.now(); } },
      async stop() {
        finish();
        await done;
        const mime = (rec.mimeType || mimeType || chunks[0]?.type || 'audio/webm').split(';')[0];
        const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
        const duration = Math.round(length() / 100) / 10;
        if (!bytes.length || duration < 0.3) throw new Error('The recording is too short.');
        return { bytes, mime, duration, waveform: toWaveform(levels) };
      },
      cancel() { finish(); release(); },
    };
  } catch (e) {
    release();
    throw new Error('Couldn’t start recording.', { cause: e });
  }
}

/** RMS value, stretched with a square root: normal speech ends up roughly in the middle. */
export function loudness(samples) {
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.min(1, Math.sqrt(Math.sqrt(sum / samples.length)) * 1.6);
}

/** Any number of levels (0..1) → 48 bars (0..100), the loudest value per section. */
export function toWaveform(levels) {
  return Array.from({ length: BARS }, (_, i) => {
    const from = Math.floor(i * levels.length / BARS), to = Math.floor((i + 1) * levels.length / BARS);
    return Math.round(100 * levels.slice(from, Math.max(from + 1, to)).reduce((a, b) => Math.max(a, b), 0));
  });
}
