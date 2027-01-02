// Makes the app shell available offline. A window always gets all files from ONE complete version.
// Each time the app opens, it looks for a new one in the background; that one applies from the next opening.
// If someone has not been here for a while, opening briefly waits for it: an old version may not understand the invite link someone is just arriving through.
// Messages and other people’s files (Blossom) never pass through here: only what is listed in FILES is handled.

// New file in the app? Add it here – test/sw.test.mjs checks the list. “./” is index.html.
const FILES = [
  './', 'manifest.webmanifest',
  'css/base.css', 'css/call.css', 'css/chat.css', 'css/decos.css', 'css/find.css', 'css/fire.css', 'css/game.css', 'css/glow.css', 'css/intro.css', 'css/map.css', 'css/moods.css', 'css/poll.css', 'css/screens.css', 'css/styles.css', 'css/symbol.css', 'css/tech.css',
  'css/zier/blitze.svg', 'css/zier/blumen.svg', 'css/zier/flammen.svg', 'css/zier/herzen.svg', 'css/zier/konfetti.svg', 'css/zier/netz.svg', 'css/zier/ranken.svg', 'css/zier/regen.svg', 'css/zier/schnoerkel.svg', 'css/zier/sterne.svg', 'css/zier/tropfen.svg', 'css/zier/wolken.svg',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon.svg', 'icons/maskable-512.png',
  'icons/gelb/icon.svg', 'icons/gelb/manifest.webmanifest', 'icons/orange/icon.svg', 'icons/orange/manifest.webmanifest', 'icons/pink/icon.svg', 'icons/pink/manifest.webmanifest', 'icons/tuerkis/icon.svg', 'icons/tuerkis/manifest.webmanifest',
  'icons/hell/icon.svg', 'icons/hell/manifest.webmanifest', 'icons/nacht/icon.svg', 'icons/nacht/manifest.webmanifest', 'icons/petrol/icon.svg', 'icons/petrol/manifest.webmanifest', 'icons/rose/icon.svg', 'icons/rose/manifest.webmanifest', 'icons/schwarz/icon.svg', 'icons/schwarz/manifest.webmanifest', 'icons/terrakotta/icon.svg', 'icons/terrakotta/manifest.webmanifest', 'icons/wald/icon.svg', 'icons/wald/manifest.webmanifest',
  'fonts/bricolage-700-ext.woff2', 'fonts/bricolage-700.woff2', 'fonts/herzlich-ext.woff2', 'fonts/herzlich.woff2', 'fonts/mittelerde-ext.woff2', 'fonts/mittelerde.woff2', 'fonts/ring-lesbar.woff2', 'fonts/ring.woff2', 'fonts/schwung-ext.woff2', 'fonts/schwung-kyrillisch.woff2', 'fonts/schwung.woff2', 'fonts/suetterlin.woff2',
  'fonts/technik.woff2',
  'fonts/gefuehl/abril-fatface.woff2', 'fonts/gefuehl/abril-fatface-ext.woff2', 'fonts/gefuehl/berkshire-swash.woff2', 'fonts/gefuehl/berkshire-swash-ext.woff2', 'fonts/gefuehl/bungee.woff2', 'fonts/gefuehl/bungee-ext.woff2',
  'fonts/gefuehl/caveat-brush.woff2', 'fonts/gefuehl/caveat-brush-ext.woff2', 'fonts/gefuehl/cherry-bomb-one.woff2', 'fonts/gefuehl/cherry-bomb-one-ext.woff2', 'fonts/gefuehl/chewy.woff2', 'fonts/gefuehl/cinzel-decorative.woff2',
  'fonts/gefuehl/creepster.woff2', 'fonts/gefuehl/creepster-ext.woff2', 'fonts/gefuehl/delius-swash-caps.woff2', 'fonts/gefuehl/dm-serif-display.woff2', 'fonts/gefuehl/dm-serif-display-ext.woff2', 'fonts/gefuehl/dynapuff.woff2',
  'fonts/gefuehl/dynapuff-ext.woff2', 'fonts/gefuehl/eater.woff2', 'fonts/gefuehl/eater-ext.woff2', 'fonts/gefuehl/emilys-candy.woff2', 'fonts/gefuehl/emilys-candy-ext.woff2', 'fonts/gefuehl/fleur-de-leah.woff2', 'fonts/gefuehl/fleur-de-leah-ext.woff2', 'fonts/gefuehl/gochi-hand.woff2',
  'fonts/gefuehl/knewave.woff2', 'fonts/gefuehl/knewave-ext.woff2', 'fonts/gefuehl/la-belle-aurore.woff2', 'fonts/gefuehl/life-savers.woff2', 'fonts/gefuehl/life-savers-ext.woff2', 'fonts/gefuehl/limelight.woff2',
  'fonts/gefuehl/limelight-ext.woff2', 'fonts/gefuehl/londrina-sketch.woff2', 'fonts/gefuehl/luckiest-guy.woff2', 'fonts/gefuehl/macondo-swash-caps.woff2', 'fonts/gefuehl/macondo-swash-caps-ext.woff2',
  'fonts/gefuehl/monoton.woff2', 'fonts/gefuehl/mountains-of-christmas.woff2', 'fonts/gefuehl/nosifer.woff2', 'fonts/gefuehl/nosifer-ext.woff2',
  'fonts/gefuehl/pacifico-ext.woff2', 'fonts/gefuehl/pacifico-kyrillisch.woff2', 'fonts/gefuehl/pacifico.woff2',
  'fonts/gefuehl/parisienne.woff2', 'fonts/gefuehl/parisienne-ext.woff2', 'fonts/gefuehl/permanent-marker.woff2',
  'fonts/gefuehl/princess-sofia.woff2', 'fonts/gefuehl/princess-sofia-ext.woff2', 'fonts/gefuehl/protest-revolution.woff2', 'fonts/gefuehl/protest-revolution-ext.woff2',
  'fonts/gefuehl/rubik-wet-paint.woff2', 'fonts/gefuehl/rubik-wet-paint-ext.woff2', 'fonts/gefuehl/rubik-wet-paint-kyrillisch.woff2', 'fonts/gefuehl/sacramento.woff2', 'fonts/gefuehl/sacramento-ext.woff2', 'fonts/gefuehl/shrikhand.woff2', 'fonts/gefuehl/shrikhand-ext.woff2',
  'fonts/gefuehl/special-elite.woff2', 'fonts/gefuehl/waiting-for-the-sunrise.woff2',
  'src/core/album.js', 'src/core/backup.js', 'src/core/meetup.js', 'src/core/blossom.js', 'src/core/bytes.js', 'src/core/call.js', 'src/core/channel.js', 'src/core/find.js', 'src/core/fire.js', 'src/core/geo.js', 'src/core/land.js', 'src/core/land-shapes.js', 'src/core/places.js', 'src/core/pace.js', 'src/core/zip.js', 'src/core/towns.js', 'src/core/town-names.js', 'src/core/interests.js', 'src/core/health.js', 'src/core/jots.js', 'src/core/match.js', 'src/core/markdown.js', 'src/core/code.js', 'src/core/modules.js', 'src/core/crew.js', 'src/core/mention.js', 'src/core/messenger.js', 'src/core/meter.js', 'src/core/near.js', 'src/core/nostr.js', 'src/core/picture.js', 'src/core/planned.js', 'src/core/play.js', 'src/core/bridge.js', 'src/core/poll.js', 'src/core/profiles.js', 'src/core/psi.js', 'src/core/quiet.js', 'src/core/relay.js', 'src/core/project.js', 'src/core/rows.js',
  'src/core/carry.js',
  'src/core/lock.js',
  'src/core/currency.js', 'src/core/expense.js',
  'src/core/rescue.js', 'src/core/shamir.js',
  'src/core/sealed.js', 'src/core/span.js', 'src/core/styles.js', 'src/core/sync.js', 'src/core/tiles.js', 'src/core/task.js', 'src/core/team.js', 'src/core/text.js', 'src/core/trace.js',
  'src/games/chess.js', 'src/games/dame.js', 'src/games/index.js', 'src/games/pong.js', 'src/games/ships.js', 'src/games/talk.js', 'src/games/ttt.js', 'src/games/vier.js',
  'src/core/past.js', 'src/core/takeover.js', 'src/core/takeover-worker.js', 'src/core/chat-text.js', 'src/core/threema.js', 'src/core/unzip.js',
  'src/platform/gallery.js', 'src/platform/image.js', 'src/platform/index.js', 'src/platform/media.js', 'src/platform/desk.js', 'src/platform/native.js', 'src/platform/open.js', 'src/platform/pieces.js', 'src/platform/place.js', 'src/platform/player.js', 'src/platform/qr.js',
  'src/platform/recorder.js', 'src/platform/scale.js', 'src/platform/scale-worker.js', 'src/platform/shared.js', 'src/platform/speech.js', 'src/platform/store.js',
  'src/ui/about.js', 'src/ui/add.js', 'src/ui/album.js', 'src/ui/app.js', 'src/ui/bubble-media.js', 'src/ui/area.js', 'src/ui/last-seen.js', 'src/ui/backup.js', 'src/ui/bond.js', 'src/ui/bubble.js', 'src/ui/call.js', 'src/ui/call-info.js', 'src/ui/lines.js', 'src/ui/call-screen.js', 'src/ui/call-tune.js', 'src/ui/chat-menu.js', 'src/ui/chat-search.js', 'src/ui/chat-start.js', 'src/ui/chat.js', 'src/ui/composer.js',
  'src/ui/contact.js', 'src/ui/crop.js', 'src/ui/data-map.js', 'src/ui/devices.js', 'src/ui/health.js', 'src/ui/diary-forms.js', 'src/ui/diary.js', 'src/ui/planned.js', 'src/ui/dom.js', 'src/ui/emoji-picker.js', 'src/ui/feedback.js', 'src/ui/files.js', 'src/ui/faces.js', 'src/ui/share.js', 'src/ui/shortcuts.js', 'src/ui/shots.js', 'src/ui/state.js', 'src/ui/windows.js', 'src/ui/favorites.js', 'src/ui/find.js', 'src/ui/find-setting.js', 'src/ui/fire.js', 'src/ui/game.js', 'src/ui/game-art.js', 'src/ui/desk.js', 'src/ui/save-all.js', 'src/ui/bridge.js', 'src/ui/poll.js', 'src/ui/pong.js', 'src/ui/glow.js', 'src/ui/group.js', 'src/ui/home.js', 'src/ui/image-sheet.js', 'src/ui/light.js',
  'src/ui/formatted.js', 'src/ui/meetups.js', 'src/ui/forward.js', 'src/ui/profiles.js', 'src/ui/quick.js', 'src/ui/select.js', 'src/ui/info.js', 'src/ui/in-app.js', 'src/ui/intro.js', 'src/ui/lang.js', 'src/ui/locked.js', 'src/ui/look-early.js', 'src/ui/look.js', 'src/ui/map-paint.js', 'src/ui/map-tiles.js', 'src/ui/map.js', 'src/ui/media.js', 'src/ui/members.js', 'src/ui/message-actions.js', 'src/ui/mine.js', 'src/ui/names.js', 'src/ui/tint.js', 'src/ui/drafts.js', 'src/ui/nap.js', 'src/ui/notices.js', 'src/ui/starters.js', 'src/ui/trail.js', 'src/ui/nearby.js', 'src/ui/onboarding.js', 'src/ui/parts.js', 'src/ui/richtext.js',
  'src/ui/talk.js',
  'src/ui/lock.js', 'src/ui/lock-settings.js',
  'src/ui/expenses.js',
  'src/ui/nav.js', 'src/ui/reach.js', 'src/ui/readers.js', 'src/ui/search.js', 'src/ui/settings.js', 'src/ui/vibration.js', 'src/ui/servers.js', 'src/ui/keys.js', 'src/ui/profile.js', 'src/ui/style-bar.js', 'src/ui/letters.js', 'src/ui/mood.js', 'src/ui/decos.js', 'src/ui/modules.js', 'src/ui/months.js', 'src/ui/news.js', 'src/ui/symbol.js', 'src/ui/synclog.js', 'src/ui/tag-tips.js', 'src/ui/tagging.js', 'src/ui/tags.js', 'src/ui/update.js', 'src/ui/team.js', 'src/ui/tech.js', 'src/ui/style.js', 'src/ui/tasks.js', 'src/ui/todos.js', 'src/ui/uploads.js', 'src/ui/viewer.js', 'src/ui/photo-info.js', 'src/core/exif.js', 'src/core/lane.js', 'src/core/seal-worker.js', 'src/platform/encode-worker.js', 'src/ui/pins.js', 'src/ui/places.js', 'src/ui/world.js', 'src/ui/reorder.js', 'src/ui/said.js',
  'src/platform/translate.js', 'src/ui/translate.js',
  'src/ui/takeover.js',
  'src/ui/rescue.js',
  'src/lang/be.js', 'src/lang/bg.js', 'src/lang/ca.js', 'src/lang/cs.js', 'src/lang/da.js', 'src/lang/de.js', 'src/lang/el.js', 'src/lang/es.js', 'src/lang/et.js', 'src/lang/fi.js', 'src/lang/fr.js', 'src/lang/hr.js', 'src/lang/hu.js', 'src/lang/it.js', 'src/lang/lt.js', 'src/lang/lv.js', 'src/lang/mk.js', 'src/lang/nb.js', 'src/lang/nl.js', 'src/lang/pl.js', 'src/lang/pt.js', 'src/lang/ro.js', 'src/lang/ru.js', 'src/lang/sk.js', 'src/lang/sl.js', 'src/lang/sq.js', 'src/lang/sv.js', 'src/lang/tr.js', 'src/lang/uk.js',
  'src/data/emoji-da.json', 'src/data/emoji-de.json', 'src/data/emoji-en.json', 'src/data/emoji-es.json', 'src/data/emoji-et.json', 'src/data/emoji-fi.json', 'src/data/emoji-fr.json', 'src/data/emoji-hu.json', 'src/data/emoji-it.json', 'src/data/emoji-lt.json', 'src/data/emoji-nb.json', 'src/data/emoji-nl.json', 'src/data/emoji-pl.json', 'src/data/emoji-pt.json', 'src/data/emoji-ru.json', 'src/data/emoji-sv.json', 'src/data/emoji-uk.json',
  'src/data/talk-be.json', 'src/data/talk-bg.json', 'src/data/talk-ca.json', 'src/data/talk-cs.json', 'src/data/talk-da.json', 'src/data/talk-de.json', 'src/data/talk-el.json', 'src/data/talk-en.json', 'src/data/talk-es.json', 'src/data/talk-et.json', 'src/data/talk-fi.json', 'src/data/talk-fr.json', 'src/data/talk-hr.json', 'src/data/talk-hu.json', 'src/data/talk-it.json', 'src/data/talk-lt.json', 'src/data/talk-lv.json', 'src/data/talk-mk.json', 'src/data/talk-nb.json', 'src/data/talk-nl.json', 'src/data/talk-pl.json', 'src/data/talk-pt.json', 'src/data/talk-ro.json', 'src/data/talk-ru.json', 'src/data/talk-sk.json', 'src/data/talk-sl.json', 'src/data/talk-sq.json', 'src/data/talk-sv.json', 'src/data/talk-tr.json', 'src/data/talk-uk.json',
  'vendor/noble/ciphers/_arx.js', 'vendor/noble/ciphers/_poly1305.js', 'vendor/noble/ciphers/chacha.js', 'vendor/noble/ciphers/utils.js',
  'vendor/noble/curves/abstract/curve.js', 'vendor/noble/curves/abstract/der.js', 'vendor/noble/curves/abstract/fft.js',
  'vendor/noble/curves/abstract/frost.js', 'vendor/noble/curves/abstract/hash-to-curve.js', 'vendor/noble/curves/abstract/modular.js',
  'vendor/noble/curves/abstract/weierstrass.js', 'vendor/noble/curves/secp256k1.js', 'vendor/noble/curves/utils.js', 'vendor/noble/hashes/_md.js',
  'vendor/noble/hashes/_u64.js', 'vendor/noble/hashes/hkdf.js', 'vendor/noble/hashes/hmac.js', 'vendor/noble/hashes/sha2.js',
  'vendor/noble/hashes/utils.js',
];

