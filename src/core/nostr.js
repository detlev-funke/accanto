// Nostr-Grundlagen: Events (NIP-01), Schlüssel (NIP-19), Verschlüsselung (NIP-44 v2), Gift Wrap (NIP-59).
import { schnorr, secp256k1 } from '../../vendor/noble/curves/secp256k1.js';
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { hmac } from '../../vendor/noble/hashes/hmac.js';
import { expand, extract } from '../../vendor/noble/hashes/hkdf.js';
import { chacha20 } from '../../vendor/noble/ciphers/chacha.js';
import { bytesToHex, bytesToUtf8, concatBytes, fromBase64, hexToBytes, isHex64, randomBytes, toBase64, utf8ToBytes } from './bytes.js';

export const now = () => Math.floor(Date.now() / 1000);

// --- Events ---
export const generateKey = () => schnorr.utils.randomSecretKey();
export const getPublicKey = sk => bytesToHex(schnorr.getPublicKey(sk));
/** Eigener, nicht zuordenbarer Schlüssel für einen Zweck; aus dem Konto jederzeit wieder ableitbar. */
export const deriveKey = (sk, purpose) => hmac(sha256, sk, utf8ToBytes(purpose));
export const eventId = e => bytesToHex(sha256(utf8ToBytes(JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]))));

export function signEvent({ kind, content = '', tags = [], created_at = now() }, sk) {
  const e = { kind, content, tags, created_at, pubkey: getPublicKey(sk) };
  e.id = eventId(e);
  e.sig = bytesToHex(schnorr.sign(hexToBytes(e.id), sk));
  return e;
}

const wellFormed = e => e && isHex64(e.pubkey) && Number.isSafeInteger(e.kind) && e.created_at >= 0 && e.created_at < 2 ** 32 && Number.isInteger(e.created_at)
  && typeof e.content === 'string' && Array.isArray(e.tags) && e.tags.every(t => Array.isArray(t) && t.every(v => typeof v === 'string'));

/** Passt der Inhalt zur ID? (Relays könnten beides vertauschen.) */
export const hasValidId = e => wellFormed(e) && e.id === eventId(e);
export function verifyEvent(e) {
  try { return hasValidId(e) && schnorr.verify(hexToBytes(e.sig), hexToBytes(e.id), hexToBytes(e.pubkey)); } catch { return false; }
}

