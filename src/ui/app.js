// Start und Navigation. Jeder Bildschirm: render(root, params, ctx) → Aufräumfunktion.
import { cut, log } from '../core/trace.js';
import { IdbStore } from '../platform/store.js';
import { platform } from '../platform/index.js';
import { swapTold } from './bond.js';
import { h, preview, toast } from './dom.js';
import { freeFiles, startAutoSave } from './files.js';
import { watchIdle } from './nap.js';
import { startTrail, watchState } from './trail.js';
import * as about from './about.js';
import * as add from './add.js';
import * as area from './area.js';
import * as chat from './chat.js';
import * as contact from './contact.js';
import * as favorites from './favorites.js';
import * as find from './find.js';
import * as fire from './fire.js';
import * as game from './game.js';
import * as group from './group.js';
import * as home from './home.js';
import * as info from './info.js';
import * as intro from './intro.js';
import { loadLang, t } from './lang.js';
import * as media from './media.js';
import { NamedMessenger } from './names.js';
import * as onboarding from './onboarding.js';
import * as search from './search.js';
import * as settings from './settings.js';

const app = document.getElementById('app'), list = document.getElementById('list'), main = document.getElementById('main');
// Lokaler Entwicklungsserver bringt eigenes Relay und eigenen Datei-Server mit.
const local = location.hostname === 'localhost' ? { relays: [`ws://${location.host}/relay`], blossom: [location.origin] } : {};

const ROUTES = [
  [/^chat\/(\w+)(?:\/t\/([^/]+)|\/m\/(\w+))?$/, chat, ['id', 'tag', 'msgId']],
  [/^info\/(\w+)$/, info, ['id']],
  [/^contact\/(\w+)$/, contact, ['pubkey']],
  [/^add(?:\/([\w-]+)(?:\?.*)?)?$/, add, ['code']],
  [/^group$/, group, []],
  [/^game\/(\w+)$/, game, ['id']],
  [/^search$/, search, []],
  [/^find\/(\w+)$/, find, ['id']],
  [/^fire$/, fire, []],
  [/^favorites$/, favorites, []],
  [/^media\/(image|link|file|audio)(?:\/(\w+))?$/, media, ['type', 'convId']],
  [/^settings$/, settings, []],
  [/^about$/, about, []],
  [/^privacy$/, { render: about.renderPrivacy }, []],
  [/^intro$/, intro, []],
];

const ctx = {
  m: null, platform,
  go(path, { replace = false } = {}) { replace ? location.replace(`#/${path}`) : location.hash = `#/${path}`; },
  // Auch nach einem Direkteinstieg (Link, Neuladen) führt „Zurück“ in die App, nicht hinaus.
  back() { history.state?.inside ? history.back() : ctx.go('', { replace: true }); },
};

