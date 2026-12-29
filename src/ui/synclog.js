// Protokoll des Geräte-Abgleichs: wann ein Gerät fehlte, wer geantwortet hat, was nachkam. Dazu die Kurzmeldungen.
import { fmtDay, fmtSize, fmtTime, fmtWhen, h, icon, toast } from './dom.js';
import { t, tn } from './lang.js';
import { live, page, topBar } from './parts.js';

const device = ({ w, d }) => `${w === 'app' ? t('App') : t('Browser')} ${d?.toUpperCase() ?? ''}`.trim();
const messages = n => tn(n, '{n} message', '{n} messages');
const LINES = {
  neu: () => ['plus', t('This device is new')],
  weg: x => ['clock', t('This device was away for a while'), t('Last up to date: {time}', { time: fmtWhen(x.since) })],
  frage: () => ['up', t('Asked your other devices'), t('As soon as one of them opens Accanto, it sends what’s missing here.')],
  beginn: x => ['download', t('{device} is answering', { device: device(x) }), t('{what} on the way', { what: messages(x.n) })],
  fertig: x => ['check', x.n ? t('{what} caught up', { what: messages(x.n) }) : t('Everything up to date'), x.half ? t('{device} was away for a while too. Another device may still have more.', { device: device(x) }) : t('From {device}', { device: device(x) })],
  gegeben: x => ['up', t('{what} passed on', { what: messages(x.n) }), [t('To {device}', { device: device(x) }), fmtSize(x.bytes)].join(' · ')],
  nichts: x => ['check', t('{device} asked', { device: device(x) }), t('Nothing was missing there.')],
  fehler: x => ['warn', t('That didn’t work'), t('{device}: Accanto keeps trying.', { device: device(x) })],
  ohne: () => ['warn', t('No other device answered'), t('After three months, this device stops asking.')],
};

export function render(root, _params, ctx) {
  const { m } = ctx, state = h('p', { class: 'sync-state', role: 'status' }), list = h('ul', { class: 'sync-log' });
  root.append(topBar(ctx, t('Sync')), page(
    h('p', {}, t('Servers only keep messages for a while. If one of your devices was off for longer, it gets what’s missing from another one. This happens by itself.')), state, list));
  function draw() {
    const { id, at, waiting, lines, where } = m.sync.view(); let day = '';
    state.replaceChildren(icon(waiting ? 'clock' : 'check'), h('span', {}, waiting ? t('Waiting for another device') : at ? t('Up to date') : t('Checking'), h('span', { class: 'block muted small' }, t('This device: {device}', { device: device({ w: where, d: id }) }))));
    list.replaceChildren(...lines.flatMap(x => {
      const [sign, title, more] = LINES[x.what]?.(x) ?? [], today = fmtDay(x.at), head = today !== day && h('li', { class: 'sync-day muted small' }, day = today);
      return title ? [head, h('li', { class: x.what === 'fehler' || x.what === 'ohne' ? 'danger' : '' }, icon(sign), h('span', { class: 'grow' }, title, more && h('span', { class: 'block muted small' }, more)), h('time', { class: 'muted small' }, fmtTime(x.at)))].filter(Boolean) : [];
    }));
    if (!lines.length) list.replaceChildren(h('li', { class: 'muted' }, t('There was nothing to catch up on so far.')));
  }
  draw();
  return live(ctx, ['sync', 'account'], draw);
}

/** Kurz sagen, dass gerade abgeglichen wird und wann es fertig ist. */
export function startSyncToasts({ m }) {
  m.addEventListener('change', ({ detail: { type, what, n } }) => {
    if (type !== 'sync' || document.hidden) return;
    if (what === 'start') toast(t('Your devices are syncing…'), 5000);
    if (what === 'done') toast(n ? t('Up to date again: {what} caught up', { what: messages(n) }) : t('Up to date again'), 4000);
  });
}