const base = new URL('./', self.location).href;
const known = new Set(FILES.map(f => new URL(f, base).href));
/** Two megabytes of fonts that never change: a new version takes them over instead of asking again. Different font = different file name. */
const LASTING = `${base}fonts/gefuehl/`;
/** Of the thirty languages the device only keeps what it needs: its own at first, later every one that was ever chosen. */
const SPARE = /\/src\/(?:lang\/|data\/(?:emoji|talk)-)(\w+)\.js(?:on)?$/;
const own = new Set((self.navigator?.languages ?? []).map(l => l.split('-')[0].toLowerCase()).map(l => ({ no: 'nb', nn: 'nb' })[l] ?? l));
/** A list that is new in this version comes along with the dictionary of its language, so that it is there without a network too. */
const wanted = async (url, old) => { const id = url.match(SPARE)?.[1]; return !id || (old ? !!(await old.match(url) ?? (/talk-/.test(url) && (own.has(id) || await old.match(`${base}src/lang/${id}.js`)))) : own.has(id)); };
const PREFIX = 'accanto-', READY = 'https://accanto.invalid/vollstaendig';
const pinned = new Map(); // window → version
const STALE = 6 * 3600_000, PATIENCE = 5000;
/** When was this version last known to be the newest? */
const checked = async name => Number(await (await (await caches.open(name)).match(READY))?.text()) || 0;

