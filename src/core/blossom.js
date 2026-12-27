// Verschlüsselte Dateien auf Blossom-Servern (BUD-01/02). Der Server sieht nur Zufallsbytes und
// einen Wegwerfschlüssel je Datei, nicht das Konto (signFor in messenger.js).
import { bytesToHex, fromBase64, hexToBytes, randomBytes, toBase64, utf8ToBytes } from './bytes.js';
import { now } from './nostr.js';

const subtle = globalThis.crypto.subtle;
export const sha256Hex = async bytes => bytesToHex(new Uint8Array(await subtle.digest('SHA-256', bytes)));

const aesKey = (raw, use) => subtle.importKey('raw', raw, 'AES-GCM', false, [use]);
/** key und nonce nur, um dieselbe Datei noch einmal genauso zu verschlüsseln. */
export async function encryptFile(bytes, key = randomBytes(32), nonce = randomBytes(12)) {
  const data = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, await aesKey(key, 'encrypt'), bytes));
  return { data, key: bytesToHex(key), nonce: bytesToHex(nonce) };
}
// Manche Clients schreiben Schlüssel als Base64 statt Hex.
const decodeParam = s => /^([0-9a-f]{2})+$/i.test(s) ? hexToBytes(s) : fromBase64(s);
export async function decryptFile(data, key, nonce) {
  return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: decodeParam(nonce) }, await aesKey(decodeParam(key), 'decrypt'), data));
}

const authHeader = (sign, action, hash) => `Nostr ${toBase64(utf8ToBytes(JSON.stringify(sign({
  kind: 24242, content: action === 'upload' ? 'Datei hochladen' : 'Datei löschen', tags: [['t', action], ['x', hash], ['expiration', String(now() + 600)]],
}))))}`;

// XMLHttpRequest, weil fetch keinen Upload-Fortschritt kennt.
function put(url, headers, body, onProgress) {
  if (!globalThis.XMLHttpRequest) return fetch(url, { method: 'PUT', headers, body }).then(async r => ({ status: r.status, text: await r.text(), reason: r.headers.get('x-reason') }));
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = e => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText, reason: xhr.getResponseHeader('x-reason') });
    xhr.onerror = xhr.ontimeout = () => reject(new Error('nicht erreichbar'));
    xhr.send(body);
  });
}

/** Lädt auf den ersten Server, der annimmt; liefert {url, hash}. signFor(hash) → Signierfunktion. */
export async function upload(servers, data, signFor, onProgress) {
  const hash = await sha256Hex(data), sign = signFor(hash);
  const errors = [];
  for (const server of servers) {
    try {
      const res = await put(`${server}/upload`, { Authorization: authHeader(sign, 'upload', hash), 'Content-Type': 'application/octet-stream', 'X-SHA-256': hash }, data, onProgress);
      if (res.status < 200 || res.status > 299) throw new Error(res.reason || `Fehler ${res.status}`);
      const blob = JSON.parse(res.text);
      if (blob.sha256 !== hash || !safeUrl(blob.url)) throw new Error('hat die Datei verändert');
      return { url: blob.url, hash };
    } catch (e) { errors.push(`${new URL(server).host}: ${e.message}`); }
  }
  throw new Error(`Hochladen fehlgeschlagen (${errors.join('; ') || 'kein Server eingestellt'})`);
}

export async function removeBlob(url, hash, sign) {
  await fetch(`${new URL(url).origin}/${hash}`, { method: 'DELETE', headers: { Authorization: authHeader(sign, 'delete', hash) } });
}

export async function download(file) {
  let last;
  for (const url of [file.url, ...(file.fallback ?? [])]) try { return await unpack(file, await fetchRaw(url, file.max)); } catch (e) { last ??= e; }
  throw last;
}
/** Fehler, der vergeht, sobald Netz oder Funk wieder da sind; eine gelöschte oder kaputte Datei bleibt es dagegen. */
export const passing = error => Object.assign(error, { passing: true });
/** Holt die verschlüsselten Bytes, höchstens max. */
export async function fetchRaw(url, max = Infinity) {
  let res;
  try { res = await fetch(url, { referrerPolicy: 'no-referrer', credentials: 'omit', cache: 'no-store' }); } catch { throw passing(new Error('Datei-Server nicht erreichbar')); }
  if (!res.ok) throw Object.assign(new Error(res.status === 404 ? 'Die Datei liegt nicht mehr auf dem Server' : `Server-Fehler ${res.status}`), { missing: res.status === 404 });
  const large = () => new Error('Die Datei ist größer als angekündigt');
  if (Number(res.headers.get('content-length')) > max) { res.body?.cancel().catch(() => {}); throw large(); }
  const data = new Uint8Array(await res.arrayBuffer());
  if (data.length > max) throw large();
  return data;
}
/** Prüft und entschlüsselt, egal auf welchem Weg die Bytes kamen. */
export async function unpack({ x, key, nonce }, data) {
  if (x && await sha256Hex(data) !== x) throw new Error('Datei beschädigt oder verändert');
  try { return await decryptFile(data, key, nonce); } catch { throw new Error('Datei lässt sich nicht entschlüsseln'); }
}

/** Nur https (und localhost zum Entwickeln). */
export function safeUrl(str) {
  try {
    const u = new URL(str);
    return u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname)) ? u.href : null;
  } catch { return null; }
}
