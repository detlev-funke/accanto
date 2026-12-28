// Schneidet eine Aufnahme für die Spracherkennung zurecht. Viele hören nach einer Sprechpause einfach auf; was sie schon vorausgelesen haben, wäre dann verloren.
// Deshalb kommt der Ton in kurzen Stücken an, lange Pausen sind herausgekürzt, und jedes Stück wird für sich erkannt.
const RATE = 16000, FRAME = RATE / 50, MOST = 15 * RATE, LEAST = 7 * RATE, AROUND = 0.15 * RATE; // So viel Stille bleibt vor und nach jedem Laut stehen, aus einer Pause wird höchstens das Doppelte
const TAIL = 0.5 * RATE; // Stille am Ende, damit auch das letzte Wort abgeschlossen wird

function levels(samples) {
  const out = new Float32Array(Math.ceil(samples.length / FRAME));
  for (let i = 0; i < out.length; i++) { const end = Math.min(samples.length, (i + 1) * FRAME); let sum = 0; for (let k = i * FRAME; k < end; k++) sum += samples[k] ** 2; out[i] = 10 * Math.log10(sum / (end - i * FRAME) + 1e-9); }
  return out;
}
/** Abschnitte [von, bis], in denen etwas zu hören ist, mit etwas Rand */
function loud(samples) {
  const db = levels(samples), order = Float32Array.from(db).sort(), at = p => order[Math.floor((order.length - 1) * p)];
  const floor = at(0.05), voice = at(0.9);
  if (!(voice - floor > 10)) return samples.length ? [[0, samples.length]] : []; // kaum Unterschied: lieber alles nehmen
  const limit = Math.max(floor + (voice - floor) * 0.3, voice - 35), out = []; // Nimmt das Handy schon ohne Rauschen auf, liegt die Stille weit unten; Atmen ist dann noch keine Sprache
  db.forEach((x, i) => {
    if (x < limit) return;
    const from = Math.max(0, i * FRAME - AROUND), to = Math.min(samples.length, (i + 1) * FRAME + AROUND), last = out.at(-1);
    if (last && from <= last[1]) last[1] = to; else out.push([from, to]);
  });
  return out;
}
/** Mitte der leisesten Zehntelsekunde zwischen from und to */
export function quietest(samples, from, to) {
  const size = RATE / 10; let best = Infinity, at = to;
  for (let i = from; i + size <= to; i += size / 2) { let sum = 0; for (let k = i; k < i + size; k++) sum += Math.abs(samples[k]); if (sum < best) { best = sum; at = i + size / 2; } }
  return at;
}
/** samples: 16 kHz mono. → [Float32Array], zusammen alles, was zu hören ist, in der richtigen Reihenfolge */
export function pieces(samples) {
  const out = []; let parts = [], length = 0;
  const close = () => { if (!parts.length) return; const one = new Float32Array(length + TAIL); let at = 0; for (const p of parts) { one.set(p, at); at += p.length; } out.push(one); parts = []; length = 0; };
  for (let [from, to] of loud(samples)) {
    if (length + to - from > MOST) close();
    while (to - from > MOST) { const cut = quietest(samples, from + LEAST, from + MOST); parts = [samples.subarray(from, cut)]; length = cut - from; close(); from = cut; } // redet ohne Luft zu holen
    parts.push(samples.subarray(from, to)); length += to - from;
  }
  close();
  return out;
}

const words = text => text.split(/\s+/).filter(Boolean).length;
/**
 * Erkennt Stück für Stück. hear(samples, onText) → Text dieses Stücks. Kam für die Länge viel zu wenig heraus, versucht es die beiden Hälften einzeln und nimmt, was mehr ergibt.
 * told(nummer, sekunden, wörter): fürs Protokoll
 */
export async function hearAll(samples, hear, { onText, onProgress, told = () => {} }) {
  const all = pieces(samples), whole = all.reduce((n, p) => n + p.length, 0); let text = '', over = 0;
  const join = (...x) => x.filter(Boolean).join(' ');
  for (const [i, piece] of all.entries()) {
    const length = piece.length - TAIL; let got = await hear(piece, x => onText(join(text, x)));
    if (length > 4 * RATE && words(got) < 0.6 * length / RATE) {
      const cut = quietest(piece, Math.floor(length / 3), Math.floor(length * 2 / 3)), first = new Float32Array(cut + TAIL); first.set(piece.subarray(0, cut));
      const a = await hear(first, () => {}), b = await hear(piece.subarray(cut), () => {});
      if (words(join(a, b)) > words(got)) got = join(a, b);
    }
    told(`${i + 1}/${all.length}`, length / RATE, words(got));
    text = join(text, got.trim()); onText(text); over += piece.length; onProgress(over / whole);
  }
  return text;
}
