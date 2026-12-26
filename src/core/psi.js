// Geheimer Vergleich: Zwei Seiten finden heraus, was sie gemeinsam haben, ohne einander ihre Listen zu zeigen.
//
// Jeder Begriff wird zu einem Punkt H(x) auf secp256k1. Ich gebe s·H(x) für alles heraus, was ich mag (offer), und frage r·H(q) für das, was mich
// interessiert (ask). Die andere Seite antwortet mit s'·r·H(q). Ich rechne r heraus und sehe, ob s'·H(q) in ihrer Liste steht.
// In H steckt der Schlüssel dessen, dem die Liste gehört. Sonst könnte jemand meine eigene Liste zurückspiegeln oder die eines Dritten durchreichen.
// So erfahre ich nur, welche meiner eigenen Begriffe passen; sie erfährt nicht, wonach ich gefragt habe. Beide Listen sind mit Zufall auf feste Länge
// aufgefüllt und gemischt, alle Geheimzahlen gelten nur für eine Begegnung.
import { secp256k1, secp256k1_hasher } from '../../vendor/noble/curves/secp256k1.js';
import { bytesToHex, concatBytes, randomBytes, utf8ToBytes } from './bytes.js';

const { Point } = secp256k1, SIZE = 33, DST = 'accanto/feuer2';
export const OFFERS = 20, ASKS = 20;
const scalar = () => Point.Fn.fromBytes(secp256k1.utils.randomSecretKey());
const hashed = new Map(); // eigene Begriffe kommen immer wieder dran
function hash(text) {
  let p = hashed.get(text);
  if (!p) { p = secp256k1_hasher.hashToCurve(utf8ToBytes(text), { DST }); if (hashed.size > 200) hashed.clear(); hashed.set(text, p); }
  return p;
}
const anyPoint = () => secp256k1_hasher.hashToCurve(randomBytes(32), { DST });
const mul = (p, k) => p.multiplyUnsafe(k).toBytes(); // Geheimzahlen leben nur einen Augenblick, Laufzeit verrät nichts Brauchbares
const pause = () => new Promise(r => setTimeout(r));
/** In kleinen Stücken rechnen, damit die Oberfläche flüssig bleibt. */
async function each(list, fn, stop) { const out = []; for (let i = 0; i < list.length; i++) { if (i && i % 6 === 0) await pause(); if (stop?.()) return []; out.push(fn(list[i])); } return out; }
const split = (bytes, count) => {
  if (bytes.length !== count * SIZE) throw new Error('Vergleich');
  return Array.from({ length: count }, (_, i) => Point.fromBytes(bytes.subarray(i * SIZE, (i + 1) * SIZE)));
};
const shuffle = list => { for (let i = list.length - 1; i > 0; i--) { const j = new DataView(randomBytes(4).buffer).getUint32(0) % (i + 1); [list[i], list[j]] = [list[j], list[i]]; } return list; };

/** me, them: bewiesene Schlüssel beider Seiten. mine: was ich mag. ask: wonach ich schaue. Beides Texte. */
export class Compare {
  #s = scalar(); #r = scalar(); #ask; #offer = null; #me; #them;
  constructor(me, them, mine, ask) { this.#me = me; this.#them = them; this.mine = mine.slice(0, OFFERS); this.#ask = shuffle([...ask.slice(0, ASKS), ...Array(Math.max(0, ASKS - ask.length)).fill(null)]); }
  /** stop() → true: abbrechen, das Ergebnis braucht niemand mehr */
  async open(stop) {
    const offer = shuffle([...this.mine, ...Array(OFFERS - this.mine.length).fill(null)]);
    return concatBytes(...await each(offer, x => mul(x === null ? anyPoint() : hash(`${this.#me} ${x}`), this.#s), stop), ...await each(this.#ask, x => mul(x === null ? anyPoint() : hash(`${this.#them} ${x}`), this.#r), stop));
  }
  /** Ihre Eröffnung → meine Antwort */
  async answer(opening) {
    if (opening.length !== (OFFERS + ASKS) * SIZE) throw new Error('Vergleich');
    this.#offer = new Set(split(opening.subarray(0, OFFERS * SIZE), OFFERS).map(p => bytesToHex(p.toBytes())));
    return concatBytes(...await each(split(opening.subarray(OFFERS * SIZE), ASKS), p => mul(p, this.#s)));
  }
  /** Ihre Antwort → Begriffe, nach denen ich gefragt habe und die auf ihrer Liste stehen */
  async result(answer) {
    if (!this.#offer) throw new Error('Reihenfolge');
    const undo = Point.Fn.inv(this.#r), points = await each(split(answer, ASKS), p => bytesToHex(mul(p, undo)));
    return this.#ask.filter((x, i) => x !== null && this.#offer.has(points[i]));
  }
}

/**
 * Geheimes Ja/Nein: Nur wenn beide Ja sagen, erfahren sie es. Wer Nein sagt, sieht nur Zufall und erfährt nichts über die andere Seite.
 * Ablauf: a.first() → b.second() → a.third() → b.done()
 */
export class Secretly {
  #k = scalar(); #yes; #point; #expected;
  /** Rechnet in jedem Fall beides, sonst verriete die Dauer das Ja. */
  constructor(yes, about) { const real = hash(about), any = anyPoint(); this.#yes = yes; this.#point = yes ? real : any; }
  first() { return mul(this.#point, this.#k); }
  second(bytes) { const [p] = split(bytes, 1); this.#expected = bytesToHex(mul(p, this.#k)); return concatBytes(hexBytes(this.#expected), this.first()); }
  third(bytes) { const [mine, theirs] = split(bytes, 2), both = mul(theirs, this.#k); return { bytes: both, both: this.#yes && bytesToHex(both) === bytesToHex(mine.toBytes()) }; }
  done(bytes) { return this.#yes && bytes.length === SIZE && bytesToHex(bytes) === this.#expected; }
}
const hexBytes = hex => Uint8Array.from(hex.match(/../g), x => parseInt(x, 16));
