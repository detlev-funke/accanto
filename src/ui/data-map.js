// Schaubild auf der Datenschutzseite: was wo liegt und wer es öffnen kann. Kästen und Linien nutzt auch tech.js. Echter Text in Kästen, damit er sich übersetzen, vergrößern und vorlesen lässt.
import { h, icon } from './dom.js';
import { t } from './lang.js';

const LINES = { one: 'M100 0V38', split: 'M100 0V16M50 38V26Q50 16 60 16H140Q150 16 150 26V38', join: 'M50 2V14Q50 24 60 24H140Q150 24 150 14V2M100 24V40', split3: 'M100 0V38M33 38V26Q33 16 43 16H157Q167 16 167 26V38', join3: 'M100 2V40M33 2V14Q33 24 43 24H157Q167 24 167 14V2' };
/** Linien zwischen zwei Reihen von Kästen, auf Wunsch mit einem Wort darauf. Für Vorleser zählt nur das Wort. */
export const way = (shape, text, sign) => {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 200 40'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'map-lines');
  path.setAttribute('d', LINES[shape]); path.setAttribute('vector-effect', 'non-scaling-stroke'); svg.append(path);
  return h('div', { class: 'map-way' }, svg, text && h('span', { class: 'chip' }, sign && icon(sign), text));
};
/** items: [[Zeichen, Text, Zusatz, blass]] */
export const box = (kind, sign, title, items, foot) => h('div', { class: `map-box ${kind}` }, h('h3', {}, icon(sign), title), items?.length > 0 && h('ul', {}, items.map(([sign, text, more, off]) => h('li', { class: off ? 'off' : '' }, icon(sign), h('span', {}, text, more && h('span', { class: 'block small' }, more))))), foot && h('p', { class: 'small' }, foot));

/** devices: ob „Mehrere Geräte“ an ist; undefined, solange es noch keinen Schlüssel gibt */
export function dataMap(devices) {
  const state = devices === undefined ? t('Nur wenn du „Mehrere Geräte“ einschaltest') : devices ? t('„Mehrere Geräte“ ist bei dir an') : t('Leer, denn „Mehrere Geräte“ ist bei dir aus');
  return h('figure', { class: 'data-map' },
    box('here', 'lock', t('Dieses Gerät'), [['key', t('Geheimer Schlüssel')], ['user', t('Kontakte und Verlauf')], ['diary', t('To-dos, Tagebuch und Notizen')]]),
    way('one', t('Hier wird verschlossen'), 'lock'),
    box('net', 'globe', t('Server im Netz'), [['send', t('Nachrichten in Umschlägen'), t('Mit Ablaufdatum, voreingestellt sind zwei Wochen')], ['file', t('Bilder und Dateien, verschlüsselt')], ['diary', t('Ablage für deine Geräte, verschlüsselt'), state, !devices]], t('Die Server heben auf und reichen weiter. Öffnen können sie nichts.')),
    way('split'),
    h('div', { class: 'map-pair' },
      box('them', 'users', t('Deine Kontakte'), null, t('Öffnen Umschläge und Dateien mit dem Schlüssel, den nur ihr teilt.')),
      box(devices ? 'mine' : 'mine off', 'key', t('Deine anderen Geräte'), null, t('Öffnen auch deine Ablage, weil sie deinen geheimen Schlüssel haben.'))),
    h('figcaption', { class: 'muted small' }, t('Wo deine Daten liegen und wer sie öffnen kann')));
}