/** Complete versions, newest first. */
async function versions() {
  const names = (await caches.keys()).filter(n => n.startsWith(PREFIX)).sort().reverse(), ready = [];
  for (const n of names) if (await (await caches.open(n)).match(READY)) ready.push(n);
  return ready;
}

/** Loads all files into a new cache; it only counts once everything is there and something has changed. */
async function update() {
  const [current] = await versions(), started = Date.now(), name = `${PREFIX}${started}`, ready = () => new Response(String(started));
  const cache = await caches.open(name), old = current && await caches.open(current);
  try {
    const changed = await Promise.all([...known].map(async url => {
      if (!await wanted(url, old)) return false;
      const kept = url.startsWith(LASTING) && await old?.match(url);
      if (kept) { await cache.put(url, kept); return false; }
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok || res.redirected) throw new Error(`${url}: ${res.status}`);
      const before = await old?.match(url), [a, b] = await Promise.all([res.clone().arrayBuffer(), before?.arrayBuffer()]);
      await cache.put(url, res);
      const x = new Uint8Array(a), y = b && new Uint8Array(b);
      return !y || x.length !== y.length || x.some((v, i) => v !== y[i]);
    }));
    if (!changed.some(Boolean)) { await caches.delete(name); return await old.put(READY, ready()); }
    await cache.put(READY, ready());
  } catch (e) { await caches.delete(name); throw e; }
  const open = new Set((await self.clients.matchAll({ includeUncontrolled: true })).map(c => c.id));
  for (const id of pinned.keys()) if (!open.has(id)) pinned.delete(id);
  const keep = new Set([name, current, ...pinned.values()]);
  for (const n of await caches.keys()) if (n.startsWith(PREFIX) && !keep.has(n)) await caches.delete(n);
}
let running;
const updateOnce = () => running ??= update().finally(() => { running = null; });

