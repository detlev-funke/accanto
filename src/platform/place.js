// Standort und Kompass, nur solange jemand sie braucht. In der nativen Hülle über native.place, sonst über den Browser.
import { native } from './native.js';

let watch = null, onHeading = null, again = null;
const absolute = 'ondeviceorientationabsolute' in globalThis ? 'deviceorientationabsolute' : 'deviceorientation';
function turned(e) {
  const deg = e.webkitCompassHeading ?? (e.absolute && e.alpha !== null ? 360 - e.alpha : null);
  if (deg !== null) onHeading?.((deg + (screen.orientation?.angle ?? 0) + 360) % 360);
}

export const place = {
  /** onfix({lat, lon, acc}), onheading(Grad), onblocked(aus): kein Zugriff auf den Standort; aus: Er ist am ganzen Gerät ausgeschaltet */
  async start({ onfix, onheading, onblocked }) {
    onHeading = onheading;
    if (native?.place) {
      Object.assign(native.place, { onfix, onheading });
      const { ok, off } = await native.place.start().catch(e => { if (e.code === 'off') return { off: true }; throw e; });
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
  stop() {
    onHeading = null;
    if (native?.place) { native.place.stop().catch(() => {}); return; }
    removeEventListener(absolute, turned);
    again?.(); again = null;
  },
  /** iPhone im Browser: Der Kompass braucht eine Erlaubnis, und die gibt es nur direkt nach einem Tippen. */
  async askCompass() { try { await globalThis.DeviceOrientationEvent?.requestPermission?.(); } catch { /* dann ohne Kompass: Norden ist oben */ } },
};
