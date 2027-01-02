// Chat screen: header, thread bar, history and input. The same view shows the whole chat or a hashtag thread.
import { inThread, tagTree } from '../core/text.js';
import { albumEnd, albumBubble, openAlbumActions } from './album.js';
import { farText, placeText } from './area.js';
import { lovesTitle } from './favorites.js';
import { seenText } from './last-seen.js';
import { faced, restText } from './state.js';
import { playing, stopAudio } from './bubble-media.js';
import { bubble } from './bubble.js';
import { createChatSearch } from './chat-search.js';
import { createBond } from './bond.js';
import { askCall } from './call.js';
import { createComposer } from './composer.js';
import { avatar, confirmSheet, crewText, fmtDay, h, icon, iconBtn, isNote, menuSheet, toast } from './dom.js';
import { createGhost, toggleLive } from './drafts.js';
import { createFaceStrip } from './faces.js';
import { createAskStrip } from './rescue.js';
import { shotsLabel, viewShots } from './shots.js';
import { trusted } from './files.js';
import { APPS } from '../core/past.js';
import { pinStrip } from './pins.js';
import { createPlanStrip } from './planned.js';
import { createPlayStrip, pickGame } from './game.js';
import { compare, t, tn, tx } from './lang.js';
import { tagChips } from './tags.js';
import { attachGestures, openActions } from './message-actions.js';
import { tabs } from './mine.js';
import { interestName } from './names.js';
import { loveNews, startCard, startSig } from './chat-start.js';
import { starters } from './starters.js';
import { stopWriting } from './said.js';
import { attachQuickBar } from './quick.js';
import { createSelect } from './select.js';
import { readRow, readTo } from './readers.js';
import { every, fitKeyboard, guard, plural, typingText, whenSeen } from './parts.js';
import { tint } from './tint.js';
import { onTranslated } from './translate.js';
import { onUploads, uploadsFor } from './uploads.js';
import { sameAlbum } from '../core/album.js';
import { openViewer } from './viewer.js';

const PAGE = 60, SECTION = 200, GROUP_GAP = 300;
let trip = null; // out of a thread to one of its messages in the whole chat: coming back leads to that message again
const plain = new Set(); // Messages whose style the user has toggled here

