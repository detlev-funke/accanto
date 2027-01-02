// Startup and navigation. Every screen: render(root, params, ctx) → cleanup function.
import { databaseOf, FIRST, isPath, pathOf, Profiles, readPath, tagOf } from '../core/profiles.js';
import { Locked, SealedStore } from '../core/sealed.js';
import { IdbStore } from '../platform/store.js';
import { platform } from '../platform/index.js';
import { swapTold } from './bond.js';
import { h, sheet, toast } from './dom.js';
import { showFacesOf, startFaces } from './faces.js';
import { freeFiles, startAutoSave } from './files.js';
import { unfinished, watchIdle } from './nap.js';
import { createNav } from './nav.js';
import { startNotices } from './notices.js';
import { startPlanned } from './planned.js';
import { startTints } from './tint.js';
import { startTrail, watchState } from './trail.js';
import * as about from './about.js';
import * as synclog from './synclog.js';
import * as feedback from './feedback.js';
import * as add from './add.js';
import * as area from './area.js';
import { startCalls } from './call.js';
import * as chat from './chat.js';
import * as contact from './contact.js';
import * as diary from './diary.js';
import * as health from './health.js';
import * as favorites from './favorites.js';
import * as pins from './pins.js';
import * as places from './places.js';
import * as todos from './todos.js';
import * as poll from './poll.js';
import * as meetups from './meetups.js';
import * as expenses from './expenses.js';
import * as tasks from './tasks.js';
import * as find from './find.js';
import * as fire from './fire.js';
import * as game from './game.js';
import * as group from './group.js';
import * as home from './home.js';
import * as info from './info.js';
import * as intro from './intro.js';
import { loadLang, t } from './lang.js';
import { gapNote } from './lock-settings.js';
import { admit, covered, dropLock, lockScreen, reveal, settleLock, shielded, startLock, watchLock } from './lock.js';
import * as locked from './locked.js';
import { tellLook } from './look.js';
import { tellSymbol } from './symbol.js';
import * as media from './media.js';
import { NamedMessenger } from './names.js';
import * as onboarding from './onboarding.js';
import * as profile from './profile.js';
import * as shots from './shots.js';
import { profileName, profileTabs } from './profiles.js';
import { forAll, startReach } from './reach.js';
import * as rescue from './rescue.js';
import * as search from './search.js';
import * as settings from './settings.js';
import * as months from './months.js';
import * as news from './news.js';
import * as share from './share.js';
import { startShortcuts } from './shortcuts.js';
import { startUpdates } from './update.js';
import * as tags from './tags.js';
import * as team from './team.js';
import * as bridge from './bridge.js';
import { startDesk, wireDesk } from './desk.js';
import * as tech from './tech.js';
import { answerWindows, onlyWindow } from './windows.js';

const app = document.getElementById('app'), list = document.getElementById('list'), main = document.getElementById('main');
// The local development server brings its own relay and its own file server.
const local = location.hostname === 'localhost' ? { relays: [`ws://${location.host}/relay`], blossom: [location.origin] } : {};

const ROUTES = [
  [/^chat\/(\w+)(?:\/t\/([^/]+)|\/m\/(\w+))?$/, chat, ['id', 'tag', 'msgId']],
  [/^info\/(\w+)$/, info, ['id']],
  [/^months\/(\w+)$/, months, ['id']],
  [/^contact\/(\w+)$/, contact, ['pubkey']],
  [/^add(?:\/([\w-]+)(?:\?.*)?)?$/, add, ['code']],
  [/^group$/, group, []], [/^archive$/, { render: home.renderArchive }, []],
  [/^game\/(\w+)$/, game, ['id']],
  [/^games$/, { render: game.renderAll }, []],
  [/^search$/, search, []],
  [/^share\/(\w+)(?:\/(\w+))?$/, share, ['id', 'to']],
  [/^to\/(\w+)$/, { render: share.renderTo }, ['to']],
  [/^tags$/, tags, []],
  [/^team\/(\w+)$/, team, ['id']], [/^bridge\/(\w+)$/, bridge, ['id']],
  [/^poll\/(\w+)$/, poll, ['id']], [/^meetup\/(\w+)$/, meetups, ['id']], [/^expense\/(\w+)$/, { render: expenses.renderOne }, ['id']], [/^expenses\/(\w+)$/, expenses, ['id']], [/^tasks(?:\/(\w+))?$/, tasks, ['id']],
  [/^pins(?:\/(\w+))?$/, pins, ['id']],
  [/^find\/(\w+)$/, find, ['id']],
  [/^fire$/, fire, []],
  [/^favorites$/, favorites, []],
  [/^places$/, places, []],
  [/^todos(?:\/(\w+))?$/, todos, ['id']],
  [/^diary(?:\/(\w+))?$/, diary, ['id']],
  [/^health(?:\/(\w+))?$/, health, ['id']],
  [/^media\/(image|link|file|audio)(?:\/(\w+))?$/, media, ['type', 'convId']],
  [/^settings(?:\/(\w+))?$/, settings, ['part']],
  [/^rescue$/, rescue, []], [/^rescue\/for\/(\w+)$/, { render: rescue.renderFor }, ['id']], [/^rescue\/([\w-]+)$/, { render: rescue.renderHelp }, ['code']],
  [/^profile$/, profile, []], [/^status$/, shots, []],
  [/^about$/, about, []],
  [/^news$/, news, []],
  [/^feedback$/, feedback, []],
  [/^privacy(?:\/(geraete))?$/, { render: about.renderPrivacy }, ['at']],
  [/^tech(?:\/(\w+))?$/, tech, ['at']],
  [/^intro$/, intro, []],
  [/^sync$/, synclog, []],
];

