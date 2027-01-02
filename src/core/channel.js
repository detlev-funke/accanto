// Channels: each pair of contacts and each group shares its own secret K (32 bytes). The address and the content key are derived from it.
// All the relay holds is an envelope from a throwaway key to this address: no account, no name, nothing that links two channels.
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { hmac } from '../../vendor/noble/hashes/hmac.js';
import { bytesToHex, bytesToUtf8, concatBytes, fromBase64, hexToBytes, randomBytes, toBase64, utf8ToBytes } from './bytes.js';
import { decrypt44, deriveKey, encrypt44, fuzzyPast, generateKey, getPublicKey, isPoint, sharedSecret, signEvent, verifyEvent } from './nostr.js';

export const WRAP = 1059, LIVE = 21059; // LIVE: ephemeral, relays only pass it on
const VERSION = 1, HEAD = 49, DAY = 86400;

const addresses = new Map(); // Point multiplication is expensive, K never changes
/** Address of a secret on the relay. */
export function address(secret) {
  const id = bytesToHex(secret);
  if (!addresses.has(id)) addresses.set(id, getPublicKey(deriveKey(secret, 'accanto/adresse')));
  return addresses.get(id);
}
const contentKey = K => deriveKey(K, 'accanto/inhalt');
/** days: how long servers should keep it (NIP-40), 0 for no limit. Counted from the shifted time plus the largest offset: the end does not reveal when it was sent. */
function envelope(event, K, to, signer, days) {
  const created_at = fuzzyPast();
  return signEvent({ kind: WRAP, tags: [['p', to], ...(days ? [['expiration', String(created_at + (days + 2) * DAY)]] : [])], content: encrypt44(JSON.stringify(event), contentKey(K)), created_at }, signer);
}

/** event: signed with the account; only those who know K see the signature. */
export const seal = (event, K, days = 0) => envelope(event, K, address(K), generateKey(), days);
/** For phones that carry it: under a changing address (carry.js), until: when it expires */
export const sealCarried = (event, K, { to, until }) => signEvent({ kind: WRAP, tags: [['p', to], ['expiration', String(until)]], content: encrypt44(JSON.stringify(event), contentKey(K)), created_at: fuzzyPast() }, generateKey());
export const sealLive = (event, K) => signEvent({ kind: LIVE, tags: [['p', address(K)]], content: encrypt44(JSON.stringify(event), contentKey(K)) }, generateKey());
/** Unwraps and checks the signature; throws if forged. */
export function open(wrap, K) {
  const event = JSON.parse(decrypt44(wrap.content, contentKey(K)));
  if (!verifyEvent(event)) throw new Error('Invalid signature');
  return event;
}

// --- Invite ---
// Code: version (1) | account key of the inviter (32) | secret of this invite (16) | relays, if not the usual ones.
// K depends on the invite secret AND the account key: anyone crafting a code with someone else's account key cannot read along.
export const newSecret = () => bytesToHex(randomBytes(16));

export function encodeInvite({ pubkey, secret, relays = [] }) {
  const bytes = concatBytes(Uint8Array.of(VERSION), hexToBytes(pubkey), hexToBytes(secret), utf8ToBytes(relays.join(' ')));
  return toBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
/** Reads a link or code; the name in the link is only a suggestion. */
export function decodeInvite(text) {
  const code = text.match(/(?:add\/|^\s*)([\w-]{66,1000})(?=[?&\s]|$)/)?.[1];
  if (!code) throw new Error('That’s not an Accanto invite link');
  const bytes = fromBase64(code.replaceAll('-', '+').replaceAll('_', '/'));
  if (bytes[0] !== VERSION) throw new Error('This link needs a different version of Accanto');
  const pubkey = bytesToHex(bytes.subarray(1, 33));
  if (!isPoint(pubkey)) throw new Error('This invite link is broken');
  const param = key => { try { return decodeURIComponent(text.match(new RegExp(`[?&]${key}=([^&\\s]+)`))?.[1] ?? ''); } catch { return ''; } }, name = param('n'), team = param('t'); // not confirmed by anything
  return { code, pubkey, secret: bytesToHex(bytes.subarray(33, HEAD)), relays: bytesToUtf8(bytes.subarray(HEAD)).split(' ').filter(Boolean), name, ...(team && { team }) };
}

const pairKey = (secret, shared, guest, host) => hmac(sha256, hexToBytes(secret), concatBytes(shared, hexToBytes(guest), hexToBytes(host)));
/** Invitee (guest: throwaway key for this one time): secret of the pair. Known immediately, the other person need not be online for it. */
export const joinKey = (guest, { pubkey, secret }) => pairKey(secret, sharedSecret(guest, pubkey), getPublicKey(guest), pubkey);
/** Invitee: first message to the address of the invite. */
export const sealHello = (event, guest, invite, days = 0) => envelope(event, joinKey(guest, invite), address(hexToBytes(invite.secret)), guest, days);
/** Inviter: returns the secret and the introduction. */
export function openHello(wrap, sk, secret) {
  const K = pairKey(secret, sharedSecret(sk, wrap.pubkey), wrap.pubkey, getPublicKey(sk));
  return { K, event: open(wrap, K) };
}

export const groupId = (creator, nonce) => bytesToHex(sha256(utf8ToBytes(`accanto/gruppe:${creator}:${nonce}`)));
