// Event log of the page: in debug versions of the Android app it goes to the native shell, in the browser with localStorage.protokoll = '1' to the console.
import { log, trace } from '../core/trace.js';

const TICK = 10_000, STATUS = 60_000;

export function startTrail(sink) {
  if (trace.sink) return;
  trace.sink = sink;
  log('Page', `Log starts, ${document.hidden ? 'in the background' : 'visible'}`);
  for (const type of ['freeze', 'resume']) document.addEventListener(type, () => log('Page', type === 'freeze' ? 'IS BEING FROZEN' : 'thaws'));
  addEventListener('error', e => log('Error', `${e.message} (${e.filename?.split('/').pop()}:${e.lineno})`));
  addEventListener('unhandledrejection', e => log('Error', `${e.reason?.message ?? e.reason}`));
  let last = Date.now();
  setInterval(() => { const now = Date.now(), gap = now - last - TICK; last = now; if (gap > 3000) log('Page', `stood still for ${Math.round(gap / 1000)} s`); }, TICK);
}
/** One line on the state every minute */
export function watchState(m) {
  setInterval(() => log('State', () => {
    const relays = m.relays(), idle = m.waking();
    return `${document.hidden ? 'in the background' : 'visible'}, servers ${relays.filter(r => r.connected).length}/${relays.length}, nearby ${m.near?.peers().length ?? 'off'}, waiting ${m.outbox.size}${idle ? `, awake because of: ${idle}` : ''}`;
  }), STATUS);
}
