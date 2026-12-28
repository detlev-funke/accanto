// Erzeugt das Symbol in allen Farben: css/symbol.css, icons/, android/res und die Symbole der iPhone-Hülle.
// Aufruf: node dev/symbole.mjs (braucht Playwright mit Chromium, nur für die PNG-Dateien)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const root = new URL('../', import.meta.url);
const put = (path, data) => { mkdirSync(new URL('./', new URL(path, root)), { recursive: true }); writeFileSync(new URL(path, root), data); };

// Grund, linke und rechte Gestalt; ohne Grund (Kopfzeile der App) je [hell, dunkel]. Namen stehen in src/ui/symbol.js, Umschalter in AndroidManifest.xml.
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
// Zwei Gestalten Schulter an Schulter auf einer Fläche von 48 × 48, dieselben Pfade wie in logo() (src/ui/parts.js)
const PATHS = [...readFileSync(new URL('src/ui/parts.js', root), 'utf8').matchAll(/'(M[\d.]+ 39\.3[^']+)'/g)].map(m => m[1]);
if (PATHS.length !== 2) throw new Error('Pfade in src/ui/parts.js nicht gefunden');

const svg = ([ground, a, b], size = .8, round = true) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48"${round ? ' rx="11"' : ''} fill="${ground}"/><g transform="translate(24 24) scale(${String(size).slice(1)}) translate(-24 -24)"><path fill="${a}" d="${PATHS[0]}"/><path fill="${b}" d="${PATHS[1]}"/></g></svg>\n`;
const vector = (a, b, size, view, scale, move) => `<?xml version="1.0" encoding="utf-8"?>
<!-- Aus dev/symbole.mjs -->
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
  // Dieselbe App, nur mit anderem Bild: Adressen gelten ab dem Ordner des Manifests
  put(`${dir}manifest.webmanifest`, `${JSON.stringify({ ...manifest, start_url: '../../', scope: '../../', share_target: { ...manifest.share_target, action: '../../teilen' }, icons: manifest.icons.map(i => ({ ...i, src: i.src.replace('icons/', '') })) }, null, 2)}\n`);
}
for (const [name, size, view, scale, move] of [['icon_mono', 108, 108, '1.2', '25.2'], ['ic_note', 24, 24, '.5', '0']]) put(`android/res/drawable/${name}.xml`, vector('#ffffff', '#ffffff', size, view, scale, move));
put('android/res/values/symbole.xml', `<?xml version="1.0" encoding="utf-8"?>\n<!-- Aus dev/symbole.mjs -->\n<resources>\n${Object.entries(COLORS).filter(([id]) => id !== 'pflaume').map(([id, [ground]]) => `  <color name="symbol_${id}">${ground}</color>\n`).join('')}</resources>\n`);
put('css/symbol.css', `/* Farben des Symbols, aus dev/symbole.mjs. Die Wahl steht als data-symbol an der Wurzel (src/ui/symbol.js). */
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
