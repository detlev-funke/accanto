// The Windows shell (windows/): the web version in a window of its own that stays reachable next to the clock. Elsewhere desk is null.
// Calls: chrome.webview.postMessage({ id, method, args }); replies and events arrive as messages. What notices.js expects of a phone's shell is called the same here.
const info = globalThis.accantoDesk, line = globalThis.chrome?.webview;
/** Oldest version of the shell that can do everything the page asks for. Raise it with windows/ when something is added there. */
const NEEDED = [0, 2, 0, 257];

const waiting = new Map(), listeners = new Map(); let count = 0;
const on = (type, fn) => { listeners.set(type, [...(listeners.get(type) ?? []), fn]); };
const emit = e => { for (const fn of listeners.get(e.t) ?? []) try { fn(e); } catch (err) { console.error('Shell', err); } };
const call = (method, args = {}) => new Promise((resolve, reject) => { const id = `d${++count}`; waiting.set(id, { resolve, reject }); line.postMessage({ id, method, args }); });

export const desk = info && line ? {
  on, version: info.version, settings: null,
  visible: false, shown: true, // visible: someone is working in the window. shown: it is on the screen, perhaps behind or next to another one
  old: NEEDED.some((n, i) => n > (info.version.split('.')[i] | 0) && NEEDED.slice(0, i).every((m, j) => m === (info.version.split('.')[j] | 0))),
  async ready() { const { visible, shown, settings } = await call('ready'); desk.settings = settings; heard({ t: 'visible', on: visible, shown }); },
  /** Settings of this computer: { autostart, stay, keys: { show, mic }, taken: { show, mic }, installed }. x: { autostart }, { stay }, { name, keys }, { pause } or { resume } while a shortcut is being typed */
  async set(x) { desk.settings = await call('settings', x); return desk.settings; },
  notify: (tag, title, text, path, still = false, silent = false) => call('notify', { tag, title, text, path, silent: still || silent }), clear: tag => call('clear', { tag }),
  /** The page itself rings (call.js); the shell says who it is and makes the button in the taskbar blink. */
  ring: (tag, title, text, path) => call('notify', { tag, title, text, path, silent: true, ring: true }),
  badge: n => call('badge', { n }), look: dark => call('look', { dark }), words: words => call('words', words),
} : null;
/** The browser in the window always considers the page visible, which also keeps it awake. So the shell tells how it really is. */
function heard(e) {
  const before = desk.shown; desk.visible = e.on; desk.shown = e.shown;
  if (before !== e.shown) { document.documentElement.classList.toggle('unseen', !e.shown); document.dispatchEvent(new Event('visibilitychange')); }
  document.dispatchEvent(new Event('attention')); emit(e);
}
if (desk) for (const [name, get] of [['hidden', () => !desk.shown], ['visibilityState', () => desk.shown ? 'visible' : 'hidden']]) Object.defineProperty(document, name, { get, configurable: true });
if (desk) line.addEventListener('message', ({ data: e }) => {
  if (e.t === 'settings') { desk.settings = e.settings; return void document.dispatchEvent(new Event('desk')); } // changed next to the clock
  if (e.t !== 'result') return e.t === 'visible' ? heard(e) : emit(e);
  const w = waiting.get(e.id); waiting.delete(e.id); if (e.ok) w?.resolve(e.value); else w?.reject(new Error(e.error || 'That didn’t work'));
});

/** A key press → “Ctrl+Alt+A”, '' as long as only Ctrl and the like are held, null if it cannot be one */
export function keysOf(e) {
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Win'].filter(Boolean);
  if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(e.key)) return '';
  const key = /^Key([A-Z])$|^Digit(\d)$|^(F\d{1,2})$|^(Space)$/.exec(e.code)?.slice(1).find(Boolean); // letters by what is printed on them: Z and Y swap places on some keyboards
  const real = /^[a-z]$/i.test(e.key) && /^Key/.test(e.code) ? e.key.toUpperCase() : key;
  return real && mods.some(x => x !== 'Shift') ? [...mods, real].join('+') : null;
}
