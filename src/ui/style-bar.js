// Stilwahl für die nächste Nachricht: erst das Gefühl, dann eine Schrift dazu, dann Dekorationen. Unter „Anpassen“ Größe, Tinte und Papier.
import { cleanStyle, DECOS, INKS, MAX_DECOS, MOODS, PAPERS, SIZE, styleOf, stylesOf } from '../core/styles.js';
import { h, icon, iconBtn, sheet, toast } from './dom.js';
import { t, tn } from './lang.js';
import { dressLetters } from './letters.js';
import { applyStyle } from './style.js';

const base = id => { const s = styleOf(id); return { id: s.id, size: SIZE.standard, ink: s.ink, paper: s.paper }; };
const decosOf = s => s.deco?.join('.') ?? '';
const same = (a, b) => a.size === b.size && a.ink === b.ink && a.paper === b.paper && decosOf(a) === decosOf(b);
const labelOf = (list, id) => t(list.find(x => x.id === id).label), nameOf = s => s.name ?? t(s.label); // Schriften heißen überall gleich

/** Blase, wie sie im Chat aussähe */
function sample(text, style, own) {
  const words = h('span', { class: 'msg-text' }, text), box = h('span', { class: `bubble sample ${own ? 'own' : 'other'}` }, words);
  applyStyle(box, style); dressLetters(words, style);
  return box;
}

