// Several files in one: a ZIP without compression (photos are already packed). As blobs, so that the browser can put the contents aside.
import { utf8ToBytes } from './bytes.js';

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n; });
export function crc32(bytes) { let c = ~0; for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ c >>> 8; return ~c >>> 0; }

export class Zip {
  #parts = []; #index = []; #names = new Set(); size = 0;
  get count() { return this.#index.length; }
  /** ts: seconds. The same name twice gets a number. */
  add(name, bytes, ts) {
    const dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : ''; let free = name;
    for (let n = 2; this.#names.has(free.toLowerCase()); n++) free = `${stem} (${n})${ext}`;
    this.#names.add(free.toLowerCase());
    const label = utf8ToBytes(free), d = new Date(ts * 1000), at = this.size, common = new DataView(new ArrayBuffer(26));
    // version 2.0, name in UTF-8, stored, time, date, checksum, size twice, length of the name
    [[20, 2], [0x800, 2], [0, 2], [d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, 2], [Math.max(0, d.getFullYear() - 1980) << 9 | d.getMonth() + 1 << 5 | d.getDate(), 2], [crc32(bytes), 4], [bytes.length, 4], [bytes.length, 4], [label.length, 2], [0, 2]]
      .reduce((pos, [value, n]) => { n === 2 ? common.setUint16(pos, value, true) : common.setUint32(pos, value, true); return pos + n; }, 0);
    const where = new DataView(new ArrayBuffer(14)); where.setUint32(10, at, true); // no comment, no attributes, where it begins
    this.#parts.push(new Blob([Uint8Array.of(80, 75, 3, 4), common, label, bytes]));
    this.#index.push(new Blob([Uint8Array.of(80, 75, 1, 2, 20, 0), common, where, label]));
    this.size += 30 + label.length + bytes.length;
  }
  blob() {
    const index = new Blob(this.#index), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, this.count, true); end.setUint16(10, this.count, true); end.setUint32(12, index.size, true); end.setUint32(16, this.size, true);
    return new Blob([...this.#parts, index, end], { type: 'application/zip' });
  }
}
