// Several pictures sent together: each stays a message of its own, only a shared mark (the “album” tag) holds them together.
// The mark comes from strangers: it only counts in a fixed form, only on pictures and only for directly consecutive ones from the same person.
import { bytesToHex, randomBytes } from './bytes.js';

const GAP = 3600; // seconds; whoever uses the same mark again days later starts a new tile
export const newAlbum = () => bytesToHex(randomBytes(8));
export const isAlbum = x => typeof x === 'string' && /^[0-9a-f]{16}$/.test(x);
export const sameAlbum = (a, b) => !!a?.album && a.album === b?.album && a.from === b.from && b.ts - a.ts < GAP;
/** Everything in list that belongs together with the message at position i. skip: pass over without breaking the run */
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
