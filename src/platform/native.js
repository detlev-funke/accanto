// Bridge to the native shell (android/, ios/). In the browser native is null, everything stays as it was there.
// Calls: accantoNative.call(id, method, json); replies and events arrive through window.accantoEvent(json). Binary data as Base64.
import { fromBase64, toBase64 } from '../core/bytes.js';

const bridge = globalThis.accantoNative;
const waiting = new Map(), listeners = new Map();
let count = 0;
const on = (type, fn) => { listeners.set(type, [...(listeners.get(type) ?? []), fn]); };
const emit = e => { for (const fn of listeners.get(e.t) ?? []) try { fn(e); } catch (err) { console.error('Shell', err); } };
function call(method, args = {}) {
  return new Promise((resolve, reject) => { const id = `a${++count}`; waiting.set(id, { resolve, reject }); bridge.call(id, method, JSON.stringify(args)); });
}
if (bridge) globalThis.accantoEvent = text => {
  const e = JSON.parse(text);
  if (e.t !== 'result') return emit(e);
  const w = waiting.get(e.id);
  waiting.delete(e.id);
  if (e.ok) w?.resolve(e.value); else w?.reject(Object.assign(new Error(e.error || 'That didn’t work'), { code: e.code }));
};

/** Radio for near.js. If Bluetooth is off or not allowed, it waits quietly and starts as soon as it can. */
function createRadio() {
  let wanted = null, early = []; // early: what arrived before anyone was listening. The shell woke the page for it
  const deliver = e => { if (radio.onevent) radio.onevent(e); else if (early.length < 500) early.push(e); };
  const go = () => call('radio.start', { id: wanted }).catch(e => console.warn('Radio waiting', e.message));
  const watchers = new Set(), told = state => { radio.state = state; watchers.forEach(fn => fn()); };
  const radio = {
    onevent: null, state: null, // null: the shell has not reported yet
    async start(id) { wanted = id; await go(); const list = early; early = []; list.forEach(deliver); },
    rotate(id) { wanted = id; return call('radio.rotate', { id }).catch(go); },
    /** At the campfire every second counts: send and scan often even when not visible. */
    eager(on) { return call('radio.eager', { on }).catch(() => {}); },
    stop() { wanted = null; early = []; return call('radio.stop'); },
    watch(fn) { watchers.add(fn); return () => watchers.delete(fn); }, told,
    async permit() {
      const { radio: state, blocked } = await call('radio.permit');
      told(state);
      if (blocked) await call('settings'); // Android does not ask again, the settings are where it can be allowed
      return ['ready', 'running'].includes(radio.state);
    },
    connect: async id => (await call('radio.connect', { id })).link,
    send: (link, data) => call('radio.send', { link, data: toBase64(data) }),
    close: link => call('radio.close', { link }),
  };
  on('radio', ({ state }) => { told(state); if (state === 'ready' && wanted) go(); });
  for (const t of ['seen', 'link', 'closed']) on(t, deliver);
  on('data', e => deliver({ ...e, data: fromBase64(e.data) }));
  return radio;
}

/** Location and heading. start() returns {ok, blocked?} and throws with code “off” if location is switched off; it then reports as soon as it does work. */
function createPlace() {
  const place = {
    onfix: null, onheading: null, // ({lat, lon, acc, at}), (degrees)
    /** rough: the approximate location is enough. pace: carry on at this interval (seconds) even when the app is not visible; 0 = not then */
    start: (rough = false, pace = 0, fine = false) => call('place.start', { rough, pace, fine }), stop: () => call('place.stop'),
  };
  on('place', ({ lat, lon, acc, at }) => place.onfix?.({ lat, lon, acc, at }));
  on('heading', ({ deg }) => place.onheading?.(deg));
  return place;
}

