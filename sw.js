// App-Hülle offline verfügbar machen. Netz zuerst, damit nie eine alte Fassung hängen bleibt; ohne Netz aus dem Cache.
// Nachrichten und Dateien anderer (Blossom) gehen hier nie durch: Behandelt wird nur, was in FILES steht.
const CACHE = 'accanto-1', TIMEOUT = 2500;

// Neue Datei in der App? Hier eintragen – test/sw.test.mjs prüft die Liste. „./“ ist index.html.
const FILES = [
  './', 'manifest.webmanifest',
  'css/base.css', 'css/chat.css', 'css/screens.css', 'css/styles.css',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon.svg', 'icons/maskable-512.png',
  'fonts/bricolage-700.woff2', 'fonts/herzlich.woff2', 'fonts/mittelerde.woff2', 'fonts/schwung.woff2', 'fonts/suetterlin.woff2',
  'fonts/technik.woff2',
  'src/core/ble-profile.js', 'src/core/blossom.js', 'src/core/bytes.js', 'src/core/messenger.js', 'src/core/nostr.js', 'src/core/relay.js',
  'src/core/styles.js', 'src/core/text.js',
  'src/data/emoji-de.json',
  'src/platform/bluetooth.js', 'src/platform/gallery.js', 'src/platform/image.js', 'src/platform/index.js', 'src/platform/qr.js',
  'src/platform/recorder.js', 'src/platform/store.js',
  'src/ui/add.js', 'src/ui/app.js', 'src/ui/bubble-media.js', 'src/ui/bubble.js', 'src/ui/chat-search.js', 'src/ui/chat.js', 'src/ui/composer.js',
  'src/ui/contact.js', 'src/ui/dom.js', 'src/ui/emoji-picker.js', 'src/ui/files.js', 'src/ui/group.js', 'src/ui/home.js', 'src/ui/image-sheet.js',
  'src/ui/info.js', 'src/ui/media.js', 'src/ui/message-actions.js', 'src/ui/onboarding.js', 'src/ui/parts.js', 'src/ui/richtext.js',
  'src/ui/search.js', 'src/ui/settings.js', 'src/ui/style-bar.js', 'src/ui/style.js', 'src/ui/uploads.js', 'src/ui/viewer.js',
  'vendor/noble/ciphers/_arx.js', 'vendor/noble/ciphers/_poly1305.js', 'vendor/noble/ciphers/chacha.js', 'vendor/noble/ciphers/utils.js',
  'vendor/noble/curves/abstract/curve.js', 'vendor/noble/curves/abstract/der.js', 'vendor/noble/curves/abstract/fft.js',
  'vendor/noble/curves/abstract/frost.js', 'vendor/noble/curves/abstract/hash-to-curve.js', 'vendor/noble/curves/abstract/modular.js',
  'vendor/noble/curves/abstract/weierstrass.js', 'vendor/noble/curves/secp256k1.js', 'vendor/noble/curves/utils.js', 'vendor/noble/hashes/_md.js',
  'vendor/noble/hashes/_u64.js', 'vendor/noble/hashes/hkdf.js', 'vendor/noble/hashes/hmac.js', 'vendor/noble/hashes/sha2.js',
  'vendor/noble/hashes/utils.js',
];

const base = new URL('./', self.location).href;
const known = new Set(FILES.map(f => new URL(f, base).href));
/** Fenster, die schon aus dem Cache starten mussten: Sie bekommen auch den Rest von dort, sonst wartete jedes Modul einzeln. */
const offline = new Set();

self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('accanto-') && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  const { request } = e, url = new URL(request.url);
  url.hash = url.search = '';
  const page = request.mode === 'navigate' && (url.href === base || url.href === `${base}index.html`), key = page ? base : url.href;
  if (request.method !== 'GET' || !known.has(key)) return;
  const client = page ? e.resultingClientId : e.clientId;
  if (key.startsWith(`${base}fonts/`) || offline.has(client)) e.respondWith(fromCache(key).then(hit => hit ?? fetch(request)));
  else e.respondWith(networkFirst(e, key, client));
});

const fromCache = async key => (await caches.open(CACHE)).match(key);

async function networkFirst(e, key, client) {
  const network = fetch(key, { cache: 'no-cache' }).then(async res => {
    if (!res.ok || res.redirected) throw new Error(`${key}: ${res.status}`);
    await (await caches.open(CACHE)).put(key, res.clone());
    return res;
  });
  e.waitUntil(network.catch(() => {}));
  const late = new Promise((_, reject) => setTimeout(() => reject(new Error('zu langsam')), TIMEOUT));
  try { return await Promise.race([network, late]); } catch {
    offline.add(client);
    return await fromCache(key) ?? network;
  }
}
