// Generates the symbol in all colours: css/symbol.css, icons/, android/res and the symbols of the iPhone shell.
// Usage: node dev/symbole.mjs (needs Playwright with Chromium, only for the PNG files)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const root = new URL('../', import.meta.url);
const put = (path, data) => { mkdirSync(new URL('./', new URL(path, root)), { recursive: true }); writeFileSync(new URL(path, root), data); };

// Background, left and right figure; without background (header of the app) [light, dark] each. Names are in src/ui/symbol.js, switches in AndroidManifest.xml.
const COLORS = {
  pflaume: ['#7a2e63', '#fff7f0', '#f3bd58', ['#7a2e63', '#dc92c4'], ['#f3bd58', '#f3bd58']],
  nacht: ['#1f2f5c', '#f5f7ff', '#8fcdf5', ['#1f2f5c', '#9db2f0'], ['#5fb0e3', '#bfe3fb']],
  petrol: ['#0f5c66', '#f2fbfa', '#ffb08f', ['#0f5c66', '#6cc5cf'], ['#f79a75', '#ffb08f']],
  wald: ['#2f5d3a', '#fbf9ec', '#cfdc6c', ['#2f5d3a', '#83c295'], ['#a9b93a', '#cfdc6c']],
  terrakotta: ['#b4492d', '#fff5ec', '#fbd27c', ['#b4492d', '#f09a7f'], ['#efb23f', '#fbd27c']],
  schwarz: ['#17141a', '#ffffff', '#a29da8', ['#221a26', '#ffffff'], ['#8d8794', '#a29da8']],
  pink: ['#ff2f87', '#ffffff', '#ffe34d', ['#e0186f', '#ff74ae'], ['#f2b500', '#ffe34d']],
  orange: ['#ff6a13', '#fffaf2', '#64124a', ['#e65400', '#ff9450'], ['#64124a', '#f0b3da']],
  gelb: ['#ffd21c', '#2338ae', '#f02d78', ['#2338ae', '#a3b0ff'], ['#f02d78', '#ff86b4']],
  tuerkis: ['#00b5ad', '#ffffff', '#ffe75e', ['#00918b', '#45d9d1'], ['#eebc00', '#ffe75e']],
  rose: ['#f2b8c6', '#8c2f55', '#fff8f6', ['#b9456f', '#f2b8c6'], ['#f0a3b6', '#fff0f3']],
  hell: ['#fdf4ea', '#7a2e63', '#e9a93a', ['#7a2e63', '#dc92c4'], ['#e9a93a', '#f3bd58']],
};
// Two figures shoulder to shoulder on an area of 48 × 48, the same paths as in logo() (src/ui/parts.js)
const PATHS = [...readFileSync(new URL('src/ui/parts.js', root), 'utf8').matchAll(/'(M[\d.]+ 39\.3[^']+)'/g)].map(m => m[1]);
if (PATHS.length !== 2) throw new Error('Paths not found in src/ui/parts.js');

const svg = ([ground, a, b], size = .8, round = true) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48"${round ? ' rx="11"' : ''} fill="${ground}"/><g transform="translate(24 24) scale(${String(size).slice(1)}) translate(-24 -24)"><path fill="${a}" d="${PATHS[0]}"/><path fill="${b}" d="${PATHS[1]}"/></g></svg>\n`;
const vector = (a, b, size, view, scale, move) => `<?xml version="1.0" encoding="utf-8"?>
<!-- From dev/symbole.mjs -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="${size}dp" android:height="${size}dp" android:viewportWidth="${view}" android:viewportHeight="${view}">
  <group android:scaleX="${scale}" android:scaleY="${scale}" android:translateX="${move}" android:translateY="${move}">
    <path android:fillColor="${a}" android:pathData="${PATHS[0]}" />
    <path android:fillColor="${b}" android:pathData="${PATHS[1]}" />
  </group>
</vector>
`;
const adaptive = (ground, front) => `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/${ground}" />
  <foreground android:drawable="@drawable/${front}" />
  <monochrome android:drawable="@drawable/icon_mono" />
</adaptive-icon>
`;