export const native = bridge ? {
  /** In the background: listen() has the shell listen in on the relays ({ live }), sleep() ends this page until something arrives or someone looks at it. */
  listen: watch => call('nap.listen', watch), sleep: path => call('nap.sleep', { path }), awake: () => call('nap.awake').catch(() => {}),
  /** The shell shows the files from the app; invite links need an address that also works in the browser. */
  home: 'https://detlev-funke.github.io/accanto/',
  radio: createRadio(), place: createPlace(), on, visible: true, small: false,
  /** The iPhone suspends apps in the background; the switch for it would be an empty promise. */
  staysAwake: !bridge.qr,
  async ready() { const info = await call('ready'); native.radio.told(info.radio); native.version = info.version; native.debug = !!info.debug; native.updates = !!info.updates; native.small = !!info.small; show(info.visible !== false); on('visible', e => show(e.on)); on('small', e => { native.small = e.on; }); return info; },
  /** Event log of the shell, only in debug versions */
  log: (area, text) => { call('log', { area, text }).catch(() => {}); }, shareLog: () => call('log.share'),
  /** The device's keychain, see core/sealed.js. If the key there is missing for good, the code is “gone”. failed: it did not work, the account lies unprotected in the database. */
  safe: { failed: false, seal: async text => (await call('safe.seal', { text })).sealed, open: async sealed => (await call('safe.open', { sealed })).text, forget: () => call('safe.forget') },
  /** The phone's own lock, see ui/lock.js. able: one is set up; ask → whether it was unlocked; cover: show nothing in the overview of recent apps; leave (Android): put the app away. While a window the app opened itself lies on top, “visible” carries busy. */
  lock: { able: async () => (await call('lock.able')).able, ask: async title => (await call('lock.ask', { title })).ok, cover: on => call('lock.cover', { on }), leave: bridge.qr ? null : () => call('lock.leave') },
  /** The phone's speech recognition, see speech.js */
  speech: (method, args) => call(`speech.${method}`, args),
  /** The phone's translation, see translate.js */
  translate: (method, args) => call(`translate.${method}`, args),
  /** Voice messages at the ear, see player.js. watch: something is playing, report “near” { on } when the phone comes to the ear or goes away again. start, then feed 16-bit sound at 16 kHz; at the end “ear” { job, played, at } arrives. stop → { at } seconds heard */
  ear: { on, watch: on => call('ear.watch', { on }), start: (job, speed) => call('ear.start', { job, speed }), feed: (job, data, last) => call('ear.feed', { job, data, last }), stop: job => call('ear.stop', { job }) },
  /** auto, light or dark: edges and bars of the shell */
  look: mode => call('look', { mode }),
  /** Planned items, see ui/planned.js. at: the next time in milliseconds or 0, for which Android sets an alarm and reports “due”. list: [{ at, title, text, path }], which the iPhone uses for reminders. → { exact }: Android may wake at the exact time */
  due: (at, list) => call('due.set', { at, list }), permitExact: () => call('due.permit'),
  /** New versions from GitHub (Android only), see ui/update.js. check returns the version or null; install downloads, checks and has Android ask, watch reports how far along it is. */
  update: { check: () => call('update.check'), install: version => call('update.install', { version }), watch: fn => { on('update', fn); return () => listeners.set('update', listeners.get('update').filter(f => f !== fn)); } },
  /** Colour of the icon on the home screen, see src/ui/symbol.js */
  symbol: id => call('symbol', { id }),
  /** What the shell displays even when no page is running, in the chosen language */
  words: words => call('words', words),
  /** Android: fn(file or null) for a GIF or picture that someone picks in the keyboard */
  onContent: fn => on('content', ({ mime, data }) => fn(data ? new File([fromBase64(data)], `${mime === 'image/gif' ? 'GIF' : 'Photo'}.${mime.split('/')[1].replace('jpeg', 'jpg')}`, { type: mime }) : null)),
  share: text => call('share', { text }),
  shareFiles: async (files, text) => {
    const list = []; for (const f of files) list.push({ name: f.name, mime: f.type, job: await inPieces(new Uint8Array(await f.arrayBuffer())) });
    await call('share.files', { files: list, text });
  },
  /** Shows the file: Android with another app, the iPhone in its own preview */
  openFile: async (name, mime, bytes) => call('open.file', { name, mime, job: await inPieces(bytes) }),
  /** Android: offer these chats [{ id, name, icon: PNG as Base64 }] in the share menu, see ui/shortcuts.js */
  chats: list => call('chats', { list }),
  /** What other apps hand to Accanto, see shared.js */
  shared: id => bridge.qr ? null : call('shared', { id }), sharedDone: id => bridge.qr ? null : call('shared.done', { id }),
  sharedFile: async (id, n) => { const res = await fetch(`geteilt?id=${encodeURIComponent(id)}&n=${n}`); return res.ok ? res.blob() : null; },
  copyImage: async blob => call('copy.image', { mime: blob.type, job: await inPieces(new Uint8Array(await blob.arrayBuffer())) }),
  /** Only Android puts the recording in the gallery straight away: keep it (returns the reference) or delete it again */
  photo: bridge.qr ? null : async keep => (await call('photo', { keep })).uri,
  /** Calls: ring rings with the phone's ringtone until clear ends it; calling sets up sound, screen and background for it; quiet: the phone is on silent. */
  ring: (tag, title, text, path) => bridge.qr ? native.notify(tag, title, text, path) : call('ring', { tag, title, text, path }),
  calling: on => call('call', { on }),
  /** Android: keep a video call in a small window when someone leaves the app. { on, w, h: aspect ratio of the picture, muted, mic, end: labels }. Events: small { on }, press { key: mic or end } */
  smallCall: bridge.qr ? null : want => call('call.small', want), quiet: async () => !bridge.qr && (await call('quiet')).quiet,
  /** still: if the notification is already there, only its text changes. silent: without sound, the sender does not want to disturb. kind: messages (from contacts), games, nearby or others, decides how it sounds and vibrates. answer: { label, key }, a button in it (Android). Event: answer { key } */
  notify: (tag, title, text, path, still = false, silent = false, game = false, kind = 'others', answer = null) => call('notify', { tag, title, text, path, still, silent, game, kind, ...(answer && { answer: answer.label, key: answer.key }) }), clear: tag => call('notify.clear', { tag }),
  /** Android: what is in the way of messages while the app is closed, see ui/reach.js → { notes: may notify, battery: free, saving or limited, saver: battery saver is on, maker: of the phone, in lower case, vibration: { messages, others, nearby, games, calls }: each [pause, buzz, pause, buzz … in ms], empty when off, [0] when it is not one of ours } */
  reach: () => call('reach'), vibrate: (kind, rhythm) => call('notify.vibrate', { kind, rhythm }), exempt: () => call('reach.free'), noteSettings: () => call('reach.notes'), appSettings: () => call('settings'),
  allowNotify: () => call('notify.permit'), background: on => call('background', { on }),
  /** Only on the iPhone, whose WebView cannot read codes: a view of the shell's own. Returns the text or null if cancelled. */
  scan: bridge.qr ? async signal => {
    const stop = () => call('qr.stop').catch(() => {});
    signal?.addEventListener('abort', stop);
    try { return (await call('qr.scan')).text; } finally { signal?.removeEventListener('abort', stop); }
  } : null,
} : null;