/** play: only what was written in this game, embedded in its screen (game.js) */
export function render(root, { id, tag, msgId, play: match }, ctx) {
  const { m } = ctx, belongs = x => (!tag || inThread(x.tags, tag)) && (!match || m.playOf(x) === match);
  let conv = m.conversation(id);
  if (!conv) {
    const to = m.movedTo(id);
    if (to) { ctx.go(`chat/${to}`, { replace: true }); return () => {}; }
    root.append(h('header', { class: 'bar' }, iconBtn('back', t('Back'), ctx.back, { class: 'icon-btn chat-back' })), h('div', { class: 'empty' }, h('p', {}, t('This conversation isn’t here.'))));
    return () => {};
  }
  const notes = conv.peers[0] === m.me.pubkey;
  if (!match) { const back = trip?.id === id && trip.tag === tag; if (back) msgId = trip.msgId; if (back || trip?.id !== id || tag || !msgId) trip = null; }

  let all = [], everything = [], anchor = null, from = 0, stick = !msgId, missed = 0, dead = false, epoch = 0, planned = 0, composer = null, release = null, whole = false, shownFrom = 0; // whole: the history is there all the way to its start
  let past = [], older = !tag && !match && m.past.of(id).length > 0, newer = false, fetching = null; // section of what was taken over from elsewhere (core/past.js): is there more before it, more after it?
  const gaps = new Set(), tiles = new Map(); // picture → key of the tile it is in
  const nodes = new Map(), versions = new Map(), media = new Map();
  const pins = pinStrip(ctx, id);
  const head = h('header', { class: `bar chat-head ${tag ? 'thread-head' : ''}` }), threads = h('div', { class: 'thread-bar chips', role: 'group', 'aria-label': t('Threads'), hidden: true });
  const ghost = createGhost(ctx, id, tag);
  const timeline = h('div', { class: 'timeline', role: 'log', 'aria-label': tag ? t('Thread {tag}', { tag }) : t('Messages') });
  const scroller = h('div', { class: 'scroll chat-scroll', onscroll: onScroll }, timeline, ghost.el);
  const count = h('span', { class: 'badge', hidden: true }), down = h('button', { type: 'button', class: 'to-bottom', hidden: true, 'aria-label': t('Jump to latest'), onclick: () => toBottom() }, icon('down'), count);
  const foot = h('div', { class: 'chat-foot' });
  root.dataset.drop = t('Drop here to send');
  root.classList.add('chat'); root.classList.toggle('in-thread', !!tag);
  const bond = createBond(ctx, id, tag), strip = createPlayStrip(ctx, id, tag), plans = createPlanStrip(ctx, id), faces = createFaceStrip(ctx, id, tag), ask = createAskStrip(ctx, id);
  root.append(head, ...(match ? [] : [...(notes && !tag ? [tabs(ctx, 'notes')] : []), threads, pins.el, strip.el, bond.el, faces.el, ...(tag ? [] : [ask.el])]), h('div', { class: 'chat-body' }, scroller, down), ...(match ? [] : [plans.el]), foot);

  // --- What bubbles need from the screen ---
  const watcher = rootMargin => new IntersectionObserver((list, self) => { for (const e of list) if (e.isIntersecting) { self.unobserve(e.target); e.target.onseen(); } }, { root: scroller, rootMargin });
  const seen = watcher('500px'), sight = watcher('-24px'); // load ahead, or actually in view
  const view = {
    ctx, m, tag, play: match, plain, group: conv.group, query: '', loaded: new Set(),
    observe(el, fn) { el.onseen = fn; seen.observe(el); },
    onSight(el, fn) { el.onseen = fn; sight.observe(el); },
    // Media survive the redrawing of a bubble, otherwise pictures flicker and playback stops.
    mediaNode(msg, build, kind = '') { const k = `${msg.id} ${trusted(ctx, msg)} ${kind}`; if (!media.has(k)) media.set(k, build()); return media.get(k); },
    openTag: other => other === tag ? toBottom() : ctx.go(`chat/${id}/t/${encodeURIComponent(other)}`),
    jump: target => all.some(x => x.id === target) ? reveal(target) : m.past.get(target) && !tag ? reveal(target) : m.message(target) ? ctx.go(`chat/${id}/m/${target}`) : toast(t('Message not available')),
    /** In a thread: a small arrow where more was said without the hashtag, to the same message among everything else */
    around: msg => gaps.has(msg.id) && iconBtn('jump', t('Show in chat'), () => { trip = { id, tag, msgId: msg.id }; ctx.go(`chat/${id}/m/${msg.id}`); }, { class: 'icon-btn msg-around' }),
    actions: msg => openActions(view, msg, { reply: x => composer?.reply(x), edit: x => composer?.edit(x), togglePlain: view.togglePlain }),
    albumOf: msg => { const i = all.findIndex(x => x.id === msg.id); if (i < 0) return [msg]; let from = i; while (sameAlbum(all[from - 1], all[from])) from--; return all.slice(from, albumEnd(all, from)); },
    viewAlbum: msg => { const images = view.albumOf(msg).filter(x => !x.deleted); openViewer(ctx, images, images.findIndex(x => x.id === msg.id)); },
    albumActions: run => openAlbumActions(view, run),
    select(list) { quick.close(); search.active && search.close(); select.start(list.map(x => x.id)); },
    togglePlain(msg) { plain.has(msg.id) ? plain.delete(msg.id) : plain.add(msg.id); touch(msg.id); paint(); },
    viewImage(msg) {
      const images = (past.length ? all : everything).filter(x => x.type === 'image' && !x.deleted && (!x.took || x.saved) && (trusted(ctx, x) || view.loaded.has(x.id)));
      openViewer(ctx, images, images.findIndex(x => x.id === msg.id));
    },
  };
  const touch = mid => versions.set(mid, (versions.get(mid) ?? 0) + 1);

  // --- History ---
  /** Everything of mine is in memory, of what was taken over only a section. So only the time it covers is shown. */
  function weave() {
    const own = everything.filter(belongs); if (!m.past.of(id).length || tag || match) { past = []; older = newer = false; all = own; return; }
    const low = past.length ? past[0].ts : m.past.last(id).ts, high = newer ? past.at(-1).ts : Infinity;
    all = [...own.filter(x => (!older || x.ts > low) && x.ts <= high), ...past].sort((a, b) => a.ts - b.ts);
  }
  /** One more section, up or down. → is there anything new? */
  async function extend(down) {
    if (fetching || !(down ? newer : older)) return false;
    const turn = fetching = {}, { list, more } = await m.past.section(id, down ? { after: past.at(-1).ts, n: SECTION } : { before: past.length ? past[0].ts : Infinity, n: SECTION });
    if (fetching !== turn || dead) return false; // jumped somewhere else in the meantime
    fetching = null; if (down) { past = [...past, ...list]; newer = more; } else { past = [...list, ...past]; older = more; }
    weave(); return true;
  }
  /** Jump into the middle of it: a section around this time */
  async function around({ ts }) {
    const turn = fetching = {}, [up, down] = await Promise.all([m.past.section(id, { before: ts, n: SECTION }), m.past.section(id, { after: ts - .0001, n: SECTION })]);
    if (fetching !== turn || dead) return false;
    fetching = null; past = [...up.list, ...down.list]; older = up.more; newer = down.more && past.length > 0; weave(); return true;
  }
  /** Reconciles the visible section with the messages; only what changed is rebuilt. */
  function paint() {
    let at = anchor ? all.findIndex(x => x.id === anchor.id) : -1; const recent = Math.max(0, all.length - PAGE);
    if (at >= 0 && recent - at > PAGE && stick && !search.active && !select.active && !playing()) at = -1; // at the bottom nobody needs what has piled up above
    from = at >= 0 ? Math.min(at, recent) : recent; // whatever is sorted in before the first one shown (someone else's clock is slow) belongs in view too
    while (sameAlbum(all[from - 1], all[from])) from--; // do not cut through a tile
    anchor = all[from] ?? null;
    const wanted = [], waiting = new Set(newer ? [] : uploadsFor(m, id, tag, match)), edges = m.past.of(id), note = (msg, end) => { const b = msg.took && edges.find(x => x.took === msg.took && x[end].id === msg.id); if (b) wanted.push([`took ${end} ${b.took}`, '', () => h('p', { class: 'crew-note muted small' }, t('Brought over from {app}', { app: APPS[b.took] }))]); }, silent = !waiting.size && !all.some(x => !isNote(x)); let day = '';
    tiles.clear(); findGaps();
    const standing = conv.group && !match ? readTo(m, id, all) : new Map(), state = () => ({ all, at: readTo(m, id, all) });
    /** Below the message or tile up to which someone has read */
    const read = (from, end) => { const who = [...standing].flatMap(([i, list]) => i >= from && i < end ? list : []); if (who.length) wanted.push([`read ${all[from].id}`, `${who} ${epoch}`, () => readRow(m, who, id, state, view.jump)]); };
    const take = album => { const list = album ? [...waiting].filter(u => u.album === album) : []; list.forEach(u => waiting.delete(u)); return list; };
    for (let i = from, end; i < all.length; i = end) {
      end = albumEnd(all, i);
      const msg = all[i], today = new Date(msg.ts * 1000).toDateString(), before = all[i - 1], after = all[end];
      if (today !== day) { day = today; const label = fmtDay(msg.ts); wanted.push([`day ${today}`, label, () => h('div', { class: 'day' }, h('span', {}, label))]); }
      note(msg, 'first');
      if (msg.type === 'love') { if (m.uses('interests')) wanted.push([msg.id, `${versions.get(msg.id) ?? 0} ${epoch}`, () => loveNews(msg, conv.name, x => composer?.talk(x), ctx.profile.kind === 'work')]); continue; }
      if (msg.type === 'crew') { wanted.push([msg.id, `${epoch}`, () => h('p', { class: 'crew-note muted small', 'data-id': msg.id }, crewText(msg, m))]); continue; }
      const first = !joins(before, msg) || i === from, last = !joins(all[end - 1], after), run = all.slice(i, end), going = !first && before.play === msg.play, ups = msg.mine && !after ? take(msg.album) : [];
      if (run.length + ups.length > 1) { wanted.push(tile(`+${msg.id}`, run, ups, { first, last, going })); read(i, end); continue; }
      wanted.push([msg.id, `${first} ${last} ${going} ${gaps.has(msg.id)} ${versions.get(msg.id) ?? 0} ${epoch}`, () => bubble(msg, view, { first, last, going })]); read(i, end); note(msg, 'last');
    }
    for (const up of waiting) wanted.push(up.album ? tile(`+${up.album}`, [], take(up.album), {}) : [up.key, '', () => up.node]);
    const opening = !tag && !match && m.isContact(id) && conv.accepted && (m.uses('play') || m.uses('interests') || !!m.bridge(id));
    if (opening && whole && !from && !older) wanted.unshift(['start', startSig(m, conv), () => startCard(ctx, conv, { talk: x => composer?.talk(x), played: () => { toBottom(); schedule(); } })]);
    if (silent) wanted.unshift(['empty', m.bridge(id) ? 'bridge' : '', emptyHint]);

    let ref = stick ? null : topVisible(); const refTop = ref && nodes.get(ref).el.getBoundingClientRect().top;
    const keys = new Set(wanted.map(w => w[0]));
    for (const [k, { el }] of nodes) if (!keys.has(k)) { el.remove(); nodes.delete(k); }
    if (from > shownFrom) { const here = new Set(all.slice(from).map(x => x.id)); for (const k of media.keys()) if (!here.has(k.slice(0, k.indexOf(' ')))) media.delete(k); } shownFrom = from;
    let cursor = timeline.firstChild;
    for (const [k, sig, build] of wanted) {
      const old = nodes.get(k);
      let el = old?.el;
      if (old?.sig !== sig) {
        el = build();
        if (old) { if (cursor === old.el) cursor = el; const focus = old.el.contains(document.activeElement); old.el.replaceWith(el); if (focus) el.querySelector('.msg-more')?.focus({ preventScroll: true }); }
        nodes.set(k, { el, sig });
      }
      if (cursor === el) cursor = el.nextSibling; else timeline.insertBefore(el, cursor);
    }
    if (stick) settle();
    else if (nodes.has(ref = keyOf(ref))) scroller.scrollTop += nodes.get(ref).el.getBoundingClientRect().top - refTop;
    if (select.active) select.mark();
    showDown();
  }
  /** Messages of the thread that are followed in the whole chat by something outside it; the first one also if something came before it */
  function findGaps() {
    gaps.clear(); if (!tag) return; let last = null, other = false;
    for (const x of everything) { if (isNote(x) || x.deleted) continue; if (!belongs(x)) { other = true; if (last) gaps.add(last.id); } else { if (!last && other) gaps.add(x.id); last = x; } }
  }
  function tile(key, run, ups, ends) {
    for (const x of run) tiles.set(x.id, key);
    return [key, `${ends.first} ${ends.last} ${ends.going} ${gaps.has(run.at(-1)?.id)} ${epoch} ${run.map(x => `${x.id} ${versions.get(x.id) ?? 0}`)} ${ups.map(u => `${u.key} ${u.error ?? ''}`)}`, () => albumBubble(run, ups, view, ends)];
  }
  /** Under which key is a message at the moment? It may have ended up in a tile by now. */
  const keyOf = id => nodes.has(id) ? id : tiles.get(id?.replace('+', '')) ?? id;
  const joins = (a, b) => a && b && !isNote(a) && !isNote(b) && a.from === b.from && a.took === b.took && b.ts - a.ts < GROUP_GAP && new Date(a.ts * 1000).getDate() === new Date(b.ts * 1000).getDate();
  function topVisible() {
    const top = scroller.getBoundingClientRect().top;
    return [...timeline.children].find(el => el.dataset.id && el.getBoundingClientRect().bottom > top)?.dataset.id ?? null;
  }
  const play = () => pickGame(m, id, () => { toBottom(); schedule(); });
  /** Met at the campfire: something to start with */
  const topics = texts => texts.map(interestName).join(', ');
  const sparkHint = spark => spark && [h('p', {}, t('You found each other nearby.'), spark.warm?.length > 0 && ` ${t('You’re both into: {topics}.', { topics: topics(spark.warm) })}`),
    spark.cold?.length > 0 && h('p', {}, t('{name} is passionate about {topics}. Didn’t you want to be challenged on that?', { name: conv.name, topics: topics(spark.cold) }))];
  const emptyHint = () => match ? h('div', { class: 'empty play-empty' }, h('p', {}, t('No messages yet. Everything you write is end-to-end encrypted.'))) : h('div', { class: 'empty chat-empty' }, tag ? [h('h2', {}, `#${tag}`), h('p', {}, t('Nothing here yet. Whatever you write here becomes part of this thread.'))]
    : [avatar(conv.id, conv.name, { group: conv.group, notes }), h('h2', {}, conv.name), h('p', {}, notes ? m.devices ? t('A place for notes to yourself, on all your devices.') : t('Here you can make notes to yourself. They stay on this device.') : t('No messages yet. Everything you write is end-to-end encrypted.')),
        sparkHint(m.contact(conv.id)?.spark),
        !notes && !conv.group && conv.accepted && !m.bridge(id) && !m.theirFavorites(id).length && starters(m, conv, text => composer?.suggest(text)),
        conv.waiting && !m.bridge(id) && h('p', {}, t('{name} will get your request. Feel free to say something already.', { name: conv.name }))]);

  let size = '';
  const sizeNow = () => `${scroller.clientHeight} ${scroller.scrollHeight}`;
  const settle = () => { size = sizeNow(); if (stick) scroller.scrollTop = scroller.scrollHeight; };
  function onScroll() {
    // If only the size has changed (keyboard, input field), nobody has scrolled.
    if (stick && size !== sizeNow()) return settle();
    const below = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight, stuck = below < 60 && !newer;
    if (newer && below < 800) extend(true).then(more => { if (more) paint(); });
    if (stuck !== stick) { stick = stuck; if (stuck) missed = 0; showDown(); }
    if (scroller.scrollTop < 600) loadOlder();
  }
  function loadOlder() {
    if (!from) { if (older) extend().then(more => { if (!more) return; from = all.indexOf(anchor); loadOlder(); }); return; }
    anchor = all[Math.max(0, from - PAGE)];
    timeline.setAttribute('aria-busy', 'true'); // Screen readers should not announce old messages
    paint();
    timeline.removeAttribute('aria-busy');
  }
  function showDown() { down.hidden = stick; count.hidden = !missed; count.textContent = missed; down.setAttribute('aria-label', missed ? tn(missed, 'Jump to latest, {n} new', 'Jump to latest, {n} new') : t('Jump to latest')); }
  function toBottom() {
    stick = true; missed = 0;
    if (newer) { past = []; older = true; newer = false; fetching = null; weave(); anchor = null; paint(); fill(); }
    settle(); showDown();
  }
  /** Too little of my own to fill the screen: what was taken over comes along at once. */
  const fill = async () => { if (older && !past.length && all.length < PAGE && await extend()) paint(); };
  async function reveal(mid) {
    const i = all.findIndex(x => x.id === mid);
    if (i < 0) { const msg = !tag && !match && m.past.of(id).length ? await m.recall(mid) : null; if (dead) return; if (msg?.conv !== id || !await around(msg) || !all.includes(msg)) return dead || toast(t('Message not available')); stick = false; anchor = msg; paint(); return reveal(mid); }
    stick = false;
    if (i < from + 5) { anchor = all[Math.max(0, i - 20)]; paint(); }
    const { el } = nodes.get(keyOf(mid)), lit = el.querySelector(`[data-item="${mid}"]`) ?? el;
    el.scrollIntoView({ block: 'center' });
    lit.classList.remove('flash'); void lit.offsetWidth; lit.classList.add('flash');
    showDown();
  }

  async function refresh() {
    planned = 0;
    if (!release) release = m.hold(id);
    // Long histories: the newest at once, older ones right after
    const first = !nodes.size && !msgId && m.hasOlder(id) && await m.messages(id, { now: true });
    if (first && first.length >= PAGE) { everything = first; all = first.filter(belongs); if (all.length >= PAGE) { weave(); paint(); } }
    const now = await m.messages(id);
    if (dead) return;
    everything = now; whole = true;
    if (first) { const had = new Set(first.map(x => x.id)); for (const x of first) if (x.replyTo && !had.has(x.replyTo)) touch(x.id); }
    weave(); if (older && !past.length && all.length < PAGE && !fetching) { await extend(); if (dead) return; }
    paint(); showThreads(); markRead();
    if (!stick && scroller.scrollTop < 600 && nodes.size) loadOlder();
    if (document.hidden) rest();
  }
  /** Nobody is looking: keep only the section shown, fetch the rest again when coming back. */
  function rest() {
    if (!document.hidden) { if (!release) schedule(); return; }
    release?.(); release = null;
    if (stick && nodes.size > 2 * PAGE) paint();
    if (from) { all = all.slice(from); from = 0; whole = false; if (past.length && all[0]) { const here = new Set(all), kept = past.filter(x => here.has(x)); older ||= kept.length < past.length; past = kept; } }
    everything = all.filter(x => !x.took);
  }
  // Many events at once (catching up) result in a single pass.
  const seenRefresh = whenSeen(() => refresh()), schedule = () => { planned ||= setTimeout(() => { planned = 0; seenRefresh(); }, 16); };
  function markRead() {
    if (!document.hidden && ctx.platform.desk?.visible !== false) m.markRead(id, tag, match); // in a thread only its own content counts as read
  }

  // --- Header and threads ---
  let headSig;
  function showHead(force) {
    if (select.active) return;
    conv = m.conversation(id) ?? conv;
    view.group = conv.group;
    const busy = typingText(m, conv), lone = !conv.group && !conv.notes, there = lone && m.online(id), line = lone ? [seenText(m, id), restText(m, id), placeText(m, id, true) || farText(m, id)].filter(Boolean).join(' · ') : '', shots = m.shots(id), sig = `${shots.length} ${shots.some(s => s.fresh)} ${conv.name} ${conv.peers.length} ${busy} ${conv.near} ${line} ${there} ${m.color(id)} ${m.canCall(id)}`;
    if (!force && sig === headSig) return;
    headSig = sig; tint(root, m.color(id));
    if (match) return head.replaceChildren(); // the game has its own header
    if (tag) return head.replaceChildren(iconBtn('back', t('Back'), ctx.back), h('button', { type: 'button', class: 'title thread-title', title: t('Back to chat'), onclick: () => ctx.go(`chat/${id}`) }, h('h1', { class: 'ellipsis' }, `#${tag}`), h('div', { class: 'small ellipsis' }, t('Thread in “{chat}”', { chat: conv.name }))), pick(), iconBtn('search', t('Search this chat'), () => search.open()));
    const face = faced(avatar(conv.id, conv.name, { group: conv.group, notes: conv.notes, small: true, ring: true }), m, id, { dot: false });
    head.replaceChildren(...[iconBtn('back', t('Back'), ctx.back, { class: 'icon-btn chat-back' }),
      shots.length > 0 && h('button', { type: 'button', class: 'chat-face', 'aria-label': shotsLabel(shots, conv.name), onclick: () => viewShots(ctx, id) }, face),
      h('button', { type: 'button', class: 'chat-who', 'aria-label': t('{name}, info', { name: conv.name }), onclick: () => ctx.go(`info/${id}`) }, !shots.length && face,
        h('span', { class: 'grow' }, h('h1', { class: 'ellipsis' }, conv.name), busy ? h('span', { class: 'small typing ellipsis' }, busy) : conv.near ? h('span', { class: 'small near' }, t('Nearby')) : line ? h('span', { class: `small muted who-line ${there ? 'online' : ''}`, title: line }, line) : conv.group && !conv.out && h('span', { class: 'small muted ellipsis' }, plural(conv.peers.length + 1, 'member', 'members')))),
      m.canCall(id) && iconBtn('phone', t('Call|Verb'), () => askCall(ctx, id)),
      pick(),
      iconBtn('search', t('Search this chat'), () => search.open(), { class: 'icon-btn head-search' }),
      iconBtn('more', t('More'), () => menuSheet([
        { icon: conv.group ? 'users' : 'user', label: t('Info'), run: () => ctx.go(`info/${id}`) },
        !head.querySelector('.head-search')?.offsetWidth && { icon: 'search', label: t('Search this chat'), run: () => search.open() },
        !head.querySelector('.head-pick')?.offsetWidth && { icon: 'select', label: t('Select'), run: () => view.select([]) },
        m.uses('play') && m.isContact(id) && { icon: 'game', label: t('Play together'), run: play },
        m.uses('interests') && !conv.group && m.theirFavorites(id).length > 0 && { icon: 'star', label: lovesTitle(ctx, conv.name), run: () => ctx.go(`contact/${id}`) },
        m.uses('live') && m.isContact(id) && { icon: 'live', label: m.livesTo(id) ? t('Turn off live typing') : t('Live typing'), run: guard(async () => { await toggleLive(ctx, id); composer?.refresh(); }) },
        m.uses('place') && m.canFind(id) && { icon: 'find', label: t('Share live location'), run: () => ctx.go(`find/${id}`) },
        m.uses('months') && { icon: 'calendar', label: t('History by month'), run: () => ctx.go(`months/${id}`) },
        { icon: 'image', label: t('Photos'), run: () => ctx.go(`media/image/${id}`) }, { icon: 'link', label: t('Links'), run: () => ctx.go(`media/link/${id}`) },
        { icon: 'file', label: t('Files'), run: () => ctx.go(`media/file/${id}`) }, { icon: 'mic', label: t('Voice messages'), run: () => ctx.go(`media/audio/${id}`) },
      ], { title: conv.name }))].filter(Boolean));
  }
  const pick = () => iconBtn('select', t('Select'), () => view.select([]), { class: 'icon-btn head-pick' });
  function showThreads() {
    if (threads.querySelector(':popover-open')) return; // do not pull the open list away from anyone
    // Heavy use counts, but fades with the days since the last message.
    const rank = ({ n, ts }) => n / (1 + (Date.now() / 1000 - ts) / 86400);
    const tree = tagTree(everything.filter(x => !x.deleted), tag).sort((a, b) => rank(b) - rank(a) || compare(a.tag, b.tag));
    const sum = list => list.map(x => `${x.tag} ${x.n} ${sum(x.sub)}`).join(), sig = sum(tree);
    if (threads.dataset.sig === sig) return;
    threads.dataset.sig = sig; threads.hidden = !tree.length;
    threads.replaceChildren(...tagChips(tree, view.openTag, tag ? '' : '#')); // in a thread only its subtopics
  }
  const search = createChatSearch({ m, id, tag, show: hit => reveal(hit), setQuery(q) { if (view.query === q) return; view.query = q; epoch++; paint(); }, restore: () => showHead(true), head });

  const select = createSelect({ ctx, id, root, head, foot, scroller, timeline, albumOf: view.albumOf, closed: () => showHead(true) });

  // --- Footer: input, request or blocked ---
  let footKind;
  function showFoot() {
    const blocked = !conv.group && m.contact(id)?.status === 'blocked', kind = blocked ? 'blocked' : conv.out ? 'out' : conv.accepted ? 'compose' : 'request';
    if (kind === footKind) return;
    footKind = kind;
    composer?.destroy(); composer = null;
    if (kind === 'compose') { composer = createComposer({ ctx, conv, tag, play: match, on: { sent: () => { toBottom(); schedule(); }, last: () => all.findLast(x => x.mine && x.type === 'text' && !x.deleted) } }); foot.replaceChildren(composer.el); composer.refresh(); if (!match) composer.focus(); return; }
    if (kind === 'blocked') return foot.replaceChildren(h('div', { class: 'request' }, h('p', {}, t('You’ve blocked {name}.', { name: conv.name })), h('button', { class: 'btn', onclick: () => m.unblock(id) }, t('Unblock'))));
    if (kind === 'out') return foot.replaceChildren(h('div', { class: 'request' }, h('p', {}, t('You’re no longer in this group'))));
    foot.replaceChildren(requestBar());
  }
  function requestBar() {
    const who = conv.group ? m.groupHost(id) : id, name = m.displayName(who);
    const accept = async () => { await m.acceptConversation(id); ctx.saveOpenImages(); }; // what came from strangers until just now may go into the gallery from here on
    const block = async () => {
      if (!await confirmSheet({ title: t('Block {name}?', { name }), text: conv.group ? t('You won’t hear from this person anymore, and you’ll leave the group.') : t('You won’t hear from this person anymore. They won’t be told.'), ok: t('Block'), danger: true })) return;
      await m.block(who); if (conv.group) await m.deleteConversation(id);
      ctx.go('', { replace: true });
    };
    return h('div', { class: 'request' }, h('p', {}, conv.group ? tx('{name} added you to this group.', { name: h('b', {}, name) }) : tx('{name} would like to write to you.', { name: h('b', {}, name) })), h('p', { class: 'small muted' }, t('Photos only load once you tap them or accept.')),
      h('div', { class: 'request-actions' }, h('button', { class: 'btn danger', onclick: () => block().catch(e => toast(t(e.message))) }, icon('block'), t('Block')), h('button', { class: 'btn primary', onclick: () => accept().catch(e => toast(t(e.message))) }, icon('check'), t('Accept'))));
  }

  // --- Events ---
  let plainAll = m.settings.plainStyles;
  function onChange({ detail }) {
    const { type, message: msg, isNew } = detail;
    if (type === 'moved') { if (detail.from === id && !match) ctx.go(`chat/${detail.to}`, { replace: true }); return; }
    if (['near', 'fire', 'settings', 'contacts', 'conversations'].includes(type)) bond.draw();
    if (type === 'settings') composer?.refresh(); // modules switched on or off
    if (type === 'contacts') ask.draw();
    if (['pics', 'contacts'].includes(type)) { faces.draw(); if (type === 'pics' && !search.active) showHead(); }
    if (type === 'past') { if (detail.conv === id && !tag && !match) { past = []; older = m.past.of(id).length > 0; newer = false; fetching = null; schedule(); } return; }
    if (type === 'message') {
      if (msg.conv !== id) return;
      if (msg.took && msg.gone) past = past.filter(x => x.id !== msg.id);
      touch(msg.id);
      for (const x of everything) if (x.replyTo === msg.id || (msg.mine && isNew && x.urgent && !x.mine)) touch(x.id); // an answer takes the button from an urgent one
      if (msg.deleted || msg.gone) { stopAudio(msg.id); stopWriting(msg.id); composer?.forget(msg.id); }
      if (isNew && !msg.mine && !isNote(msg) && !stick && belongs(msg)) missed++;
      schedule(); if (msg.type === 'game') strip.draw(); if (!isNew && !match && !tag) pins.draw();
    } else if (type === 'field') { if (m.message(detail.id)?.conv === id) { touch(detail.id); strip.draw(); schedule(); }
    } else if (type === 'find') { if (detail.conv === id) for (const x of everything) if (x.type === 'find') touch(x.id); schedule();
    } else if (type === 'call') { for (const x of everything) if (x.type === 'call') touch(x.id); schedule();
    } else if (type === 'stands') { if (detail.conv === id) schedule(); } else if (type === 'draft') ghost.draw();
    else if (type === 'typing') { ghost.draw(); if (!search.active) showHead(); } else if (['seen', 'state'].includes(type)) { if (!search.active) showHead(); } else if (['conversations', 'contacts'].includes(type)) {
      if (!search.active) showHead();
      showFoot();
      if (type !== 'conversations') { epoch++; composer?.refresh(); strip.draw(); schedule(); } // Names and trust may have changed
    } else if (type === 'settings' && plainAll !== m.settings.plainStyles) { plainAll = m.settings.plainStyles; epoch++; schedule(); }
  }
  const byId = fn => mid => { const msg = m.message(mid.replace('+', '')); if (msg && !isNote(msg)) fn(msg, mid[0] === '+'); }; // +: the tile, not one of its pictures
  attachGestures(timeline, { open: byId((msg, all) => select.active ? null : all ? view.albumActions(view.albumOf(msg)) : view.actions(msg)), reply: byId(msg => { if (!msg.deleted) composer?.reply(msg); }) });
  const quick = attachQuickBar(view, timeline, scroller, () => !!composer && !select.active, msg => composer?.edit(msg));
  const drag = e => { if (!composer || !e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); root.classList.toggle('dropping', e.type === 'dragover'); if (e.type === 'drop') composer.addFiles([...e.dataTransfer.files]); };
  const undrag = e => { if (!root.contains(e.relatedTarget)) root.classList.remove('dropping'); };
  root.addEventListener('dragover', drag); root.addEventListener('drop', drag); root.addEventListener('dragleave', undrag);
  m.addEventListener('change', onChange);
  document.addEventListener('visibilitychange', markRead); document.addEventListener('attention', markRead); document.addEventListener('visibilitychange', rest);
  const offUploads = onUploads(schedule), offTranslated = onTranslated(mid => { if (mid && m.message(mid)?.conv !== id) return; mid ? touch(mid) : epoch++; schedule(); });
  // Keyboard, growing input field, fonts loaded later: whoever was at the bottom stays at the bottom.
  const sizes = new ResizeObserver(settle);
  sizes.observe(scroller); sizes.observe(timeline); sizes.observe(ghost.el);
  const unfit = match ? () => {} : fitKeyboard(root); // the game takes care of it for its whole screen

  showHead(); if (!match && !tag) pins.draw(); ghost.draw(); const clock = every(30_000, () => { if (!search.active) showHead(); }), towns = () => showHead(); document.addEventListener('towns', towns);
  refresh().then(() => { if (dead) return; showFoot(); if (msgId) reveal(msgId); });

  document.addEventListener('radio', bond.draw);
  return () => {
    // Pictures still waiting for a network keep the view alive, but not the history
    dead = true; clock(); document.removeEventListener('towns', towns); all = everything = []; anchor = null; clearTimeout(planned); document.removeEventListener('radio', bond.draw); seenRefresh.off();
    composer?.destroy(); select.destroy(); quick.destroy(); plans.destroy(); stopAudio(); offUploads(); offTranslated();
    m.removeEventListener('change', onChange); document.removeEventListener('visibilitychange', markRead); document.removeEventListener('attention', markRead); document.removeEventListener('visibilitychange', rest); release?.(); unfit();
    root.removeEventListener('dragover', drag); root.removeEventListener('drop', drag); root.removeEventListener('dragleave', undrag);
    seen.disconnect(); sight.disconnect(); sizes.disconnect(); tint(root, '');
  };
}