// Several profiles run side by side, each with a context of its own; one of them is on screen. Notifications and links name the profile they belong to.
const HERE = 'accanto-profile', all = [];
let profiles = null, now = null, started = null; // started: whether someone is logged in here; null until everything has loaded
const asked = readPath(location.hash.replace(/^#\/?/, ''));
if (asked.id) history.replaceState(history.state, '', `#/${asked.path}`);
const nav = createNav(() => { if (started !== null) route(); }, id => now?.m?.message(id)?.conv ?? now?.m?.game(id)?.conv);
function contextOf(profile) {
  const ctx = {
    m: null, shut: null, platform, radio: false, all, profile, show, addProfile,
    get main() { return all.find(c => c.m) ?? ctx; },
    go(path, how) { if (now === ctx) nav.go(path, how); else show(ctx.profile.id, path); },
    // One level up, even after a direct entry (link, reload)
    back() { nav.back(); },
    async changeProfile(patch) { ctx.profile = await profiles.change(ctx.profile.id, patch); told(); },
    /** For what leaves the page: notifications, alarms */
    outside: { tag: tag => tagOf(ctx.profile, tag), link: path => pathOf(ctx.profile, path), label: text => all.length > 1 && ctx.profile.id !== all[0].profile.id ? `${text} · ${profileName(ctx.profile)}` : text },
  };
  return ctx.self = ctx;
}
const told = added => document.dispatchEvent(new CustomEvent('profiles', { detail: { added } }));
/** Switch to another profile. The way back never leads into the previous one. */
function show(id, path = '') {
  const next = all.find(c => c.profile.id === id); if (!next) return;
  if (next !== now) {
    now = next; started = !!now.shut || !!now.m.me; try { localStorage.setItem(HERE, id); } catch { /* private mode: the first one opens again */ }
    cleanMain?.(); cleanMain = null; main.replaceChildren(); cleanList?.(); cleanList = null; list.replaceChildren(); search.resetSearch(); look();
    if (location.hash.replace(/^#\/?/, '') === path) return route();
  }
  nav.go(path, { top: true });
}

const decode = s => { try { return decodeURIComponent(s); } catch { return s; } }; // do not let broken links crash the app
let cleanMain, cleanList;
function route() {
  const path = location.hash.replace(/^#\/?/, ''), ctx = now, [, elsewhere] = path.match(/^p\/(\w+)/) ?? [], shut = !elsewhere && admit(ctx, path);
  if (shut === 'all') return; // once unlocked it goes on here
  cleanMain?.(); cleanMain = null; main.replaceChildren(); main.className = '';
  document.querySelectorAll('dialog[open]:not(.call, .lock)').forEach(d => d.close()); reveal();
  if (elsewhere) return void queueMicrotask(() => { const to = readPath(path); show(all.some(c => c.profile.id === to.id) ? to.id : ctx.profile.id, to.path); });
  if (ctx.shut) { app.dataset.pane = 'main'; const tabs = profileTabs(ctx); locked.render(main, ctx.shut.store, ctx.shut.error); main.prepend(tabs.el); cleanMain = tabs.off; return; }
  if (!ctx.m.me) {
    cleanList?.(); cleanList = null; list.replaceChildren();
    app.dataset.pane = 'main';
    cleanMain = onboarding.render(main, {}, ctx);
    return;
  }
  cleanList ??= home.render(list, {}, Object.assign(Object.create(ctx), { go: (path, how) => nav.go(path, { ...how, top: true }) })); // whatever is on screen next to it
  if (shut) { app.dataset.pane = 'main'; cleanMain = lockScreen(main, ctx, path); return; }
  for (const [re, screen, names] of ROUTES) {
    const m = path.match(re);
    if (!m) continue;
    app.dataset.pane = 'main';
    cleanMain = screen.render(main, Object.fromEntries(names.map((n, i) => [n, m[i + 1] && decode(m[i + 1])])), ctx); main.append(gapNote(ctx, path) || '');
    return;
  }
  app.dataset.pane = 'list';
  main.append(h('div', { class: 'empty welcome' }, h('p', {}, t('Pick a conversation on the left.'))));
}

function updateBadge() {
  const unread = all.filter(c => c.m?.me).flatMap(c => c.m.conversations()).filter(c => c.accepted && !c.muted).reduce((n, c) => n + c.unread, 0);
  document.title = unread ? `(${unread}) Accanto` : 'Accanto';
  platform.desk?.badge(unread).catch(() => {});
  unread ? navigator.setAppBadge?.(unread).catch(() => {}) : navigator.clearAppBadge?.().catch(() => {});
}

async function start() {
  await loadLang().catch(e => console.error('Language', e)); // English it is, then
  list.setAttribute('aria-label', t('Conversations'));
  list.setAttribute('aria-label', t('Conversations'));
  await onlyWindow({ m: {}, platform }, main, !!platform.native);
  if (platform.native) { tellLook(platform.native); tellSymbol(platform.native); }
  const device = await IdbStore.open('accanto-profiles'); profiles = await new Profiles(device).load();
  await startLock(device, platform, { all, now: () => now, route, go: path => nav.go(path, { top: true }), show });
  all.push(...profiles.list.map(contextOf)); await Promise.all(all.map(boot));
  // Adding a profile was begun and then left
  for (const c of all.filter(c => c.m && !c.m.me)) if (all.length > 1 && !await c.m.seeking()) await drop(c);
  const last = (() => { try { return localStorage.getItem(HERE); } catch { return null; } })();
  (all.find(c => c.m && c.profile.kind !== 'work') ?? all.find(c => c.m) ?? all[0]).radio = true; // there is only one Bluetooth
  now = all.find(c => c.profile.id === asked.id) ?? all.find(c => c.profile.id === last) ?? all[0];
  navigator.storage?.persist?.();
  started = !!now.shut || !!now.m.me;
  startTints(() => now); showFacesOf(() => now); all.forEach(wire);
  document.addEventListener('visibilitychange', look); window.addEventListener('online', wake);
  look(); updateBadge();
  if (started && (platform.native || platform.desk || matchMedia('(display-mode: standalone)').matches)) nav.settle();
  route(); if (covered()) document.addEventListener('lock', tellClosed, { once: true }); else tellClosed();
  if (!platform.native) answerWindows({ open: goTo, busy: () => unfinished(all.filter(c => c.m?.me).map(c => c.m)) });
  if (!platform.native && localStorage.protokoll) { startTrail((area, text) => console.info(new Date().toISOString().slice(11, 23), `${area}: ${text}`)); for (const c of all) if (c.m) watchState(c.m); }
  if (platform.native) return startNative(platform.native);
  if (platform.desk) up = startDesk(platform.desk, { show: goTo, open: () => open() && now.outside.tag(open()) });
  Promise.resolve(up).then(settleLock, settleLock);
  for (const c of all) if (c.m) { if (platform.desk) wireDesk(c, platform.desk, up); startPlanned(c, up); }
  if ('serviceWorker' in navigator && location.hostname !== 'localhost') navigator.serviceWorker.register('sw.js');
}

/** A work profile was deleted because the person left the team: say so once, wherever they are now. */
const CLOSED = 'accanto-closed';
function tellClosed() {
  try {
    const { by, team } = JSON.parse(localStorage.getItem(CLOSED)) ?? {}; localStorage.removeItem(CLOSED); if (!team) return;
    sheet(h('p', { class: 'muted' }, t('{name} took you out of the team “{team}”. The work profile that belonged to it was deleted from this device, along with its messages.', { name: by, team })), { title: t('Your work profile is closed') });
  } catch { /* nothing to tell */ }
}
const wake = () => { for (const c of all) c.m?.wake(); };
/** Someone is looking, or no longer: only the profile on screen says that I am here. */
function look() {
  for (const c of all) if (c.m) c.m.calm = document.hidden || c !== now;
  if (document.hidden) freeFiles(); else { used = Date.now(); wake(); }
  presence();
}
const HERE_EVERY = 90_000, IDLE = 5 * 60_000; // how often contacts hear that I am still here; an open window nobody touches does not count
let used = Date.now(), here = null;
function presence() {
  const next = !document.hidden && now.m?.me && Date.now() - used < IDLE ? now : null, say = (ctx, on) => ctx.m.present(on).catch(e => console.warn('Online', e.message));
  if (here && here !== next && here.m?.me) say(here, false);
  here = next; if (next) say(next, true);
}
setInterval(presence, HERE_EVERY);
for (const type of ['pointerdown', 'keydown', 'wheel']) addEventListener(type, () => { used = Date.now(); if (!here && now?.m?.me) presence(); }, { passive: true, capture: true });

/** Opens the database of a profile. If its key is locked, the others still work. */
async function boot(ctx) {
  const { native } = platform;
  let store = await IdbStore.open(databaseOf(ctx.profile)); ctx.close = () => store.close();
  if (native) {
    // All profiles share the key in the device's keychain: signing out of one must not take it away from the others
    const { safe } = native, own = { seal: safe.seal, open: safe.open, forget: async () => { if (profiles.list.length < 2) await safe.forget(); }, get failed() { return safe.failed; }, set failed(on) { safe.failed = on; } };
    const sealed = new SealedStore(store, own);
    try { await sealed.unlock(); } catch (error) {
      if (!(error instanceof Locked)) throw error;
      console.warn('Keychain', error.cause?.message); ctx.shut = { store: sealed, error }; return;
    }
    const plain = store; store = Object.assign(sealed, { close: () => plain.close() });
  }
  const others = () => all.filter(c => c !== ctx && c.m);
  ctx.m = new NamedMessenger({ store, defaults: { ...local, ...(native?.staysAwake && { background: true }) }, elsewhere: { has: key => others().some(c => c.m.me?.pubkey === key), calling: () => others().some(c => c.m.phone.busy) } });
  ctx.m.where = native ? 'app' : 'web'; await ctx.m.start();
}
async function drop(ctx) {
  const { id } = ctx.profile; ctx.m?.stop(); ctx.close?.(); await profiles.remove(id);
  if (id !== FIRST) indexedDB.deleteDatabase(databaseOf({ id }));
  all.splice(all.indexOf(ctx), 1); await dropLock(id);
}
/** What every profile does all the time, on screen or not */
function wire(ctx) {
  const { m } = ctx; if (!m) return;
  let here = !!m.me;
  m.addEventListener('change', async e => {
    if (e.detail.type === 'closed') try { localStorage.setItem(CLOSED, JSON.stringify(e.detail)); } catch { /* then without a word */ }
    if (e.detail.type === 'team' && now === ctx) toast(e.detail.missing.length ? t('{name} is in the team, but not in all groups', { name: m.displayName(e.detail.joined) }) : t('{name} is in the team now', { name: m.displayName(e.detail.joined) }));
    if (['conversations', 'account'].includes(e.detail.type)) updateBadge();
    if (e.detail.type !== 'account' || !!m.me === here) return;
    here = !!m.me; told();
    if (here) { if (now === ctx) { started = true; route(); } else show(ctx.profile.id); return; }
    await (all.length > 1 ? drop(ctx) : dropLock(ctx.profile.id, true)).catch(err => console.warn('Profile', err.message));
    history.replaceState(null, '', '#/'); location.reload(); // leave nothing of the old account in memory. A changed hash would start a walk back that calls the reload off
  });
  watchLock(ctx); startFaces(ctx); rescue.startRescue(ctx); synclog.startSyncToasts(ctx); startAutoSave(ctx); game.watchGames(m); find.watchFinding(ctx); area.watchArea(ctx); startCalls(ctx);
  if (ctx.radio) fire.watchHearts(m);
}
/** Opens an empty profile next to the others; it appears as soon as it has a key. One that was left halfway is used again. */
async function addProfile(kind) {
  let ctx = all.find(c => c.m && !c.m.me);
  if (ctx) { ctx.profile = await profiles.change(ctx.profile.id, kind); return ctx; }
  ctx = contextOf(await profiles.add(kind)); all.push(ctx);
  await boot(ctx); await ctx.m.setSettings({ background: ctx.main.m.settings.background });
  wire(ctx); if (platform.native) wireNative(ctx, platform.native, up); else { if (platform.desk) wireDesk(ctx, platform.desk, up); startPlanned(ctx, up); }
  told(ctx); return ctx;
}

// Finger, pen or mouse, whatever was used last: marking text differs, see chat.css
document.addEventListener('pointerdown', e => { const { dataset } = document.documentElement; if (dataset.pointer !== e.pointerType) dataset.pointer = e.pointerType; }, true);
/** From a notification: the profile may be another one */
const goTo = path => { const to = readPath(path); show(all.some(c => c.profile.id === (to.id ?? FIRST)) ? to.id ?? FIRST : now.profile.id, to.path); };
let up = null; // the shell has answered: from then on it is clear whether anyone is looking
/** The conversation on screen, or the one the game on screen belongs to */
const open = () => { if (shielded()) return; const [, kind, id] = location.hash.match(/^#\/(chat|game)\/(\w+)/) ?? []; return kind === 'game' ? now.m?.game(id)?.conv : id; };
const clearOpen = native => { if (open()) native.clear(now.outside.tag(open())).catch(() => {}); };
function wireNative(ctx, native, up) {
  const { m } = ctx;
  startNotices(ctx, native, up); startPlanned(ctx, up);
  m.addEventListener('change', ({ detail: e }) => {
    if (!native.visible || document.hidden || now !== ctx) return; // then notices.js reports it
    if (e.type === 'sparked') fire.celebrate(ctx, e);
    if (e.type === 'swap' && open() !== e.conv) toast(t('{name} would like to exchange Nostr contacts. Then you can also message each other over the internet.', { name: m.displayName(e.conv) }), 5000);
    if (e.type === 'moved') toast(swapTold(m.displayName(e.to)), 6000);
  });
}
/** What only the native shell can do: Bluetooth, notifications, running on in the background. */
async function startNative(native) {
  up = native.ready(); up.then(settleLock, settleLock); const { main } = all[0], able = all.filter(c => c.m), radio = able.find(c => c.radio);
  native.on('open', ({ path }) => { if (isPath(path)) goTo(path); });
  native.radio.watch(() => document.dispatchEvent(new Event('radio')));
  native.on('answer', ({ key }) => { const to = readPath(String(key)), ctx = all.find(c => c.m && c.profile.id === (to.id ?? FIRST)); if (/^[0-9a-f]{64}$/.test(to.path)) ctx?.m.refuse(to.path, t('Can’t right now')).catch(e => console.warn('Answer', e.message)); });
  native.on('net', wake); // in the background the pauses are long
  native.on('visible', e => { if (e.on) { wake(); clearOpen(native); } });
  native.onContent(file => file ? document.dispatchEvent(new CustomEvent('keyboardimage', { detail: file })) : toast(t('The picture from your keyboard can’t be read')));
  native.on('camera', () => toast(t('Accanto isn’t allowed to use your camera. Allow it in your phone’s settings.'), 5000));
  for (const c of able) wireNative(c, native, up);
  up.then(() => { if (native.visible) clearOpen(native); }, () => {}); // the page may have started with it
  if (!main.m) return;
  startShortcuts(main, native);
  up.then(() => startUpdates(main, native)).catch(() => {});
  // “Turn off” in the ongoing notification, perhaps while no page was running at all. Record it first, then tell the native shell that it arrived
  const stopped = async () => { await forAll(main, false); await native.background(false); };
  native.on('background', () => stopped().catch(e => console.warn('Stop', e.message)));
  if (native.staysAwake) native.words({ title: t('Accanto is reachable'), text: t('Messages arrive in the background too.'), stop: t('Turn off'), hide: t('Hide'), messages: t('Messages from contacts'), others: t('Groups and everything else'), games: t('Games'), nearby: t('New people nearby'), silent: t('Silent messages'), background: t('Reachable in the background'), calls: t('Calls'), talking: t('Call in progress'), sharing: t('You’re sharing your location') }).catch(() => {});
  window.addEventListener('hashchange', () => clearOpen(native)); document.addEventListener('lock', () => { if (native.visible) clearOpen(native); });
  if ((await up).debug) { startTrail(native.log); for (const c of able) watchState(c.m); }
  if (radio) await radio.m.useRadio(native.radio);
  await startReach(main, native, (await up).stopped);
  watchIdle(main);
}

start().catch(e => {
  console.error(e);
  app.dataset.pane = 'main';
  main.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, t('Accanto couldn’t start')), h('p', {}, t(e.message)), h('button', { class: 'btn', onclick: () => location.reload() }, t('Reload'))));
});
