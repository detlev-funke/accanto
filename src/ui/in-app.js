// Einladungslinks öffnet Android oft im Browser, auch wenn Accanto installiert ist. Dann führt ein Knopf hinüber.
import { h } from './dom.js';
import { t } from './lang.js';

const PACKAGE = 'org.accanto.app', WITHOUT = 'https://github.com/detlev-funke/accanto/releases/latest'; // ohne App: dorthin, wo es sie gibt

/** Adresse, die auf Android genau diese App öffnet. Das letzte „#“ trennt die Angaben ab, das im Link davor bleibt erhalten. */
export function appLink(link) {
  const { protocol, host, pathname, hash } = new URL(link);
  return `intent://${host}${pathname}${hash.replaceAll(';', '%3B')}#Intent;scheme=${protocol.slice(0, -1)};package=${PACKAGE};S.browser_fallback_url=${encodeURIComponent(WITHOUT)};end`;
}
/** Nur im Browser auf Android, sonst null */
export function inApp({ native, home }) {
  if (native || !/Android/.test(navigator.userAgent) || matchMedia('(display-mode: standalone)').matches) return null;
  return h('div', { class: 'in-app' }, h('a', { class: 'btn wide', href: appLink(`${home}${location.hash}`) }, t('In der Accanto-App öffnen')), h('p', { class: 'muted small center' }, t('Ohne die App machst du einfach hier weiter.')));
}
