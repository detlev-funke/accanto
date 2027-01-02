// In the background: if nothing happens for a while, the whole page goes to sleep. The native shell keeps listening and restarts it as soon as something arrives.
import { together } from '../core/profiles.js';
import { log } from '../core/trace.js';
import { playing } from './bubble-media.js';
import { writing } from './said.js';
import { unsent } from './composer.js';
import { begun } from './feedback.js';
import { onField } from './pong.js';
import { uploading } from './uploads.js';

const IDLE = 60_000, BRIEF = 15_000, JUST_LEFT = 90_000, LOOK = 20_000, OFTEN = 5000, MAX_REST = 15 * 60_000; // only just put away: wait longer, then the app is there at once at the next look
/** Something that would be lost by sleeping: an edit, a picture being chosen, a file in transit, a half-completed sheet, an answer to a question, audio playing, a recording being turned into text, a game of Pong, a call. */
export const unfinished = all => all.some(m => m.phone.busy) || unsent() || begun() || uploading() || playing() || writing() || onField() || [...document.querySelectorAll('dialog[open] input:not([type=checkbox], [type=radio]), dialog[open] textarea, .talk input, .talk textarea')].some(x => x.value);

/** Sleeps only when all profiles can. */
export function watchIdle(ctx) {
  const { platform: { native } } = ctx, all = () => ctx.all.filter(c => c.m?.me).map(c => c.m);
  let since = Date.now(), trying = false, told = '', next = 0, rest = LOOK, talk = native.visible !== false, looked = 0; // talk: someone was here or is typing right now, so more is probably about to come
  const waking = () => all().map(m => m.waking()).find(Boolean) ?? '';
  const tell = why => { if (why !== told) { told = why; log('Sleep', why); } };
  const seen = () => native.visible, awake = () => { since = Date.now(); };
  const heed = m => m.addEventListener('change', ({ detail: { type } }) => { if (type === 'message') talk = true; if (type !== 'relays') awake(); });
  for (const c of ctx.all) if (c.m) heed(c.m);
  document.addEventListener('profiles', ({ detail }) => { if (detail?.added) heed(detail.added.m); });
  native.on('visible', () => { since = Date.now() + JUST_LEFT; talk = true; next = 0; rest = LOOK; });
  // Only woken briefly, and there was nothing for me: go straight back to sleep. All servers must have been reached for this, otherwise something may still be missing
  const idle = () => talk || all().some(m => m.relays().some(r => !r.connected)) ? IDLE : BRIEF;
  setInterval(async () => {
    if (trying || talk && Date.now() - looked < LOOK) return;
    looked = Date.now();
    const why = seen() ? 'visible' : !all().some(m => m.settings.background) ? 'background is off' : Date.now() - since < idle() ? 'something was going on just now' : unfinished(all()) ? 'something is unfinished' : waking();
    tell(why ? `stays awake: ${why}` : 'wants to sleep');
    if (why || Date.now() < next) return;
    trying = true; next = Date.now() + (rest = Math.min(rest * 2, MAX_REST)); // Every attempt opens connections: if it does not work, try less and less often
    try {
      const look = async () => together(await Promise.all(all().map(m => m.watch()))), up = new Set(all().flatMap(m => m.relays()).filter(r => r.connected).map(r => r.url));
      const watch = await look(), need = watch?.groups.map(g => Math.min(2, g.relays.filter(url => up.has(url)).length));
      if (!watch || need.includes(0)) return tell(`stays awake: ${watch ? 'no server connected' : waking()}`);
      const { live } = await native.listen(watch), before = since;
      const enough = need.every((n, i) => live[i] >= n); if (!enough) tell(`stays awake: only ${live} servers listening`);
      // First the shell starts listening, then check once more: that way nothing slips through
      if (enough && await look() && since === before && Date.now() - since >= idle() && !seen() && !unfinished(all())) { await Promise.all(all().map(m => m.doze())); await native.sleep(location.hash.replace(/^#\/?/, '')); }
    } catch (e) { console.warn('Sleep', e.message); } finally { trying = false; native.awake(); } // only those who stayed awake get here
  }, OFTEN);
}
