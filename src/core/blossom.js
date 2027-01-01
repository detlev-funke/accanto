// Encrypted files on Blossom servers (BUD-01/02). The server sees only random bytes and
// one throwaway key per file, not the account (signFor in messenger.js).
import { bytesToHex, fromBase64, hexToBytes, randomBytes, toBase64, utf8ToBytes } from './bytes.js';
import { lane } from './lane.js';
import { now } from './nostr.js';

const subtle = globalThis.crypto.subtle;
export const sha256Hex = async bytes => bytesToHex(new Uint8Array(await subtle.digest('SHA-256', bytes)));

const aesKey = (raw, use) => subtle.importKey('raw', raw, 'AES-GCM', false, [use]);
/** key and nonce only to encrypt the same file again in exactly the same way. */
export async function encryptFile(bytes, key = randomBytes(32), nonce = randomBytes(12)) {
  const data = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, await aesKey(key, 'encrypt'), bytes));
  return { data, key: bytesToHex(key), nonce: bytesToHex(nonce) };
}
/** Length of bytes or of a Blob */
export const lengthOf = x => x.size ?? x.length;
export const bytesOf = async x => x instanceof Uint8Array ? x : new Uint8Array(await x.arrayBuffer());
/** Everything a file needs before it goes out; ox is the fingerprint of the readable file. */
export async function seal(file) {
  let bytes; try { bytes = await bytesOf(file); } catch { throw Object.assign(new Error('Couldn’t read the file. Please choose it again.'), { unreadable: true }); }
  const enc = await encryptFile(bytes); return { ...enc, hash: await sha256Hex(enc.data), ox: await sha256Hex(bytes) };
}
/** The same in seal-worker.js. file: bytes or a Blob, the latter without a copy; data then is a Blob too. */
export const sealFile = lane(() => new Worker(new URL('./seal-worker.js', import.meta.url), { type: 'module' }), ({ file }) => seal(file));
// Some clients write keys as Base64 instead of hex.
const decodeParam = s => /^([0-9a-f]{2})+$/i.test(s) ? hexToBytes(s) : fromBase64(s);
export async function decryptFile(data, key, nonce) {
  return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: decodeParam(nonce) }, await aesKey(decodeParam(key), 'decrypt'), data));
}

const authHeader = (sign, action, hash) => `Nostr ${toBase64(utf8ToBytes(JSON.stringify(sign({
  kind: 24242, content: action === 'upload' ? 'Upload file' : 'Delete file', tags: [['t', action], ['x', hash], ['expiration', String(now() + 600)]],
}))))}`;

// XMLHttpRequest, because fetch has no upload progress.
function put(url, headers, body, onProgress) {
  if (!globalThis.XMLHttpRequest) return fetch(url, { method: 'PUT', headers, body }).then(async r => ({ status: r.status, text: await r.text(), reason: r.headers.get('x-reason') }));
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = e => e.lengthComputable && onProgress?.(e.loaded, e.total);
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText, reason: xhr.getResponseHeader('x-reason') });
    xhr.onerror = xhr.ontimeout = () => reject(new Error('not reachable'));
    xhr.send(body instanceof Blob ? body : new Blob([body])); // bytes would be copied several times while everything waits
  });
}

/** Uploads to the first server that accepts; returns {url, hash}. signFor(hash) → signing function. known: the hash, if it has been worked out already; data may then be a Blob. onProgress(bytes through, bytes in all) */
export async function upload(servers, data, signFor, onProgress, known) {
  const hash = known ?? await sha256Hex(data), sign = signFor(hash);
  const errors = [];
  for (const server of servers) {
    try {
      const res = await put(`${server}/upload`, { Authorization: authHeader(sign, 'upload', hash), 'Content-Type': 'application/octet-stream', 'X-SHA-256': hash }, data, onProgress);
      if (res.status < 200 || res.status > 299) throw new Error(res.reason || `error ${res.status}`);
      const blob = JSON.parse(res.text);
      if (blob.sha256 !== hash || !safeUrl(blob.url)) throw new Error('changed the file');
      return { url: blob.url, hash };
    } catch (e) { errors.push(`${new URL(server).host}: ${e.message}`); }
  }
  throw new Error(`Upload failed (${errors.join('; ') || 'no server set up'})`);
}

export async function removeBlob(url, hash, sign) {
  await fetch(`${new URL(url).origin}/${hash}`, { method: 'DELETE', headers: { Authorization: authHeader(sign, 'delete', hash) } });
}

export async function download(file) {
  let last;
  for (const url of [file.url, ...(file.fallback ?? [])]) try { return await unpack(file, await fetchRaw(url, file.max)); } catch (e) { last ??= e; }
  throw last;
}

/** Tell a team's own file server which key counts from now on. → HTTP status */
export const tellTeam = async (url, event) => (await fetch(`${url}/team`, { method: 'PUT', headers: { authorization: `Nostr ${toBase64(utf8ToBytes(JSON.stringify(event)))}` }, credentials: 'omit', referrerPolicy: 'no-referrer' })).status;

/** An error that passes once the network or Bluetooth is back; a deleted or broken file, by contrast, stays that way. */
export const passing = error => Object.assign(error, { passing: true });
/** Fetches the encrypted bytes, at most max. */
export async function fetchRaw(url, max = Infinity) {
  let res;
  try { res = await fetch(url, { referrerPolicy: 'no-referrer', credentials: 'omit', cache: 'no-store' }); } catch { throw passing(new Error('Couldn’t reach the file server')); }
  if (!res.ok) throw Object.assign(new Error(res.status === 404 ? 'The file is no longer on the server' : `Server error ${res.status}`), { missing: res.status === 404 });
  const large = () => new Error('The file is larger than announced');
  if (Number(res.headers.get('content-length')) > max) { res.body?.cancel().catch(() => {}); throw large(); }
  const data = new Uint8Array(await res.arrayBuffer());
  if (data.length > max) throw large();
  return data;
}
/** Verifies and decrypts, whichever way the bytes arrived. */
export async function unpack({ x, key, nonce }, data) {
  if (x && await sha256Hex(data) !== x) throw new Error('The file is damaged or was changed');
  try { return await decryptFile(data, key, nonce); } catch { throw new Error('Couldn’t decrypt the file'); }
}

/** Only https (and localhost for development). */
export function safeUrl(str) {
  try {
    const u = new URL(str);
    return u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname)) ? u.href : null;
  } catch { return null; }
}
