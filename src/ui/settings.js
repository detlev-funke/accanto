// Einstellungen: eine kurze Übersicht mit dem Stand jedes Bereichs, dahinter je eine Seite. Name und Bilder stehen im Profil (profile.js), alles über Accanto in about.js.
import { h, icon, toast } from './dom.js';
import { appFits, chooseApp } from './in-app.js';
import { keysPage } from './keys.js';
import { t, tn } from './lang.js';
import { lookName, pickLook } from './look.js';
import { symbolPicker } from './symbol.js';
import { updateButton, updateState, watchUpdates } from './update.js';
import { galleryChanged, guard, langName, live, page, pickLang, section, settingToggle, topBar, unlockGallery } from './parts.js';
import { keepName, serversPage } from './servers.js';

// Der Browser bietet die Installation früh an, meist bevor jemand die Einstellungen öffnet.
let installPrompt = null, onInstallable = () => {};
globalThis.addEventListener?.('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; onInstallable(); });
globalThis.addEventListener?.('appinstalled', () => { installPrompt = null; onInstallable(); });
const standalone = () => matchMedia('(display-mode: standalone)').matches || !!navigator.standalone;
const trouble = state => ({ off: t('Bluetooth ist ausgeschaltet.'), denied: t('Accanto darf Bluetooth nicht benutzen.'), unsupported: t('Dieses Gerät kann kein Bluetooth, wie Accanto es braucht.') })[state];

/** Adresse → { icon, title, shown: gibt es das hier?, later: steht das erst kurz nach dem Start fest?, now: Stand in einer Zeile, page: ctx → { body, off } } */
const PARTS = {
  keys: { icon: 'key', title: () => t('Schlüssel und Sicherung'), now: ({ m }) => m.devices ? t('Auf mehreren Geräten') : t('Nur auf diesem Gerät'), page: keysPage },
  notes: { icon: 'bell', title: () => t('Benachrichtigungen'), shown: ({ platform }) => !!platform.native, now: ({ m: { settings: s } }) => !s.notes ? t('Aus') : s.noteText ? t('An, mit Text') : t('An, ohne Text'), page: notesPage },
  near: { icon: 'near', title: ({ platform }) => platform.native.staysAwake ? t('Bluetooth und Hintergrund') : t('Bluetooth'), shown: ({ platform }) => !!platform.native, now: nearNow, page: nearPage },
  privacy: { icon: 'lock', title: () => t('Privatsphäre'), now: ({ m }) => m.settings.receipts ? t('Lesebestätigungen an') : t('Lesebestätigungen aus'), page: privacyPage },
  look: { icon: 'style', title: () => t('Aussehen und Sprache'), now: () => `${lookName()}, ${langName()}`, page: lookPage },
  images: { icon: 'image', title: () => t('Bilder'), now: imagesNow, page: imagesPage },
  servers: { icon: 'globe', title: () => t('Server'), now: ({ m }) => { const all = m.relays(); return all.some(r => r.connected) ? `${tn(all.length, '{n} Relay', '{n} Relays')}, ${keepName(m.settings.keep)}` : t('Nicht verbunden'); }, page: serversPage },
  install: { icon: 'download', title: () => t('App installieren'), shown: ({ platform }) => !platform.native && !standalone(), now: ({ platform }) => appFits(platform) ? t('Für Android oder als Webseite') : t('Startet dann vom Startbildschirm'), page: installPage },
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
  root.append(topBar(ctx, t('Einstellungen')), page(h('div', { class: 'rows' }, rows.map(row => row.el))));
  draw(); onInstallable = draw;
  window.addEventListener('gallerychange', draw);
  const offs = [live(ctx, ['settings', 'relays', 'account'], draw), native && native.radio.watch(draw), native && watchUpdates(draw)];
  return () => { offs.forEach(off => off && off()); onInstallable = () => {}; window.removeEventListener('gallerychange', draw); };
}

function notesPage({ m, platform }) {
  const toggle = settingToggle(m);
  return { body: [h('div', { class: 'rows' },
    toggle('notes', t('Neues melden'), t('Einzelne Chats kannst du beim Kontakt oder in der Gruppe stummschalten.'), on => on && platform.native.allowNotify()),
    toggle('noteText', t('Text in der Meldung zeigen'), t('Ausgeschaltet steht dort nur, von wem etwas kam.')),
    toggle('noteNew', t('Neue Leute in der Nähe'), t('Meldet sich, wenn jemand auftaucht, während du sichtbar bist und die App im Hintergrund läuft.')))] };
}

function nearNow({ m: { settings: s }, platform: { native } }) {
  const why = s.near && trouble(native.radio.state);
  if (why || !native.staysAwake) return why || (s.near ? t('An') : t('Aus'));
  return s.near ? s.background ? t('Beides an') : t('Nur Bluetooth an') : s.background ? t('Nur Hintergrund an') : t('Beides aus');
}
function nearPage(ctx) {
  const { m, platform } = ctx, box = h('div', { class: 'stack' });
  function drawNative() {
    const { native } = platform, { state } = native.radio, on = m.settings.near;
    const change = (key, label, hint, run) => { const box = h('input', { type: 'checkbox', role: 'switch', checked: !!m.settings[key], onchange: async () => { try { await run(box.checked); } catch (e) { toast(t(e.message)); } drawNative(); } }); return h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, label, h('span', { class: 'block muted small' }, hint)), box); };
    box.replaceChildren(h('div', { class: 'rows' },
      change('near', t('Über Bluetooth chatten'), t('Seid ihr nah beieinander, gehen Nachrichten direkt von Handy zu Handy, auch ohne Internet. Fremde sehen nur eine Zufallszahl, die etwa alle 15 Minuten wechselt.'), async want => {
        if (want && !await native.radio.permit()) throw new Error(t('Dafür braucht Accanto Bluetooth. Schalte es ein und erlaube es.'));
        await m.setSettings({ near: want });
      }),
      native.staysAwake && change('background', t('Im Hintergrund erreichbar'), t('Accanto läuft weiter, wenn du es schließt, und meldet neue Nachrichten. Das kostet etwas Akku, und Android zeigt dafür dauerhaft einen Hinweis.'), async want => { if (want) await native.allowNotify(); await native.background(want); await m.setSettings({ background: want }); }) || ''),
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
    blocked.replaceChildren(section(t('Blockiert'), h('div', { class: 'rows' }, list.map(c => h('div', { class: 'member' }, h('a', { class: 'row', href: `#/contact/${c.id}` }, h('span', { class: 'grow ellipsis' }, m.displayName(c.id))),
      h('button', { class: 'btn small', onclick: guard(() => m.unblock(c.id)) }, t('Entsperren')))))));
  }

  drawBlocked();
  return { off: live(ctx, ['contacts'], drawBlocked), body: [h('div', { class: 'rows' },
      toggle('receipts', t('Lesebestätigungen'), t('Ihr seht gegenseitig, wenn eine Nachricht gelesen ist. Ausgeschaltet siehst du es auch bei anderen nicht. Gilt auf allen deinen Geräten.')),
      toggle('typing', t('„Tippt gerade“'), t('Ihr seht gegenseitig, wenn jemand schreibt. Das wird nirgends gespeichert.')),
      toggle('distance', t('Entfernung anzeigen'), t('Nutzt deinen groben Ort nur auf diesem Gerät, wenn Kontakte ihren mit dir teilen. Ob du deinen teilst, entscheidest du bei jedem Kontakt einzeln.')),
      platform.native?.staysAwake && toggle('shareChats', t('Letzte Chats beim Teilen'), t('Teilst du etwas aus einer anderen App, stehen deine vier letzten Chats gleich mit im Menü. Android kennt dafür ihre Namen und Bilder.'))), blocked] };
}

