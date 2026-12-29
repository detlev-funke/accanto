// In the background: if nothing happens for a while, the whole page goes to sleep. The native shell keeps listening and restarts it as soon as something arrives.
import { log } from '../core/trace.js';
import { playing } from './bubble-media.js';
import { writing } from './said.js';
import { unsent } from './composer.js';
import { begun } from './feedback.js';
import { onField } from './pong.js';
import { uploading } from './uploads.js';

const IDLE = 60_000, BRIEF = 15_000, JUST_LEFT = 90_000, LOOK = 20_000, OFTEN = 5000, MAX_REST = 15 * 60_000; // only just put away: wait longer, then the app is there at once at the next look
/** Something that would be lost by sleeping: a draft, a file in transit, a half-completed sheet, audio playing, a recording being turned into text, a game of Pong, a call. */
const unfinished = m => m.phone.busy || unsent() || begun() || uploading() || playing() || writing() || onField() || [...document.querySelectorAll('dialog[open] input:not([type=checkbox], [type=radio]), dialog[open] textarea')].some(x => x.value);

export function watchIdle({ m, platform: { native } }) {
  let since = Date.now(), trying = false, told = '', next = 0, rest = LOOK, talk = native.visible !== false, looked = 0; // talk: someone was here or is typing right now, so more is probably about to come
  const tell = why => { if (why !== told) { told = why; log('Sleep', why); } };
  const seen = () => native.visible, awake = () => { since = Date.now(); };
  m.addEventListener('change', ({ detail: { type } }) => { if (type === 'message') talk = true; if (type !== 'relays') awake(); });
  native.on('visible', () => { since = Date.now() + JUST_LEFT; talk = true; next = 0; rest = LOOK; });
  // Only woken briefly, and there was nothing for me: go straight back to sleep. All servers must have been reached for this, otherwise something may still be missing
  const idle = () => talk || m.relays().some(r => !r.connected) ? IDLE : BRIEF;
  setInterval(async () => {
    if (trying || talk && Date.now() - looked < LOOK) return;
    looked = Date.now();
    const why = seen() ? 'visible' : !m.me || !m.settings.background ? 'background is off' : Date.now() - since < idle() ? 'something was going on just now' : unfinished(m) ? 'something is unfinished' : m.waking();
    tell(why ? `stays awake: ${why}` : 'wants to sleep');
    if (why || Date.now() < next) return;
    trying = true; next = Date.now() + (rest = Math.min(rest * 2, MAX_REST)); // Every attempt opens connections: if it does not work, try less and less often
    try {
      const watch = await m.watch(), online = m.relays().filter(r => r.connected).length;
      if (!watch || !online) return tell(`stays awake: ${watch ? 'no server connected' : m.waking()}`);
      const { live } = await native.listen(watch), before = since;
      if (live < Math.min(2, online)) tell(`stays awake: only ${live} servers listening`);
      // First the shell starts listening, then check once more: that way nothing slips through
      if (live >= Math.min(2, online) && await m.watch() && since === before && Date.now() - since >= idle() && !seen() && !unfinished(m)) { await m.doze(); await native.sleep(location.hash.replace(/^#\/?/, '')); }
    } catch (e) { console.warn('Sleep', e.message); } finally { trying = false; native.awake(); } // only those who stayed awake get here
  }, OFTEN);
}
