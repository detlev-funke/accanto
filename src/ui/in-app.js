// Web or app? Anyone opening Accanto in the browser on Android, or an invite on Windows, should be able to choose; invite links often end up there although the app is installed.
// The browser does not reveal whether the app is installed. If it is missing, the attempt leads back here with “?app=fehlt”, and then it says how to get it.
import { h, icon, sheet } from './dom.js';
import { t } from './lang.js';

const PACKAGE = 'org.accanto.app', APK = 'https://github.com/detlev-funke/accanto/releases/latest/download/accanto.apk', KEY = 'accanto-im-browser', MISSING = 'app=fehlt';
const kept = store => { try { return !!store().getItem(KEY); } catch { return false; } }, keep = store => { try { store().setItem(KEY, '1'); } catch { /* private mode */ } };
const forever = () => localStorage, thisTime = () => sessionStorage;

/** Address that opens exactly this app on Android. The last “#” separates the parameters, the one in the link before it is kept. */
export function appLink(link) {
  const { protocol, host, pathname, hash } = new URL(link), place = hash.replaceAll(';', '%3B');
  return `intent://${host}${pathname}${place}#Intent;scheme=${protocol.slice(0, -1)};package=${PACKAGE};S.browser_fallback_url=${encodeURIComponent(`${protocol}//${host}${pathname}?${MISSING}${place}`)};end`;
}
export const EXE = 'https://github.com/detlev-funke/accanto/releases/latest/download/Accanto.exe', onWindows = () => /Windows NT 1\d/.test(navigator.userAgent);
/** Address the Windows app has registered for itself (windows/Setup.cs). It only takes invites. */
export const deskLink = hash => `accanto:${hash.replace(/^#\/?/, '')}`;
/** Browser on Android 10 or later, where the app runs */
export const appFits = ({ native }) => !native && Number(/Android (\d+)/.exec(navigator.userAgent)?.[1]) >= 10 && !matchMedia('(display-mode: standalone)').matches;

const invitedHere = () => location.hash.startsWith('#/add/');
/** Browser on Windows with an invite that the Windows app could take */
const deskFits = ({ native, desk }) => !native && !desk && onWindows() && invitedHere() && !matchMedia('(display-mode: standalone)').matches;
const row = (tag, sign, title, text, props) => h(tag, { class: 'row', ...props }, icon(sign), h('span', { class: 'grow' }, title, text && h('span', { class: 'block muted small' }, text)));
/** missing: the attempt to open the app has just come to nothing. */
export function chooseApp({ m, platform }, { missing = false } = {}) {
  const windows = deskFits(platform), link = windows ? deskLink(location.hash) : appLink(`${platform.home}${location.hash}`), invited = invitedHere(), body = h('div', { class: 'stack' }); let s;
  const open = () => row('a', 'next', t('Open in the app'), t('If you already have Accanto installed'), { href: link });
  const here = () => row('button', 'globe', t('Carry on here in the browser'), t('Works right away, no installation'), { type: 'button', onclick: () => { keep(forever); s.close(); } });
  const first = () => body.replaceChildren(h('div', { class: 'rows' }, open(), row('button', 'download', t('Install the app'), windows ? t('The Windows app stays reachable when you close its window, can start with the computer and tells you about messages and calls.') : t('Notifies you of new messages in the background and can do Bluetooth chat'), { type: 'button', onclick: install }), here()));
  function install() {
    body.replaceChildren(...[missing && h('p', {}, t('The app isn’t installed on this phone yet. Here’s how:')), h('ol', { class: 'steps' }, [
      t('Download the file and open it.'), windows ? t('Windows may warn you about it because the program isn’t signed. Choose “More info” and then “Run anyway”.') : t('Android asks once whether you want to allow apps from this source. Allow it and tap “Install”.'),
      invited ? t('Come back here and tap “Open in the app”. Your invitation will still be here.') : t('Come back here and tap “Open in the app”.')].map(x => h('li', {}, h('span', {}, x)))),
    m.me && h('p', { class: 'muted small' }, t('Contacts and history from this browser don’t come along by themselves. Make a backup in the settings first and restore it in the app.')),
    h('a', { class: 'btn primary wide', href: windows ? EXE : APK }, icon('download'), t('Download the app')), h('div', { class: 'rows' }, open(), here())].filter(Boolean));
  }
  missing ? install() : first();
  s = sheet(body, { title: invited ? t('Open invitation with') : t('Open Accanto with') });
  keep(thisTime);
}
/** Automatically on the first visit and for invites, until someone decides on the browser; always after an attempt without the app. */
export function offerApp(ctx) {
  const missing = location.search.includes(MISSING);
  if (missing) history.replaceState(history.state, '', `${location.pathname}${location.hash}`);
  if ((appFits(ctx.platform) || deskFits(ctx.platform)) && (missing || !kept(forever) && !kept(thisTime))) chooseApp(ctx, { missing });
}
/** So that the choice is not final */
export const appButton = ctx => (appFits(ctx.platform) || deskFits(ctx.platform)) && h('button', { type: 'button', class: 'btn plain wide', onclick: () => chooseApp(ctx) }, t('Use the app instead'));