function lookPage(ctx) {
  const { m, platform } = ctx, toggle = settingToggle(m), looks = h('span', { class: 'block muted small' }, lookName());
  return { body: [h('div', { class: 'rows' },
      h('button', { class: 'row', onclick: pickLang }, icon('globe'), h('span', { class: 'grow' }, t('Sprache'), h('span', { class: 'block muted small' }, langName()))),
      h('button', { class: 'row', onclick: () => pickLook(ctx, () => { looks.textContent = lookName(); }) }, icon('moon'), h('span', { class: 'grow' }, t('Hell oder dunkel'), looks)),
      h('div', { class: 'symbol-row' }, h('span', { class: 'block' }, t('Farbe des Symbols'), h('span', { class: 'block muted small' }, platform.native ? t('So zeigt sich Accanto auf deinem Startbildschirm.') : t('Ist Accanto schon auf deinem Startbildschirm, kann dort das alte Symbol bleiben.'))), symbolPicker(platform)),
      toggle('plainStyles', t('Alles in klarer Schrift'), t('Zeigt Nachrichten ohne ihre Schriftstile. Ein gewähltes Gefühl steht dann kursiv davor.')),
      toggle('emoticons', t('Emoticons umwandeln'), t('Macht aus :) beim Schreiben ein Emoji.')))] };
}

