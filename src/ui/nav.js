// Moving between screens. Every history entry knows the paths below it (trail), so that “Back” leads through a sensible few of them.
const isGame = path => /^game\/\w+$/.test(path), isChat = path => /^chat\/\w+$/.test(path);
const DEEP = 50;

/**
 * How to get to path. Below the current screen there is at most one game, and from a game the chat below it is returned to instead of being stacked on top.
 * over: entries that only a layer on top of this screen has put there → { back: this many entries, then: replace that one with this path } or { replace }
 */
export function step({ here, trail, over = 0 }, path, replace = false) {
  if (isGame(here)) {
    if (isGame(path)) return { replace: true };
    if (isChat(path)) { const below = trail.at(-1) ?? ''; return below === path || below.startsWith(`${path}/m/`) ? { back: 1 + over } : { replace: true }; }
  }
  const at = isGame(path) ? trail.map(isGame).lastIndexOf(true) : -1;
  return at < 0 ? { replace } : { back: trail.length - at + over, ...(trail[at] !== path && { then: path }) };
}

const pathOf = url => new URL(url).hash.replace(/^#\/?/, '');

export function createNav(route) {
  let trail = history.state?.trail ?? [], replaced = null, detour = null;
  const stamp = inside => history.replaceState({ inside, trail }, '');
  stamp(!!history.state?.inside);
  window.addEventListener('hashchange', e => {
    const kept = history.state?.trail; // been here before: back or forward
    trail = kept ?? replaced ?? [...trail, pathOf(e.oldURL)].slice(-DEEP); replaced = null;
    if (!kept) stamp(trail.length > 0);
    if (detour === null) return route();
    const path = detour; detour = null; go(path, true);
  });
  function go(path, replace) {
    const here = pathOf(location.href), over = history.state?.viewer || history.state?.picking ? 1 : 0, way = step({ here, trail, over }, path, replace);
    if (way.back) { detour = way.then ?? null; history.go(-way.back); } else if (!way.replace) location.hash = `#/${path}`;
    else if (here !== path) { replaced = over ? [...trail, here] : trail; location.replace(`#/${path}`); }
  }
  // Links to and from games take the same way, everything else is left to the browser.
  document.addEventListener('click', e => {
    const path = e.target.closest?.('a[href^="#/"]')?.getAttribute('href').slice(2);
    if (path === undefined || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !(isGame(path) || isGame(pathOf(location.href)))) return;
    e.preventDefault(); go(path);
  });
  return { go, back() { history.state?.inside ? history.back() : go('', true); } };
}