const manifest = JSON.parse(readFileSync(new URL('manifest.webmanifest', root), 'utf8')), pngs = [];
for (const [id, c] of Object.entries(COLORS)) {
  const first = id === 'pflaume', dir = first ? 'icons/' : `icons/${id}/`, ios = first ? 'AppIcon' : `AppIcon-${id}`;
  put(`${dir}icon.svg`, svg(c));
  pngs.push([`${dir}icon-180.png`, 180, svg(c, .8, false)], [`${dir}icon-192.png`, 192, svg(c)], [`${dir}icon-512.png`, 512, svg(c)], [`${dir}maskable-512.png`, 512, svg(c, .7, false)],
    [`ios/App/Assets.xcassets/${ios}.appiconset/Icon.png`, 1024, svg(c, .8, false)]);
  put(`ios/App/Assets.xcassets/${ios}.appiconset/Contents.json`, '{ "images": [{ "filename": "Icon.png", "idiom": "universal", "platform": "ios", "size": "1024x1024" }], "info": { "author": "xcode", "version": 1 } }\n');
  put(`android/res/drawable/icon_front${first ? '' : `_${id}`}.xml`, vector(c[1], c[2], 108, 108, '1.2', '25.2'));
  if (first) continue;
  put(`android/res/mipmap-anydpi-v26/icon_${id}.xml`, adaptive(`symbol_${id}`, `icon_front_${id}`));
  // The same app, only with a different picture: addresses are relative to the folder of the manifest
  put(`${dir}manifest.webmanifest`, `${JSON.stringify({ ...manifest, start_url: '../../', scope: '../../', share_target: { ...manifest.share_target, action: '../../teilen' }, icons: manifest.icons.map(i => ({ ...i, src: i.src.replace('icons/', '') })) }, null, 2)}\n`);
}
for (const [name, size, view, scale, move] of [['icon_mono', 108, 108, '1.2', '25.2'], ['ic_note', 24, 24, '.5', '0']]) put(`android/res/drawable/${name}.xml`, vector('#ffffff', '#ffffff', size, view, scale, move));
// In the status bar it has to be obvious whether there is something new: a filled bubble for a message, figures with a gamepad for moves, small thin outlines while Accanto is merely reachable
const small = inner => `<?xml version="1.0" encoding="utf-8"?>
<!-- From dev/symbole.mjs -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="48" android:viewportHeight="48">
${inner}
</vector>
`;
put('android/res/drawable/ic_new.xml', small(`  <path android:fillColor="#ffffff" android:fillType="evenOdd" android:pathData="M9 3h30a7 7 0 0 1 7 7v21a7 7 0 0 1-7 7H23l-10 8v-8H9a7 7 0 0 1-7-7V10a7 7 0 0 1 7-7zM11 32v-5a5.5 5.5 0 0 1 11 0v5zM13 16a3.5 3.5 0 1 1 7 0 3.5 3.5 0 0 1-7 0zM26 32v-5a5.5 5.5 0 0 1 11 0v5zM28 16a3.5 3.5 0 1 1 7 0 3.5 3.5 0 0 1-7 0z" />`));
// Only moves and invites: the two figures, cut off at the chest, above the gamepad from the start page
put('android/res/drawable/ic_game.xml', small(`  <group android:scaleX=".8" android:scaleY=".8" android:translateX="4.8" android:translateY="-6.5">
${PATHS.map(d => `    <path android:fillColor="#ffffff" android:pathData="${d.replace(' 39.3v-9.36', ' 32v-2.06').replace('v9.36z', 'v2.06z')}" />`).join('\n')}
  </group>
  <group android:scaleX="2.35" android:scaleY="2.35" android:translateX="-4.2" android:translateY="4.6">
    <path android:fillColor="#ffffff" android:fillType="evenOdd" android:pathData="M8 8h8a5 5 0 0 1 5 5v1.5a3 3 0 0 1-5.3 2L14.5 15h-5l-1.2 1.5a3 3 0 0 1-5.3-2V13a5 5 0 0 1 5-5zM7.8 9.8h1.4v1.5h1.5v1.4H9.2v1.5H7.8v-1.5H6.3v-1.4h1.5zM14 11.2a1 1 0 1 1 2 0 1 1 0 0 1-2 0zM16.4 13a1 1 0 1 1 2 0 1 1 0 0 1-2 0z" />
  </group>`));
put('android/res/drawable/ic_quiet.xml', small(`  <group android:scaleX=".6" android:scaleY=".6" android:translateX="9.6" android:translateY="12.6">
${PATHS.map(d => `    <path android:strokeColor="#ffffff" android:strokeWidth="3.6" android:strokeLineJoin="round" android:pathData="${d}" />`).join('\n')}
  </group>`));
put('android/res/values/symbole.xml', `<?xml version="1.0" encoding="utf-8"?>\n<!-- From dev/symbole.mjs -->\n<resources>\n${Object.entries(COLORS).filter(([id]) => id !== 'pflaume').map(([id, [ground]]) => `  <color name="symbol_${id}">${ground}</color>\n`).join('')}</resources>\n`);
put('css/symbol.css', `/* Colours of the symbol, from dev/symbole.mjs. The choice is set as data-symbol on the root (src/ui/symbol.js). */
${Object.entries(COLORS).map(([id, [ground, a, b, one, two]]) => `${id === 'pflaume' ? ':root, ' : ''}[data-symbol=${id}] { --symbol: ${ground}; --symbol-a: ${a}; --symbol-b: ${b}; --logo-a: light-dark(${one}); --logo-b: light-dark(${two}); }`.replaceAll(',#', ', #')).join('\n')}

.logo path { fill: var(--logo-a); } .logo path + path { fill: var(--logo-b); }
.symbol-pick { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); justify-items: center; width: 100%; max-width: 330px; margin: 0 auto; }
.symbol-pick button { display: grid; place-items: center; width: 100%; height: 46px; border-radius: 12px; }
.symbol-pick svg { width: min(36px, 100% - 6px); height: auto; aspect-ratio: 1; border-radius: 25%; background: var(--symbol); box-shadow: 0 0 0 1px color-mix(in srgb, var(--ink) 16%, transparent); transition: transform .15s; }
.symbol-pick path { fill: var(--symbol-a); } .symbol-pick path + path { fill: var(--symbol-b); }
.symbol-pick [aria-pressed=true] svg { box-shadow: 0 0 0 2px var(--bg), 0 0 0 4.5px var(--ink); transform: scale(.88); }
.symbol-row { padding: 12px 20px; }
`);

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
await Promise.all(pngs.map(async ([path, size, picture]) => {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${picture}`);
  put(path, await page.screenshot({ omitBackground: picture.includes('rx="11"') }));
}));
await browser.close();
