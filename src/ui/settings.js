// Einstellungen: Name, Schlüssel, Galerie, Darstellung, Server, Blockierte, Installation, Abmelden.
import { confirmSheet, copyText, h, icon, iconBtn, sheet, toast } from './dom.js';
import { galleryChanged, guard, live, page, section, topBar, unlockGallery } from './parts.js';

// Der Browser bietet die Installation früh an, meist bevor jemand die Einstellungen öffnet.
let installPrompt = null, onInstallable = () => {};
globalThis.addEventListener?.('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; onInstallable(); });
globalThis.addEventListener?.('appinstalled', () => { installPrompt = null; onInstallable(); });

export function render(root, _params, ctx) {
  const { m, platform } = ctx;
  const boxes = Object.fromEntries(['gallery', 'relays', 'blossom', 'blocked', 'install', 'native'].map(id => [id, h('div', { class: 'stack' })]));

  const name = h('input', { class: 'input', maxLength: 60, required: true, autocomplete: 'nickname', value: m.me.name, 'aria-label': 'Mein Name' });
  const save = h('button', { class: 'btn', disabled: true }, 'Speichern');
  name.addEventListener('input', () => { save.disabled = !name.value.trim() || name.value.trim() === m.me.name; });

  const toggle = (key, label, hint) => {
    const box = h('input', { type: 'checkbox', role: 'switch', checked: !!m.settings[key], onchange: () => m.setSettings({ [key]: box.checked }).catch(e => toast(e.message)) });
    return h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, label, h('span', { class: 'block muted small' }, hint)), box);
  };
  const quality = platform.QUALITIES.map(q => h('label', { class: 'row pick' },
    h('span', { class: 'grow' }, q.label, h('span', { class: 'block muted small' }, q.hint)),
    h('input', { type: 'radio', name: 'quality', checked: m.settings.imageQuality === q.id, onchange: () => m.setSettings({ imageQuality: q.id }).catch(e => toast(e.message)) }), h('span', { class: 'tick' }, icon('check'))));

  root.append(topBar(ctx, 'Einstellungen'), page(
    section('Mein Name', h('p', { class: 'muted small' }, 'Nur deine Kontakte und Gruppen sehen ihn.'), h('form', { class: 'inline', onsubmit: guard(async () => { await m.setName(name.value); name.value = m.me.name; save.disabled = true; toast('Name gespeichert'); }) }, name, save)),
    section('Mein Schlüssel', h('p', { class: 'muted small' }, 'Der geheime Schlüssel ist dein Konto. Mit ihm meldest du dich auf weiteren Geräten an, Kontakte und Gruppen kommen dann von selbst. Ohne ihn kommst du nicht mehr hinein, und niemand kann ihn ersetzen.'),
      h('div', { class: 'rows' },
        h('button', { class: 'row', onclick: () => showSecret(m) }, icon('key'), h('span', { class: 'grow' }, 'Geheimen Schlüssel sichern')))),
    platform.native && section('Bluetooth und Hintergrund', boxes.native),
    section('Galerie', boxes.gallery),
    section('Darstellung', h('div', { class: 'rows' },
      toggle('plainStyles', 'Alles in klarer Schrift', 'Zeigt Nachrichten anderer ohne ihre Schriftstile.'),
      toggle('emoticons', 'Emoticons umwandeln', 'Macht aus :) beim Schreiben ein Emoji.'))),
    section('Privatsphäre', h('div', { class: 'rows' },
      toggle('receipts', 'Lesebestätigungen', 'Ihr seht gegenseitig, wenn eine Nachricht gelesen ist. Ausgeschaltet siehst du es auch bei anderen nicht. Gilt auf allen deinen Geräten.'),
      toggle('typing', '„Tippt gerade“', 'Ihr seht gegenseitig, wenn jemand schreibt. Das wird nirgends gespeichert.'))),
    section('Bildqualität beim Senden', h('div', { class: 'rows' }, quality), h('p', { class: 'muted small' }, 'Beim Verschicken kannst du sie für jedes Bild ändern.')),
    !platform.native && section('App installieren', boxes.install),
    section('Relays', h('p', { class: 'muted small' }, 'Über diese Server laufen deine Nachrichten, verschlüsselt, ohne Absender und ohne deinen Namen. Nur deine IP-Adresse sehen sie. Entfernst du ein Relay, liest Accanto dort noch 30 Tage mit, damit nichts verloren geht.'), boxes.relays, adder('relays', 'wss://…', 'Relay hinzufügen')),
    section('Datei-Server', h('p', { class: 'muted small' }, 'Hier liegen verschlüsselte Bilder, Aufnahmen und Dateien. Viele öffentliche Server nehmen keine verschlüsselten Dateien an.'), boxes.blossom, adder('blossom', 'https://…', 'Datei-Server hinzufügen')),
    boxes.blocked,
    h('div', { class: 'rows' }, h('button', { class: 'row danger', onclick: () => logout(ctx) }, icon('logout'), h('span', { class: 'grow' }, 'Abmelden')))));

  function adder(key, placeholder, label) {
    const field = h('input', { class: 'input', required: true, placeholder, 'aria-label': label, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', inputmode: 'url' });
    return h('form', { class: 'inline', onsubmit: guard(async () => {
      const address = field.value.trim().replace(/^\w+:\/\//, ''), secure = !/^(ws|http):/.test(field.value.trim()) || /^localhost(:|\/|$)/.test(address);
      if (!secure || !/^[a-z0-9.-]+(:\d+)?(\/\S*)?$/i.test(address)) throw new Error(`Diese Adresse passt nicht. Sie beginnt mit ${placeholder.slice(0, -1)}`);
      await m.setSettings({ [key]: [...m.settings[key], key === 'relays' && !/^wss?:/.test(field.value.trim()) ? `wss://${address}` : field.value] });
      field.value = '';
    }) }, field, h('button', { class: 'btn' }, 'Hinzufügen'));
  }
  const server = (key, url, status) => h('div', { class: 'row server' }, status, h('span', { class: 'grow address' }, url.replace(/^(wss|https):\/\//, '')),
    m.settings[key].length > 1 && iconBtn('close', `${url} entfernen`, guard(() => m.setSettings({ [key]: m.settings[key].filter(x => x !== url) }))));
  function drawServers() {
    boxes.relays.replaceChildren(h('div', { class: 'rows' }, m.relays().map(r => server('relays', r.url, h('span', { class: `dot ${r.connected ? 'on' : ''}`, role: 'img', 'aria-label': r.connected ? 'Verbunden' : 'Nicht verbunden', title: r.connected ? 'Verbunden' : 'Nicht verbunden' })))));
    boxes.blossom.replaceChildren(h('div', { class: 'rows' }, m.settings.blossom.map(url => server('blossom', url))));
  }
  function drawBlocked() {
    const list = m.blocked();
    boxes.blocked.hidden = !list.length;
    boxes.blocked.replaceChildren(section('Blockiert', h('div', { class: 'rows' }, list.map(c => h('div', { class: 'member' }, h('a', { class: 'row', href: `#/contact/${c.id}` }, h('span', { class: 'grow ellipsis' }, m.displayName(c.id))),
      h('button', { class: 'btn small', onclick: guard(() => m.unblock(c.id)) }, 'Entsperren'))))));
  }

  function drawNative() {
    const { native } = platform, { state } = native.radio, on = m.settings.near;
    const change = (key, label, hint, run) => { const box = h('input', { type: 'checkbox', role: 'switch', checked: !!m.settings[key], onchange: async () => { try { await run(box.checked); } catch (e) { toast(e.message); } drawNative(); } }); return h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, label, h('span', { class: 'block muted small' }, hint)), box); };
    boxes.native.replaceChildren(h('div', { class: 'rows' },
      change('near', 'Über Bluetooth chatten', 'Seid ihr nah beieinander, gehen Nachrichten direkt von Handy zu Handy, auch ohne Internet. Fremde sehen nur eine Zufallszahl, die alle 15 Minuten wechselt.', async want => {
        if (want && !await native.radio.permit()) throw new Error('Dafür braucht Accanto Bluetooth. Schalte es ein und erlaube es.');
        await m.setSettings({ near: want });
      }),
      change('background', 'Im Hintergrund erreichbar', 'Accanto läuft weiter, wenn du es schließt, und meldet neue Nachrichten. Das kostet etwas Akku, und Android zeigt dafür dauerhaft einen Hinweis.', async want => { if (want) await native.allowNotify(); await native.background(want); await m.setSettings({ background: want }); })),
      on && ['off', 'denied', 'unsupported'].includes(state) ? h('p', { class: 'danger small' }, { off: 'Bluetooth ist ausgeschaltet.', denied: 'Accanto darf Bluetooth nicht benutzen.', unsupported: 'Dieses Gerät kann kein Bluetooth, wie Accanto es braucht.' }[state]) : '');
  }
  async function drawGallery() {
    if (platform.gallery.own) return boxes.gallery.replaceChildren(h('p', { class: 'state-ok' }, icon('check'), 'Bilder von deinen Kontakten landen in deiner Galerie, im Album „Accanto“.'));
    const { gallery } = platform, state = await gallery.state();
    const choose = label => h('button', { class: 'btn wide', onclick: guard(async () => { if (await gallery.choose()) { ctx.saveOpenImages(); toast('Empfangene Bilder landen jetzt in deiner Galerie'); } galleryChanged(); }) }, icon('image'), label);
    const say = text => h('p', { class: 'muted small' }, text);
    boxes.gallery.replaceChildren(...{
      unsupported: () => [say('Dieser Browser lässt Webseiten nicht von selbst in die Galerie speichern. Öffne ein Bild und tippe auf „Sichern“, um es zu behalten.')],
      none: () => [say('Bilder von deinen Kontakten können direkt in einem Ordner deines Geräts landen, zum Beispiel „Bilder/Accanto“. Leg ihn im nächsten Schritt an und wähle ihn aus.'), choose('Ordner wählen')],
      locked: () => [say('Der Browser hat die Freigabe für deinen Ordner vergessen.'), h('button', { class: 'btn primary wide', onclick: guard(() => unlockGallery(ctx)) }, 'Wieder freigeben'), choose('Anderen Ordner wählen')],
      ready: () => [h('p', { class: 'state-ok' }, icon('check'), 'Bilder von deinen Kontakten landen in deinem Ordner.'), choose('Anderen Ordner wählen')],
    }[state]());
  }

  function drawInstall() {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const say = text => h('p', { class: 'muted small' }, text);
    boxes.install.replaceChildren(...(matchMedia('(display-mode: standalone)').matches || navigator.standalone ? [h('p', { class: 'state-ok' }, icon('check'), 'Accanto ist auf diesem Gerät installiert.')]
      : installPrompt ? [say('Dann startet Accanto vom Startbildschirm wie jede andere App.'), h('button', { class: 'btn wide', onclick: guard(async () => { await installPrompt.prompt(); installPrompt = null; drawInstall(); }) }, icon('download'), 'Zum Startbildschirm hinzufügen')]
        : ios ? [say('Tippe in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Das lohnt sich: Safari löscht die Daten von Webseiten, die du länger nicht besuchst. Melde dich in der installierten App mit deinem geheimen Schlüssel an.')]
          : [say('Öffne das Menü deines Browsers und wähle „App installieren“ oder „Zum Startbildschirm hinzufügen“.')]));
  }

  drawServers(); drawBlocked(); drawGallery(); drawInstall();
  if (platform.native) { drawNative(); platform.native.radio.onstate = drawNative; }
  onInstallable = drawInstall;
  window.addEventListener('gallerychange', drawGallery);
  const offs = [live(ctx, ['relays', 'settings'], drawServers), live(ctx, ['contacts'], drawBlocked)];
  return () => { offs.forEach(off => off()); onInstallable = () => {}; if (platform.native) platform.native.radio.onstate = null; window.removeEventListener('gallerychange', drawGallery); };
}

async function showSecret(m) {
  if (!await confirmSheet({ title: 'Geheimen Schlüssel zeigen?', text: 'Wer ihn hat, kann alles lesen und in deinem Namen schreiben. Achte darauf, dass dir niemand zusieht.', ok: 'Schlüssel zeigen' })) return;
  sheet(h('div', { class: 'stack' }, h('p', { class: 'secret mono' }, m.me.nsec),
    h('button', { class: 'btn primary wide', onclick: () => copyText(m.me.nsec, 'Geheimer Schlüssel kopiert') }, icon('copy'), 'Kopieren'),
    h('p', { class: 'muted small' }, 'Am besten hebst du ihn in einem Passwort-Manager auf. Schick ihn niemandem, auch nicht dem Support einer App.')), { title: 'Dein geheimer Schlüssel' });
}

function logout(ctx) {
  const { m } = ctx;
  const s = sheet(h('div', { class: 'stack' },
    h('p', {}, 'Kontakte und Verlauf werden von diesem Gerät gelöscht. Mit deinem geheimen Schlüssel holst du sie wieder, soweit sie noch auf den Servern liegen. Ohne deinen geheimen Schlüssel ist das Konto danach für immer verloren.'),
    h('button', { class: 'btn primary wide', onclick: () => { s.close(); showSecret(m); } }, icon('key'), 'Erst Schlüssel sichern'),
    h('button', { class: 'btn danger wide', onclick: async () => {
      s.close();
      if (!await confirmSheet({ title: 'Wirklich abmelden?', text: 'Hast du deinen geheimen Schlüssel gesichert? Das lässt sich nicht rückgängig machen.', ok: 'Ja, abmelden und löschen', danger: true })) return;
      ctx.go('', { replace: true });
      await m.logout();
    } }, 'Schlüssel ist gesichert, abmelden')), { title: 'Abmelden' });
}
