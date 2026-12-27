// Protokoll des Geräte-Abgleichs: wann ein Gerät fehlte, wer geantwortet hat, was nachkam. Dazu die Kurzmeldungen.
import { fmtDay, fmtSize, fmtTime, fmtWhen, h, icon, toast } from './dom.js';
import { t, tn } from './lang.js';
import { live, page, topBar } from './parts.js';

const device = ({ w, d }) => `${w === 'app' ? t('App') : t('Browser')} ${d?.toUpperCase() ?? ''}`.trim();
const messages = n => tn(n, '{n} Nachricht', '{n} Nachrichten');
const LINES = {
  neu: () => ['plus', t('Dieses Gerät ist neu dabei')],
  weg: x => ['clock', t('Dieses Gerät war länger weg'), t('Zuletzt auf Stand: {time}', { time: fmtWhen(x.since) })],
  frage: () => ['up', t('Andere Geräte gefragt'), t('Sobald eines davon Accanto öffnet, schickt es, was hier fehlt.')],
  beginn: x => ['download', t('{device} antwortet', { device: device(x) }), t('{what} unterwegs', { what: messages(x.n) })],
  fertig: x => ['check', x.n ? t('{what} nachgeholt', { what: messages(x.n) }) : t('Alles auf Stand'), x.half ? t('{device} war selbst länger weg. Vielleicht kommt von einem anderen Gerät noch etwas.', { device: device(x) }) : t('Von {device}', { device: device(x) })],
  gegeben: x => ['up', t('{what} weitergegeben', { what: messages(x.n) }), [t('An {device}', { device: device(x) }), fmtSize(x.bytes)].join(' · ')],
  nichts: x => ['check', t('{device} hat gefragt', { device: device(x) }), t('Dort fehlte nichts.')],
  fehler: x => ['warn', t('Hat nicht geklappt'), t('{device}: Accanto versucht es weiter.', { device: device(x) })],
  ohne: () => ['warn', t('Kein anderes Gerät hat geantwortet'), t('Nach drei Monaten fragt dieses Gerät nicht mehr.')],
};

export function render(root, _params, ctx) {
  const { m } = ctx, state = h('p', { class: 'sync-state', role: 'status' }), list = h('ul', { class: 'sync-log' });
  root.append(topBar(ctx, t('Abgleich')), page(
    h('p', {}, t('Server heben Nachrichten nur eine Weile auf. War eines deiner Geräte länger aus, holt es sich das Fehlende von einem anderen. Das geht von selbst.')), state, list));
  function draw() {
    const { id, at, waiting, lines, where } = m.sync.view(); let day = '';
    state.replaceChildren(icon(waiting ? 'clock' : 'check'), h('span', {}, waiting ? t('Wartet auf ein anderes Gerät') : at ? t('Auf Stand') : t('Wird geprüft'), h('span', { class: 'block muted small' }, t('Dieses Gerät: {device}', { device: device({ w: where, d: id }) }))));
    list.replaceChildren(...lines.flatMap(x => {
      const [sign, title, more] = LINES[x.what]?.(x) ?? [], today = fmtDay(x.at), head = today !== day && h('li', { class: 'sync-day muted small' }, day = today);
      return title ? [head, h('li', { class: x.what === 'fehler' || x.what === 'ohne' ? 'danger' : '' }, icon(sign), h('span', { class: 'grow' }, title, more && h('span', { class: 'block muted small' }, more)), h('time', { class: 'muted small' }, fmtTime(x.at)))].filter(Boolean) : [];
    }));
    if (!lines.length) list.replaceChildren(h('li', { class: 'muted' }, t('Bisher war nichts nachzuholen.')));
  }
  draw();
  return live(ctx, ['sync', 'account'], draw);
}

/** Kurz sagen, dass gerade abgeglichen wird und wann es fertig ist. */
export function startSyncToasts({ m }) {
  m.addEventListener('change', ({ detail: { type, what, n } }) => {
    if (type !== 'sync' || document.hidden) return;
    if (what === 'start') toast(t('Deine Geräte gleichen sich ab …'), 5000);
    if (what === 'done') toast(n ? t('Wieder auf Stand: {what} nachgeholt', { what: messages(n) }) : t('Wieder auf Stand'), 4000);
  });
}
