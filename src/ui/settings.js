// Einstellungen: Name und Bild, Schlüssel, Galerie, Darstellung, Sprache, Server, Blockierte, Installation, Abmelden.
import { KEEPS } from '../core/messenger.js';
import { openBackup } from './backup.js';
import { devicesSection } from './devices.js';
import { confirmSheet, copyText, h, icon, iconBtn, sheet, toast } from './dom.js';
import { myFace } from './faces.js';
import { appFits, chooseApp } from './in-app.js';
import { t } from './lang.js';
import { lookName, pickLook } from './look.js';
import { symbolPicker } from './symbol.js';
import { updateButton } from './update.js';
import { galleryChanged, guard, langName, live, page, pickLang, section, topBar, unlockGallery } from './parts.js';

// Der Browser bietet die Installation früh an, meist bevor jemand die Einstellungen öffnet.
let installPrompt = null, onInstallable = () => {};
globalThis.addEventListener?.('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; onInstallable(); });
globalThis.addEventListener?.('appinstalled', () => { installPrompt = null; onInstallable(); });

export function render(root, _params, ctx) {
  const { m, platform } = ctx;
  const boxes = Object.fromEntries(['gallery', 'relays', 'blossom', 'calls', 'blocked', 'install', 'native'].map(id => [id, h('div', { class: 'stack' })]));

  const name = h('input', { class: 'input', maxLength: 60, required: true, autocomplete: 'nickname', value: m.me.name, 'aria-label': t('Mein Name') });
  const save = h('button', { class: 'btn', disabled: true }, t('Speichern'));
  name.addEventListener('input', () => { save.disabled = !name.value.trim() || name.value.trim() === m.me.name; });

  const toggle = (key, label, hint, also) => {
    const box = h('input', { type: 'checkbox', role: 'switch', checked: !!m.settings[key], onchange: () => m.setSettings({ [key]: box.checked }).then(() => also?.(box.checked)).catch(e => toast(t(e.message))) });
    return h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, label, h('span', { class: 'block muted small' }, hint)), box);
  };
  const quality = platform.QUALITIES.map(q => h('label', { class: 'row pick' },
    h('span', { class: 'grow' }, t(q.label), h('span', { class: 'block muted small' }, t(q.hint))),
    h('input', { type: 'radio', name: 'quality', checked: m.settings.imageQuality === q.id, onchange: () => m.setSettings({ imageQuality: q.id }).catch(e => toast(t(e.message))) }), h('span', { class: 'tick' }, icon('check'))));

  const face = myFace(ctx), devices = devicesSection(ctx, () => showSecret(m)), keep = keepSection(ctx);
  const updates = h('div'), update = platform.native?.staysAwake && updateButton(ctx, on => { updates.hidden = !on; });
  if (update) updates.append(section(t('Updates'), h('div', { class: 'rows' }, toggle('updates', t('Nach Updates sehen'), t('Accanto fragt dafür höchstens einmal am Tag bei GitHub nach. Installiert wird nur, was du bestätigst.')), update.el)));
  const looks = h('span', { class: 'block muted small' }, lookName());
  root.append(topBar(ctx, t('Einstellungen')), page(
    section(t('Mein Profil'), h('p', { class: 'muted small' }, t('Deinen Namen sehen nur deine Kontakte und Gruppen. Deine Bilder sieht nur, wem du sie zeigst.')), h('form', { class: 'inline', onsubmit: guard(async () => { await m.setName(name.value); name.value = m.me.name; save.disabled = true; toast(t('Name gespeichert')); }) }, name, save), face.el,
      h('div', { class: 'rows' }, toggle('showPic', t('Neue Kontakte sehen meine Bilder'), t('Ausgeschaltet erfahren sie nur, dass es welche gibt, und du gibst sie jedem einzeln frei.')))),
    section(t('Dafür brenne ich'), h('div', { class: 'rows' }, h('a', { class: 'row', href: '#/favorites' }, icon('star'), h('span', { class: 'grow' }, t('Ansehen und ergänzen'), h('span', { class: 'block muted small' }, t('Was du gern tust und magst. Deine Kontakte können es sehen.'))), icon('next')))),
    section(t('Mein Schlüssel'), h('p', { class: 'muted small' }, t('Der geheime Schlüssel ist dein Zugang. Ohne ihn kommst du nicht mehr hinein, und niemand kann ihn ersetzen.')),
      h('div', { class: 'rows' },
        h('button', { class: 'row', onclick: () => showSecret(m) }, icon('key'), h('span', { class: 'grow' }, t('Geheimen Schlüssel sichern'))))),
    devices.el,
    section(t('Sicherung'), h('p', { class: 'muted small' }, t('Schlüssel, Kontakte, Verlauf und Einstellungen in einer Datei, mit einem Kennwort verschlüsselt. Bilder und Dateien sind nicht dabei.')),
      h('div', { class: 'rows' }, h('button', { class: 'row', onclick: () => openBackup(ctx) }, icon('download'), h('span', { class: 'grow' }, t('Alles in eine Datei sichern'))))),
    platform.native && section(t('Bluetooth und Hintergrund'), boxes.native),
    platform.native && section(t('Benachrichtigungen'), h('div', { class: 'rows' },
      toggle('notes', t('Neues melden'), t('Einzelne Chats kannst du beim Kontakt oder in der Gruppe stummschalten.'), on => on && platform.native.allowNotify()),
      toggle('noteText', t('Text in der Meldung zeigen'), t('Ausgeschaltet steht dort nur, von wem etwas kam.')),
      toggle('noteNew', t('Neue Leute in der Nähe'), t('Meldet sich, wenn jemand auftaucht, während du sichtbar bist und die App im Hintergrund läuft.')))),
    section(t('Galerie'), boxes.gallery),
    section(t('Darstellung'), h('div', { class: 'rows' },
      h('button', { class: 'row', onclick: pickLang }, icon('globe'), h('span', { class: 'grow' }, t('Sprache'), h('span', { class: 'block muted small' }, langName()))),
      h('button', { class: 'row', onclick: () => pickLook(ctx, () => { looks.textContent = lookName(); }) }, icon('moon'), h('span', { class: 'grow' }, t('Hell oder dunkel'), looks)),
      h('div', { class: 'symbol-row' }, h('span', { class: 'block' }, t('Farbe des Symbols'), h('span', { class: 'block muted small' }, platform.native ? t('So zeigt sich Accanto auf deinem Startbildschirm.') : t('Ist Accanto schon auf deinem Startbildschirm, kann dort das alte Symbol bleiben.'))), symbolPicker(platform)),
      toggle('plainStyles', t('Alles in klarer Schrift'), t('Zeigt Nachrichten anderer ohne ihre Schriftstile.')),
      toggle('emoticons', t('Emoticons umwandeln'), t('Macht aus :) beim Schreiben ein Emoji.')))),
    section(t('Privatsphäre'), h('div', { class: 'rows' },
      toggle('receipts', t('Lesebestätigungen'), t('Ihr seht gegenseitig, wenn eine Nachricht gelesen ist. Ausgeschaltet siehst du es auch bei anderen nicht. Gilt auf allen deinen Geräten.')),
      toggle('typing', t('„Tippt gerade“'), t('Ihr seht gegenseitig, wenn jemand schreibt. Das wird nirgends gespeichert.')),
      toggle('distance', t('Entfernung anzeigen'), t('Nutzt deinen groben Ort nur auf diesem Gerät, wenn Kontakte ihren mit dir teilen. Ob du deinen teilst, entscheidest du bei jedem Kontakt einzeln.')),
      platform.native?.staysAwake && toggle('shareChats', t('Letzte Chats beim Teilen'), t('Teilst du etwas aus einer anderen App, stehen deine vier letzten Chats gleich mit im Menü. Android kennt dafür ihre Namen und Bilder.')))),
    keep.el,
    section(t('Bildqualität beim Senden'), h('div', { class: 'rows' }, quality), h('p', { class: 'muted small' }, t('Beim Verschicken kannst du sie für jedes Bild ändern.'))),
    !platform.native && section(t('App installieren'), boxes.install),
    section(t('Relays'), h('p', { class: 'muted small' }, t('Über diese Server laufen deine Nachrichten, verschlüsselt, ohne Absender und ohne deinen Namen. Nur deine IP-Adresse sehen sie. Entfernst du ein Relay, liest Accanto dort noch 30 Tage mit, damit nichts verloren geht.')), boxes.relays, adder('relays', 'wss://…', t('Relay hinzufügen'))),
    section(t('Datei-Server'), h('p', { class: 'muted small' }, t('Hier liegen verschlüsselte Bilder, Aufnahmen und Dateien. Viele öffentliche Server nehmen keine verschlüsselten Dateien an.')), boxes.blossom, adder('blossom', 'https://…', t('Datei-Server hinzufügen'))),
    section(t('Server für Anrufe'), h('p', { class: 'muted small' }, t('Ton und Bild gehen direkt von Gerät zu Gerät, Ende zu Ende verschlüsselt. Der STUN-Server hilft euch, einander zu finden. Wo Netze keine direkte Verbindung zulassen, leitet ein eigener TURN-Server weiter.')), boxes.calls),
    boxes.blocked,
    update && updates,
    section(t('Über Accanto'), h('div', { class: 'rows' },
      h('a', { class: 'row', href: '#/about' }, icon('info'), h('span', { class: 'grow' }, t('Was Accanto ist'), h('span', { class: 'block muted small' }, t('Einführung und Version'))), icon('next')),
      h('a', { class: 'row', href: '#/privacy' }, icon('lock'), h('span', { class: 'grow' }, t('Datenschutz'), h('span', { class: 'block muted small' }, t('Was auf deinem Gerät bleibt und was Server sehen'))), icon('next')))),
    h('div', { class: 'rows' }, h('button', { class: 'row danger', onclick: () => logout(ctx) }, icon('logout'), h('span', { class: 'grow' }, t('Abmelden'))))));

  function adder(key, placeholder, label) {
    const field = h('input', { class: 'input', required: true, placeholder, 'aria-label': label, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', inputmode: 'url' });
    return h('form', { class: 'inline', onsubmit: guard(async () => {
      const address = field.value.trim().replace(/^\w+:\/\//, ''), secure = !/^(ws|http):/.test(field.value.trim()) || /^localhost(:|\/|$)/.test(address);
      if (!secure || !/^[a-z0-9.-]+(:\d+)?(\/\S*)?$/i.test(address)) throw new Error(t('Diese Adresse passt nicht. Sie beginnt mit {start}', { start: placeholder.slice(0, -1) }));
      await m.setSettings({ [key]: [...m.settings[key], key === 'relays' && !/^wss?:/.test(field.value.trim()) ? `wss://${address}` : field.value] });
      field.value = '';
    }) }, field, h('button', { class: 'btn' }, t('Hinzufügen')));
  }
  const server = (key, url, status) => h('div', { class: 'row server' }, status, h('span', { class: 'grow address' }, url.replace(/^(wss|https):\/\//, '')),
    m.settings[key].length > 1 && iconBtn('close', t('{name} entfernen', { name: url }), guard(() => m.setSettings({ [key]: m.settings[key].filter(x => x !== url) }))));
  function drawServers() {
    boxes.relays.replaceChildren(h('div', { class: 'rows' }, m.relays().map(r => server('relays', r.url, h('span', { class: `dot ${r.connected ? 'on' : ''}`, role: 'img', 'aria-label': r.connected ? t('Verbunden') : t('Nicht verbunden'), title: r.connected ? t('Verbunden') : t('Nicht verbunden') })))));
    boxes.blossom.replaceChildren(h('div', { class: 'rows' }, m.settings.blossom.map(url => server('blossom', url))));
  }
  /** Felder für STUN und TURN; ein leeres Feld schaltet den Server aus. */
  function drawCalls() {
    const { stun, turn } = m.settings, bare = url => (url ?? '').replace(/^(stun|turn):/, '');
    const field = (label, value, placeholder, props = {}) => { const input = h('input', { class: 'input', value, placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', ...props }); return [input, h('label', { class: 'field' }, h('span', {}, label), input)]; };
    const [s, sBox] = field('STUN', bare(stun), 'stun.example.org:3478', { inputmode: 'url' }), [u, uBox] = field('TURN', bare(turn?.url), 'turn.example.org:3478', { inputmode: 'url' });
    const [n, nBox] = field(t('Benutzername'), turn?.name ?? '', ''), [p, pBox] = field(t('Kennwort'), turn?.pass ?? '', '', { type: 'password', autocomplete: 'new-password' });
    const more = h('div', { class: 'stack', hidden: !turn }, nBox, pBox), save = h('button', { class: 'btn', disabled: true }, t('Speichern'));
    const form = h('form', { class: 'stack', onsubmit: guard(async () => { await m.setSettings({ stun: s.value, turn: u.value.trim() ? { url: u.value, name: n.value, pass: p.value } : null }); drawCalls(); toast(t('Gespeichert')); }), oninput: () => { save.disabled = false; more.hidden = !u.value.trim(); } }, sBox, uBox, more, save);
    boxes.calls.replaceChildren(form);
  }
  function drawBlocked() {
    const list = m.blocked();
    boxes.blocked.hidden = !list.length;
    boxes.blocked.replaceChildren(section(t('Blockiert'), h('div', { class: 'rows' }, list.map(c => h('div', { class: 'member' }, h('a', { class: 'row', href: `#/contact/${c.id}` }, h('span', { class: 'grow ellipsis' }, m.displayName(c.id))),
      h('button', { class: 'btn small', onclick: guard(() => m.unblock(c.id)) }, t('Entsperren')))))));
  }

  function drawNative() {
    const { native } = platform, { state } = native.radio, on = m.settings.near;
    const change = (key, label, hint, run) => { const box = h('input', { type: 'checkbox', role: 'switch', checked: !!m.settings[key], onchange: async () => { try { await run(box.checked); } catch (e) { toast(t(e.message)); } drawNative(); } }); return h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, label, h('span', { class: 'block muted small' }, hint)), box); };
    boxes.native.replaceChildren(h('div', { class: 'rows' },
      change('near', t('Über Bluetooth chatten'), t('Seid ihr nah beieinander, gehen Nachrichten direkt von Handy zu Handy, auch ohne Internet. Fremde sehen nur eine Zufallszahl, die etwa alle 15 Minuten wechselt.'), async want => {
        if (want && !await native.radio.permit()) throw new Error(t('Dafür braucht Accanto Bluetooth. Schalte es ein und erlaube es.'));
        await m.setSettings({ near: want });
      }),
      native.staysAwake && change('background', t('Im Hintergrund erreichbar'), t('Accanto läuft weiter, wenn du es schließt, und meldet neue Nachrichten. Das kostet etwas Akku, und Android zeigt dafür dauerhaft einen Hinweis.'), async want => { if (want) await native.allowNotify(); await native.background(want); await m.setSettings({ background: want }); }) || ''),
      on && ['off', 'denied', 'unsupported'].includes(state) ? h('p', { class: 'danger small' }, { off: t('Bluetooth ist ausgeschaltet.'), denied: t('Accanto darf Bluetooth nicht benutzen.'), unsupported: t('Dieses Gerät kann kein Bluetooth, wie Accanto es braucht.') }[state]) : '');
  }
  async function drawGallery() {
    if (platform.gallery.own) return boxes.gallery.replaceChildren(h('p', { class: 'state-ok' }, icon('check'), t('Bilder von deinen Kontakten landen in deiner Galerie, im Album „Accanto“.')));
    const { gallery } = platform, state = await gallery.state();
    const choose = label => h('button', { class: 'btn wide', onclick: guard(async () => { if (await gallery.choose()) { ctx.saveOpenImages(); toast(t('Empfangene Bilder landen jetzt in deiner Galerie')); } galleryChanged(); }) }, icon('image'), label);
    const say = text => h('p', { class: 'muted small' }, text);
    boxes.gallery.replaceChildren(...{
      unsupported: () => [say(t('Dieser Browser lässt Webseiten nicht von selbst in die Galerie speichern. Öffne ein Bild und tippe auf „Sichern“, um es zu behalten.'))],
      none: () => [say(t('Bilder von deinen Kontakten können direkt in einem Ordner deines Geräts landen, zum Beispiel „Bilder/Accanto“. Leg ihn im nächsten Schritt an und wähle ihn aus.')), choose(t('Ordner wählen'))],
      locked: () => [say(t('Der Browser hat die Freigabe für deinen Ordner vergessen.')), h('button', { class: 'btn primary wide', onclick: guard(() => unlockGallery(ctx)) }, t('Wieder freigeben')), choose(t('Anderen Ordner wählen'))],
      ready: () => [h('p', { class: 'state-ok' }, icon('check'), t('Bilder von deinen Kontakten landen in deinem Ordner.')), choose(t('Anderen Ordner wählen'))],
    }[state]());
  }

  function drawInstall() {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const say = text => h('p', { class: 'muted small' }, text);
    const app = appFits(platform) ? [say(t('Die Android-App meldet neue Nachrichten im Hintergrund und kann Bluetooth-Chat.')), h('button', { class: 'btn wide', onclick: () => chooseApp(ctx) }, icon('download'), t('Android-App'))] : [];
    boxes.install.replaceChildren(...app, ...(matchMedia('(display-mode: standalone)').matches || navigator.standalone ? [h('p', { class: 'state-ok' }, icon('check'), t('Accanto ist auf diesem Gerät installiert.'))]
      : installPrompt ? [say(t('Dann startet Accanto vom Startbildschirm wie jede andere App.')), h('button', { class: 'btn wide', onclick: guard(async () => { await installPrompt.prompt(); installPrompt = null; drawInstall(); }) }, icon('download'), t('Zum Startbildschirm hinzufügen'))]
        : ios ? [say(t('Tippe in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Das lohnt sich: Safari löscht die Daten von Webseiten, die du länger nicht besuchst. Melde dich in der installierten App mit deinem geheimen Schlüssel an.'))]
          : [say(t('Öffne das Menü deines Browsers und wähle „App installieren“ oder „Zum Startbildschirm hinzufügen“.'))]));
  }

  drawServers(); drawCalls(); drawBlocked(); drawGallery(); drawInstall();
  if (platform.native) drawNative();
  onInstallable = drawInstall;
  window.addEventListener('gallerychange', drawGallery);
  const offs = [update?.off, platform.native?.radio.watch(drawNative), live(ctx, ['relays', 'settings'], drawServers), live(ctx, ['settings', 'account', 'sync'], devices.draw), live(ctx, ['account', 'contacts', 'pics'], face.draw), live(ctx, ['settings'], keep.draw), live(ctx, ['settings'], () => { if (boxes.calls.querySelector('.btn').disabled) drawCalls(); }), platform.native && live(ctx, ['settings'], drawNative), live(ctx, ['contacts'], drawBlocked)];
  return () => { offs.forEach(off => off && off()); onInstallable = () => {}; window.removeEventListener('gallerychange', drawGallery); };
}

/** Wie lange Server Nachrichten aufheben sollen */
function keepSection({ m }) {
  const NAMES = { 7: t('1 Woche'), 14: t('2 Wochen'), 30: t('1 Monat'), 90: t('3 Monate'), 0: t('Ohne Grenze') };
  const chips = KEEPS.map(days => h('button', { class: 'chip', onclick: guard(() => m.setSettings({ keep: days })) }, NAMES[days])), title = t('Aufheben auf den Servern'), hint = h('p', { class: 'muted small' });
  const draw = () => {
    chips.forEach((chip, i) => chip.setAttribute('aria-pressed', String(m.settings.keep === KEEPS[i])));
    hint.textContent = m.settings.keep ? t('Danach sollen die Server deine Nachrichten löschen. Auf euren Geräten bleiben sie. Hat jemand eine Nachricht bis dahin nicht abgeholt, schickt Accanto sie noch einmal.')
      : t('Die Server entscheiden selbst, wie lange sie deine Nachrichten aufheben, oft ein bis zwei Monate. Auf euren Geräten bleiben sie.');
  };
  draw();
  return { draw, el: section(title, h('div', { class: 'chips keep-chips', role: 'group', 'aria-label': title }, chips), hint) };
}

async function showSecret(m) {
  if (!await confirmSheet({ title: t('Geheimen Schlüssel zeigen?'), text: t('Wer ihn hat, kann alles lesen und in deinem Namen schreiben. Achte darauf, dass dir niemand zusieht.'), ok: t('Schlüssel zeigen') })) return;
  sheet(h('div', { class: 'stack' }, h('p', { class: 'secret mono' }, m.me.nsec),
    h('button', { class: 'btn primary wide', onclick: () => copyText(m.me.nsec, t('Geheimer Schlüssel kopiert')) }, icon('copy'), t('Kopieren')),
    h('p', { class: 'muted small' }, t('Am besten hebst du ihn in einem Passwort-Manager auf. Schick ihn niemandem, auch nicht dem Support einer App.'))), { title: t('Dein geheimer Schlüssel') });
}

function logout(ctx) {
  const { m } = ctx;
  const s = sheet(h('div', { class: 'stack' },
    h('p', {}, m.devices ? t('Kontakte und Verlauf werden von diesem Gerät gelöscht. Mit deinem geheimen Schlüssel holst du sie wieder, soweit sie noch auf den Servern oder deinen anderen Geräten liegen. Ohne ihn ist alles für immer verloren.')
      : t('Kontakte, Verlauf und Notizen gibt es nur auf diesem Gerät, und hier werden sie gelöscht. Nur mit einer Sicherung bekommst du sie wieder, der geheime Schlüssel allein reicht dafür nicht.')),
    !m.devices && h('button', { class: 'btn primary wide', onclick: () => { s.close(); openBackup(ctx); } }, icon('download'), t('Erst alles sichern')),
    m.devices && h('button', { class: 'btn primary wide', onclick: () => { s.close(); showSecret(m); } }, icon('key'), t('Erst Schlüssel sichern')),
    h('button', { class: 'btn danger wide', onclick: async () => {
      s.close();
      if (!await confirmSheet({ title: t('Wirklich abmelden?'), text: m.devices ? t('Hast du deinen geheimen Schlüssel gesichert? Das lässt sich nicht rückgängig machen.') : t('Hast du eine Sicherung angelegt? Das lässt sich nicht rückgängig machen.'), ok: t('Ja, abmelden und löschen'), danger: true })) return;
      ctx.go('', { replace: true });
      await m.logout();
    } }, m.devices ? t('Schlüssel ist gesichert, abmelden') : t('Alles ist gesichert, abmelden'))), { title: t('Abmelden') });
}
