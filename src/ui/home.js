// Home screen and left column: people nearby, conversations, below them contacts without messages.
import { avatar, fmtWhen, h, icon, iconBtn, menuSheet, preview } from './dom.js';
import { reached, tick } from './bubble.js';
import { chatMenu } from './chat-menu.js';
import { t, tn } from './lang.js';
import { seenShort } from './last-seen.js';
import { hides } from './lock.js';
import { minePath } from './mine.js';
import { nearbyPanel } from './nearby.js';
import { newsRow } from './news.js';
import { gamesTile, playsRow } from './game.js';
import { every, guard, live, logo, plural, topBar, typingText, unlockGallery, whenSeen } from './parts.js';
import { reachRow } from './reach.js';
import { triesRow } from './rescue.js';
import { resetSearch } from './search.js';
import { onHold, overdueRow } from './planned.js';
import { newTeam } from './team.js';
import { profileTabs } from './profiles.js';
import { faced, stateNote } from './state.js';
import { updateRow } from './update.js';

const OFFLINE_DELAY = 4000;
const tile = (path, label, name) => h('a', { href: `#/${path}` }, icon(name), h('span', {}, label));

const badges = ({ called, unread, muted }) => [called && h('span', { class: 'badge at', role: 'img', 'aria-label': t('You were mentioned'), title: t('You were mentioned') }, '@'),
  unread > 0 && h('span', { class: `badge ${muted ? 'quiet' : ''}`, 'aria-label': tn(unread, '{n} unread', '{n} unread') }, unread > 99 ? '99+' : String(unread))];
/** How far my last message has got, as in the chat; with several pictures sent together the one furthest behind counts */
function sent(m, { last, notes }) {
  if (!last?.mine || last.took || last.deleted || notes || ['crew', 'love'].includes(last.type) || last.active > last.ts) return null; // after a move in a game it would be about the invite
  const all = m.together(last.id), by = x => ['failed', 'pending'].indexOf(x.status) + 1 || 3 + reached(x, m).all, msg = all.reduce((a, x) => by(x) < by(a) ? x : a, last);
  return msg.status === 'failed' ? h('span', { class: 'danger undelivered' }, icon('warn', t('Not delivered'))) : h('span', { class: 'sent' }, tick(msg, m));
}
function row(ctx, c) {
  const { m } = ctx, { last } = c, busy = typingText(m, c), hint = c.group ? t('Group is ready') : !c.accepted && t('Wants to write to you');
  const who = last && !last.deleted && last.type !== 'game' && last.type !== 'crew' && (last.mine ? `${t('You')}: ` : c.group ? `${m.author(last).split(' ')[0]}: ` : '');
  const state = !c.group && !c.notes && stateNote(m, c.id), seen = !c.group && !c.notes && seenShort(m, c.id);
  return h('a', { class: `row conv ${c.unread ? 'unread' : ''}`, href: `#/chat/${c.id}`, 'data-conv': c.id, draggable: 'false' }, faced(avatar(c.id, c.name, { group: c.group, notes: c.notes, ring: true }), m, c.id, { sign: false }),
    h('span', { class: 'grow' },
      h('span', { class: 'line first' }, h('span', { class: 'who grow' }, h('strong', { class: 'ellipsis' }, c.name, c.near && h('span', { class: 'near-dot', role: 'img', 'aria-label': t('Nearby'), title: t('Nearby') })), state, seen && h('span', { class: 'who-state' }, seen)), (c.top || c.muted) && h('span', { class: 'conv-signs' }, c.top && icon('pin', t('Pinned')), c.muted && icon('mute', t('Muted'))), sent(m, c), last && h('time', { class: 'small muted' }, fmtWhen(c.ts))),
      (last || hint || busy) && h('span', { class: 'line' }, busy ? h('span', { class: 'ellipsis grow small typing' }, busy) : h('span', { class: 'ellipsis grow small muted' }, last && hides(ctx, c.id) ? [icon('lock'), t('Locked')] : last ? [who, preview(last, m, m.together(last.id).length)] : hint),
        badges(c))));
}

