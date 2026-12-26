// Ablaufprotokoll der Seite: In Debug-Fassungen der Android-App geht es an die Hülle, im Browser mit localStorage.protokoll = '1' in die Konsole.
import { log, trace } from '../core/trace.js';

const TICK = 10_000, STATUS = 60_000;

export function startTrail(sink) {
  if (trace.sink) return;
  trace.sink = sink;
  log('Seite', `Protokoll beginnt, ${document.hidden ? 'im Hintergrund' : 'sichtbar'}`);
  for (const type of ['freeze', 'resume']) document.addEventListener(type, () => log('Seite', type === 'freeze' ? 'WIRD EINGEFROREN' : 'taut auf'));
  addEventListener('error', e => log('Fehler', `${e.message} (${e.filename?.split('/').pop()}:${e.lineno})`));
  addEventListener('unhandledrejection', e => log('Fehler', `${e.reason?.message ?? e.reason}`));
  let last = Date.now();
  setInterval(() => { const now = Date.now(), gap = now - last - TICK; last = now; if (gap > 3000) log('Seite', `stand ${Math.round(gap / 1000)} s still`); }, TICK);
}
/** Jede Minute eine Zeile zur Lage */
export function watchState(m) {
  setInterval(() => log('Lage', () => {
    const relays = m.relays(), idle = m.waking();
    return `${document.hidden ? 'im Hintergrund' : 'sichtbar'}, Server ${relays.filter(r => r.connected).length}/${relays.length}, in der Nähe ${m.near?.peers().length ?? 'aus'}, wartend ${m.outbox.size}${idle ? `, wach wegen: ${idle}` : ''}`;
  }), STATUS);
}
