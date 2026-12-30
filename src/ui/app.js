// Startup and navigation. Every screen: render(root, params, ctx) → cleanup function.
import { Locked, SealedStore } from '../core/sealed.js';
import { IdbStore } from '../platform/store.js';
import { platform } from '../platform/index.js';
import { swapTold } from './bond.js';
import { h, toast } from './dom.js';
import { startFaces } from './faces.js';
import { freeFiles, startAutoSave } from './files.js';
import { watchIdle } from './nap.js';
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
import * as todos from './todos.js';
import * as find from './find.js';
import * as fire from './fire.js';
import * as game from './game.js';
import * as group from './group.js';
import * as home from './home.js';
import * as info from './info.js';
import * as intro from './intro.js';
import { loadLang, t } from './lang.js';
import * as locked from './locked.js';
import { tellLook } from './look.js';
import { tellSymbol } from './symbol.js';
import * as media from './media.js';
import { NamedMessenger } from './names.js';
import * as onboarding from './onboarding.js';
import * as profile from './profile.js';
import * as shots from './shots.js';
import { startReach } from './reach.js';
import * as search from './search.js';
import * as settings from './settings.js';
import * as months from './months.js';
import * as news from './news.js';
import * as share from './share.js';
import { startShortcuts } from './shortcuts.js';
import { startUpdates } from './update.js';
import * as tags from './tags.js';
import * as tech from './tech.js';

const app = document.getElementById('app'), list = document.getElementById('list'), main = document.getElementById('main');
// The local development server brings its own relay and its own file server.
const local = location.hostname === 'localhost' ? { relays: [`ws://${location.host}/relay`], blossom: [location.origin] } : {};

const ROUTES = [
  [/^chat\/(\w+)(?:\/t\/([^/]+)|\/m\/(\w+))?$/, chat, ['id', 'tag', 'msgId']],
  [/^info\/(\w+)$/, info, ['id']],
  [/^months\/(\w+)$/, months, ['id']],
  [/^contact\/(\w+)$/, contact, ['pubkey']],
  [/^add(?:\/([\w-]+)(?:\?.*)?)?$/, add, ['code']],
  [/^group$/, group, []],
  [/^game\/(\w+)$/, game, ['id']],
  [/^games$/, { render: game.renderAll }, []],
  [/^search$/, search, []],
  [/^share\/(\w+)(?:\/(\w+))?$/, share, ['id', 'to']],
  [/^to\/(\w+)$/, { render: share.renderTo }, ['to']],
  [/^tags$/, tags, []],
  [/^find\/(\w+)$/, find, ['id']],
  [/^fire$/, fire, []],
  [/^favorites$/, favorites, []],
  [/^todos(?:\/(\w+))?$/, todos, ['id']],
  [/^diary(?:\/(\w+))?$/, diary, ['id']],
  [/^health(?:\/(\w+))?$/, health, ['id']],
  [/^media\/(image|link|file|audio)(?:\/(\w+))?$/, media, ['type', 'convId']],
  [/^settings(?:\/(\w+))?$/, settings, ['part']],
  [/^profile$/, profile, []], [/^status$/, shots, []],
  [/^about$/, about, []],
  [/^news$/, news, []],
  [/^feedback$/, feedback, []],
  [/^privacy(?:\/(geraete))?$/, { render: about.renderPrivacy }, ['at']],
  [/^tech(?:\/(\w+))?$/, tech, ['at']],
  [/^intro$/, intro, []],
  [/^sync$/, synclog, []],
];

let started = null; // whether someone is logged in; null until everything has loaded
const nav = createNav(() => { if (started !== null) route(); }, id => ctx.m?.game(id)?.conv);
const ctx = {
  m: null, platform,
  go(path, how) { nav.go(path, how); },
  // One level up, even after a direct entry (link, reload)
  back() { nav.back(); },
};

