// Location and compass, only while someone needs them. In the native shell through native.place, otherwise through the browser.
import { native } from './native.js';

let watch = null, onHeading = null, again = null, tracking = false;
const waiting = new Set(); // once() alongside a running location watch
const absolute = 'ondeviceorientationabsolute' in globalThis ? 'deviceorientationabsolute' : 'deviceorientation';
function turned(e) {
  const deg = e.webkitCompassHeading ?? (e.absolute && e.alpha !== null ? 360 - e.alpha : null);
  if (deg !== null) onHeading?.((deg + (screen.orientation?.angle ?? 0) + 360) % 360);
}

export const place = {
  /** onfix({lat, lon, acc}), onheading(degrees), onblocked(off): no access to the location; off: it is switched off for the whole device. pace: interval in seconds, for the native app; fine: every step all the same, for the compass */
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
    again?.(); // after a “no” the same location watch never reports again, even if it has been allowed since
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
  /** Once, roughly: location or null if none can be had right now. Throws with code “off” (location off) or “blocked”. */
  /** exact: as precise and fresh as possible, otherwise rough and up to half an hour old */
  async once(exact = false, ms = 20_000) {
    if (!tracking && !native?.place) return new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(({ coords: c }) => ok({ lat: c.latitude, lon: c.longitude, acc: c.accuracy }),
      e => e.code === e.PERMISSION_DENIED ? no(Object.assign(new Error('Accanto isn’t allowed to see your location. Allow it in your device settings.'), { code: 'blocked' })) : ok(null), { maximumAge: exact ? 10_000 : 1_800_000, enableHighAccuracy: exact, timeout: ms }) : ok(null));
    let done;
    const fix = new Promise(ok => { done = ok; waiting.add(ok); });
    const timer = setTimeout(done, ms, null);
    try {
      if (!tracking) {
        native.place.onfix = x => waiting.forEach(fn => fn(x));
        if (!(await native.place.start(!exact)).ok) throw Object.assign(new Error('Accanto isn’t allowed to see your location. Allow it in your device settings.'), { code: 'blocked' });
      }
      return await fix;
    } finally {
      clearTimeout(timer); waiting.delete(done);
      if (!tracking && !waiting.size && native?.place) native.place.stop().catch(() => {});
    }
  },
  /** iPhone in the browser: the compass needs a permission, which is only available directly after a tap. */
  async askCompass() { try { await globalThis.DeviceOrientationEvent?.requestPermission?.(); } catch { /* then without a compass: north is up */ } },
};
