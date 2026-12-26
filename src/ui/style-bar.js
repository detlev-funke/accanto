// Stilwahl für die nächste Nachricht: Schriften als Proben, darunter Größe, Tinte und Papier.
import { cleanStyle, INKS, PAPERS, SIZE, STYLES } from '../core/styles.js';
import { h, icon, toast } from './dom.js';
import { t } from './lang.js';
import { applyStyle } from './style.js';

const base = id => { const s = STYLES.find(x => x.id === id) ?? STYLES[0]; return { id: s.id, size: SIZE.standard, ink: s.ink, paper: s.paper }; };
const same = (a, b) => a.size === b.size && a.ink === b.ink && a.paper === b.paper;
const labelOf = (list, id) => t(list.find(x => x.id === id).label);

export function createStyleBar({ m, onChange, label = t('Stil der nächsten Nachricht') }) {
  let now = base('klar'), open = false;
  // Eigene Versionen gelten je Stil. „Klar“ merkt sich keine: Es ist der Ruhezustand nach jedem Senden.
  const version = id => id === 'klar' ? base(id) : { ...base(id), ...cleanStyle({ id, ...m.settings.styleTweaks[id] }) };

  const samples = STYLES.map(s => {
    const probe = h('span', { class: 'probe', 'aria-hidden': 'true' }, t('Hallo'));
    return h('button', { type: 'button', class: 'style-chip', 'data-id': s.id, onclick: () => pick(s.id) }, probe, h('span', {}, t(s.label)));
  });
  const adjust = h('button', { type: 'button', class: 'chip', 'aria-expanded': 'false', onclick: () => { open = !open; show(); } }, icon('settings'), t('Anpassen'));
  const size = h('input', { type: 'range', min: String(SIZE.min), max: String(SIZE.max), step: String(SIZE.step), 'aria-label': t('Schriftgröße'), oninput: () => tweak({ size: Number(size.value) }, false), onchange: () => tweak({ size: Number(size.value) }) });
  const sizeLabel = h('output', {}), inkLabel = h('output', {}), paperLabel = h('output', {});
  const swatches = (list, field, cls) => list.map(x => h('button', { type: 'button', class: `swatch msg-style ${cls}-${x.id}`, 'data-id': x.id, 'aria-label': t(x.label), title: t(x.label), onclick: () => tweak({ [field]: x.id }) }));
  const inks = h('div', { class: 'swatches inks' }, swatches(INKS, 'ink', 'ink')), papers = h('div', { class: 'swatches papers' }, swatches(PAPERS, 'paper', 'paper'));
  const reset = h('button', { type: 'button', class: 'btn', onclick: () => tweak(base(now.id)) }, icon('retry'), t('Zurücksetzen'));
  const panel = h('div', { class: 'style-panel' },
    h('div', { class: 'style-field' }, h('span', {}, t('Größe')), sizeLabel, size),
    h('div', { class: 'style-field' }, h('span', {}, t('Tinte')), inkLabel, inks),
    h('div', { class: 'style-field' }, h('span', {}, t('Papier')), paperLabel, papers), reset);
  const el = h('div', { class: 'style-bar' }, h('div', { class: 'style-chips', role: 'group', 'aria-label': label }, samples, adjust), panel);

  function show() {
    for (const b of samples) {
      const on = b.dataset.id === now.id;
      b.setAttribute('aria-pressed', String(on));
      applyStyle(b.firstChild, { ...(on ? now : version(b.dataset.id)), size: SIZE.standard });
    }
    panel.hidden = !open;
    adjust.setAttribute('aria-expanded', String(open));
    size.value = now.size; sizeLabel.textContent = t('{n} %', { n: now.size });
    inkLabel.textContent = labelOf(INKS, now.ink); paperLabel.textContent = labelOf(PAPERS, now.paper);
    inks.className = `swatches inks msg-style paper-${now.paper}`; // Tinten sehen auf dunklem Papier anders aus
    for (const b of inks.children) b.setAttribute('aria-pressed', String(b.dataset.id === now.ink));
    for (const b of papers.children) b.setAttribute('aria-pressed', String(b.dataset.id === now.paper));
    reset.disabled = same(now, base(now.id));
  }
  function pick(id) { now = version(id); show(); onChange(cleanStyle(now)); }
  function tweak(patch, save = true) {
    now = { ...now, ...patch }; show(); onChange(cleanStyle(now));
    if (!save || now.id === 'klar') return;
    const { [now.id]: _, ...rest } = m.settings.styleTweaks, { id, ...own } = now;
    m.setSettings({ styleTweaks: same(now, base(id)) ? rest : { ...rest, [id]: own } }).catch(e => toast(t(e.message)));
  }
  show();
  return { el, set(style) { now = { ...base(style?.id), ...style }; if (!style) open = false; show(); onChange(cleanStyle(style)); } };
}
