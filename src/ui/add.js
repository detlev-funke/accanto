// Mein Code zeigen und Kontakte hinzufügen: scannen, Bluetooth, einfügen oder über einen Link.
import { decodePubkey, npubEncode } from '../core/nostr.js';
import { avatar, copyText, h, icon, sheet, toast } from './dom.js';
import { guard, page, section, shortNpub, topBar } from './parts.js';

/** Der Einladungscode weist den anderen aus: Ohne ihn landet seine erste Nachricht bei den Unbekannten. */
const cardPath = (npub, name, code) => `add/${npub}?n=${encodeURIComponent(name || '')}${code ? `&c=${code}` : ''}`;
export const contactLink = (npub, name, code) => `${location.origin}${location.pathname}#/${cardPath(npub, name, code)}`;

/** Liest App-Links, npub, nprofile und nostr:-Links; Namen im Link sind nur ein Vorschlag. */
function readCard(text) {
  let name = '';
  try { name = decodeURIComponent(text.match(/[?&]n=([^&\s]+)/)?.[1] ?? ''); } catch { /* kaputter Name */ }
  return { pubkey: decodePubkey(text), name, code: text.match(/[?&]c=([0-9a-f]{16})\b/)?.[1] };
}

export function render(root, params, ctx) { return params.npub ? confirm(root, params, ctx) : overview(root, ctx); }

function overview(root, ctx) {
  const { m, platform, go } = ctx, link = contactLink(m.me.npub, m.me.name, m.me.code);
  const check = (pubkey, name, code) => go(cardPath(npubEncode(pubkey), name, code));

  const scan = h('button', { class: 'btn primary', hidden: true, onclick: () => scanSheet(platform, text => { const c = readCard(text); check(c.pubkey, c.name, c.code); }) }, icon('qr'), 'Code scannen');
  platform.canScan().then(ok => { scan.hidden = !ok; });
  const bt = h('button', { class: 'btn', disabled: true, onclick: guard(async () => {
    const card = await platform.bluetooth.exchange({ pubkey: m.me.pubkey, name: m.me.name });
    if (card) check(card.pubkey, card.name);
  }) }, icon('bluetooth'), 'Über Bluetooth');
  platform.bluetooth.available().then(ok => { bt.disabled = !ok; });

  const key = h('input', { class: 'input', required: true, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'npub1… oder Link' });
  const name = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', placeholder: 'Leer lassen für den Profilnamen' });
  key.addEventListener('input', () => { try { name.value ||= readCard(key.value).name; } catch { /* noch unvollständig */ } });

  root.append(topBar(ctx, 'Kontakt hinzufügen'), page(
    section('Mein Code',
      h('div', { class: 'my-code' }, h('div', { class: 'qr' }, platform.qrSvg(link)),
        h('div', { class: 'stack' }, h('strong', { class: 'code-name' }, m.me.name || 'Ich'), h('p', { class: 'muted small' }, 'Lass ihn mit der Kamera scannen oder schick deinen Link. Nur wer ihn hat, landet direkt bei deinen Anfragen, also nicht öffentlich posten.'),
          h('div', { class: 'actions' },
            navigator.share && h('button', { class: 'btn', onclick: () => navigator.share({ title: 'Accanto', text: `Schreib mir auf Accanto${m.me.name ? ` – ${m.me.name}` : ''}`, url: link }).catch(e => { if (e.name !== 'AbortError') toast('Teilen hat nicht geklappt'); }) }, icon('share'), 'Teilen'),
            h('button', { class: 'btn', onclick: () => copyText(link, 'Link kopiert') }, icon('copy'), 'Link kopieren'))))),
    section('Jemanden hinzufügen',
      h('div', { class: 'actions' }, scan, bt),
      h('p', { class: 'muted small' }, 'Bluetooth findet nur Geräte mit der nativen Accanto-App, die es noch nicht gibt. Zwei Browser können sich darüber nicht finden – nehmt so lange den Code oder den Link.'),
      h('form', { class: 'stack', onsubmit: guard(async () => {
        const id = await m.addContact(key.value, name.value, readCard(key.value).code);
        go(`chat/${id}`, { replace: true });
      }) },
      h('label', { class: 'field' }, h('span', {}, 'Nostr-Schlüssel oder Link'), key),
      h('label', { class: 'field' }, h('span', {}, 'Name'), name),
      h('button', { class: 'btn wide' }, 'Hinzufügen und schreiben')))));
}

function scanSheet(platform, found) {
  const abort = new AbortController(), video = h('video', { class: 'scanner', 'aria-label': 'Kamerabild' }), hint = h('p', { class: 'muted small' }, 'Halte die Kamera auf den Code.');
  const s = sheet(h('div', { class: 'stack' }, video, hint), { title: 'Code scannen', onclose: () => abort.abort() });
  (async () => {
    while (!abort.signal.aborted) {
      try { const text = await platform.scan(video, abort.signal); found(text); s.close(); return; } catch (e) {
        if (abort.signal.aborted) return;
        hint.textContent = e.message;
        if (e.cause) return; // Kamera nicht verfügbar; sonst war es nur ein fremder Code
        await new Promise(r => setTimeout(r, 1500));
      }
    }
  })();
}

/** Schlüssel und Name aus Link, Scan oder Bluetooth sind unsigniert: erst zeigen, dann hinzufügen. */
function confirm(root, { npub, name = '', code }, ctx) {
  const { m, go } = ctx;
  const say = (title, text, ...actions) => root.append(topBar(ctx, 'Kontakt hinzufügen'), page(h('div', { class: 'empty' }, h('h2', {}, title), h('p', {}, text), actions)));
  let pubkey;
  try { pubkey = decodePubkey(npub); } catch (e) { return void say('Dieser Code passt nicht', e.message, h('a', { class: 'btn', href: '#/add' }, 'Anders hinzufügen')); }
  if (pubkey === m.me.pubkey) return void say('Das bist du selbst', 'Schick den Link jemand anderem, damit er dich hinzufügen kann.', h('a', { class: 'btn', href: '#/add' }, 'Meinen Code zeigen'));
  const toChat = () => go(`chat/${pubkey}`, { replace: true });
  if (m.isContact(pubkey)) return void say(`${m.displayName(pubkey)} ist schon dabei`, 'Ihr könnt euch direkt schreiben.', h('button', { class: 'btn primary', onclick: toChat }, 'Nachricht schreiben'));

  const known = m.profiles.get(pubkey)?.name, shown = name.trim() || known || 'Diesen Kontakt';
  const field = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', value: name.trim() || known || '', placeholder: 'Leer lassen für den Profilnamen' });
  root.append(topBar(ctx, 'Kontakt hinzufügen'), page(h('form', { class: 'stack person', onsubmit: guard(async () => { await m.addContact(pubkey, field.value, code); toChat(); }) },
    avatar(pubkey, name.trim() || known || '?'), h('h2', {}, `${shown} hinzufügen?`),
    h('p', { class: 'muted mono small' }, shortNpub(pubkey)),
    m.contact(pubkey)?.status === 'blocked' && h('p', { class: 'danger small' }, 'Du hast diese Person blockiert. Hinzufügen hebt das auf.'),
    h('label', { class: 'field' }, h('span', {}, 'Name bei dir'), field),
    h('button', { class: 'btn primary wide' }, 'Hinzufügen und schreiben'),
    h('p', { class: 'muted small' }, 'Der Name kommt aus dem Code und ist nicht bestätigt. Nimm nur Codes an, die du direkt von der Person hast.'))));
}
