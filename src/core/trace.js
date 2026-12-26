// Ablaufprotokoll zum Fehlersuchen: was wann geschah und warum. Ohne Abnehmer (trace.sink) kostet es nichts.
// Nie Inhalte, Namen, Adressen oder Schlüssel, nur Kürzel. Kürzel von Nachrichten und Dateien sind auf beiden Handys gleich, so lässt sich eine verfolgen.
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from './bytes.js';

export const trace = { sink: null };
/** text darf eine Funktion sein, wenn das Zusammenbauen etwas kostet. */
export function log(area, text) { try { trace.sink?.(area, typeof text === 'function' ? text() : text); } catch { /* das Protokoll darf nie stören */ } }
/** Kürzel für einen Kontakt oder ein Gespräch, aus dem sich das Konto nicht ablesen lässt */
export const who = conv => conv ? `K${bytesToHex(sha256(utf8ToBytes(`protokoll ${conv}`))).slice(0, 4)}` : 'niemand';
export const cut = id => String(id ?? '–').slice(0, 6);
