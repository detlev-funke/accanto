// Kanäle: Jedes Kontaktpaar und jede Gruppe teilt ein eigenes Geheimnis K (32 Byte). Daraus entstehen Adresse und Inhaltsschlüssel.
// Auf dem Relay steht nur ein Umschlag von einem Wegwerfschlüssel an diese Adresse – kein Konto, kein Name, nichts, was zwei Kanäle verbindet.
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { hmac } from '../../vendor/noble/hashes/hmac.js';
import { bytesToHex, bytesToUtf8, concatBytes, fromBase64, hexToBytes, randomBytes, toBase64, utf8ToBytes } from './bytes.js';
import { decrypt44, deriveKey, encrypt44, fuzzyPast, generateKey, getPublicKey, isPoint, sharedSecret, signEvent, verifyEvent } from './nostr.js';

export const WRAP = 1059, LIVE = 21059; // LIVE: flüchtig, Relays reichen es nur durch
const VERSION = 1, HEAD = 49, DAY = 86400;

const addresses = new Map(); // Punktmultiplikation ist teuer, K ändert sich nie
/** Adresse eines Geheimnisses auf dem Relay. */
export function address(secret) {
  const id = bytesToHex(secret);
  if (!addresses.has(id)) addresses.set(id, getPublicKey(deriveKey(secret, 'accanto/adresse')));
  return addresses.get(id);
}
const contentKey = K => deriveKey(K, 'accanto/inhalt');
/** days: So lange sollen Server ihn aufheben (NIP-40), 0 ohne Grenze. Gerechnet ab der verschobenen Zeit und dem größten Versatz: Das Ende verrät nicht, wann er verschickt wurde. */
function envelope(event, K, to, signer, days) {
  const created_at = fuzzyPast();
  return signEvent({ kind: WRAP, tags: [['p', to], ...(days ? [['expiration', String(created_at + (days + 2) * DAY)]] : [])], content: encrypt44(JSON.stringify(event), contentKey(K)), created_at }, signer);
}

/** event: mit dem Konto signiert; die Signatur sieht nur, wer K kennt. */
export const seal = (event, K, days = 0) => envelope(event, K, address(K), generateKey(), days);
export const sealLive = (event, K) => signEvent({ kind: LIVE, tags: [['p', address(K)]], content: encrypt44(JSON.stringify(event), contentKey(K)) }, generateKey());
/** Entpackt und prüft die Signatur; wirft bei Fälschung. */
export function open(wrap, K) {
  const event = JSON.parse(decrypt44(wrap.content, contentKey(K)));
  if (!verifyEvent(event)) throw new Error('Signatur ungültig');
  return event;
}

// --- Einladung ---
// Code: Version (1) | Kontoschlüssel des Einladenden (32) | Geheimnis dieser Einladung (16) | Relays, falls nicht die üblichen.
// K hängt am Einladungsgeheimnis UND am Kontoschlüssel: Wer einen Code mit fremdem Kontoschlüssel bastelt, kann nicht mitlesen.
export const newSecret = () => bytesToHex(randomBytes(16));

export function encodeInvite({ pubkey, secret, relays = [] }) {
  const bytes = concatBytes(Uint8Array.of(VERSION), hexToBytes(pubkey), hexToBytes(secret), utf8ToBytes(relays.join(' ')));
  return toBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
/** Liest Link oder Code; der Name im Link ist nur ein Vorschlag. */
export function decodeInvite(text) {
  const code = text.match(/(?:add\/|^\s*)([\w-]{66,1000})(?=[?&\s]|$)/)?.[1];
  if (!code) throw new Error('Das ist kein Einladungslink von Accanto');
  const bytes = fromBase64(code.replaceAll('-', '+').replaceAll('_', '/'));
  if (bytes[0] !== VERSION) throw new Error('Dieser Link braucht eine andere Version von Accanto');
  const pubkey = bytesToHex(bytes.subarray(1, 33));
  if (!isPoint(pubkey)) throw new Error('Dieser Einladungslink ist beschädigt');
  let name = '';
  try { name = decodeURIComponent(text.match(/[?&]n=([^&\s]+)/)?.[1] ?? ''); } catch { /* kaputter Name */ }
  return { code, pubkey, secret: bytesToHex(bytes.subarray(33, HEAD)), relays: bytesToUtf8(bytes.subarray(HEAD)).split(' ').filter(Boolean), name };
}

const pairKey = (secret, shared, guest, host) => hmac(sha256, hexToBytes(secret), concatBytes(shared, hexToBytes(guest), hexToBytes(host)));
/** Eingeladener (guest: Wegwerfschlüssel für dieses eine Mal): Geheimnis des Paares. Steht sofort fest, der andere muss dafür nicht online sein. */
export const joinKey = (guest, { pubkey, secret }) => pairKey(secret, sharedSecret(guest, pubkey), getPublicKey(guest), pubkey);
/** Eingeladener: erste Nachricht an die Adresse der Einladung. */
export const sealHello = (event, guest, invite, days = 0) => envelope(event, joinKey(guest, invite), address(hexToBytes(invite.secret)), guest, days);
/** Einladender: liefert Geheimnis und Vorstellung. */
export function openHello(wrap, sk, secret) {
  const K = pairKey(secret, sharedSecret(sk, wrap.pubkey), wrap.pubkey, getPublicKey(sk));
  return { K, event: open(wrap, K) };
}

export const groupId = (creator, nonce) => bytesToHex(sha256(utf8ToBytes(`accanto/gruppe:${creator}:${nonce}`)));
