// Event log for troubleshooting: what happened when and why. Without a consumer (trace.sink) it costs nothing.
// Never contents, names, addresses or keys, only short codes. Codes of messages and files are the same on both phones, so one can be traced.
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from './bytes.js';

export const trace = { sink: null };
/** text may be a function if putting it together costs something. */
export function log(area, text) { try { trace.sink?.(area, typeof text === 'function' ? text() : text); } catch { /* the log must never get in the way */ } }
/** Short code for a contact or a conversation that does not reveal the account */
export const who = conv => conv ? `K${bytesToHex(sha256(utf8ToBytes(`protokoll ${conv}`))).slice(0, 4)}` : 'nobody';
export const cut = id => String(id ?? '–').slice(0, 6);
