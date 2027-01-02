// Settings: a short overview with the state of each section, behind it one page each. Name and pictures are in the profile (profile.js), everything about Accanto in about.js.
import { h, icon, toast } from './dom.js';
import { appFits, chooseApp, onWindows } from './in-app.js';
import { render as about } from './about.js';
import { settingSearch } from './find-setting.js';
import { keysPage } from './keys.js';
import { t, tk, tn } from './lang.js';
import { lockSection } from './lock-settings.js';
import { lookName, pickLook } from './look.js';
import { symbolPicker } from './symbol.js';
import { updateButton, updateState, watchUpdates } from './update.js';
import { galleryChanged, guard, langSelect, live, page, section, settingToggle, topBar, unlockGallery } from './parts.js';
import { deskNow, deskOffer, deskPage } from './desk.js';
import { render as profile } from './profile.js';
import { bridgesNow, bridgesPage, bridgesShown } from './bridge.js';
import { modulesNow, modulesPage } from './modules.js';
import { quietPart } from './state.js';
import { reachPart, reachState, setBackground } from './reach.js';
import { keepName, serversPage } from './servers.js';
import { vibrationPart } from './vibration.js';

const LANGUAGE = tk('Language'); // also found by its English name, for whoever can’t read the one that is set
// The browser offers installation early, usually before anyone opens the settings.
let installPrompt = null, onInstallable = () => {};
globalThis.addEventListener?.('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; onInstallable(); });
globalThis.addEventListener?.('appinstalled', () => { installPrompt = null; onInstallable(); });
const standalone = () => matchMedia('(display-mode: standalone)').matches || !!navigator.standalone;
const trouble = state => ({ off: t('Bluetooth is off.'), denied: t('Accanto isn’t allowed to use Bluetooth.'), unsupported: t('This device doesn’t have the kind of Bluetooth Accanto needs.') })[state];

/** Address → { icon, title, shown: does it exist here?, later: is that only certain shortly after the start?, now: state in one line, page: ctx → { body, off } } */
const PARTS = {
  keys: { icon: 'key', title: () => t('Key and backup'), now: ({ m }) => m.devices ? t('On several devices') : t('Only on this device'), page: keysPage },
  notes: { icon: 'bell', title: () => t('Notifications'), shown: ({ platform }) => !!(platform.native ?? platform.desk), now: async ctx => !ctx.m.settings.notes ? t('Off') : await reachState(ctx) || (ctx.m.settings.noteText ? t('On, with text') : t('On, without text')), page: notesPage },
  desk: { icon: 'screen', title: () => t('On this computer'), shown: ({ platform }) => !!platform.desk, now: deskNow, page: deskPage },
  near: { icon: 'near', title: ({ platform }) => platform.native.staysAwake ? t('Bluetooth and background') : t('Bluetooth'), shown: ctx => !!ctx.platform.native && ctx.radio, now: nearNow, page: nearPage },
  privacy: { icon: 'lock', title: () => t('Privacy|Settings'), now: ({ m }) => m.settings.receipts ? t('Read receipts on') : t('Read receipts off'), page: privacyPage },
  modules: { icon: 'modules', title: () => t('Modules'), now: modulesNow, page: modulesPage },
  bridges: { icon: 'link', title: () => t('Connections'), shown: bridgesShown, now: bridgesNow, page: bridgesPage },
  look: { icon: 'style', title: () => t('Look'), now: () => lookName(), page: lookPage },
  images: { icon: 'image', title: () => t('Photos'), now: imagesNow, page: imagesPage },
  servers: { icon: 'globe', title: () => t('Servers'), now: ({ m }) => { const all = m.relays(); return all.some(r => r.connected) ? `${tn(all.length, '{n} relay', '{n} relays')}, ${keepName(m.settings.keep)}` : t('Not connected'); }, page: serversPage },
  install: { icon: 'download', title: () => t('Install the app'), shown: ({ platform }) => !platform.native && !platform.desk && !standalone(), now: ({ platform }) => appFits(platform) ? t('For Android or as a web app') : onWindows() ? t('For Windows or as a web app') : t('Then opens from your home screen'), page: installPage },
  updates: { icon: 'download', title: () => t('Updates'), shown: ({ platform: { native } }) => !!(native?.staysAwake && native.updates), later: ({ platform: { native } }) => !!native?.staysAwake, now: ({ platform }) => updateState(platform.native), page: updatesPage },
};

export function render(root, { part }, ctx) {
  const at = PARTS[part];
  if (!at || at.shown && !at.shown(ctx) && !at.later?.(ctx)) return overview(root, ctx);
  const { body, off } = at.page(ctx);
  root.append(topBar(ctx, at.title(ctx)), page(...body));
  return off;
}

function overview(root, ctx) {
  const { m, platform: { native } } = ctx;
  const rows = Object.entries(PARTS).map(([id, part]) => {
    const now = h('span', { class: 'block muted small' }), el = h('a', { class: 'row', href: `#/settings/${id}` }, icon(part.icon), h('span', { class: 'grow' }), icon('next'));
    return { el, async draw() {
      el.hidden = !!part.shown && !part.shown(ctx);
      if (el.hidden) return;
      if (!now.isConnected) el.querySelector('.grow').replaceChildren(part.title(ctx), now);
      now.textContent = await part.now(ctx);
    } };
  });
  const draw = () => { if (m.me) for (const row of rows) row.draw(); };
  const lang = langSelect(), rest = h('div', { class: 'stack' }, lang, h('div', { class: 'rows' }, rows.map(row => row.el))), whole = render => () => { const box = h('div'); return { off: render(box, {}, ctx), body: [box] }; };
  // People also look here for what is in the profile and under “About Accanto”
  const search = settingSearch(ctx, { rest, built: () => { onInstallable = draw; }, pages: () => [{ icon: 'globe', title: t(LANGUAGE), hint: LANGUAGE, here: lang }, ...Object.entries(PARTS).filter(([, part]) => !part.shown || part.shown(ctx)).map(([id, part]) => ({ path: `settings/${id}`, icon: part.icon, title: part.title(ctx), build: () => part.page(ctx) })),
    { path: 'profile', icon: 'user', title: t('My profile'), build: whole(profile) }, { path: 'about', icon: 'info', title: t('About Accanto'), build: whole(about) }] });
  root.append(topBar(ctx, t('Settings')), page(search.el, rest));
  draw(); onInstallable = draw;
  window.addEventListener('gallerychange', draw);
  const offs = [live(ctx, ['settings', 'relays', 'account'], draw), native && native.radio.watch(draw), native && watchUpdates(draw)];
  return () => { offs.forEach(off => off && off()); search.off(); onInstallable = () => {}; window.removeEventListener('gallerychange', draw); };
}

function notesPage(ctx) {
  const { m, platform } = ctx, toggle = settingToggle(m), reach = reachPart(ctx), awake = platform.native?.staysAwake, background = awake && backgroundToggle(ctx), buzz = awake && vibrationPart(ctx), quiet = quietPart(ctx);
  const off = live(ctx, ['settings'], () => background?.draw?.()); // can also be turned off in Android's ongoing notification
  return { body: [h('div', { class: 'rows' },
    toggle('notes', t('Notify me about new things'), t('You can mute single chats on the contact or group page.'), on => on && platform.native?.allowNotify()),
    background?.el,
    toggle('noteText', t('Show text in notifications'), t('When off, they only say who it came from.')),
    platform.native && ctx.radio && m.uses('meet') && toggle('noteNew', t('New people nearby'), t('Lets you know when someone turns up while you’re visible and the app is in the background.'))), quiet.el, reach.el, buzz?.el], off: () => { off(); quiet.off(); reach.off(); buzz?.off(); } };
}

/** The switch falls back if it did not work. */
function backgroundToggle(ctx) {
  const box = h('input', { type: 'checkbox', role: 'switch', checked: ctx.m.settings.background, onchange: () => setBackground(ctx, box.checked).catch(e => { box.checked = ctx.m.settings.background; toast(t(e.message)); }) });
  const el = h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Reachable in the background'), h('span', { class: 'block muted small' }, t('Accanto keeps running when you close it and tells you about new messages. It uses a little battery, and Android shows a permanent notice for it.'))), box);
  return { el, draw() { box.checked = ctx.m.settings.background; } };
}

function nearNow({ m: { settings: s }, platform: { native } }) {
  const why = s.near && trouble(native.radio.state);
  if (why || !native.staysAwake) return why || (s.near ? t('On') : t('Off'));
  return s.near ? s.background ? t('Both on') : t('Only Bluetooth on') : s.background ? t('Only background on') : t('Both off');
}
function nearPage(ctx) {
  const { m, platform } = ctx, box = h('div', { class: 'stack' });
  function drawNative() {
    const { native } = platform, { state } = native.radio, on = m.settings.near;
    const change = (key, label, hint, run) => { const box = h('input', { type: 'checkbox', role: 'switch', checked: !!m.settings[key], onchange: async () => { try { await run(box.checked); } catch (e) { toast(t(e.message)); } drawNative(); } }); return h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, label, h('span', { class: 'block muted small' }, hint)), box); };
    box.replaceChildren(h('div', { class: 'rows' },
      change('near', t('Chat over Bluetooth'), t('When you’re close together, messages go straight from phone to phone, even without internet. Strangers only see a random number that changes about every 15 minutes.'), async want => {
        if (want && !await native.radio.permit()) throw new Error(t('Accanto needs Bluetooth for this. Please turn it on and allow access.'));
        await m.setSettings({ near: want });
      }),
      on ? change('carry', t('Pass on for others'), t('Without internet, you carry sealed messages for each other until they arrive. Nobody can read them on the way.'), want => m.setSettings({ carry: want })) : '',
      native.staysAwake && backgroundToggle(ctx).el || ''),
      on && trouble(state) ? h('p', { class: 'danger small' }, trouble(state)) : '');
  }
  drawNative();
  const offs = [platform.native.radio.watch(drawNative), live(ctx, ['settings'], drawNative)];
  return { body: [box], off: () => offs.forEach(off => off && off()) };
}