/** text(): was gerade im Feld steht. Liefert {el, set(style), refresh()}; refresh nach jeder Eingabe. */
export function createStyleBar({ m, onChange, text = () => '', label = t('Stil der nächsten Nachricht') }) {
  let now = base('klar'), open = false;
  // Eigene Versionen gelten je Stil. „Klar“ merkt sich keine: Es ist der Ruhezustand nach jedem Senden.
  const version = id => id === 'klar' ? base(id) : { ...base(id), ...cleanStyle({ id, ...m.settings.styleTweaks[id] }) };
  const probe = max => { const s = text().replace(/\s+/g, ' ').trim(), cut = s.slice(0, max).toWellFormed(); return cut.length < s.length ? `${cut.trimEnd()}…` : s || t('So klingt das'); };

  // --- Drei Auswahlen nebeneinander ---
  const choice = (title, run) => { const value = h('b', { class: 'style-value ellipsis' }); return { value, el: h('button', { type: 'button', class: 'style-pick', 'aria-haspopup': 'dialog', onclick: run }, h('span', {}, title, icon('down')), value) }; };
  const mood = choice(t('Gefühl'), chooseMood), font = choice(t('Schrift'), chooseFont), deco = choice(t('Dekoration'), chooseDeco);
  const preview = h('div', { class: 'style-preview', 'aria-hidden': 'true' });

  function list(title, items, on) {
    const s = sheet(h('div', { class: 'style-list' }, items.map(x => h('button', { type: 'button', 'data-id': x.id, 'aria-label': x.name, 'aria-pressed': String(x.id === on), class: x.title ? 'with-title' : '', onclick: () => { s.close(); x.run(); } }, x.title && h('span', { class: 'style-title' }, x.title), x.show, x.note && h('span', { class: 'small muted' }, x.note)))), { title });
    s.el.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'center' });
  }
  function chooseMood() {
    const all = probe(60), start = all.slice(0, 13).replace(/\s+\S*$/, '').toWellFormed(), words = all.length > 13 ? `${start}…` : all; // eine Zeile, möglichst ganze Wörter
    list(t('Gefühl'), MOODS.map(x => { const first = x.id === 'klassik' ? 'mittelerde' : stylesOf(x.id)[0].id; return { id: x.id, name: t(x.label), title: t(x.label), show: sample(words, { id: first }), run: () => x.id !== styleOf(now.id).mood && pick(stylesOf(x.id)[0].id) }; }), styleOf(now.id).mood);
  }
  function chooseFont() {
    const words = probe(40);
    list(t('Schrift'), stylesOf(styleOf(now.id).mood).map(s => ({ id: s.id, name: nameOf(s), note: nameOf(s), show: sample(words, { ...version(s.id), size: SIZE.standard }), run: () => pick(s.id) })), now.id);
  }
  function chooseDeco() {
    const box = h('div', { class: 'deco-preview' });
    const tile = d => h('button', { type: 'button', class: 'deco-tile', 'data-id': d.id, onclick: () => {
      const on = new Set(now.deco); on.has(d.id) ? on.delete(d.id) : on.add(d.id);
      tweak({ deco: DECOS.filter(x => on.has(x.id)).map(x => x.id) }); draw();
    } }, h('span', { class: 'sample-box' }), h('span', {}, t(d.label)));
    const tiles = DECOS.map(tile), group = (title, edge) => [h('h3', {}, title), h('div', { class: 'deco-tiles', role: 'group', 'aria-label': title }, tiles.filter((_, i) => !!DECOS[i].edge === edge))];
    const none = h('button', { type: 'button', class: 'btn', onclick: () => { tweak({ deco: [] }); draw(); } }, t('Alle abwählen'));
    function draw() {
      const full = (now.deco?.length ?? 0) >= MAX_DECOS;
      box.replaceChildren(sample(probe(70), now, true)); none.disabled = !now.deco?.length;
      for (const x of tiles) {
        const on = !!now.deco?.includes(x.dataset.id);
        x.setAttribute('aria-pressed', String(on)); x.disabled = full && !on;
        x.firstChild.replaceChildren(sample(t('Hallo'), { ...now, size: SIZE.min, deco: [x.dataset.id] }));
      }
    }
    draw();
    const s = sheet(h('div', { class: 'stack' }, box, h('p', { class: 'muted small' }, t('Bis zu {n} lassen sich kombinieren.', { n: MAX_DECOS })), group(t('Rand'), true), group(t('Muster'), false),
      h('div', { class: 'deco-end' }, none, h('button', { type: 'button', class: 'btn primary', onclick: () => s.close() }, t('Fertig')))), { title: t('Dekoration') });
  }

  // --- Anpassen ---
  const adjust = iconBtn('sliders', t('Anpassen'), () => { open = !open; show(); }, { 'aria-expanded': 'false' });
  const size = h('input', { type: 'range', min: String(SIZE.min), max: String(SIZE.max), step: String(SIZE.step), 'aria-label': t('Schriftgröße'), oninput: () => tweak({ size: Number(size.value) }, false), onchange: () => tweak({ size: Number(size.value) }) });
  const sizeLabel = h('output', {}), inkLabel = h('output', {}), paperLabel = h('output', {});
  const swatches = (items, field, cls) => items.map(x => h('button', { type: 'button', 'data-id': x.id, 'aria-label': t(x.label), title: t(x.label), onclick: () => tweak({ [field]: x.id }) }));
  const inks = h('div', {}, swatches(INKS, 'ink')), papers = h('div', { class: 'swatches papers' }, swatches(PAPERS, 'paper'));
  const reset = h('button', { type: 'button', class: 'btn', onclick: () => tweak({ deco: undefined, ...base(now.id) }) }, icon('retry'), t('Zurücksetzen'));
  const panel = h('div', { class: 'style-panel' },
    h('div', { class: 'style-field' }, h('span', {}, t('Größe')), sizeLabel, size),
    h('div', { class: 'style-field' }, h('span', {}, t('Tinte')), inkLabel, inks),
    h('div', { class: 'style-field' }, h('span', {}, t('Papier')), paperLabel, papers), reset);
  const el = h('div', { class: 'style-bar' }, preview, h('div', { class: 'style-picks', role: 'group', 'aria-label': label }, mood.el, font.el, deco.el, adjust), panel);

  /** Das Eingabefeld zeigt Schrift und Farben; tanzende Buchstaben und Dekorationen sieht man erst hier. */
  function refresh() {
    const s = cleanStyle(now), show = !!s && !!(s.deco || styleOf(s.id).fx);
    preview.hidden = !show; preview.replaceChildren(...show ? [sample(probe(70), s, true)] : []);
  }
  function show() {
    const s = styleOf(now.id), n = now.deco?.length ?? 0, own = s.paper === 'stil';
    mood.value.textContent = labelOf(MOODS, s.mood); font.value.textContent = nameOf(s);
    deco.value.textContent = n > 1 ? tn(n, '{n} gewählt', '{n} gewählt') : n ? labelOf(DECOS, now.deco[0]) : t('Keine');
    panel.hidden = !open; adjust.setAttribute('aria-expanded', String(open));
    size.value = now.size; sizeLabel.textContent = t('{n} %', { n: now.size });
    inkLabel.textContent = labelOf(INKS, now.ink); paperLabel.textContent = labelOf(PAPERS, now.paper);
    inks.className = `swatches inks msg-style s-${s.id} ink-${now.ink} paper-${now.paper}`; // Tinten sehen auf dunklem Papier anders aus
    for (const [box, field] of [[inks, 'ink'], [papers, 'paper']]) for (const b of box.children) {
      const { id } = b.dataset;
      b.className = `swatch msg-style s-${s.id} ${field}-${id} ${field === 'paper' ? `ink-${now.ink}` : ''}`; b.setAttribute('aria-pressed', String(id === now[field]));
      b.hidden = id === 'stil' && (!own || field === 'ink' && now.paper !== 'stil');
    }
    reset.disabled = same(now, base(now.id));
    refresh();
  }
  /** Dekorationen bleiben beim Wechsel der Schrift, außer die neue bringt eigene mit. */
  function pick(id) { const next = version(id); now = { ...next, deco: id === 'klar' ? undefined : next.deco ?? now.deco }; show(); onChange(cleanStyle(now)); }
  function tweak(patch, save = true) {
    const next = { ...now, ...patch };
    now = { ...base(now.id), ...cleanStyle(next) }; show(); onChange(cleanStyle(now)); // „Passend“ gibt es nur als Paar
    if (!save || now.id === 'klar') return;
    const { [now.id]: _, ...rest } = m.settings.styleTweaks, { id, ...own } = now;
    m.setSettings({ styleTweaks: same(now, base(id)) ? rest : { ...rest, [id]: own } }).catch(e => toast(t(e.message)));
  }
  show();
  return { el, refresh, set(style) { now = { ...base(style?.id), ...style }; if (!style) open = false; show(); onChange(cleanStyle(style)); } };
}
