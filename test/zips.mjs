// Writes ZIPs for the tests the way other programs do: packed, with a password (WinZip AES, written independently of src/core/unzip.js with Node's own ciphers).
import { createCipheriv, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { crc32, deflateRawSync } from 'node:zlib';

const bytes = x => typeof x === 'string' ? Buffer.from(x) : Buffer.from(x);
function lock(data, password, bits) {
  const n = bits / 8, salt = randomBytes(n / 2), keys = pbkdf2Sync(password, salt, 1000, 2 * n + 2, 'sha1'), ecb = createCipheriv(`aes-${bits}-ecb`, keys.subarray(0, n), null), out = Buffer.from(data);
  for (let at = 0, i = 1; at < out.length; at += 16, i++) { const block = Buffer.alloc(16); block.writeUInt32LE(i); const pad = ecb.update(block); for (let k = 0; k < 16 && at + k < out.length; k++) out[at + k] ^= pad[k]; }
  return Buffer.concat([salt, keys.subarray(2 * n), out, createHmac('sha1', keys.subarray(n, 2 * n)).update(out).digest().subarray(0, 10)]);
}
/** files: [[name, content]] → Blob. ae: 1 with, 2 without checksum */
export function zipOf(files, { password, bits = 256, ae = 2, pack = true, name = 'x.zip' } = {}) {
  const parts = [], index = []; let at = 0;
  for (const [file, content] of files) {
    const plain = bytes(content), small = pack ? deflateRawSync(plain) : plain, data = password ? lock(small, password, bits) : small, label = Buffer.from(file), method = pack ? 8 : 0;
    const extra = password ? Buffer.from([1, 0x99, 7, 0, ae, 0, 0x41, 0x45, { 128: 1, 192: 2, 256: 3 }[bits], method, 0]) : Buffer.alloc(0), head = Buffer.alloc(26);
    head.writeUInt16LE(51, 0); head.writeUInt16LE(0x800 | (password ? 1 : 0), 2); head.writeUInt16LE(password ? 99 : method, 4); head.writeUInt32LE(password && ae === 2 ? 0 : crc32(plain), 10); head.writeUInt32LE(data.length, 14); head.writeUInt32LE(plain.length, 18); head.writeUInt16LE(label.length, 22); head.writeUInt16LE(extra.length, 24);
    const where = Buffer.alloc(14); where.writeUInt32LE(at, 10);
    const local = Buffer.concat([Buffer.from([80, 75, 3, 4]), head, label, extra, data]); parts.push(local); index.push(Buffer.concat([Buffer.from([80, 75, 1, 2, 51, 0]), head, where, label, extra])); at += local.length;
  }
  const list = Buffer.concat(index), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
  return new File([...parts, list, end], name);
}
