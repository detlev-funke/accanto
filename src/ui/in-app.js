// Web oder App? Wer Accanto auf Android im Browser öffnet, soll es sich aussuchen können; Einladungslinks landen dort oft, obwohl die App da ist.
// Ob die App installiert ist, verrät der Browser nicht. Fehlt sie, führt der Versuch mit „?app=fehlt“ hierher zurück, und dann steht da, wie man sie bekommt.
import { h, icon, sheet } from './dom.js';
import { t } from './lang.js';

const PACKAGE = 'org.accanto.app', APK = 'https://github.com/detlev-funke/accanto/releases/latest/download/accanto.apk', KEY = 'accanto-im-browser', MISSING = 'app=fehlt';
const kept = store => { try { return !!store().getItem(KEY); } catch { return false; } }, keep = store => { try { store().setItem(KEY, '1'); } catch { /* privater Modus */ } };
const forever = () => localStorage, thisTime = () => sessionStorage;

/** Adresse, die auf Android genau diese App öffnet. Das letzte „#“ trennt die Angaben ab, das im Link davor bleibt erhalten. */
export function appLink(link) {
  const { protocol, host, pathname, hash } = new URL(link), place = hash.replaceAll(';', '%3B');
  return `intent://${host}${pathname}${place}#Intent;scheme=${protocol.slice(0, -1)};package=${PACKAGE};S.browser_fallback_url=${encodeURIComponent(`${protocol}//${host}${pathname}?${MISSING}${place}`)};end`;
}
/** Browser auf Android ab 10, dort läuft die App */
export const appFits = ({ native }) => !native && Number(/Android (\d+)/.exec(navigator.userAgent)?.[1]) >= 10 && !matchMedia('(display-mode: standalone)').matches;

const row = (tag, sign, title, text, props) => h(tag, { class: 'row', ...props }, icon(sign), h('span', { class: 'grow' }, title, text && h('span', { class: 'block muted small' }, text)));
/** missing: Der Versuch, die App zu öffnen, ging gerade ins Leere. */
export function chooseApp({ m, platform }, { missing = false } = {}) {
  const link = appLink(`${platform.home}${location.hash}`), invited = location.hash.startsWith('#/add/'), body = h('div', { class: 'stack' }); let s;
  const open = () => row('a', 'next', t('Open in the app'), t('If you already have Accanto installed'), { href: link });
  const here = () => row('button', 'globe', t('Carry on here in the browser'), t('Works right away, no installation'), { type: 'button', onclick: () => { keep(forever); s.close(); } });
  const first = () => body.replaceChildren(h('div', { class: 'rows' }, open(), row('button', 'download', t('Install the app'), t('Notifies you of new messages in the background and can do Bluetooth chat'), { type: 'button', onclick: install }), here()));
  function install() {
    body.replaceChildren(...[missing && h('p', {}, t('The app isn’t installed on this phone yet. Here’s how:')), h('ol', { class: 'steps' }, [
      t('Download the file and open it.'), t('Android asks once whether you want to allow apps from this source. Allow it and tap “Install”.'),
      invited ? t('Come back here and tap “Open in the app”. Your invitation will still be here.') : t('Come back here and tap “Open in the app”.')].map(x => h('li', {}, h('span', {}, x)))),
    m.me && h('p', { class: 'muted small' }, t('Contacts and history from this browser don’t come along by themselves. Make a backup in the settings first and restore it in the app.')),
    h('a', { class: 'btn primary wide', href: APK }, icon('download'), t('Download the app')), h('div', { class: 'rows' }, open(), here())].filter(Boolean));
  }
  missing ? install() : first();
  s = sheet(body, { title: invited ? t('Open invitation with') : t('Open Accanto with') });
  keep(thisTime);
}
/** Von selbst beim ersten Besuch und bei Einladungen, bis sich jemand für den Browser entscheidet; nach einem Versuch ohne App immer. */
export function offerApp(ctx) {
  const missing = location.search.includes(MISSING);
  if (missing) history.replaceState(history.state, '', `${location.pathname}${location.hash}`);
  if (appFits(ctx.platform) && (missing || !kept(forever) && !kept(thisTime))) chooseApp(ctx, { missing });
}
/** Damit die Wahl nicht endgültig ist */
export const appButton = ctx => appFits(ctx.platform) && h('button', { type: 'button', class: 'btn plain wide', onclick: () => chooseApp(ctx) }, t('Use the app instead'));
