// Cuts a recording to size for speech recognition. Many recognisers simply stop after a pause in speech; what they had already read ahead would then be lost.
// So the sound arrives in short pieces, long pauses are cut out, and each piece is recognised on its own.
const RATE = 16000, FRAME = RATE / 50, MOST = 15 * RATE, LEAST = 7 * RATE, UTMOST = 30 * RATE, AROUND = 0.15 * RATE; // This much silence stays before and after every sound, a pause becomes at most twice that
const TAIL = 0.5 * RATE; // Silence at the end, so that the last word is completed too

function levels(samples) {
  const out = new Float32Array(Math.ceil(samples.length / FRAME));
  for (let i = 0; i < out.length; i++) { const end = Math.min(samples.length, (i + 1) * FRAME); let sum = 0; for (let k = i * FRAME; k < end; k++) sum += samples[k] ** 2; out[i] = 10 * Math.log10(sum / (end - i * FRAME) + 1e-9); }
  return out;
}
/** Sections [from, to] in which something can be heard, with some margin */
function loud(samples) {
  const db = levels(samples), order = Float32Array.from(db).sort(), at = p => order[Math.floor((order.length - 1) * p)];
  const floor = at(0.05), voice = at(0.9);
  if (!(voice - floor > 10)) return samples.length ? [[0, samples.length]] : []; // hardly any difference: better to take everything
  const limit = Math.max(floor + (voice - floor) * 0.3, voice - 35), out = []; // If the phone already records without noise, silence is very low; breathing is not speech yet
  db.forEach((x, i) => {
    if (x < limit) return;
    const from = Math.max(0, i * FRAME - AROUND), to = Math.min(samples.length, (i + 1) * FRAME + AROUND), last = out.at(-1);
    if (last && from <= last[1]) last[1] = to; else out.push([from, to]);
  });
  return out;
}
/** Best place to cut between from and to: the middle of the longest silent stretch. Between two words the silence is longer than within a word, for example before a “t”. If it is silent nowhere, the quietest place. */
export function seam(samples, from, to) {
  const db = levels(samples.subarray(from, to)), limit = Float32Array.from(db).sort()[Math.floor((db.length - 1) * 0.9)] - 20;
  let best = 0, at = 0, run = 0, low = 0;
  db.forEach((x, i) => { run = x < limit ? run + 1 : 0; if (run > best) { best = run; at = i + 1 - run / 2; } if (x < db[low]) low = i; });
  return Math.min(to, from + Math.round((best ? at : low + 0.5) * FRAME));
}
/** samples: 16 kHz mono. → [Float32Array], together everything that can be heard, in the right order */
export function pieces(samples) {
  const out = []; let parts = [], length = 0;
  const close = () => { if (!parts.length) return; const one = new Float32Array(length + TAIL); let at = 0; for (const p of parts) { one.set(p, at); at += p.length; } out.push(one); parts = []; length = 0; };
  for (let [from, to] of loud(samples)) {
    if (length + to - from > MOST) close();
    while (to - from > UTMOST) { const cut = seam(samples, from + LEAST, from + UTMOST); parts = [samples.subarray(from, cut)]; length = cut - from; close(); from = cut; } // talks for half a minute without taking a breath; up to then it stays whole, as recognition cannot stop after a pause here anyway
    parts.push(samples.subarray(from, to)); length += to - from;
  }
  close();
  return out;
}

const words = text => text.split(/\s+/).filter(Boolean).length;
/**
 * Recognises piece by piece. hear(samples, onText) → text of this piece. If far too little came out for the length, it tries the two halves separately and takes whichever yields more.
 * told(number, seconds, words): for the log
 */
export async function hearAll(samples, hear, { onText, onProgress, told = () => {} }) {
  const all = pieces(samples), whole = all.reduce((n, p) => n + p.length, 0); let text = '', over = 0;
  const join = (...x) => x.filter(Boolean).join(' ');
  for (const [i, piece] of all.entries()) {
    const length = piece.length - TAIL; let got = await hear(piece, x => onText(join(text, x)));
    if (length > 4 * RATE && words(got) < 0.6 * length / RATE) {
      const cut = seam(piece, Math.floor(length / 3), Math.floor(length * 2 / 3)), first = new Float32Array(cut + TAIL); first.set(piece.subarray(0, cut));
      const a = await hear(first, () => {}), b = await hear(piece.subarray(cut), () => {});
      if (words(join(a, b)) > words(got)) got = join(a, b);
    }
    told(`${i + 1}/${all.length}`, length / RATE, words(got));
    text = join(text, got.trim()); onText(text); over += piece.length; onProgress(over / whole);
  }
  return text;
}
