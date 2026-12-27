// Standort und Kompass, nur solange jemand sie braucht. In der nativen Hülle über native.place, sonst über den Browser.
import { native } from './native.js';

let watch = null, onHeading = null, again = null, tracking = false;
const waiting = new Set(); // once() neben einer laufenden Ortung
const absolute = 'ondeviceorientationabsolute' in globalThis ? 'deviceorientationabsolute' : 'deviceorientation';
function turned(e) {
  const deg = e.webkitCompassHeading ?? (e.absolute && e.alpha !== null ? 360 - e.alpha : null);
  if (deg !== null) onHeading?.((deg + (screen.orientation?.angle ?? 0) + 360) % 360);
}

export const place = {
  /** onfix({lat, lon, acc}), onheading(Grad), onblocked(aus): kein Zugriff auf den Standort; aus: Er ist am ganzen Gerät ausgeschaltet. pace: Takt in Sekunden, für die native App; fine: trotzdem jeden Schritt, für den Kompass */
  async start({ onfix: tell, onheading, onblocked, pace = 15, fine = false }) {
    onHeading = onheading; tracking = true;
    const onfix = fix => { waiting.forEach(fn => fn(fix)); tell(fix); };
    if (native?.place) {
      Object.assign(native.place, { onfix, onheading });
      const { ok, off } = await native.place.start(false, pace, fine).catch(e => { if (e.code === 'off') return { off: true }; throw e; });
      if (!ok) onblocked(!!off);
      return;
    }
    addEventListener(absolute, turned);
    if (!navigator.geolocation) return onblocked();
    const clear = () => { if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; };
    const locate = () => {
      clear();
      watch = navigator.geolocation.watchPosition(({ coords: c }) => onfix({ lat: c.latitude, lon: c.longitude, acc: c.accuracy }),
        e => { if (e.code === e.PERMISSION_DENIED) { clear(); onblocked(); } }, { enableHighAccuracy: true, maximumAge: 5000 });
    };
    again?.(); // nach „Nein“ meldet sich dieselbe Ortung nie wieder, auch wenn es inzwischen erlaubt ist
    const retry = () => { if (watch === null && !document.hidden) locate(); };
    let state; navigator.permissions?.query({ name: 'geolocation' }).then(s => { if (again === stop) { state = s; s.addEventListener('change', retry); } }, () => {});
    const stop = () => { document.removeEventListener('visibilitychange', retry); state?.removeEventListener('change', retry); clear(); };
    document.addEventListener('visibilitychange', retry); again = stop;
    locate();
  },
  pace(seconds, fine) { if (tracking) native?.place?.start(false, seconds, fine).catch(() => {}); },
  stop() {
    onHeading = null; tracking = false;
    if (native?.place) { native.place.stop().catch(() => {}); return; }
    removeEventListener(absolute, turned);
    again?.(); again = null;
  },
  /** Einmal ungefähr: Ort oder null, wenn gerade keiner zu bekommen ist. Wirft mit code „off“ (Standort aus) oder „blocked“. */
  async once(ms = 20_000) {
    if (!tracking && !native?.place) return new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(({ coords: c }) => ok({ lat: c.latitude, lon: c.longitude, acc: c.accuracy }),
      e => e.code === e.PERMISSION_DENIED ? no(Object.assign(new Error('Accanto darf deinen Standort nicht sehen. Erlaube ihn in den Einstellungen deines Geräts.'), { code: 'blocked' })) : ok(null), { maximumAge: 1_800_000, timeout: ms }) : ok(null));
    let done;
    const fix = new Promise(ok => { done = ok; waiting.add(ok); });
    const timer = setTimeout(done, ms, null);
    try {
      if (!tracking) {
        native.place.onfix = x => waiting.forEach(fn => fn(x));
        if (!(await native.place.start(true)).ok) throw Object.assign(new Error('Accanto darf deinen Standort nicht sehen. Erlaube ihn in den Einstellungen deines Geräts.'), { code: 'blocked' });
      }
      return await fix;
    } finally {
      clearTimeout(timer); waiting.delete(done);
      if (!tracking && !waiting.size && native?.place) native.place.stop().catch(() => {});
    }
  },
  /** iPhone im Browser: Der Kompass braucht eine Erlaubnis, und die gibt es nur direkt nach einem Tippen. */
  async askCompass() { try { await globalThis.DeviceOrientationEvent?.requestPermission?.(); } catch { /* dann ohne Kompass: Norden ist oben */ } },
};