/** Android: the WebView always considers the page visible, otherwise it would freeze in the background (Shell.java). Only the shell knows whether someone is really looking. */
const own = native?.staysAwake;
if (own) for (const [name, get] of [['hidden', () => !native.visible], ['visibilityState', () => native.visible ? 'visible' : 'hidden']]) Object.defineProperty(document, name, { get, configurable: true });
function show(on) {
  if (native.visible === on) return;
  native.visible = on;
  if (!own) return;
  document.documentElement.classList.toggle('unseen', !on);
  document.dispatchEvent(new Event('visibilitychange'));
}

const PIECE = 192 * 1024; // divisible by three, so the pieces can be converted individually
/** In one go, a large picture would noticeably stall the UI: so it crosses over in small pieces. Returns the job they are collected under. */
async function inPieces(bytes) {
  const job = `g${++count}`; let at = 0;
  do { await call('gallery.part', { job, data: await asText(bytes.subarray(at, at + PIECE)) }); at += PIECE; } while (at < bytes.length);
  return job;
}
const asText = part => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => reject(r.error); r.readAsDataURL(new Blob([part])); });
/**
 * Received pictures go straight into the phone's gallery and come out like an ordinary file (/galerie, answered by the shell).
 */
export const nativeGallery = {
  supported: true, own: true,
  state: async () => 'ready', choose: async () => false, unlock: async () => true,
  async save(name, bytes, mime) {
    return (await call('gallery.save', { name, mime, job: await inPieces(bytes) })).uri;
  },
  async read(uri) {
    const res = await fetch(`galerie?uri=${encodeURIComponent(uri)}`);
    if (res.status === 404) return null; // deleted
    if (!res.ok) throw new Error('That didn’t work');
    return res.blob();
  },
};