self.addEventListener('install', e => e.waitUntil(updateOnce().then(() => self.skipWaiting())));

/** Something from another app (share_target in the manifest). Only stays here until the page picks it up a moment later, see src/platform/shared.js. */
async function receive(request) {
  const form = await request.formData(), id = String(Date.now()), files = form.getAll('files').filter(f => f instanceof File && f.size).slice(0, 30);
  const [title, body, link] = ['title', 'text', 'url'].map(k => String(form.get(k) ?? '').trim()), lines = [];
  for (const x of [body, link]) if (x && !lines.some(l => l.includes(x))) lines.push(x);
  if (title && !lines.some(l => l.includes(title))) lines.unshift(title);
  await caches.delete('geteilt');
  const box = await caches.open('geteilt');
  await Promise.all(files.map((f, i) => box.put(`${id}/${i}`, new Response(f))));
  await box.put(`${id}/`, new Response(JSON.stringify({ text: lines.join('\n').slice(0, 30_000), files: files.map(f => ({ name: f.name, mime: f.type })) })));
  return Response.redirect(`${base}#/share/${id}`, 303);
}

self.addEventListener('fetch', e => {
  const { request } = e, url = new URL(request.url);
  if (request.method === 'POST' && url.href === `${base}teilen`) return e.respondWith(receive(request).catch(() => Response.redirect(base, 303)));
  url.hash = url.search = '';
  const page = request.mode === 'navigate' && (url.href === base || url.href === `${base}index.html`), key = page ? base : url.href;
  if (request.method !== 'GET' || !known.has(key)) return;
  const fresh = page && updateOnce().catch(() => {}); // offline: next time
  e.respondWith(answer(key, page ? e.resultingClientId : e.clientId, fresh));
  if (page) e.waitUntil(fresh);
});

async function answer(key, client, fresh) {
  if (fresh) { const [now] = await versions(); if (now && Date.now() - await checked(now) > STALE) await Promise.race([fresh, new Promise(r => setTimeout(r, PATIENCE))]); }
  if (fresh || !pinned.has(client)) pinned.set(client, (await versions())[0]);
  const name = pinned.get(client);
  const cache = name && await caches.open(name), kept = await cache?.match(key);
  if (kept) return kept;
  const res = await fetch(key);
  if (cache && res.ok && SPARE.test(key)) await cache.put(key, res.clone());
  return res;
}