/** A list of conversations: draw again when something in it changes, and a menu for each of them. Returns an unsubscribe function. */
function follow(ctx, list, draw) {
  const { m } = ctx, off = live(ctx, ['conversations', 'contacts', 'typing', 'field', 'planned', 'state', 'seen', 'settings'], draw), redraw = whenSeen(draw);
  // Receipts for what the list shows; everything else announces itself as “conversations”
  let soon; const onReceipt = e => { const { type, message, isNew } = e.detail; if (type === 'message' && !isNew && message?.mine) soon ??= setTimeout(() => { soon = null; redraw(); }, 80); };
  m.addEventListener('change', onReceipt); const clock = every(60_000, draw); // times move on
  onHold(list, el => { const conv = m.conversation(el.closest('a.conv')?.dataset.conv); return !!conv?.accepted && !!chatMenu(ctx, conv); });
  return () => { off(); clock(); m.removeEventListener('change', onReceipt); clearTimeout(soon); redraw.off(); };
}

/** Chats that were put away */
export function renderArchive(root, _params, ctx) {
  const { m } = ctx, list = h('div', { class: 'conv-list' });
  const draw = () => { const rows = m.conversations().filter(c => c.accepted && c.archived); if (!rows.length) return ctx.go('', { replace: true }); list.replaceChildren(...rows.map(c => row(ctx, c))); };
  root.append(topBar(ctx, t('Archive|Place')), h('div', { class: 'scroll' }, list));
  draw(); return follow(ctx, list, draw);
}

