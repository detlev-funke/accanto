// Mehrere Bilder, die zusammen verschickt wurden: Jedes bleibt eine eigene Nachricht, nur ein gemeinsames Merkmal (Tag „album“) hält sie zusammen.
// Das Merkmal kommt von Fremden: Es gilt nur in fester Form, nur an Bildern und nur für direkt aufeinanderfolgende derselben Person.
import { bytesToHex, randomBytes } from './bytes.js';

const GAP = 3600; // Sekunden; wer dasselbe Merkmal Tage später noch einmal benutzt, fängt eine neue Kachel an
export const newAlbum = () => bytesToHex(randomBytes(8));
export const isAlbum = x => typeof x === 'string' && /^[0-9a-f]{16}$/.test(x);
export const sameAlbum = (a, b) => !!a?.album && a.album === b?.album && a.from === b.from && b.ts - a.ts < GAP;
/** Alles, was in list mit der Nachricht an Stelle i zusammengehört. skip: übergehen, ohne die Reihe zu unterbrechen */
export function albumRun(list, i, skip = () => false) {
  const run = [list[i]];
  for (const step of [-1, 1]) for (let j = i + step; list[j]; j += step) {
    if (skip(list[j])) continue;
    const [a, b] = step < 0 ? [list[j], run[0]] : [run.at(-1), list[j]];
    if (!sameAlbum(a, b)) break;
    step < 0 ? run.unshift(a) : run.push(b);
  }
  return run;
}