function privacyPage(ctx) {
  const { m, platform } = ctx, toggle = settingToggle(m), blocked = h('div', { class: 'stack' });
  function drawBlocked() {
    const list = m.blocked();
    blocked.hidden = !list.length;
    blocked.replaceChildren(section(t('Blocked'), h('div', { class: 'rows' }, list.map(c => h('div', { class: 'member' }, h('a', { class: 'row', href: `#/contact/${c.id}` }, h('span', { class: 'grow ellipsis' }, m.displayName(c.id))),
      h('button', { class: 'btn small', onclick: guard(() => m.unblock(c.id)) }, t('Unblock')))))));
  }

  drawBlocked(); const locking = lockSection(ctx), off = live(ctx, ['contacts'], drawBlocked);
  return { off: () => { off(); locking.off(); }, body: [h('div', { class: 'rows' },
      toggle('receipts', t('Read receipts'), t('You both see when a message has been read. If you turn this off, you won’t see it from others either. Applies to all your devices.')),
      toggle('typing', t('“Typing”'), t('You both see when the other is typing. This isn’t stored anywhere.')),
      toggle('online', t('Show when you’re online'), t('Your contacts see when you’re using Accanto and when you last did. If you turn this off, you won’t see it from them either. You can set it differently for each contact.')),
      toggle('distance', t('Show distance'), t('Uses your rough location on this device only, when contacts share theirs with you. You decide for each contact whether to share yours.')),
      platform.native?.staysAwake && ctx.main === ctx.self && toggle('shareChats', t('Recent chats when sharing'), t('When you share something from another app, your four most recent chats appear right in the menu. For this, Android knows their names and pictures.'))), locking.el, blocked] };
}

