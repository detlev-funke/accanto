// Accanto runs in one window at a time, otherwise two would get in each other's way when saving. Another one hands its link over to the one that is open, or takes its place.
import { isPath } from '../core/profiles.js';
import { h, toast } from './dom.js';
import { appButton } from './in-app.js';
import { t } from './lang.js';
import { guard } from './parts.js';

const LOCK = 'accanto', LINE = 'accanto-fenster', AGAIN = 400, GIVE_UP = 3000;
const pause = ms => new Promise(ok => setTimeout(ok, ms));
/** Starts anew on the start page: the link that was open here belongs to the other window now. */
const makeWay = () => { history.replaceState(null, '', '#/'); location.reload(); };

/** → true: this is the one window. steal: take it from a window that has agreed or no longer answers; that one notices and makes way. */
function hold(how) {
  let mine = false;
  return new Promise(resolve => {
    navigator.locks.request(LOCK, how, lock => { mine = !!lock; resolve(mine); return lock ? new Promise(() => {}) : undefined; }).catch(e => { if (mine) makeWay(); else { console.warn('Window', e.message); resolve(false); } });
  });
}
/** Asks the open window until it answers; it may still be starting. → 'done', 'busy' or '' */
function ask(what, path) {
  return new Promise(resolve => {
    const line = new BroadcastChannel(LINE), id = crypto.randomUUID(), say = () => line.postMessage({ t: what, path, id });
    const end = x => { clearInterval(again); clearTimeout(late); line.close(); resolve(x); }, again = setInterval(say, AGAIN), late = setTimeout(end, GIVE_UP, '');
    line.onmessage = ({ data }) => { if (data?.id === id && ['done', 'busy'].includes(data.t)) end(data.t); };
    say();
  });
}
/** In the open window. open(path): go there. busy(): something would be lost if this window closed Accanto now */
export function answerWindows({ open, busy }) {
  if (!globalThis.BroadcastChannel) return;
  const line = new BroadcastChannel(LINE); let last = '';
  line.onmessage = ({ data }) => {
    const { t: what, path, id } = data ?? {}; if (!['open', 'move'].includes(what)) return;
    if (what === 'open' && !isPath(path)) return;
    if (what === 'move' && busy()) return line.postMessage({ t: 'busy', id });
    line.postMessage({ t: 'done', id }); if (id === last) return; last = id; // the same question once more
    if (what === 'move') return makeWay();
    window.focus(); open(path);
  };
}

/** → once this window may carry on. native: the shell has only one window; at most, the previous page is just going to sleep there. */
export async function onlyWindow(ctx, main, native) {
  if (!navigator.locks || await hold(native ? {} : { ifAvailable: true })) return;
  const path = location.hash.replace(/^#\/?/, ''), handed = !!path && isPath(path) && await ask('open', path) === 'done';
  await new Promise(resolve => {
    const el = h('div', { class: 'empty' }, h('h2', {}, handed ? t('Opened in your other window') : t('Accanto is already open')),
      h('p', { role: 'status' }, handed ? t('Accanto is already running there, and your link is waiting for you.') : t('Switch to the other window, or carry on here. Accanto then closes over there.')),
      h('button', { class: `btn ${handed ? '' : 'primary'}`, onclick: guard(async () => {
        if (await ask('move') === 'busy') return toast(t('Something is still going on in the other window, such as a call or a message you haven’t sent. Finish it there first.'), 6000);
        await pause(300); if (await hold({ steal: true })) { el.remove(); resolve(); }
      }) }, t('Carry on here')), appButton(ctx));
    main.append(el); main.parentElement.dataset.pane = 'main';
  });
}
