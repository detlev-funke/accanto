// Startbildschirm und linke Spalte: Menschen in der Nähe, Gespräche, darunter Kontakte ohne Nachrichten.
import { avatar, fmtWhen, h, icon, iconBtn, menuSheet, preview } from './dom.js';
import { t, tn } from './lang.js';
import { nearbyPanel } from './nearby.js';
import { newsRow } from './news.js';
import { gamesTile, playsRow } from './game.js';
import { guard, live, logo, plural, typingText, unlockGallery } from './parts.js';
import { resetSearch } from './search.js';
import { overdueRow } from './planned.js';
import { updateRow } from './update.js';

const OFFLINE_DELAY = 4000;
const tile = (path, label, name) => h('a', { href: `#/${path}` }, icon(name), h('span', {}, label));

export function render(root, _params, ctx) {
  const { m, go } = ctx;
  const notices = h('div'), list = h('div', { class: 'conv-list' });
  const offline = h('p', { class: 'notice', role: 'status', hidden: true }, icon('warn'), t('Offline – Nachrichten gehen raus, sobald du wieder verbunden bist.'));
  const gallery = h('button', { class: 'notice action', hidden: true, onclick: guard(() => unlockGallery(ctx)) }, icon('image'), h('span', { class: 'grow' }, t('Galerie wieder freigeben')), icon('down'));
  const games = gamesTile(ctx), plays = playsRow(ctx), news = newsRow(), overdue = overdueRow(ctx), update = ctx.platform.native?.staysAwake && updateRow(ctx);
  notices.append(offline, gallery, overdue.el, update?.el ?? '', news.el, plays.el);
  const profile = iconBtn('user', t('Mein Profil'), () => go('profile')); // mit eigenem Bild, sobald es eins gibt
  const drawMe = () => { if (m.me) profile.replaceChildren(m.picture(m.me.pubkey) ? avatar(m.me.pubkey, m.me.name) : icon('user')); };
  const nearby = ctx.platform.native && nearbyPanel(ctx); // Browser können nicht gefunden werden
  root.append(
    h('header', { class: 'bar home-bar' }, h('div', { class: 'title wordmark' }, logo(), h('h1', {}, 'Accanto')),
      iconBtn('search', t('Suchen'), () => { resetSearch(); go('search'); }), iconBtn('info', t('Über Accanto'), () => go('about')), iconBtn('settings', t('Einstellungen'), () => go('settings')), profile),
    h('div', { class: 'scroll' },
      h('nav', { class: 'shelf', 'aria-label': t('Übersichten') }, tile('favorites', t('Interessen'), 'star'), tile('todos', t('Für mich'), 'diary'), games.el, tile('tags', t('Tags'), 'hash'),
        tile('media/image', t('Bilder'), 'image'), tile('media/link', t('Links'), 'link'), tile('media/file', t('Dateien'), 'file'), tile('media/audio', t('Audio'), 'mic')),
      notices, nearby?.el, list),
    h('button', { class: 'fab', 'aria-label': t('Neu'), title: t('Neu'), onclick: () => menuSheet([
      { icon: 'user', label: t('Einladen oder hinzufügen'), run: () => go('add') }, { icon: 'users', label: t('Neue Gruppe'), run: () => go('group') }]) }, icon('plus')));

  let showRequests = false;
  function draw() {
    games.draw(); plays.draw(); overdue.draw();
    const focused = document.activeElement?.closest?.('.conv-list a')?.getAttribute('href');
    const all = m.conversations(), open = all.filter(c => c.accepted), requests = all.filter(c => !c.accepted);
    const chats = open.filter(c => c.last || c.group), quiet = open.filter(c => !c.last && !c.group);
    if (!requests.length) showRequests = false;
    list.replaceChildren(...[
      requests.length && h('button', { class: 'row requests', 'aria-expanded': String(showRequests), onclick: () => { showRequests = !showRequests; draw(); } },
        h('span', { class: 'avatar plain' }, icon('user')), h('span', { class: 'grow' }, h('strong', {}, plural(requests.length, 'Anfrage', 'Anfragen')), h('span', { class: 'muted small ellipsis block' }, t('Über deine Einladung'))), icon('down')),
      showRequests && h('div', { class: 'request-list' }, requests.map(row)),
      chats.map(row),
      quiet.length > 0 && [h('h2', { class: 'list-head' }, chats.length ? t('Noch nichts geschrieben') : t('Kontakte')), quiet.map(row)],
      !open.length && h('div', { class: 'empty' }, h('p', {}, t('Noch ist es still hier. Lade jemanden ein oder scann den Code, den man dir zeigt.')),
        h('a', { class: 'btn primary', href: '#/add' }, icon('qr'), t('Jemanden einladen'))),
    ].flat(Infinity).filter(Boolean));
    mark();
    if (focused) list.querySelector(`a[href="${focused}"]`)?.focus({ preventScroll: true });
  }
  function row(c) {
    const { last } = c, busy = typingText(m, c), hint = c.group ? t('Gruppe ist bereit') : !c.accepted && t('Möchte dir schreiben');
    const who = last && !last.deleted && last.type !== 'game' && (last.mine ? `${t('Du')}: ` : c.group ? `${m.displayName(last.from).split(' ')[0]}: ` : '');
    return h('a', { class: `row conv ${c.unread ? 'unread' : ''}`, href: `#/chat/${c.id}` }, avatar(c.id, c.name, { group: c.group, notes: c.notes, ring: true }),
      h('span', { class: 'grow' },
        h('span', { class: 'line' }, h('strong', { class: 'ellipsis grow' }, c.name, c.near && h('span', { class: 'near-dot', role: 'img', 'aria-label': t('In der Nähe'), title: t('In der Nähe') })), c.muted && h('span', { class: 'muted-bell' }, icon('mute', t('Stumm'))), last && h('time', { class: 'small muted' }, fmtWhen(c.ts))),
        (last || hint || busy) && h('span', { class: 'line' }, busy ? h('span', { class: 'ellipsis grow small typing' }, busy) : h('span', { class: 'ellipsis grow small muted' }, last ? [who, preview(last, m, m.together(last.id).length)] : hint),
          last?.status === 'failed' && h('span', { class: 'danger undelivered' }, icon('warn', t('Nicht zugestellt'))),
          c.unread > 0 && h('span', { class: `badge ${c.muted ? 'quiet' : ''}`, 'aria-label': tn(c.unread, '{n} ungelesen', '{n} ungelesen') }, c.unread > 99 ? '99+' : String(c.unread)))));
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
  const onHash = () => { mark(); checkGallery(); news.draw(); };

  const offs = [() => update?.off?.(), live(ctx, ['conversations', 'contacts', 'typing', 'field', 'planned'], draw), live(ctx, ['relays', 'settings'], checkRelays), live(ctx, ['account', 'pics'], drawMe)];
  window.addEventListener('hashchange', onHash); window.addEventListener('gallerychange', checkGallery);
  const midnight = setInterval(draw, 600_000); // „Heute“ und „Gestern“ wandern
  draw(); drawMe(); checkRelays(); checkGallery();
  return () => { offs.forEach(off => off()); nearby?.destroy(); clearTimeout(timer); clearInterval(midnight); window.removeEventListener('hashchange', onHash); window.removeEventListener('gallerychange', checkGallery); };
}
