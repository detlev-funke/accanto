// Im Hintergrund: Ist eine Weile nichts los, geht die ganze Seite schlafen. Die native Hülle hört weiter zu und startet sie neu, sobald etwas kommt.
import { log } from '../core/trace.js';
import { playing } from './bubble-media.js';
import { writing } from './said.js';
import { unsent } from './composer.js';
import { begun } from './feedback.js';
import { onField } from './pong.js';
import { uploading } from './uploads.js';

const IDLE = 60_000, BRIEF = 15_000, JUST_LEFT = 90_000, LOOK = 20_000, OFTEN = 5000, MAX_REST = 15 * 60_000; // eben erst weggelegt: länger warten, dann ist die App beim nächsten Blick sofort da
/** Etwas, das beim Schlafen verloren ginge: ein Entwurf, eine Datei unterwegs, ein halb ausgefülltes Blatt, laufender Ton, eine Aufnahme auf dem Weg zum Text, eine Partie Pong, ein Anruf. */
const unfinished = m => m.phone.busy || unsent() || begun() || uploading() || playing() || writing() || onField() || [...document.querySelectorAll('dialog[open] input:not([type=checkbox], [type=radio]), dialog[open] textarea')].some(x => x.value);

export function watchIdle({ m, platform: { native } }) {
  let since = Date.now(), trying = false, told = '', next = 0, rest = LOOK, talk = native.visible !== false, looked = 0; // talk: Jemand war da oder schreibt gerade, dann kommt vermutlich gleich noch etwas
  const tell = why => { if (why !== told) { told = why; log('Schlaf', why); } };
  const seen = () => native.visible, awake = () => { since = Date.now(); };
  m.addEventListener('change', ({ detail: { type } }) => { if (type === 'message') talk = true; if (type !== 'relays') awake(); });
  native.on('visible', () => { since = Date.now() + JUST_LEFT; talk = true; next = 0; rest = LOOK; });
  // Nur kurz geweckt, und es war nichts für mich: gleich wieder schlafen. Dazu müssen alle Server erreicht sein, sonst fehlt vielleicht noch etwas
  const idle = () => talk || m.relays().some(r => !r.connected) ? IDLE : BRIEF;
  setInterval(async () => {
    if (trying || talk && Date.now() - looked < LOOK) return;
    looked = Date.now();
    const why = seen() ? 'sichtbar' : !m.settings.background ? 'Hintergrund ist aus' : Date.now() - since < idle() ? 'eben war noch etwas los' : unfinished(m) ? 'etwas ist angefangen' : m.waking();
    tell(why ? `bleibt wach: ${why}` : 'will schlafen');
    if (why || Date.now() < next) return;
    trying = true; next = Date.now() + (rest = Math.min(rest * 2, MAX_REST)); // Jeder Versuch baut Verbindungen auf: Klappt es nicht, immer seltener probieren
    try {
      const watch = await m.watch(), online = m.relays().filter(r => r.connected).length;
      if (!watch || !online) return tell(`bleibt wach: ${watch ? 'kein Server verbunden' : m.waking()}`);
      const { live } = await native.listen(watch), before = since;
      if (live < Math.min(2, online)) tell(`bleibt wach: nur ${live} Server hören mit`);
      // Erst hört die Hülle zu, dann noch einmal nachsehen: So fällt nichts dazwischen
      if (live >= Math.min(2, online) && await m.watch() && since === before && Date.now() - since >= idle() && !seen() && !unfinished(m)) { await m.doze(); await native.sleep(location.hash.replace(/^#\/?/, '')); }
    } catch (e) { console.warn('Schlafen', e.message); } finally { trying = false; native.awake(); } // hier kommt nur an, wer wach geblieben ist
  }, OFTEN);
}
