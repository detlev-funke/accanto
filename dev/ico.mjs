// Icon of the Windows shell from icons/icon.svg. Usage: node dev/ico.mjs (needs Playwright with Chromium)
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const root = new URL('../', import.meta.url), { chromium } = createRequire(import.meta.url)('playwright'), svg = readFileSync(new URL('icons/icon.svg', root), 'utf8'), sizes = [16, 20, 24, 32, 40, 48, 64, 256];
const browser = await chromium.launch(), page = await browser.newPage(), pictures = [];
for (const n of sizes) { await page.setViewportSize({ width: n, height: n }); await page.setContent(`<style>*{margin:0}svg{display:block;width:${n}px;height:${n}px}</style>${svg}`); pictures.push(await page.screenshot({ omitBackground: true })); }
await browser.close();
const head = Buffer.alloc(6 + 16 * sizes.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4); let at = head.length;
sizes.forEach((n, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = n % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(pictures[i].length, o + 8); head.writeUInt32LE(at, o + 12); at += pictures[i].length; });
writeFileSync(new URL('windows/accanto.ico', root), Buffer.concat([head, ...pictures]));
