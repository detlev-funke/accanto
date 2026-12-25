// Standort und Kompass, nur solange jemand sie braucht. In der nativen Hülle über native.place, sonst über den Browser.
import { native } from './native.js';

let watch = null, onHeading = null;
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
    if (watch === null) watch = navigator.geolocation.watchPosition(({ coords: c }) => onfix({ lat: c.latitude, lon: c.longitude, acc: c.accuracy }),
      e => { if (e.code === e.PERMISSION_DENIED) onblocked(); }, { enableHighAccuracy: true, maximumAge: 5000 });
  },
  stop() {
    onHeading = null;
    if (native?.place) { native.place.stop().catch(() => {}); return; }
    removeEventListener(absolute, turned);
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = null;
  },
  /** iPhone im Browser: Der Kompass braucht eine Erlaubnis, und die gibt es nur direkt nach einem Tippen. */
  async askCompass() { try { await globalThis.DeviceOrientationEvent?.requestPermission?.(); } catch { /* dann ohne Kompass: Norden ist oben */ } },
};