export function render(root, _params, ctx) {
  const { m, go } = ctx;
  const notices = h('div', { class: 'home-notices' }), list = h('div', { class: 'conv-list' });
  const offline = h('p', { class: 'notice', role: 'status', hidden: true }, icon('warn'), t('Offline – messages will go out as soon as you’re back.'));
  const gallery = h('button', { class: 'notice action', hidden: true, onclick: guard(() => unlockGallery(ctx)) }, icon('image'), h('span', { class: 'grow' }, t('Allow gallery access again')), icon('down'));
  const games = gamesTile(ctx), plays = playsRow(ctx), tries = triesRow(ctx), news = newsRow(), overdue = overdueRow(ctx), update = ctx.platform.native?.staysAwake && updateRow(ctx), reach = ctx.platform.native?.staysAwake && reachRow(ctx);
  notices.append(offline, tries.el, gallery, overdue.el, reach?.el ?? '', update?.el ?? '', news.el, plays.el);
  const profile = iconBtn('user', t('My profile'), () => go('profile')), tabs = profileTabs(ctx); // with its own picture as soon as there is one
  const drawMe = () => { if (m.me) profile.replaceChildren(faced(m.picture(m.me.pubkey) ? avatar(m.me.pubkey, m.me.name) : icon('user'), m)); };
  // The parts that can be switched off, see modules.js. Browsers cannot be found by people nearby.
  let nearby = null, shown = ''; const shelf = h('div', { class: 'shelf first' }), nearbyBox = h('div');
  function drawModules() {
    if (!m.me) return;
    const on = [...['interests', 'play', 'tags', 'pins', 'tasks', 'todos', 'diary', 'meet'].filter(id => m.uses(id)), ...m.teams.all().map(x => x.id + x.name)].join();
    if (on === shown) return; shown = on;
    shelf.replaceChildren(...[m.uses('interests') && tile('favorites', ctx.profile.kind === 'work' ? t('Expertise') : t('Interests'), 'star'), tile(minePath(m), t('For me'), 'diary'), m.uses('play') && games.el, m.uses('tags') && tile('tags', t('Tags'), 'hash'), m.uses('pins') && tile('pins', t('Decisions|Tile'), 'flag'), m.uses('tasks') && tile('tasks', t('Tasks|Tile'), 'tasks'), ...m.teams.all().map(x => tile(`team/${x.id}`, x.name, 'work'))].filter(Boolean)); shelf.classList.toggle('many', shelf.childElementCount > 4);
    const want = !!ctx.platform.native && ctx.radio && m.uses('meet');
    if (want && !nearby) { nearby = nearbyPanel(ctx); nearbyBox.replaceChildren(nearby.el); } else if (!want && nearby) { nearby.destroy(); nearby = null; nearbyBox.replaceChildren(); }
  }
  root.append(
    h('header', { class: 'bar home-bar' }, h('div', { class: 'title wordmark' }, logo(), h('h1', {}, 'Accanto')),
      iconBtn('search', t('Search'), () => { resetSearch(); go('search'); }), iconBtn('info', t('About Accanto'), () => go('about')), iconBtn('settings', t('Settings'), () => go('settings')), profile), tabs.el,
    h('div', { class: 'scroll' },
      h('nav', { 'aria-label': t('Overviews') }, shelf, h('div', { class: 'shelf' }, tile('media/image', t('Photos'), 'image'), tile('media/link', t('Links'), 'link'), tile('media/file', t('Files'), 'file'), tile('media/audio', t('Audio'), 'mic'))),
      notices, nearbyBox, list),
    h('button', { class: 'fab', 'aria-label': t('New'), title: t('New'), onclick: () => menuSheet([
      { icon: 'user', label: t('Invite or add someone'), run: () => go('add') }, { icon: 'users', label: t('New group'), run: () => go('group') }, ctx.profile.kind === 'work' && { icon: 'work', label: t('New team'), run: () => newTeam(ctx) }]) }, icon('plus')));

  let showRequests = false;
  function draw() {
    games.draw(); plays.draw(); tries.draw(); overdue.draw();
    const focused = document.activeElement?.closest?.('.conv-list a')?.getAttribute('href');
    const all = m.conversations(), open = all.filter(c => c.accepted), requests = all.filter(c => !c.accepted);
    const away = open.filter(c => c.archived), here = open.filter(c => !c.archived), inChats = c => c.last || c.group || c.top, chats = here.filter(inChats), quiet = here.filter(c => !inChats(c));
    if (!requests.length) showRequests = false;
    list.replaceChildren(...[
      requests.length && h('button', { class: 'row requests', 'aria-expanded': String(showRequests), onclick: () => { showRequests = !showRequests; draw(); } },
        h('span', { class: 'avatar plain' }, icon('user')), h('span', { class: 'grow' }, h('strong', {}, plural(requests.length, 'request', 'requests')), h('span', { class: 'muted small ellipsis block' }, t('Through your invite'))), icon('down')),
      showRequests && h('div', { class: 'request-list' }, requests.map(c => row(ctx, c))),
      chats.map(c => row(ctx, c)),
      away.length > 0 && h('a', { class: 'row archive-row', href: '#/archive' }, icon('archive'), h('span', { class: 'grow' }, t('Archive|Place')), badges({ called: away.some(c => c.called), unread: away.reduce((n, c) => n + c.unread, 0), muted: away.every(c => c.muted || !c.unread) })),
      quiet.length > 0 && [h('h2', { class: 'list-head' }, chats.length ? t('No messages yet') : t('Contacts')), quiet.map(c => row(ctx, c))],
      !open.length && h('div', { class: 'empty' }, h('p', {}, t('It’s still quiet here. Invite someone, or scan a code they show you.')),
        h('a', { class: 'btn primary', href: '#/add' }, icon('qr'), t('Invite someone'))),
    ].flat(Infinity).filter(Boolean));
    mark();
    if (focused) list.querySelector(`a[href="${focused}"]`)?.focus({ preventScroll: true });
  }
  /** Highlight the open conversation (only visible with two columns). */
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

  const offs = [tabs.off, () => update?.off?.(), () => reach?.off?.(), follow(ctx, list, draw), live(ctx, ['relays', 'settings'], checkRelays), live(ctx, ['account', 'pics', 'state', 'settings'], drawMe), live(ctx, ['account', 'settings', 'groups'], drawModules)];
  window.addEventListener('hashchange', onHash); window.addEventListener('gallerychange', checkGallery); document.addEventListener('lock', draw);
  drawModules(); draw(); drawMe(); checkRelays(); checkGallery();
  return () => { offs.forEach(off => off()); nearby?.destroy(); clearTimeout(timer); document.removeEventListener('lock', draw); window.removeEventListener('hashchange', onHash); window.removeEventListener('gallerychange', checkGallery); };
}
