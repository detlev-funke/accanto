// Icon of the Windows shell from icons/icon.svg. Usage: node dev/ico.mjs (needs Playwright with Chromium)
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const root = new URL('../', import.meta.url), { chromium } = createRequire(import.meta.url)('playwright'), svg = readFileSync(new URL('icons/icon.svg', root), 'utf8'), sizes = [16, 20, 24, 32, 40, 48, 64, 256];
const browser = await chromium.launch(), page = await browser.newPage(), pictures = [];
/** The small ones as a bitmap, from the bottom up and with an (empty) mask: not every place in Windows can read PNG there */
function bitmap(n, rgba) {
  const mask = Math.ceil(n / 32) * 4 * n, out = Buffer.alloc(40 + n * n * 4 + mask); out.writeUInt32LE(40, 0); out.writeInt32LE(n, 4); out.writeInt32LE(n * 2, 8); out.writeUInt16LE(1, 12); out.writeUInt16LE(32, 14); out.writeUInt32LE(n * n * 4 + mask, 20);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const from = (y * n + x) * 4, to = 40 + ((n - 1 - y) * n + x) * 4; [out[to], out[to + 1], out[to + 2], out[to + 3]] = [rgba[from + 2], rgba[from + 1], rgba[from], rgba[from + 3]]; }
  return out;
}
for (const n of sizes) {
  await page.setViewportSize({ width: n, height: n }); await page.setContent(`<style>*{margin:0}svg{display:block;width:${n}px;height:${n}px}</style>${svg}`); const png = await page.screenshot({ omitBackground: true });
  pictures.push(n > 64 ? png : bitmap(n, await page.evaluate(async ([url, size]) => { const i = new Image(); i.src = url; await i.decode(); const c = new OffscreenCanvas(size, size).getContext('2d'); c.drawImage(i, 0, 0); return [...c.getImageData(0, 0, size, size).data]; }, [`data:image/png;base64,${png.toString('base64')}`, n])));
}
await browser.close();
const head = Buffer.alloc(6 + 16 * sizes.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4); let at = head.length;
sizes.forEach((n, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = n % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(pictures[i].length, o + 8); head.writeUInt32LE(at, o + 12); at += pictures[i].length; });
writeFileSync(new URL('windows/accanto.ico', root), Buffer.concat([head, ...pictures]));