async function imagesNow({ m, platform }) {
  const quality = t(platform.QUALITIES.find(q => q.id === m.settings.imageQuality)?.label ?? ''), state = platform.gallery.own ? 'ready' : await platform.gallery.state();
  return state === 'unsupported' ? quality : state === 'ready' ? t('{quality}, Galerie verbunden', { quality }) : t('{quality}, Galerie nicht verbunden', { quality });
}
function imagesPage(ctx) {
  const { m, platform } = ctx, box = h('div', { class: 'stack' });
  const quality = platform.QUALITIES.map(q => h('label', { class: 'row pick' },
    h('span', { class: 'grow' }, t(q.label), h('span', { class: 'block muted small' }, t(q.hint))),
    h('input', { type: 'radio', name: 'quality', checked: m.settings.imageQuality === q.id, onchange: () => m.setSettings({ imageQuality: q.id }).catch(e => toast(t(e.message))) }), h('span', { class: 'tick' }, icon('check'))));

  async function drawGallery() {
    if (platform.gallery.own) return box.replaceChildren(h('p', { class: 'state-ok' }, icon('check'), t('Bilder von deinen Kontakten landen in deiner Galerie, im Album „Accanto“.')));
    const { gallery } = platform, state = await gallery.state();
    const choose = label => h('button', { class: 'btn wide', onclick: guard(async () => { if (await gallery.choose()) { ctx.saveOpenImages(); toast(t('Empfangene Bilder landen jetzt in deiner Galerie')); } galleryChanged(); }) }, icon('image'), label);
    const say = text => h('p', { class: 'muted small' }, text);
    box.replaceChildren(...{
      unsupported: () => [say(t('Dieser Browser lässt Webseiten nicht von selbst in die Galerie speichern. Öffne ein Bild und tippe auf „Sichern“, um es zu behalten.'))],
      none: () => [say(t('Bilder von deinen Kontakten können direkt in einem Ordner deines Geräts landen, zum Beispiel „Bilder/Accanto“. Leg ihn im nächsten Schritt an und wähle ihn aus.')), choose(t('Ordner wählen'))],
      locked: () => [say(t('Der Browser hat die Freigabe für deinen Ordner vergessen.')), h('button', { class: 'btn primary wide', onclick: guard(() => unlockGallery(ctx)) }, t('Wieder freigeben')), choose(t('Anderen Ordner wählen'))],
      ready: () => [h('p', { class: 'state-ok' }, icon('check'), t('Bilder von deinen Kontakten landen in deinem Ordner.')), choose(t('Anderen Ordner wählen'))],
    }[state]());
  }

  drawGallery();
  window.addEventListener('gallerychange', drawGallery);
  return { off: () => window.removeEventListener('gallerychange', drawGallery), body: [
    section(t('Galerie'), box),
    section(t('Bildqualität beim Senden'), h('div', { class: 'rows' }, quality), h('p', { class: 'muted small' }, t('Beim Verschicken kannst du sie für jedes Bild ändern.')))] };
}

function installPage(ctx) {
  const { platform } = ctx, box = h('div', { class: 'stack' });
  function drawInstall() {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const say = text => h('p', { class: 'muted small' }, text);
    const app = appFits(platform) ? [say(t('Die Android-App meldet neue Nachrichten im Hintergrund und kann Bluetooth-Chat.')), h('button', { class: 'btn wide', onclick: () => chooseApp(ctx) }, icon('download'), t('Android-App'))] : [];
    box.replaceChildren(...app, ...(standalone() ? [h('p', { class: 'state-ok' }, icon('check'), t('Accanto ist auf diesem Gerät installiert.'))]
      : installPrompt ? [say(t('Dann startet Accanto vom Startbildschirm wie jede andere App.')), h('button', { class: 'btn wide', onclick: guard(async () => { await installPrompt.prompt(); installPrompt = null; drawInstall(); }) }, icon('download'), t('Zum Startbildschirm hinzufügen'))]
        : ios ? [say(t('Tippe in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Das lohnt sich: Safari löscht die Daten von Webseiten, die du länger nicht besuchst. Melde dich in der installierten App mit deinem geheimen Schlüssel an.'))]
          : [say(t('Öffne das Menü deines Browsers und wähle „App installieren“ oder „Zum Startbildschirm hinzufügen“.'))]));
  }
  drawInstall(); onInstallable = drawInstall;
  return { body: [box], off: () => { onInstallable = () => {}; } };
}

function updatesPage(ctx) {
  const toggle = settingToggle(ctx.m), update = updateButton(ctx);
  return { body: [h('div', { class: 'rows' }, toggle('updates', t('Nach Updates sehen'), t('Accanto fragt dafür höchstens einmal am Tag bei GitHub nach. Installiert wird nur, was du bestätigst.')), update.el)], off: update.off };
}
