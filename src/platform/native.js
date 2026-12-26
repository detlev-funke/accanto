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
  let wanted = null;
  const go = () => call('radio.start', { id: wanted }).catch(e => console.warn('Funk wartet', e.message));
  const radio = {
    onevent: null, state: 'off', onstate: null,
    start(id) { wanted = id; return go(); },
    rotate(id) { wanted = id; return call('radio.rotate', { id }).catch(go); },
    stop() { wanted = null; return call('radio.stop'); },
    async permit() {
      const { radio: state, blocked } = await call('radio.permit');
      radio.state = state; radio.onstate?.();
      if (blocked) await call('settings'); // Android fragt nicht noch einmal, dort lässt es sich erlauben
      return ['ready', 'running'].includes(radio.state);
    },
    connect: async id => (await call('radio.connect', { id })).link,
    send: (link, data) => call('radio.send', { link, data: toBase64(data) }),
    close: link => call('radio.close', { link }),
  };
  on('radio', ({ state }) => { radio.state = state; radio.onstate?.(); if (state === 'ready' && wanted) go(); });
  for (const t of ['seen', 'link', 'closed']) on(t, e => radio.onevent?.(e));
  on('data', e => radio.onevent?.({ ...e, data: fromBase64(e.data) }));
  return radio;
}

/** Standort und Blickrichtung. start() liefert {ok, blocked?} und wirft mit code „off“, wenn der Standort ausgeschaltet ist; er meldet sich dann, sobald es doch geht. */
function createPlace() {
  const place = {
    onfix: null, onheading: null, // ({lat, lon, acc, at}), (Grad)
    /** rough: Der ungefähre Ort genügt. */
    start: (rough = false) => call('place.start', { rough }), stop: () => call('place.stop'),
  };
  on('place', ({ lat, lon, acc, at }) => place.onfix?.({ lat, lon, acc, at }));
  on('heading', ({ deg }) => place.onheading?.(deg));
  return place;
}

export const native = bridge ? {
  /** Die Hülle zeigt die Dateien aus der App; Einladungslinks brauchen eine Adresse, die auch im Browser funktioniert. */
  home: 'https://detlev-funke.github.io/accanto/',
  radio: createRadio(), place: createPlace(), on, visible: true,
  /** Das iPhone hält Apps im Hintergrund an; der Schalter dafür wäre ein leeres Versprechen. */
  staysAwake: !bridge.qr,
  async ready() { const info = await call('ready'); native.radio.state = info.radio; on('visible', e => { native.visible = e.on; }); return info; },
  share: text => call('share', { text }),
  notify: (tag, title, text, path) => call('notify', { tag, title, text, path }), clear: tag => call('notify.clear', { tag }),
  allowNotify: () => call('notify.permit'), background: on => call('background', { on }),
  /** Nur auf dem iPhone, dessen WebView keine Codes lesen kann: ein eigenes Bild der Hülle. Liefert den Text oder null bei Abbruch. */
  scan: bridge.qr ? async signal => {
    const stop = () => call('qr.stop').catch(() => {});
    signal?.addEventListener('abort', stop);
    try { return (await call('qr.scan')).text; } finally { signal?.removeEventListener('abort', stop); }
  } : null,
} : null;

/** Empfangene Bilder gehen ohne Umweg in die Galerie des Handys. */
export const nativeGallery = {
  supported: true, own: true,
  state: async () => 'ready', choose: async () => false, unlock: async () => true,
  save: async (name, bytes, mime) => (await call('gallery.save', { name, mime, data: toBase64(bytes) })).uri,
  async read(uri) { const f = await call('gallery.read', { uri }); return f ? new Blob([fromBase64(f.data)], { type: f.mime }) : null; },
};
