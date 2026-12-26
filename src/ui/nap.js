// Im Hintergrund: Ist eine Weile nichts los, geht die ganze Seite schlafen. Die native Hülle hört weiter zu und startet sie neu, sobald etwas kommt.
import { playing } from './bubble-media.js';
import { unsent } from './composer.js';
import { uploading } from './uploads.js';

const IDLE = 120_000, JUST_LEFT = 180_000, LOOK = 20_000; // eben erst weggelegt: länger warten, dann ist die App beim nächsten Blick sofort da
/** Etwas, das beim Schlafen verloren ginge: ein Entwurf, eine Datei unterwegs, ein halb ausgefülltes Blatt, laufender Ton. */
const unfinished = () => unsent() || uploading() || playing() || [...document.querySelectorAll('dialog[open] input:not([type=checkbox], [type=radio]), dialog[open] textarea')].some(x => x.value);

export function watchIdle({ m, platform: { native } }) {
  let since = Date.now(), trying = false;
  const seen = () => native.visible, awake = () => { since = Date.now(); };
  m.addEventListener('change', ({ detail: { type } }) => { if (type !== 'relays') awake(); });
  native.on('visible', () => { since = Date.now() + JUST_LEFT; });
  setInterval(async () => {
    if (trying || seen() || !m.settings.background || Date.now() - since < IDLE || unfinished()) return;
    trying = true;
    try {
      const watch = await m.watch(), online = m.relays().filter(r => r.connected).length;
      if (!watch || !online) return;
      const { live } = await native.listen(watch), before = since;
      // Erst hört die Hülle zu, dann noch einmal nachsehen: So fällt nichts dazwischen
      if (live >= Math.min(2, online) && await m.watch() && since === before && Date.now() - since >= IDLE && !seen() && !unfinished()) await native.sleep(location.hash.replace(/^#\/?/, ''));
    } catch (e) { console.warn('Schlafen', e.message); } finally { trying = false; native.awake(); } // hier kommt nur an, wer wach geblieben ist
  }, LOOK);
}
