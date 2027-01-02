// Shamir’s secret sharing (src/core/shamir.js): the field, known vectors, every combination, wrong shares
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bytesToHex, hexToBytes, randomBytes } from '../src/core/bytes.js';
import { inverse, join, mul, newMix, pointAt, recover, split } from '../src/core/shamir.js';

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const choose = (list, k, from = 0) => k === 0 ? [[]] : list.slice(from).flatMap((x, i) => choose(list, k - 1, from + i + 1).map(rest => [x, ...rest]));

test('The field is that of AES', () => {
  assert.equal(mul(0x57, 0x83), 0xc1); assert.equal(mul(0x57, 0x13), 0xfe); assert.equal(inverse(0x53), 0xca); // FIPS 197, 4.2
  assert.throws(() => inverse(0), RangeError);
  for (let a = 0; a < 256; a++) { assert.equal(mul(a, 1), a); assert.equal(mul(a, 0), 0); if (a) assert.equal(mul(a, inverse(a)), 1); for (let b = a; b < 256; b += 7) { assert.equal(mul(a, b), mul(b, a)); assert.equal(mul(a, b ^ 0x35), mul(a, b) ^ mul(a, 0x35)); } }
});

test('Known vector: draft-mcgrew-tss-03, test case 1', () => {
  const secret = hexToBytes('7465737400'), one = { x: 1, y: hexToBytes('b9fa07e185') }, two = { x: 2, y: hexToBytes('f5409b4511') };
  assert.equal(bytesToHex(join([one, two])), '7465737400'); assert.equal(bytesToHex(join([two, one])), '7465737400');
  const mix = one.y.map((y, i) => y ^ secret[i]); assert.deepEqual(split(secret, 2, 2, mix), [one, two]);
});

test('A polynomial worked out by hand', () => {
  // f(x) = 0x42 + 0x05·x + 0x03·x²: f(1) = 42^05^03, f(2) = 42^0a^0c, f(3) = 42^0f^0f
  assert.deepEqual(split(Uint8Array.of(0x42), 3, 3, Uint8Array.of(5, 3)).map(s => s.y[0]), [0x44, 0x44, 0x42]);
});

test('Every three of five give the secret back, every two do not', () => {
  for (let round = 0; round < 8; round++) {
    const secret = randomBytes(32), shares = split(secret, 3, 5), threes = choose(shares, 3);
    assert.equal(threes.length, 10); for (const three of threes) { assert.ok(same(join(three), secret)); assert.ok(same(join(three.toReversed()), secret)); }
    for (const more of [...choose(shares, 4), shares]) assert.ok(same(join(more), secret));
    for (const two of choose(shares, 2)) assert.ok(!same(join(two), secret));
    for (const { y } of shares) assert.ok(!same(y, secret));
  }
});

test('All sizes from 2 of 3 to 7 of 7', () => {
  for (let n = 3; n <= 7; n++) for (let k = 2; k <= n; k++) { const secret = randomBytes(32), shares = split(secret, k, n); for (const some of choose(shares, k)) assert.ok(same(join(some), secret), `${k} of ${n}`); }
});

test('Two shares of three fit every secret equally well', () => {
  const secret = Uint8Array.of(77), [a, b] = split(secret, 3, 5), third = new Set();
  for (let y = 0; y < 256; y++) third.add(join([a, b, { x: 3, y: Uint8Array.of(y) }])[0]);
  assert.equal(third.size, 256);
});

test('Altered and repeated shares are found out', () => {
  const secret = randomBytes(32), fits = x => same(x, secret), shares = split(secret, 3, 5), bent = { x: 2, y: shares[1].y.map((v, i) => i === 31 ? v ^ 1 : v) };
  assert.ok(!fits(join([shares[0], bent, shares[2]]))); assert.equal(recover([shares[0], bent, shares[2]], 3, fits), null);
  const found = recover([shares[0], bent, shares[2], shares[4]], 3, fits); assert.ok(fits(found.secret)); assert.ok(!found.used.includes(bent));
  assert.ok(fits(recover([bent, shares[1], shares[0], shares[3]], 3, fits).secret), 'the real one next to an altered one with the same number');
  assert.throws(() => join([shares[0], shares[0], shares[1]]), RangeError); assert.equal(recover([shares[0], shares[0], shares[1]], 3, fits), null, 'the same one twice does not count twice');
  assert.equal(recover(shares.slice(0, 2), 3, fits), null); assert.equal(recover(shares, 1, fits), null); assert.equal(recover([], 3, fits), null);
  const other = split(secret, 3, 5); assert.equal(recover([shares[0], shares[1], other[2]], 3, fits), null, 'shares of two rounds do not mix');
});

test('Nonsense is refused', () => {
  const s = randomBytes(4);
  for (const [k, n] of [[1, 3], [4, 3], [2, 256], [NaN, 3]]) assert.throws(() => split(s, k, n), RangeError);
  assert.throws(() => split(s, 3, 5, randomBytes(4)), RangeError); for (const x of [0, 256, 1.5]) assert.throws(() => pointAt(s, newMix(4, 3), x), RangeError);
  assert.throws(() => join([]), RangeError); assert.throws(() => join([{ x: 1, y: s }, { x: 2, y: s.slice(1) }]), RangeError);
});
