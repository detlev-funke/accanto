// Secret comparison: two sides find out what they have in common without showing each other their lists.
//
// Each term becomes a point H(x) on secp256k1. I hand out s·H(x) for everything I like (offer) and ask r·H(q) for what
// interests me (ask). The other side answers with s'·r·H(q). I take r back out and see whether s'·H(q) is in their list.
// H includes the key of whoever owns the list. Otherwise someone could mirror my own list back or pass on that of a third person.
// So I only learn which of my own terms match; they do not learn what I asked for. Both lists are padded with random data to a fixed length
// and shuffled, all secret numbers are valid for one encounter only.
import { secp256k1, secp256k1_hasher } from '../../vendor/noble/curves/secp256k1.js';
import { bytesToHex, concatBytes, randomBytes, utf8ToBytes } from './bytes.js';

const { Point } = secp256k1, SIZE = 33, DST = 'accanto/feuer2';
export const OFFERS = 20, ASKS = 20;
const scalar = () => Point.Fn.fromBytes(secp256k1.utils.randomSecretKey());
const hashed = new Map(); // my own terms come up again and again
function hash(text) {
  let p = hashed.get(text);
  if (!p) { p = secp256k1_hasher.hashToCurve(utf8ToBytes(text), { DST }); if (hashed.size > 200) hashed.clear(); hashed.set(text, p); }
  return p;
}
const anyPoint = () => secp256k1_hasher.hashToCurve(randomBytes(32), { DST });
const mul = (p, k) => p.multiplyUnsafe(k).toBytes(); // Secret numbers live only for a moment, timing reveals nothing useful
const pause = () => new Promise(r => setTimeout(r));
/** Compute in small pieces so that the UI stays smooth. */
async function each(list, fn, stop) { const out = []; for (let i = 0; i < list.length; i++) { if (i && i % 6 === 0) await pause(); if (stop?.()) return []; out.push(fn(list[i])); } return out; }
const split = (bytes, count) => {
  if (bytes.length !== count * SIZE) throw new Error('comparison');
  return Array.from({ length: count }, (_, i) => Point.fromBytes(bytes.subarray(i * SIZE, (i + 1) * SIZE)));
};
const shuffle = list => { for (let i = list.length - 1; i > 0; i--) { const j = new DataView(randomBytes(4).buffer).getUint32(0) % (i + 1); [list[i], list[j]] = [list[j], list[i]]; } return list; };

/** me, them: proven keys of both sides. mine: what I like. ask: what I am looking for. Both are texts. */
export class Compare {
  #s = scalar(); #r = scalar(); #ask; #offer = null; #me; #them;
  constructor(me, them, mine, ask) { this.#me = me; this.#them = them; this.mine = mine.slice(0, OFFERS); this.#ask = shuffle([...ask.slice(0, ASKS), ...Array(Math.max(0, ASKS - ask.length)).fill(null)]); }
  /** stop() → true: abort, nobody needs the result any more */
  async open(stop) {
    const offer = shuffle([...this.mine, ...Array(OFFERS - this.mine.length).fill(null)]);
    return concatBytes(...await each(offer, x => mul(x === null ? anyPoint() : hash(`${this.#me} ${x}`), this.#s), stop), ...await each(this.#ask, x => mul(x === null ? anyPoint() : hash(`${this.#them} ${x}`), this.#r), stop));
  }
  /** Their opening → my answer */
  async answer(opening) {
    if (opening.length !== (OFFERS + ASKS) * SIZE) throw new Error('comparison');
    this.#offer = new Set(split(opening.subarray(0, OFFERS * SIZE), OFFERS).map(p => bytesToHex(p.toBytes())));
    return concatBytes(...await each(split(opening.subarray(OFFERS * SIZE), ASKS), p => mul(p, this.#s)));
  }
  /** Their answer → terms I asked for that are on their list */
  async result(answer) {
    if (!this.#offer) throw new Error('order');
    const undo = Point.Fn.inv(this.#r), points = await each(split(answer, ASKS), p => bytesToHex(mul(p, undo)));
    return this.#ask.filter((x, i) => x !== null && this.#offer.has(points[i]));
  }
}

/**
 * Secret yes/no: only if both say yes do they find out. Whoever says no sees only random data and learns nothing about the other side.
 * Sequence: a.first() → b.second() → a.third() → b.done()
 */
export class Secretly {
  #k = scalar(); #yes; #point; #expected;
  /** Computes both in any case, otherwise the duration would reveal the yes. */
  constructor(yes, about) { const real = hash(about), any = anyPoint(); this.#yes = yes; this.#point = yes ? real : any; }
  first() { return mul(this.#point, this.#k); }
  second(bytes) { const [p] = split(bytes, 1); this.#expected = bytesToHex(mul(p, this.#k)); return concatBytes(hexBytes(this.#expected), this.first()); }
  third(bytes) { const [mine, theirs] = split(bytes, 2), both = mul(theirs, this.#k); return { bytes: both, both: this.#yes && bytesToHex(both) === bytesToHex(mine.toBytes()) }; }
  done(bytes) { return this.#yes && bytes.length === SIZE && bytesToHex(bytes) === this.#expected; }
}
const hexBytes = hex => Uint8Array.from(hex.match(/../g), x => parseInt(x, 16));
