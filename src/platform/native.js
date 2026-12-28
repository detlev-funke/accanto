// Brücke zur nativen Hülle (android/, ios/). Im Browser ist native null, dort bleibt alles beim Alten.
// Aufrufe: accantoNative.call(id, methode, json); Antworten und Ereignisse kommen über window.accantoEvent(json). Binärdaten als Base64.
import { fromBase64, toBase64 } from '../core/bytes.js';

const bridge = globalThis.accantoNative;
const waiting = new Map(), listeners = new Map();
let count = 0;
const on = (type, fn) => { listeners.set(type, [...(listeners.get(type) ?? []), fn]); };
const emit = e => { for (const fn of listeners.get(e.t) ?? []) try { fn(e); } catch (err) { console.error('Hülle', err); } };
function call(method, args = {}) {
  return new Promise((resolve, reject) => { const id = `a${++count}`; waiting.set(id, { resolve, reject }); bridge.call(id, method, JSON.stringify(args)); });
}
if (bridge) globalThis.accantoEvent = text => {
  const e = JSON.parse(text);
  if (e.t !== 'result') return emit(e);
  const w = waiting.get(e.id);
  waiting.delete(e.id);
  if (e.ok) w?.resolve(e.value); else w?.reject(Object.assign(new Error(e.error || 'Das hat nicht geklappt'), { code: e.code }));
};