const decode = s => { try { return decodeURIComponent(s); } catch { return s; } }; // kaputte Links nicht abstürzen lassen
let cleanMain, cleanList, started = false;
function route() {
  const path = location.hash.replace(/^#\/?/, '');
  cleanMain?.(); cleanMain = null; main.replaceChildren(); main.className = '';
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  if (!ctx.m.me) {
    cleanList?.(); cleanList = null; list.replaceChildren();
    app.dataset.pane = 'main';
    cleanMain = onboarding.render(main, {}, ctx);
    return;
  }
  cleanList ??= home.render(list, {}, ctx);
  for (const [re, screen, names] of ROUTES) {
    const m = path.match(re);
    if (!m) continue;
    app.dataset.pane = 'main';
    cleanMain = screen.render(main, Object.fromEntries(names.map((n, i) => [n, m[i + 1] && decode(m[i + 1])])), ctx);
    return;
  }
  app.dataset.pane = 'list';
  main.append(h('div', { class: 'empty welcome' }, h('p', {}, t('Wähle links ein Gespräch aus.'))));
}

function updateBadge() {
  const unread = ctx.m.me ? ctx.m.conversations().filter(c => c.accepted).reduce((n, c) => n + c.unread, 0) : 0;
  document.title = unread ? `(${unread}) Accanto` : 'Accanto';
  unread ? navigator.setAppBadge?.(unread).catch(() => {}) : navigator.clearAppBadge?.().catch(() => {});
}

async function start() {
  await loadLang().catch(e => console.error('Sprache', e)); // dann eben deutsch
  list.setAttribute('aria-label', t('Gespräche'));
  // Zwei offene Fenster würden sich beim Speichern in die Quere kommen: nur eines arbeitet.
  if (navigator.locks) {
    // In der nativen Hülle gibt es nur ein Fenster: Dort geht höchstens gerade die vorige Seite schlafen
    const first = await new Promise(resolve => navigator.locks.request('accanto', { ifAvailable: !ctx.platform.native }, lock => { resolve(!!lock); return lock ? new Promise(() => {}) : undefined; }));
    if (!first) { main.append(h('div', { class: 'empty' }, h('h2', {}, t('Accanto ist schon offen')), h('p', {}, t('Schließ das andere Fenster und lade neu.')), h('button', { class: 'btn primary', onclick: () => location.reload() }, t('Neu laden')))); app.dataset.pane = 'main'; return; }
  }
  ctx.m = await new NamedMessenger({ store: await IdbStore.open(), defaults: local }).start();
  navigator.storage?.persist?.();
  ctx.m.addEventListener('change', e => {
    if (['conversations', 'account'].includes(e.detail.type)) updateBadge();
    if (e.detail.type === 'account' && !ctx.m.me) { location.hash = ''; return location.reload(); } // nichts vom alten Konto im Speicher lassen
    if (e.detail.type === 'account' && !!ctx.m.me !== started) { started = !!ctx.m.me; route(); }
  });
  started = !!ctx.m.me;
  window.addEventListener('hashchange', () => { history.replaceState({ inside: true }, ''); route(); });
  startAutoSave(ctx); game.watchGames(ctx.m); fire.watchHearts(ctx.m); find.watchFinding(ctx); area.watchArea(ctx);
  const seen = () => { ctx.m.calm = document.hidden; if (document.hidden) freeFiles(); else ctx.m.wake(); };
  document.addEventListener('visibilitychange', seen);
  window.addEventListener('online', () => ctx.m.wake());
  ctx.m.calm = document.hidden; updateBadge(); route();
  if (!ctx.platform.native && localStorage.protokoll) { startTrail((area, text) => console.info(new Date().toISOString().slice(11, 23), `${area}: ${text}`)); watchState(ctx.m); }
  if (ctx.platform.native) return startNative(ctx.platform.native);
  if ('serviceWorker' in navigator && location.hostname !== 'localhost') navigator.serviceWorker.register('sw.js');
}

/** Was nur die native Hülle kann: Funk, Benachrichtigungen, Weiterlaufen im Hintergrund. */
async function startNative(native) {
  const { m } = ctx, up = native.ready(), open = () => location.hash.match(/^#\/chat\/(\w+)/)?.[1];
  native.on('open', ({ path }) => { if (/^[\w/?=%.~-]*$/.test(path)) location.hash = `#/${path}`; });
  native.on('radio', () => document.dispatchEvent(new Event('radio')));
  native.on('net', () => m.wake()); // im Hintergrund sind die Pausen lang
  native.on('visible', e => { if (e.on) { m.wake(); if (open()) native.clear(open()); } });
  m.addEventListener('change', async ({ detail: { type, message: msg, isNew } }) => {
    if (type !== 'message') return;
    await up; // vorher ist nicht klar, ob jemand hinsieht
    if (!msg.unread || msg.gone || (native.visible && !document.hidden) || !(isNew || msg.game) || !m.conversation(msg.conv)?.accepted) return;
    const conv = m.conversation(msg.conv), who = m.displayName(msg.from);
    log('Meldung', () => `für ${cut(msg.id)}`);
    native.notify(msg.conv, conv.name, `${conv.group ? `${who}: ` : ''}${preview(msg, m)}`, `chat/${msg.conv}`).catch(() => {});
  });
  window.addEventListener('hashchange', () => { if (open()) native.clear(open()).catch(() => {}); });
  m.addEventListener('change', ({ detail: { type } }) => { if (type === 'account' && !m.me) native.background(false).catch(() => {}); });
  m.addEventListener('change', ({ detail: e }) => {
    if (e.type !== 'sparked') return;
    if (native.visible && !document.hidden) return fire.celebrate(ctx, e);
    native.notify(e.conv, t('Ihr habt euch gefunden'), t('{name} hat dir auch zugewunken.', { name: m.displayName(e.conv) }), `chat/${e.conv}`).catch(() => {});
  });
  m.addEventListener('change', ({ detail: e }) => {
    if (e.type !== 'swap' || (native.visible && !document.hidden && open() === e.conv)) return;
    const name = m.displayName(e.conv), text = t('{name} möchte die Nostr-Kontakte austauschen. Dann schreibt ihr euch auch übers Internet.', { name });
    if (native.visible && !document.hidden) toast(text, 5000); else native.notify(e.conv, name, text, `chat/${e.conv}`).catch(() => {});
  });
  m.addEventListener('change', ({ detail: e }) => { if (e.type === 'moved' && native.visible && !document.hidden) toast(swapTold(m.displayName(e.to)), 6000); });
  if ((await up).debug) { startTrail(native.log); watchState(m); }
  await m.useRadio(native.radio);
  if (m.settings.background) await native.background(true);
  watchIdle(ctx);
}

start().catch(e => {
  console.error(e);
  app.dataset.pane = 'main';
  main.replaceChildren(h('div', { class: 'empty' }, h('h2', {}, t('Accanto konnte nicht starten')), h('p', {}, t(e.message)), h('button', { class: 'btn', onclick: () => location.reload() }, t('Neu laden'))));
});
