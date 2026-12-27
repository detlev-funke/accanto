// Schaubild auf der Datenschutzseite: was wo liegt und wer es öffnen kann. Echter Text in Kästen, damit er sich übersetzen, vergrößern und vorlesen lässt.
import { h, icon } from './dom.js';
import { t } from './lang.js';

const arrows = split => {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', split ? '0 0 200 40' : '0 0 200 34'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'map-lines');
  path.setAttribute('d', split ? 'M100 0V16M50 38V26Q50 16 60 16H140Q150 16 150 26V38' : 'M100 0V32'); path.setAttribute('vector-effect', 'non-scaling-stroke'); svg.append(path);
  return svg;
};
const box = (kind, sign, title, items, foot) => h('div', { class: `map-box ${kind}` }, h('h3', {}, icon(sign), title), items?.length > 0 && h('ul', {}, items.map(([sign, text, more, off]) => h('li', { class: off ? 'off' : '' }, icon(sign), h('span', {}, text, more && h('span', { class: 'block small' }, more))))), foot && h('p', { class: 'small' }, foot));

/** devices: ob „Mehrere Geräte“ an ist; undefined, solange es noch kein Konto gibt */
export function dataMap(devices) {
  const state = devices === undefined ? t('Nur wenn du „Mehrere Geräte“ einschaltest') : devices ? t('„Mehrere Geräte“ ist bei dir an') : t('Leer, denn „Mehrere Geräte“ ist bei dir aus');
  return h('figure', { class: 'data-map' },
    box('here', 'lock', t('Dieses Gerät'), [['key', t('Geheimer Schlüssel')], ['user', t('Kontakte und Verlauf')], ['diary', t('To-dos, Tagebuch und Notizen')]]),
    h('div', { class: 'map-way' }, arrows(false), h('span', { class: 'chip' }, icon('lock'), t('Hier wird verschlossen'))),
    box('net', 'globe', t('Server im Netz'), [['send', t('Nachrichten in Umschlägen')], ['file', t('Bilder und Dateien, verschlüsselt')], ['diary', t('Ablage für deine Geräte, verschlüsselt'), state, !devices]], t('Die Server heben auf und reichen weiter. Öffnen können sie nichts.')),
    h('div', { class: 'map-way' }, arrows(true)),
    h('div', { class: 'map-pair' },
      box('them', 'users', t('Deine Kontakte'), null, t('Öffnen Umschläge und Dateien mit dem Schlüssel, den nur ihr teilt.')),
      box(devices ? 'mine' : 'mine off', 'key', t('Deine anderen Geräte'), null, t('Öffnen auch deine Ablage, weil sie deinen geheimen Schlüssel haben.'))),
    h('figcaption', { class: 'muted small' }, t('Wo deine Daten liegen und wer sie öffnen kann')));
}
