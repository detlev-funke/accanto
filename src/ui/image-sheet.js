// Bilder vor dem Senden: Vorschau und vier Qualitätsstufen mit echter Dateigröße.
import { fmtSize, h, icon, menuSheet, sheet, toast } from './dom.js';
import { t, tn } from './lang.js';
import { onHold, silentItem } from './planned.js';

/** onClose läuft, wenn das Blatt ohne Senden zugeht. onSend(files, encode, stufe, lautlos) – encode(file) liefert die gewählte Stufe, fertig Berechnetes wird weiterverwendet. */
export function openImageSheet({ m, platform }, files, onSend, onClose) {
  files = [...files];
  let list = files, quality = platform.QUALITIES.some(q => q.id === m.settings.imageQuality) ? m.settings.imageQuality : 'hd', closed = false;
  const urls = new Map(list.map(f => [f, URL.createObjectURL(f)]));

  // Nacheinander rechnen: Mehrere große Bilder gleichzeitig sprengen auf dem Handy den Speicher.
  const results = new Map(); // `${stufe} ${bildnummer}` → {promise, size, error}
  let chain = Promise.resolve(), sent = false;
  const slot = (file, q) => results.get(`${q} ${files.indexOf(file)}`) ?? {};
  function encode(file, q) {
    if (q === 'original') return platform.encodeImage(file, q); // Größe ist bekannt, die Bytes liest erst das Senden
    if (slot(file, q).promise) return slot(file, q).promise;
    const r = {};
    results.set(`${q} ${files.indexOf(file)}`, r);
    r.promise = chain.then(() => closed && !sent ? null : platform.encodeImage(file, q)).then(out => { r.size = out?.bytes.length; return out; }, e => { r.error = e; throw e; });
    chain = r.promise.then(() => {}, () => {});
    return r.promise;
  }
  function sizeOf(q) {
    if (q === 'original') return { size: list.reduce((n, f) => n + f.size, 0) };
    const all = list.map(f => slot(f, q)), error = all.find(r => r.error)?.error;
    return error ? { error } : all.every(r => r.size) ? { size: all.reduce((n, r) => n + r.size, 0) } : {};
  }

  const strip = h('div', { class: 'image-strip' }), hint = h('p', { class: 'muted small quality-hint', 'aria-live': 'polite' });
  const options = platform.QUALITIES.map(q => {
    const input = h('input', { type: 'radio', name: 'quality', value: q.id, onchange: () => { quality = q.id; show(); } }), size = h('span', { class: 'quality-size' });
    return { q, input, size, el: h('label', { class: 'quality' }, input, h('b', {}, t(q.label)), size) };
  });
  // Bewegte Bilder gehen immer unverändert raus, für sie gibt es nichts auszusuchen
  const moving = new Set(); Promise.all(files.map(async f => { if (await platform.isMoving(f).catch(() => false)) moving.add(f); })).then(() => { if (!closed) update(); });
  const choices = h('fieldset', { class: 'qualities' }), still = () => list.some(f => !moving.has(f));
  const send = h('button', { type: 'button', class: 'btn primary wide', onclick: () => go() });
  onHold(send, () => !send.disabled && !!menuSheet([silentItem(() => go(true))]));
  function go(silent) {
    sent = true;
    const chosen = quality;
    if (still()) m.setSettings({ imageQuality: chosen }).catch(e => toast(t(e.message)));
    s.close();
    onSend(list, file => encode(file, chosen), chosen, silent);
  }

  function show() {
    strip.classList.toggle('single', list.length === 1);
    strip.replaceChildren(...list.map((f, i) => {
      const img = h('img', { src: urls.get(f), alt: t('Vorschau {n}: {name}', { n: i + 1, name: f.name || t('Bild') }) });
      img.onerror = () => img.replaceWith(h('span', { class: 'no-preview' }, icon('image'), f.name || t('Bild')));
      return h('div', {}, img, list.length > 1 && h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('Bild {n} entfernen', { n: i + 1 }), onclick: () => { list = list.filter(x => x !== f); show(); } }, icon('close')));
    }));
    update();
  }
  function update() {
    for (const o of options) {
      const { size, error } = sizeOf(o.q.id);
      o.input.checked = o.q.id === quality; o.input.disabled = !!error;
      o.size.textContent = error ? t('geht hier nicht') : size ? fmtSize(size) : t('rechnet …');
    }
    const { error } = sizeOf(quality), lost = platform.QUALITIES.map(q => sizeOf(q.id).error).find(e => e?.unreadable);
    send.disabled = !!lost; if (lost) { choices.hidden = true; hint.textContent = t(lost.message); return; }
    if (error && quality !== 'original') { quality = 'original'; return update(); }
    choices.hidden = !still();
    hint.textContent = !still() ? t('Bewegt, {size}', { size: fmtSize(list.reduce((n, f) => n + f.size, 0)) }) : [t(platform.QUALITIES.find(q => q.id === quality).hint), moving.size > 0 && t('Bewegte Bilder bleiben, wie sie sind.')].filter(Boolean).join('. ').replace('..', '.');
    send.textContent = list.length === 1 && list[0].type === 'image/gif' ? t('GIF senden') : tn(list.length, 'Bild senden', '{n} Bilder senden');
  }

  const s = sheet(h('div', { class: 'stack' }, strip, choices, hint, send), {
    title: list.length > 1 ? t('Bilder senden') : t('Bild senden'),
    onclose: () => { closed = true; if (!sent) onClose?.(); urls.forEach(u => setTimeout(() => URL.revokeObjectURL(u), 1000)); },
  });
  choices.append(h('legend', { class: 'muted small' }, list.length > 1 ? t('Qualität für alle Bilder') : t('Qualität')), ...options.map(o => o.el));
  show();
  // Die gewählte Stufe zuerst, damit sie beim Senden meist schon fertig ist.
  (async () => {
    for (const q of [quality, ...platform.QUALITIES.map(x => x.id).filter(id => id !== quality)]) for (const f of files) {
      if (closed) return;
      if (q !== 'original' && list.includes(f)) await encode(f, q).then(update, update);
    }
  })();
}
