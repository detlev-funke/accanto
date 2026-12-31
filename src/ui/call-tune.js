// During a video call: how large and how strongly compressed my picture is sent. The limits are in core/call.js; the choice stays for the next call.
import { LINES, SQUEEZE, limits } from '../core/call.js';
import { fmtRate } from './call-info.js';
import { fmtSize, h, sheet, toast } from './dom.js';
import { t } from './lang.js';

const STRENGTH = { '': () => t('Automatic'), high: () => t('Strong|Compression'), medium: () => t('Medium|Compression'), low: () => t('Low|Compression') };

/** change() applies the choice to the running call. → { close, draw(view) } */
export function tuneSheet(m, { change, onclose }) {
  const data = h('p', { class: 'muted small' }), now = h('p', { class: 'small tune-now' }), crowd = h('p', { class: 'muted small', hidden: true }, t('With several people on the call, your video is sent smaller.'));
  let last = null;
  const row = (title, key, options) => {
    const chips = options.map(([value, label]) => h('button', { type: 'button', class: 'chip', onclick: () => m.setSettings({ [key]: value }).then(() => { mark(); return change(); }).then(() => draw(last)).catch(e => toast(t(e.message))) }, label));
    const mark = () => chips.forEach((c, i) => c.setAttribute('aria-pressed', String(options[i][0] === m.settings[key])));
    mark();
    return h('div', { class: 'stack' }, h('h3', {}, title), h('div', { class: `chips tune ${options.length > 4 ? 'grid' : ''}`, role: 'group', 'aria-label': title }, chips));
  };
  function draw(v) {
    if (!v) return;
    last = v;
    const others = Math.max(1, v.people.length), { bits } = limits(v.scr ? others + 1 : others, { lines: m.settings.callLines, squeeze: m.settings.callSqueeze }, v.media.video?.getSettings?.());
    data.textContent = bits ? t('Your video needs at most {size} per minute.', { size: fmtSize(bits * others * 60 / 8) }) : t('Adjusts to your connection.');
    const size = [...v.meter?.people.values() ?? []].map(p => p.sent).filter(Boolean).sort((a, b) => b[0] * b[1] - a[0] * a[1])[0];
    now.textContent = size ? t('Sending now: {what}', { what: `${size[0]} × ${size[1]}, ${fmtRate(v.meter.points.at(-1)?.up ?? null)}` }) : '\u00a0';
    crowd.hidden = others < 2;
  }
  const s = sheet(h('div', { class: 'stack' },
    row(t('Resolution'), 'callLines', LINES.map(n => [n, !n ? t('Automatic') : n > 1080 ? t('Maximum') : `${n}p`])), row(t('Compression'), 'callSqueeze', Object.keys(SQUEEZE).map(id => [id, STRENGTH[id]()])), data,
    now, h('p', { class: 'muted small' }, t('This applies to the video you send. On a weak connection, Accanto may send less.')), crowd), { title: t('Video quality'), onclose });
  return { close: s.close, draw };
}
