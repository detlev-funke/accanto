// Startbildschirm und linke Spalte: Gespräche, darunter Kontakte ohne Nachrichten.
import { avatar, confirmSheet, fmtWhen, h, icon, iconBtn, menuSheet, preview } from './dom.js';
import { guard, live, logo, plural, unlockGallery } from './parts.js';
import { resetSearch } from './search.js';

const OFFLINE_DELAY = 4000;

export function render(root, _params, ctx) {
  const { m, go } = ctx;
  const notices = h('div'), list = h('div', { class: 'conv-list' });
  const offline = h('p', { class: 'notice', role: 'status', hidden: true }, icon('warn'), 'Offline – Nachrichten gehen raus, sobald du wieder verbunden bist.');
  const gallery = h('button', { class: 'notice action', hidden: true, onclick: guard(() => unlockGallery(ctx)) }, icon('image'), h('span', { class: 'grow' }, 'Galerie wieder freigeben'), icon('down'));
  notices.append(offline, gallery);
  root.append(
    h('header', { class: 'bar home-bar' }, h('div', { class: 'title wordmark' }, logo(), h('h1', {}, 'Accanto')),
      iconBtn('search', 'Suchen', () => { resetSearch(); go('search'); }), iconBtn('settings', 'Einstellungen', () => go('settings'))),
    h('div', { class: 'scroll' },
      h('nav', { class: 'shelf', 'aria-label': 'Übersichten' }, [['image', 'Bilder', 'image'], ['link', 'Links', 'link'], ['file', 'Dateien', 'file'], ['audio', 'Audio', 'mic']]
        .map(([type, label, name]) => h('a', { href: `#/media/${type}` }, icon(name), label))),
      notices, list),
    h('button', { class: 'fab', 'aria-label': 'Neu', title: 'Neu', onclick: () => menuSheet([
      { icon: 'user', label: 'Kontakt hinzufügen', run: () => go('add') }, { icon: 'users', label: 'Neue Gruppe', run: () => go('group') }]) }, icon('plus')));

  let showRequests = false, showStrangers = false;
  function draw() {
    const focused = document.activeElement?.closest?.('.conv-list a')?.getAttribute('href');
    const all = m.conversations(), open = all.filter(c => c.accepted), requests = all.filter(c => !c.accepted && !c.stranger), strangers = all.filter(c => c.stranger);
    const chats = open.filter(c => c.last || c.group), quiet = open.filter(c => !c.last && !c.group);
    if (!requests.length) showRequests = false;
    if (!strangers.length) showStrangers = false;
    list.replaceChildren(...[
      requests.length && h('button', { class: 'row requests', 'aria-expanded': String(showRequests), onclick: () => { showRequests = !showRequests; draw(); } },
        h('span', { class: 'avatar plain' }, icon('user')), h('span', { class: 'grow' }, h('strong', {}, plural(requests.length, 'Anfrage', 'Anfragen')), h('span', { class: 'muted small ellipsis block' }, 'Mit deinem Link oder QR-Code')), icon('down')),
      showRequests && h('div', { class: 'request-list' }, requests.map(row)),
      chats.map(row),
      quiet.length > 0 && [h('h2', { class: 'list-head' }, chats.length ? 'Noch nichts geschrieben' : 'Kontakte'), quiet.map(row)],
      !open.length && h('div', { class: 'empty' }, h('p', {}, 'Noch ist es still hier. Hol jemanden dazu: Zeig deinen Code oder scann den eines anderen.'),
        h('a', { class: 'btn primary', href: '#/add' }, icon('qr'), 'Ersten Kontakt hinzufügen')),
      // Still und ganz unten: Bots schreiben jedes neue Nostr-Konto an
      strangers.length && h('button', { class: 'row requests strangers', 'aria-expanded': String(showStrangers), onclick: () => { showStrangers = !showStrangers; draw(); } },
        icon('block'), h('span', { class: 'grow small' }, `${plural(strangers.length, 'Unbekannter', 'Unbekannte')}, meist Spam`), icon('down')),
      showStrangers && [h('p', { class: 'muted small strangers-hint' }, 'Sie haben deinen Einladungslink nicht. Öffne ihre Links lieber nicht.'),
        strangers.map(c => row({ ...c, unread: 0 })), h('button', { class: 'btn danger small strangers-clear', onclick: guard(clearStrangers) }, 'Alle löschen')],
    ].flat(Infinity).filter(Boolean));
    mark();
    if (focused) list.querySelector(`a[href="${focused}"]`)?.focus({ preventScroll: true });
  }
  async function clearStrangers() {
    if (await confirmSheet({ title: 'Alle Unbekannten löschen?', text: 'Ihre Nachrichten verschwinden von diesem Gerät. Deine Kontakte und Anfragen bleiben.', ok: 'Alle löschen', danger: true })) await m.deleteStrangers();
  }
  function row(c) {
    const { last } = c;
    const who = last && !last.deleted && (last.mine ? 'Du: ' : c.group ? `${m.displayName(last.from).split(' ')[0]}: ` : '');
    return h('a', { class: `row conv ${c.unread ? 'unread' : ''}`, href: `#/chat/${c.id}` }, avatar(c.id, c.name, { group: c.group }),
      h('span', { class: 'grow' },
        h('span', { class: 'line' }, h('strong', { class: 'ellipsis grow' }, c.name), last && h('time', { class: 'small muted' }, fmtWhen(last.ts))),
        (last || c.group) && h('span', { class: 'line' }, h('span', { class: 'ellipsis grow small muted' }, last ? [who, preview(last)] : 'Gruppe ist bereit'),
          last?.status === 'failed' && h('span', { class: 'danger undelivered' }, icon('warn', 'Nicht zugestellt')),
          c.unread > 0 && h('span', { class: 'badge', 'aria-label': `${c.unread} ungelesen` }, c.unread > 99 ? '99+' : String(c.unread)))));
  }
  /** Offenes Gespräch hervorheben (nur zweispaltig sichtbar). */
  function mark() {
    const id = location.hash.match(/^#\/(?:chat|info)\/(\w+)/)?.[1];
    for (const a of list.querySelectorAll('a.conv')) a.toggleAttribute('aria-current', a.getAttribute('href') === `#/chat/${id}`);
  }

  let timer;
  function checkRelays() {
    if (m.relays().some(r => r.connected)) { clearTimeout(timer); timer = null; offline.hidden = true; } else timer ??= setTimeout(() => { offline.hidden = false; }, OFFLINE_DELAY);
  }
  const checkGallery = async () => { gallery.hidden = await ctx.platform.gallery.state() !== 'locked'; };
  const onHash = () => { mark(); checkGallery(); };

  const offs = [live(ctx, ['conversations', 'contacts', 'profile'], draw), live(ctx, ['relays', 'settings'], checkRelays)];
  window.addEventListener('hashchange', onHash); window.addEventListener('gallerychange', checkGallery);
  const midnight = setInterval(draw, 600_000); // „Heute“ und „Gestern“ wandern
  draw(); checkRelays(); checkGallery();
  return () => { offs.forEach(off => off()); clearTimeout(timer); clearInterval(midnight); window.removeEventListener('hashchange', onHash); window.removeEventListener('gallerychange', checkGallery); };
}