const decode = s => { try { return decodeURIComponent(s); } catch { return s; } }; // do not let broken links crash the app
let cleanMain, cleanList;
function route() {
  const path = location.hash.replace(/^#\/?/, '');
  cleanMain?.(); cleanMain = null; main.replaceChildren(); main.className = '';
  document.querySelectorAll('dialog[open]:not(.call)').forEach(d => d.close());
  if (!ctx.m.me) {
    cleanList?.(); cleanList = null; list.replaceChildren();
    app.dataset.pane = 'main';
    cleanMain = onboarding.render(main, {}, ctx);
    return;
  }
  cleanList ??= home.render(list, {}, Object.assign(Object.create(ctx), { go: (path, how) => nav.go(path, { ...how, top: true }) })); // whatever is on screen next to it
  for (const [re, screen, names] of ROUTES) {
    const m = path.match(re);
    if (!m) continue;
    app.dataset.pane = 'main';
    cleanMain = screen.render(main, Object.fromEntries(names.map((n, i) => [n, m[i + 1] && decode(m[i + 1])])), ctx);
    return;
  }
  app.dataset.pane = 'list';
  main.append(h('div', { class: 'empty welcome' }, h('p', {}, t('Pick a conversation on the left.'))));
}

function updateBadge() {
  const unread = ctx.m.me ? ctx.m.conversations().filter(c => c.accepted && !c.muted).reduce((n, c) => n + c.unread, 0) : 0;
  document.title = unread ? `(${unread}) Accanto` : 'Accanto';
  unread ? navigator.setAppBadge?.(unread).catch(() => {}) : navigator.clearAppBadge?.().catch(() => {});
}

async function start() {
  await loadLang().catch(e => console.error('Language', e)); // English it is, then
  list.setAttribute('aria-label', t('Conversations'));
  list.setAttribute('aria-label', t('Conversations'));
  // Two open windows would get in each other's way when saving: only one works.
  if (navigator.locks) {
    // The native shell has only one window: at most, the previous page is just going to sleep there
    const first = await new Promise(resolve => navigator.locks.request('accanto', { ifAvailable: !ctx.platform.native }, lock => { resolve(!!lock); return lock ? new Promise(() => {}) : undefined; }));
    if (!first) { main.append(h('div', { class: 'empty' }, h('h2', {}, t('Accanto is already open')), h('p', {}, t('Close the other window and reload.')), h('button', { class: 'btn primary', onclick: () => location.reload() }, t('Reload')))); app.dataset.pane = 'main'; return; }
  }
  let store = await IdbStore.open();
  if (ctx.platform.native) {
    tellLook(ctx.platform.native); tellSymbol(ctx.platform.native);
    store = new SealedStore(store, ctx.platform.native.safe);
    try { await store.unlock(); } catch (e) {
      if (!(e instanceof Locked)) throw e;
      console.warn('Keychain', e.cause?.message); app.dataset.pane = 'main';
      return locked.render(main, store, e);
    }
  }
  ctx.m = new NamedMessenger({ store, defaults: { ...local, ...(platform.native?.staysAwake && { background: true }) } }); ctx.m.where = platform.native ? 'app' : 'web'; await ctx.m.start();
  navigator.storage?.persist?.();
  ctx.m.addEventListener('change', e => {
    if (['conversations', 'account'].includes(e.detail.type)) updateBadge();
    if (e.detail.type === 'account' && !ctx.m.me) { location.hash = ''; return location.reload(); } // leave nothing of the old account in memory
    if (e.detail.type === 'account' && !!ctx.m.me !== started) { started = !!ctx.m.me; route(); }
  });
  started = !!ctx.m.me;
  startTints(ctx.m); startFaces(ctx); synclog.startSyncToasts(ctx); startAutoSave(ctx); game.watchGames(ctx.m); fire.watchHearts(ctx.m); find.watchFinding(ctx); area.watchArea(ctx); startCalls(ctx);
  const present = () => { ctx.m.present().catch(e => console.warn('Last seen', e.message)); };
  const seen = () => { ctx.m.calm = document.hidden; if (document.hidden) freeFiles(); else ctx.m.wake(); present(); };
  document.addEventListener('visibilitychange', seen);
  window.addEventListener('online', () => ctx.m.wake());
  ctx.m.calm = document.hidden; if (!document.hidden) present(); updateBadge();
  if (started && (ctx.platform.native || matchMedia('(display-mode: standalone)').matches)) nav.settle();
  route();
  if (!ctx.platform.native && localStorage.protokoll) { startTrail((area, text) => console.info(new Date().toISOString().slice(11, 23), `${area}: ${text}`)); watchState(ctx.m); }
  if (ctx.platform.native) return startNative(ctx.platform.native);
  startPlanned(ctx);
  if ('serviceWorker' in navigator && location.hostname !== 'localhost') navigator.serviceWorker.register('sw.js');
}

/** What only the native shell can do: Bluetooth, notifications, running on in the background. */
async function startNative(native) {
  const { m } = ctx, up = native.ready(), open = () => location.hash.match(/^#\/chat\/(\w+)/)?.[1];
  native.on('open', ({ path }) => { if (/^[\w/?=%.~-]*$/.test(path)) nav.go(path, { top: true }); });
  native.radio.watch(() => document.dispatchEvent(new Event('radio')));
  native.on('net', () => m.wake()); // in the background the pauses are long
  native.on('visible', e => { if (e.on) { m.wake(); if (open()) native.clear(open()); } });
  native.onContent(file => file ? document.dispatchEvent(new CustomEvent('keyboardimage', { detail: file })) : toast(t('The picture from your keyboard can’t be read')));
  native.on('camera', () => toast(t('Accanto isn’t allowed to use your camera. Allow it in your phone’s settings.'), 5000));
  startNotices(ctx, native, up); startPlanned(ctx, up); startShortcuts(ctx, native);
  up.then(() => startUpdates(ctx, native)).catch(() => {});
  // “Turn off” in the ongoing notification, perhaps while no page was running at all. Record it first, then tell the native shell that it arrived
  const stopped = async () => { await m.setSettings({ background: false }); await native.background(false); };
  native.on('background', () => stopped().catch(e => console.warn('Stop', e.message)));
  if (native.staysAwake) native.words({ title: t('Accanto is reachable'), text: t('Messages arrive in the background too.'), stop: t('Turn off'), hide: t('Hide'), messages: t('Messages from contacts'), others: t('Groups and everything else'), games: t('Games'), nearby: t('New people nearby'), silent: t('Silent messages'), background: t('Reachable in the background'), calls: t('Calls'), talking: t('Call in progress'), sharing: t('You’re sharing your location') }).catch(() => {});
  window.addEventListener('hashchange', () => { if (open()) native.clear(open()).catch(() => {}); });
  m.addEventListener('change', ({ detail: { type } }) => { if (type === 'account' && !m.me) native.background(false).catch(() => {}); });
  m.addEventListener('change', ({ detail: e }) => {
    if (!native.visible || document.hidden) return; // then notices.js reports it
    if (e.type === 'sparked') fire.celebrate(ctx, e);
    if (e.type === 'swap' && open() !== e.conv) toast(t('{name} would like to exchange Nostr contacts. Then you can also message each other over the internet.', { name: m.displayName(e.conv) }), 5000);
  });
  m.addEventListener('change', ({ detail: e }) => { if (e.type === 'moved' && native.visible && !document.hidden) toast(swapTold(m.displayName(e.to)), 6000); });
  if ((await up).debug) { startTrail(native.log); watchState(m); }
  await m.useRadio(native.radio);
  await startReach(ctx, native, (await up).stopped);
  watchIdle(ctx);
}

start().catch(e => {
  console.error(e);
  app.dataset.pane = 'main';
  main.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, t('Accanto couldn’t start')), h('p', {}, t(e.message)), h('button', { class: 'btn', onclick: () => location.reload() }, t('Reload'))));
});