/** Funkgerät für near.js. Ist Bluetooth aus oder nicht erlaubt, wartet es still und legt los, sobald es geht. */
function createRadio() {
  let wanted = null, early = []; // early: Was ankam, bevor jemand zuhört. Die Hülle hat die Seite dafür geweckt
  const deliver = e => { if (radio.onevent) radio.onevent(e); else if (early.length < 500) early.push(e); };
  const go = () => call('radio.start', { id: wanted }).catch(e => console.warn('Funk wartet', e.message));
  const watchers = new Set(), told = state => { radio.state = state; watchers.forEach(fn => fn()); };
  const radio = {
    onevent: null, state: null, // null: Die Hülle hat sich noch nicht gemeldet
    async start(id) { wanted = id; await go(); const list = early; early = []; list.forEach(deliver); },
    rotate(id) { wanted = id; return call('radio.rotate', { id }).catch(go); },
    /** Am Lagerfeuer zählt jede Sekunde: auch unsichtbar oft senden und suchen. */
    eager(on) { return call('radio.eager', { on }).catch(() => {}); },
    stop() { wanted = null; early = []; return call('radio.stop'); },
    watch(fn) { watchers.add(fn); return () => watchers.delete(fn); }, told,
    async permit() {
      const { radio: state, blocked } = await call('radio.permit');
      told(state);
      if (blocked) await call('settings'); // Android fragt nicht noch einmal, dort lässt es sich erlauben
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

/** Standort und Blickrichtung. start() liefert {ok, blocked?} und wirft mit code „off“, wenn der Standort ausgeschaltet ist; er meldet sich dann, sobald es doch geht. */
function createPlace() {
  const place = {
    onfix: null, onheading: null, // ({lat, lon, acc, at}), (Grad)
    /** rough: Der ungefähre Ort genügt. pace: in diesem Takt (Sekunden) auch weiter, wenn die App nicht zu sehen ist; 0 = dann nicht */
    start: (rough = false, pace = 0, fine = false) => call('place.start', { rough, pace, fine }), stop: () => call('place.stop'),
  };
  on('place', ({ lat, lon, acc, at }) => place.onfix?.({ lat, lon, acc, at }));
  on('heading', ({ deg }) => place.onheading?.(deg));
  return place;
}

export const native = bridge ? {
  /** Im Hintergrund: listen() lässt die Hülle an den Relays mithören ({ live }), sleep() beendet diese Seite, bis etwas kommt oder jemand sie ansieht. */
  listen: watch => call('nap.listen', watch), sleep: path => call('nap.sleep', { path }), awake: () => call('nap.awake').catch(() => {}),
  /** Die Hülle zeigt die Dateien aus der App; Einladungslinks brauchen eine Adresse, die auch im Browser funktioniert. */
  home: 'https://detlev-funke.github.io/accanto/',
  radio: createRadio(), place: createPlace(), on, visible: true,
  /** Das iPhone hält Apps im Hintergrund an; der Schalter dafür wäre ein leeres Versprechen. */
  staysAwake: !bridge.qr,
  async ready() { const info = await call('ready'); native.radio.told(info.radio); native.version = info.version; native.debug = !!info.debug; native.updates = !!info.updates; show(info.visible !== false); on('visible', e => show(e.on)); return info; },
  /** Ablaufprotokoll der Hülle, nur in Debug-Fassungen */
  log: (area, text) => { call('log', { area, text }).catch(() => {}); }, shareLog: () => call('log.share'),
  /** Schlüsselbund des Geräts, siehe core/sealed.js. Fehlt der Schlüssel dort für immer, ist der code „gone“. failed: Es ging nicht, das Konto liegt offen in der Datenbank. */
  safe: { failed: false, seal: async text => (await call('safe.seal', { text })).sealed, open: async sealed => (await call('safe.open', { sealed })).text, forget: () => call('safe.forget') },
  /** Spracherkennung des Handys, siehe speech.js */
  speech: (method, args) => call(`speech.${method}`, args),
  /** auto, light oder dark: Ränder und Leisten der Hülle */
  look: mode => call('look', { mode }),
  /** Geplantes, siehe ui/planned.js. at: der nächste Zeitpunkt in Millisekunden oder 0, dafür stellt Android einen Wecker und meldet „due“. list: [{ at, title, text, path }], damit erinnert das iPhone. → { exact }: Android darf genau wecken */
  due: (at, list) => call('due.set', { at, list }), permitExact: () => call('due.permit'),
  /** Neue Fassungen von GitHub (nur Android), siehe ui/update.js. check liefert die Version oder null; install lädt, prüft und lässt Android fragen, watch meldet, wie weit es ist. */
  update: { check: () => call('update.check'), install: version => call('update.install', { version }), watch: fn => { on('update', fn); return () => listeners.set('update', listeners.get('update').filter(f => f !== fn)); } },
  /** Farbe des Symbols auf dem Startbildschirm, siehe src/ui/symbol.js */
  symbol: id => call('symbol', { id }),
  /** Was die Hülle auch dann anzeigt, wenn keine Seite läuft, in der gewählten Sprache */
  words: words => call('words', words),
  /** Android: fn(Datei oder null) für ein GIF oder Bild, das jemand in der Tastatur aussucht */
  onContent: fn => on('content', ({ mime, data }) => fn(data ? new File([fromBase64(data)], `${mime === 'image/gif' ? 'GIF' : 'Bild'}.${mime.split('/')[1].replace('jpeg', 'jpg')}`, { type: mime }) : null)),
  share: text => call('share', { text }),
  /** Android: diese Chats [{ id, name, icon: PNG als Base64 }] im Teilen-Menü anbieten, siehe ui/shortcuts.js */
  chats: list => call('chats', { list }),
  /** Was andere Apps an Accanto geben, siehe shared.js */
  shared: id => bridge.qr ? null : call('shared', { id }), sharedDone: id => bridge.qr ? null : call('shared.done', { id }),
  sharedFile: async (id, n) => { const res = await fetch(`geteilt?id=${encodeURIComponent(id)}&n=${n}`); return res.ok ? res.blob() : null; },
  /** Nur Android legt die Aufnahme sofort in die Galerie: behalten (liefert den Verweis) oder wieder löschen */
  photo: bridge.qr ? null : async keep => (await call('photo', { keep })).uri,
  /** Anrufe: ring klingelt mit dem Rufton des Handys, bis clear es beendet; calling stellt Ton, Bildschirm und Hintergrund darauf ein; quiet: Das Handy ist auf lautlos. */
  ring: (tag, title, text, path) => bridge.qr ? native.notify(tag, title, text, path) : call('ring', { tag, title, text, path }),
  calling: on => call('call', { on }), quiet: async () => !bridge.qr && (await call('quiet')).quiet,
  /** still: Steht die Meldung schon da, ändert sich nur ihr Text. silent: ohne Ton, wer schickt, möchte nicht stören */
  notify: (tag, title, text, path, still = false, silent = false) => call('notify', { tag, title, text, path, still, silent }), clear: tag => call('notify.clear', { tag }),
  allowNotify: () => call('notify.permit'), background: on => call('background', { on }),
  /** Nur auf dem iPhone, dessen WebView keine Codes lesen kann: ein eigenes Bild der Hülle. Liefert den Text oder null bei Abbruch. */
  scan: bridge.qr ? async signal => {
    const stop = () => call('qr.stop').catch(() => {});
    signal?.addEventListener('abort', stop);
    try { return (await call('qr.scan')).text; } finally { signal?.removeEventListener('abort', stop); }
  } : null,
} : null;

/** Android: Die WebView hält die Seite immer für sichtbar, sonst fröre sie im Hintergrund ein (Shell.java). Ob wirklich jemand hinsieht, weiß nur die Hülle. */
const own = native?.staysAwake;
if (own) for (const [name, get] of [['hidden', () => !native.visible], ['visibilityState', () => native.visible ? 'visible' : 'hidden']]) Object.defineProperty(document, name, { get, configurable: true });
function show(on) {
  if (native.visible === on) return;
  native.visible = on;
  if (!own) return;
  document.documentElement.classList.toggle('unseen', !on);
  document.dispatchEvent(new Event('visibilitychange'));
}

const PIECE = 192 * 1024; // durch drei teilbar, dann lassen sich die Stücke einzeln umwandeln
const asText = part => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => reject(r.error); r.readAsDataURL(new Blob([part])); });
/**
 * Empfangene Bilder gehen ohne Umweg in die Galerie des Handys. Am Stück würde ein großes Bild die Oberfläche spürbar anhalten:
 * Hinein geht es deshalb in kleinen Stücken, heraus wie eine gewöhnliche Datei (/galerie, beantwortet die Hülle).
 */
export const nativeGallery = {
  supported: true, own: true,
  state: async () => 'ready', choose: async () => false, unlock: async () => true,
  async save(name, bytes, mime) {
    const job = `g${++count}`; let at = 0;
    do { await call('gallery.part', { job, data: await asText(bytes.subarray(at, at + PIECE)) }); at += PIECE; } while (at < bytes.length);
    return (await call('gallery.save', { name, mime, job })).uri;
  },
  async read(uri) {
    const res = await fetch(`galerie?uri=${encodeURIComponent(uri)}`);
    if (res.status === 404) return null; // gelöscht
    if (!res.ok) throw new Error('Das hat nicht geklappt');
    return res.blob();
  },
};