function lookPage(ctx) {
  const { m, platform } = ctx, toggle = settingToggle(m), looks = h('span', { class: 'block muted small' }, lookName());
  return { body: [h('div', { class: 'rows' },
      h('button', { class: 'row', onclick: () => pickLook(ctx, () => { looks.textContent = lookName(); }) }, icon('moon'), h('span', { class: 'grow' }, t('Light or dark'), looks)),
      h('div', { class: 'symbol-row' }, h('span', { class: 'block' }, t('Icon colour'), h('span', { class: 'block muted small' }, platform.native ? t('This is how Accanto looks on your home screen.') : t('If Accanto is already on your home screen, the old icon may stay there.'))), symbolPicker(platform)),
      toggle('plainStyles', t('Plain text everywhere'), t('Shows messages without their font styles. A chosen mood then appears in italics before the text.')),
      toggle('emoticons', t('Convert emoticons'), t('Turns :) into an emoji as you write.')))] };
}

async function imagesNow({ m, platform }) {
  const quality = t(platform.QUALITIES.find(q => q.id === m.settings.imageQuality)?.label ?? ''), state = platform.gallery.own ? 'ready' : await platform.gallery.state();
  return state === 'unsupported' ? quality : state === 'ready' ? t('{quality}, gallery connected', { quality }) : t('{quality}, gallery not connected', { quality });
}
function imagesPage(ctx) {
  const { m, platform } = ctx, box = h('div', { class: 'stack' });
  const quality = platform.QUALITIES.map(q => h('label', { class: 'row pick' },
    h('span', { class: 'grow' }, t(q.label), h('span', { class: 'block muted small' }, t(q.hint))),
    h('input', { type: 'radio', name: 'quality', checked: m.settings.imageQuality === q.id, onchange: () => m.setSettings({ imageQuality: q.id }).catch(e => toast(t(e.message))) }), h('span', { class: 'tick' }, icon('check'))));

  async function drawGallery() {
    if (platform.gallery.own) return box.replaceChildren(h('p', { class: 'state-ok' }, icon('check'), t('Photos from your contacts go to your gallery, in the “Accanto” album.')));
    const { gallery } = platform, state = await gallery.state();
    const choose = label => h('button', { class: 'btn wide', onclick: guard(async () => { if (await gallery.choose()) { ctx.saveOpenImages(); toast(t('Photos you receive now go to your gallery')); } galleryChanged(); }) }, icon('image'), label);
    const say = text => h('p', { class: 'muted small' }, text);
    box.replaceChildren(...{
      unsupported: () => [say(t('This browser doesn’t let websites save to your gallery on their own. Open a photo and tap “Save” to keep it.'))],
      none: () => [say(t('Photos from your contacts can go straight to a folder on your device, such as “Pictures/Accanto”. Create it in the next step and select it.')), choose(t('Choose folder'))],
      locked: () => [say(t('The browser has forgotten the permission for your folder.')), h('button', { class: 'btn primary wide', onclick: guard(() => unlockGallery(ctx)) }, t('Allow again')), choose(t('Choose another folder'))],
      ready: () => [h('p', { class: 'state-ok' }, icon('check'), t('Photos from your contacts go to your folder.')), choose(t('Choose another folder'))],
    }[state]());
  }

  drawGallery();
  window.addEventListener('gallerychange', drawGallery);
  return { off: () => window.removeEventListener('gallerychange', drawGallery), body: [
    section(t('Gallery'), box),
    section(t('Photo quality when sending'), h('div', { class: 'rows' }, quality), h('p', { class: 'muted small' }, t('You can change it for each photo as you send it.')))] };
}

