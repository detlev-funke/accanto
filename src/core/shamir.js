// Shamir’s secret sharing over GF(256), byte by byte: a random polynomial of degree k − 1 runs through the secret at 0, every share is another point on it.
// Any k points give the polynomial back, k − 1 are compatible with every secret there is. Field as in AES (x⁸ + x⁴ + x³ + x + 1). Known vectors in test/shamir.test.mjs.
import { randomBytes } from './bytes.js';

/** Without tables or branches that depend on the values */
export function mul(a, b) {
  let out = 0;
  for (let i = 0; i < 8; i++) { out ^= a & -(b & 1); a = (a << 1 ^ 0x1b & -(a >> 7)) & 255; b >>= 1; }
  return out;
}
/** a²⁵⁴, the inverse in this field; 0 has none */
export function inverse(a) {
  if (!a) throw new RangeError('zero');
  let out = 1;
  for (let i = 0; i < 254; i++) out = mul(out, a);
  return out;
}

/** mix: (k − 1) · length random bytes, the coefficients → value of the polynomial at x */
export function pointAt(secret, mix, x) {
  const { length } = secret;
  if (!Number.isInteger(x) || x < 1 || x > 255 || !length || !mix.length || mix.length % length) throw new RangeError('share');
  const out = new Uint8Array(length);
  for (let at = mix.length - length; at >= 0; at -= length) for (let i = 0; i < length; i++) out[i] = mul(out[i] ^ mix[at + i], x);
  return out.map((y, i) => y ^ secret[i]);
}
export const newMix = (length, k) => randomBytes(length * (k - 1));
/** → [{ x, y }], k of them are enough */
export function split(secret, k, n, mix = newMix(secret.length, k)) {
  if (!(k >= 2 && k <= n && n <= 255) || mix.length !== secret.length * (k - 1)) throw new RangeError('shares');
  return Array.from({ length: n }, (_, i) => ({ x: i + 1, y: pointAt(secret, mix, i + 1) }));
}
/** What the shares give at 0. Too few or altered ones give something else, without any sign of it: whoever joins has to check the result. */
export function join(shares) {
  const xs = shares.map(s => s.x), { length } = shares[0]?.y ?? [];
  if (!length || new Set(xs).size !== xs.length || xs.some(x => !(x >= 1 && x <= 255)) || shares.some(s => s.y.length !== length)) throw new RangeError('shares');
  const out = new Uint8Array(length);
  for (const { x, y } of shares) {
    const weight = xs.reduce((w, other) => other === x ? w : mul(w, mul(other, inverse(other ^ x))), 1);
    for (let i = 0; i < length; i++) out[i] ^= mul(weight, y[i]);
  }
  return out;
}

const TRIES = 2000;
/** Finds k shares that fit(secret), leaving out altered ones and ones that appear twice → { secret, used: [shares] } or null */
export function recover(shares, k, fits) {
  const all = shares.filter((s, i) => shares.findIndex(o => o.x === s.x && o.y.every((v, j) => v === s.y[j])) === i); let tries = 0;
  const pick = (from, used) => {
    if (used.length === k) { if (++tries > TRIES) return null; const secret = join(used); return fits(secret) ? { secret, used } : null; }
    for (let i = from; i <= all.length - (k - used.length); i++) {
      if (used.some(u => u.x === all[i].x)) continue;
      const found = pick(i + 1, [...used, all[i]]); if (found || tries > TRIES) return found;
    }
    return null;
  };
  return k >= 2 ? pick(0, []) : null;
}
