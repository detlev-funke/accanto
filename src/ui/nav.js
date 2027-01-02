// Moving between screens. “Back” leads one level up instead of through everything that was opened along the way:
// game or thread → its chat → overview. What was opened from a list or a search leads back to that list.
// Every history entry knows the paths below it (trail); the entries that really are below it always match.
const LIST = /^(search|tags|todos|games|fire|favorites|news|pins|tasks|archive)$|^(todos|media|months|pins|team|tasks|expenses)\//;
const PART = /^(settings|diary|health|todos)\/./, OF_CHAT = /^(?:info|find|months|pins|tasks|expenses|media\/\w+)\/(\w+)$/;
const DEEP = 50;
const isGame = path => /^game\/\w+$/.test(path), ASKED = /^(?:poll|meetup|expense)\/(\w+)$/, isThread = path => /^chat\/\w+\/t\//.test(path);
const chatIn = path => path?.match(/^chat\/(\w+)/)?.[1], isChat = path => !!chatIn(path) && !isThread(path);

/** Where a screen belongs when nothing is known about how someone got there. chatOf: conversation of a game, a poll, a meetup or an expense */
function parents(path, chatOf) {
  if (path === '') return [];
  const chat = isGame(path) ? chatOf(path.slice(5)) : isThread(path) ? chatIn(path) : ASKED.test(path) ? chatOf(path.match(ASKED)[1]) : path.match(OF_CHAT)?.[1];
  if (chat) return ['', `chat/${chat}`];
  return PART.test(path) ? ['', path.split('/')[0]] : [''];
}

/**
 * What lies below path once it is open, starting from the paths open so far (the last one is on screen).
 * → { path, below }; path only differs if the same chat is already open at a certain message.
 */
export function place(open, path, chatOf = () => undefined) {
  const here = open.at(-1), upTo = i => ({ path, below: open.slice(0, i) }), above = parents(path, chatOf);
  if (path === '' || open.length > DEEP) return { path, below: above };
  const list = LIST.test(here ?? '');
  if (isChat(path)) {
    if (list || isThread(here ?? '') && path.includes('/m/') && chatIn(here) === chatIn(path)) return upTo(open.length); // from a thread to what was said around a message, and back
    const i = open.findLastIndex(p => isChat(p) && chatIn(p) === chatIn(path));
    if (i < 0) return { path, below: above };
    return { path: path.includes('/m/') || i === open.length - 1 ? path : open[i], below: open.slice(0, i) };
  }
  if (isThread(path) || isGame(path)) {
    if (list) return upTo(open.length);
    const chat = chatIn(above.at(-1)), same = isThread(path) ? (p, i) => isChat(p) && chatIn(p) === chat && !isThread(open[i - 1] ?? '') : p => !!chat && chatIn(p) === chat;
    const i = open.findLastIndex(same);
    if (i >= 0) return upTo(i + 1);
    const sibling = open.findLastIndex(p => isGame(path) ? isGame(p) : isThread(p) && chatIn(p) === chat); // the next one from the same list
    return sibling > 0 && LIST.test(open[sibling - 1]) ? upTo(sibling) : { path, below: above };
  }
  const i = open.indexOf(path);
  return i >= 0 ? upTo(i) : open.some(p => p !== '') ? upTo(open.length) : { path, below: above };
}

/**
 * The next step towards [...below, path]. open: as above; over: entries that only a layer on top of the screen has put there (photo viewer, selecting).
 * → { back: n }, { replace: paths }, { push: paths } or null when there. at: how many of them lie below the first one written
 */
export function step({ open, over = 0 }, below, path) {
  const all = [...below, path], now = open.length - 1 + over;
  let same = 0; while (same < all.length && same < open.length && all[same] === open[same]) same++;
  if (same === all.length) return now === same - 1 ? null : { back: now - same + 1 };
  if (now === same) return { replace: all.slice(same), at: same };
  if (now === same - 1) return { push: all.slice(same), at: same };
  return { back: now - Math.max(same - 1, 0) };
}

const pathOf = url => new URL(url).hash.replace(/^#\/?/, ''), tidy = path => pathOf(new URL(`#/${path}`, location.href));

export function createNav(route, chatOf) {
  let trail = history.state?.trail ?? [], aim = null, moving = 0, shown = pathOf(location.href);
  const here = () => pathOf(location.href), layers = () => history.state?.viewer || history.state?.picking ? 1 : 0;
  const stamp = () => history.replaceState({ inside: trail.length > 0, trail }, '');
  const show = () => { if (here() !== shown) { shown = here(); route(); } };
  if (!layers()) stamp();

  function walk() {
    const { path, below } = aim, way = step({ open: [...trail, here()], over: layers() }, below, path);
    if (way?.back) {
      moving = setTimeout(() => { moving = 0; aim = null; trail = [...trail, here()]; location.hash = `#/${path}`; stamp(); }, 1000); // should the browser refuse to go back
      return history.go(-way.back); // goes on at popstate
    }
    aim = null;
    if (!way) return show();
    const list = way.replace ?? way.push, last = list.length - 1; let how = way.replace ? 'replaceState' : 'pushState';
    // What lies in between is put there without being shown
    for (let i = 0; i < last; i++) { const under = below.slice(0, way.at + i); history[how]({ inside: under.length > 0, trail: under }, '', `#/${list[i]}`); how = 'pushState'; }
    trail = below;
    if (here() === path) { stamp(); return show(); }
    if (how === 'pushState') location.hash = `#/${path}`; else location.replace(`#/${path}`);
    stamp();
  }
  window.addEventListener('popstate', () => {
    trail = history.state?.trail ?? trail;
    if (moving) { clearTimeout(moving); moving = 0; walk(); }
  });
  window.addEventListener('hashchange', e => {
    if (moving) return;
    if (history.state?.trail) { trail = history.state.trail; return show(); }
    trail = [...trail, pathOf(e.oldURL)]; stamp(); aim = place([''], here(), chatOf); walk(); // the native shell or the address bar
  });

  /** replace: the screen left behind is done with. top: opened from the overview or a notification, whatever is on screen right now */
  function go(to, { replace = false, top = false } = {}) {
    const path = tidy(to), at = aim ? aim.path : here(), under = aim ? aim.below : trail, over = !aim && layers();
    if (path === at && !over) return;
    const open = top ? [''] : replace && !over ? under : [...under, at];
    aim = place(open.length ? open : [''], path, chatOf); if (!moving) walk();
  }
  // Links take the same way. Those of the overview always start from there, on wide screens it stays visible.
  document.addEventListener('click', e => {
    const a = e.target.closest?.('a[href^="#/"]');
    if (!a || a.target || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault(); go(a.getAttribute('href').slice(2), { top: !!a.closest('#list') });
  });
  return {
    go,
    back() { if (history.state?.inside) history.back(); else if (here()) go(place([''], here(), chatOf).below.at(-1) ?? '', { replace: true }); },
    /** After a direct entry (notification, link) there is nothing below: put the overview and the chat there, so that the phone’s own Back works too. */
    settle() {
      const path = here(); if (trail.length || layers() || !path) return;
      const { below } = place([''], path, chatOf);
      [...below, path].forEach((p, i, all) => history[i ? 'pushState' : 'replaceState']({ inside: i > 0, trail: all.slice(0, i) }, '', `#/${p}`)); trail = below;
    },
  };
}
