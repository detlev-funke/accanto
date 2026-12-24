// GATT-Profil für den Kontaktaustausch per Bluetooth LE. Gilt für die Web-App wie für spätere native Hüllen.
//
//   Peripheral bewirbt SERVICE_UUID (primärer Dienst) mit einer Characteristic CARD_UUID, Eigenschaften read + write.
//   Central:  1. liest CARD_UUID   → Karte des Peripherals
//             2. schreibt CARD_UUID → eigene Karte (mit Antwort)
//             3. trennt die Verbindung
//
//   Karte: Byte 0 = Version (1), Bytes 1–32 = öffentlicher Nostr-Schlüssel, Rest = Name in UTF-8 (darf fehlen).
//   Höchstens 512 Byte, die Obergrenze eines GATT-Attributs. Die Karte ist öffentlich und nicht signiert:
//   Der Nutzer bestätigt den Kontakt selbst, der private Schlüssel geht nie über Bluetooth.
import { bytesToHex, bytesToUtf8, concatBytes, hexToBytes, isHex64, utf8ToBytes } from './bytes.js';

export const SERVICE_UUID = 'abc7e7cc-33d3-449e-a7e1-3a874e593092';
export const CARD_UUID = '0bdfde2a-6b89-4311-b69e-ede69def9eef';

const VERSION = 1, HEADER = 33, MAX = 512;

export function encodeCard({ pubkey, name = '' }) {
  if (!isHex64(pubkey)) throw new Error('Ungültiger öffentlicher Schlüssel');
  let text = utf8ToBytes(''), short = '';
  for (const { segment } of new Intl.Segmenter().segment(cleanName(name))) {
    const next = utf8ToBytes(short + segment);
    if (HEADER + next.length > MAX) break;
    text = next; short += segment;
  }
  return concatBytes(Uint8Array.of(VERSION), hexToBytes(pubkey), text);
}

export function decodeCard(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < HEADER || bytes.length > MAX) throw new Error('Ungültige Visitenkarte');
  if (bytes[0] !== VERSION) throw new Error('Diese Visitenkarte braucht eine andere Version von Accanto');
  let name;
  try { name = bytesToUtf8(bytes.subarray(HEADER)); } catch { throw new Error('Ungültige Visitenkarte'); }
  return { pubkey: bytesToHex(bytes.subarray(1, HEADER)), name: cleanName(name) };
}

/** Ohne Steuerzeichen, Zeilenumbrüche und unsichtbare Richtungswechsel. */
const cleanName = name => String(name ?? '').replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim();