// --- NIP-19 (bech32) ---
const CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function polymod(values) {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = (chk & 0x1ffffff) << 5 ^ v;
    [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((g, i) => { if (top >>> i & 1) chk ^= g; });
  }
  return chk;
}
const expandHrp = hrp => [...[...hrp].map(c => c.charCodeAt(0) >> 5), 0, ...[...hrp].map(c => c.charCodeAt(0) & 31)];
function regroup(data, from, to, pad) {
  let acc = 0, bits = 0; const out = [];
  for (const v of data) {
    acc = (acc << from | v) & 0xfff; bits += from;
    while (bits >= to) { bits -= to; out.push(acc >> bits & (1 << to) - 1); }
  }
  if (pad) { if (bits) out.push(acc << to - bits & (1 << to) - 1); } else if (bits >= from || (acc << to - bits & (1 << to) - 1)) throw new Error('Ungültiger Schlüssel');
  return out;
}
function bech32Encode(hrp, bytes) {
  const data = regroup(bytes, 8, 5, true);
  const chk = polymod([...expandHrp(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  return `${hrp}1${[...data, ...[0, 1, 2, 3, 4, 5].map(i => chk >> 5 * (5 - i) & 31)].map(v => CHARSET[v]).join('')}`;
}
function bech32Decode(str) {
  const s = str.toLowerCase(), pos = s.lastIndexOf('1');
  if (pos < 1 || (str !== s && str !== str.toUpperCase())) throw new Error('Ungültiger Schlüssel');
  const hrp = s.slice(0, pos), data = [...s.slice(pos + 1)].map(c => CHARSET.indexOf(c));
  if (data.includes(-1) || data.length < 6 || polymod([...expandHrp(hrp), ...data]) !== 1) throw new Error('Ungültiger Schlüssel – bitte prüfe auf Tippfehler');
  return { hrp, bytes: Uint8Array.from(regroup(data.slice(0, -6), 5, 8, false)) };
}
export const npubEncode = hex => bech32Encode('npub', hexToBytes(hex));
export const nsecEncode = sk => bech32Encode('nsec', sk);

export function decodeSecret(str) {
  const s = str.trim();
  const sk = isHex64(s) ? hexToBytes(s) : (() => {
    const { hrp, bytes } = bech32Decode(s);
    if (hrp !== 'nsec' || bytes.length !== 32) throw new Error('Das ist kein geheimer Schlüssel (nsec…)');
    return bytes;
  })();
  if (!secp256k1.utils.isValidSecretKey(sk)) throw new Error('Ungültiger geheimer Schlüssel');
  return sk;
}

const isPoint = hex => { try { secp256k1.Point.fromHex('02' + hex); return true; } catch { return false; } };

/** npub, nprofile, nostr:-Link, Accanto-Link oder Hex → Pubkey (Hex) */
export function decodePubkey(str) {
  const s = str.trim();
  let hex = s.toLowerCase();
  if (!isHex64(hex)) {
    if (/nsec1/i.test(s)) throw new Error('Achtung, das ist ein geheimer Schlüssel! Gib ihn niemandem weiter.');
    const match = s.match(/(npub1|nprofile1)[a-z0-9]+/i);
    if (!match) throw new Error('Kein Nostr-Schlüssel erkannt (npub…)');
    const { hrp, bytes } = bech32Decode(match[0]);
    let key = hrp === 'npub' ? bytes : null;
    for (let i = 0; !key && i + 2 <= bytes.length; i += 2 + bytes[i + 1]) if (bytes[i] === 0) key = bytes.subarray(i + 2, i + 2 + bytes[i + 1]);
    if (key?.length !== 32) throw new Error('Ungültiger Schlüssel');
    hex = bytesToHex(key);
  }
  if (!isPoint(hex)) throw new Error('Ungültiger Schlüssel');
  return hex;
}

// --- NIP-44 v2 ---
export const conversationKey = (sk, pubkey) => extract(sha256, secp256k1.getSharedSecret(sk, hexToBytes('02' + pubkey)).subarray(1, 33), utf8ToBytes('nip44-v2'));
function messageKeys(key, nonce) {
  const k = expand(sha256, key, nonce, 76);
  return { chachaKey: k.subarray(0, 32), chachaNonce: k.subarray(32, 44), hmacKey: k.subarray(44, 76) };
}
export function paddedLength(len) {
  if (len <= 32) return 32;
  const nextPower = 2 ** (Math.floor(Math.log2(len - 1)) + 1);
  const chunk = nextPower <= 256 ? 32 : nextPower / 8;
  return chunk * (Math.floor((len - 1) / chunk) + 1);
}
export function encrypt44(plaintext, key, nonce = randomBytes(32)) {
  const text = utf8ToBytes(plaintext);
  if (text.length < 1 || text.length > 65535) throw new Error('Nachricht zu lang');
  const padded = new Uint8Array(2 + paddedLength(text.length));
  padded[0] = text.length >> 8; padded[1] = text.length & 255; padded.set(text, 2);
  const { chachaKey, chachaNonce, hmacKey } = messageKeys(key, nonce);
  const ciphertext = chacha20(chachaKey, chachaNonce, padded);
  return toBase64(concatBytes(Uint8Array.of(2), nonce, ciphertext, hmac(sha256, hmacKey, concatBytes(nonce, ciphertext))));
}
export function decrypt44(payload, key) {
  if (payload.length < 132 || payload.length > 87472) throw new Error('Ungültige Länge');
  const data = fromBase64(payload);
  if (data[0] !== 2 || data.length < 99) throw new Error('Unbekannte Verschlüsselung');
  const nonce = data.subarray(1, 33), ciphertext = data.subarray(33, -32), mac = data.subarray(-32);
  const { chachaKey, chachaNonce, hmacKey } = messageKeys(key, nonce);
  const expected = hmac(sha256, hmacKey, concatBytes(nonce, ciphertext));
  if (expected.reduce((diff, b, i) => diff | b ^ mac[i], 0) !== 0) throw new Error('Prüfsumme falsch');
  const padded = chacha20(chachaKey, chachaNonce, ciphertext);
  const len = padded[0] << 8 | padded[1];
  if (len < 1 || padded.length !== 2 + paddedLength(len)) throw new Error('Ungültiges Padding');
  return bytesToUtf8(padded.subarray(2, 2 + len));
}

// --- NIP-59 ---
const TWO_DAYS = 2 * 86400;
// NIP-59: Zeitstempel bis zu zwei Tage in die Vergangenheit streuen, damit Relays keine Gespräche zuordnen können.
const fuzzyPast = () => now() - (new DataView(randomBytes(4).buffer).getUint32(0) % TWO_DAYS);

/** Unsignierte Nachricht („Rumor“) */
export function createRumor({ kind, content = '', tags = [], created_at = now() }, pubkey) {
  const rumor = { kind, content, tags, created_at, pubkey };
  return { id: eventId(rumor), ...rumor };
}
export function wrapRumor(rumor, sk, recipient) {
  const seal = signEvent({ kind: 13, content: encrypt44(JSON.stringify(rumor), conversationKey(sk, recipient)), created_at: fuzzyPast() }, sk);
  const once = generateKey();
  return signEvent({ kind: 1059, content: encrypt44(JSON.stringify(seal), conversationKey(once, recipient)), tags: [['p', recipient]], created_at: fuzzyPast() }, once);
}
/** Entpackt und prüft; wirft bei Fälschung. Der Absender steht erst durch die Signatur des Siegels fest. */
export function unwrapRumor(wrap, sk) {
  const seal = JSON.parse(decrypt44(wrap.content, conversationKey(sk, wrap.pubkey)));
  if (seal.kind !== 13 || !verifyEvent(seal)) throw new Error('Siegel ungültig');
  const rumor = JSON.parse(decrypt44(seal.content, conversationKey(sk, seal.pubkey)));
  if (!wellFormed(rumor) || rumor.pubkey !== seal.pubkey) throw new Error('Absender stimmt nicht');
  return { ...rumor, id: eventId(rumor) };
}