function installPage(ctx) {
  const { platform } = ctx, box = h('div', { class: 'stack' });
  function drawInstall() {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const say = text => h('p', { class: 'muted small' }, text);
    const app = appFits(platform) ? [say(t('The Android app notifies you of new messages in the background and can do Bluetooth chat.')), h('button', { class: 'btn wide', onclick: () => chooseApp(ctx) }, icon('download'), t('Android app'))] : onWindows() ? deskOffer(ctx.m) : [];
    box.replaceChildren(...app, ...(standalone() ? [h('p', { class: 'state-ok' }, icon('check'), t('Accanto is installed on this device.'))]
      : installPrompt ? [say(t('Then you can open Accanto from your home screen like any other app.')), h('button', { class: 'btn wide', onclick: guard(async () => { await installPrompt.prompt(); installPrompt = null; drawInstall(); }) }, icon('download'), t('Add to home screen'))]
        : ios ? [say(t('In Safari, tap “Share” and then “Add to Home Screen”. It’s worth it: Safari deletes the data of websites you haven’t visited in a while. Then sign in to the installed app with your secret key.'))]
          : [say(t('Open your browser’s menu and choose “Install app” or “Add to home screen”.'))]));
  }
  drawInstall(); onInstallable = drawInstall;
  return { body: [box], off: () => { onInstallable = () => {}; } };
}

function updatesPage(ctx) {
  const toggle = settingToggle(ctx.main.m), update = updateButton(ctx);
  return { body: [h('div', { class: 'rows' }, toggle('updates', t('Check for updates'), t('Accanto asks GitHub at most once a day. Only what you confirm gets installed.')), update.el)], off: update.off };
}
