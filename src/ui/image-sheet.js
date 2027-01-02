// Images before sending: preview and five quality levels with the real file size.
import { fmtSize, h, icon, menuSheet, sheet, toast } from './dom.js';
import { t, tn } from './lang.js';
import { tagMarks } from './parts.js';
import { onHold, silentItem } from './planned.js';

/** tags: the threads the pictures will belong to. onClose runs when the sheet closes without sending. onSend(files, encode, level, silent) – encode(file) returns the chosen level, anything already computed is reused. */
export function openImageSheet({ m, platform }, files, tags, onSend, onClose) {
  files = [...files];
  let list = files, quality = platform.QUALITIES.some(q => q.id === m.settings.imageQuality) ? m.settings.imageQuality : 'hd', closed = false;
  // Only Bluetooth right now: start with a size that gets there in seconds. Larger ones can still be picked, and the usual choice stays as it is.
  const slow = m.near?.peers().length > 0 && !m.relays().some(r => r.connected) && !['sd', 'hd'].includes(quality); if (slow) quality = 'hd';
  const urls = new Map(list.map(f => [f, URL.createObjectURL(f)]));

  // Compute one after the other: several large images at once exceed the memory of a phone.
  const results = new Map(); // `${level} ${image number}` → {promise, size, error}
  let chain = Promise.resolve(), sent = false;
  const slot = (file, q) => results.get(`${q} ${files.indexOf(file)}`) ?? {};
  function encode(file, q) {
    if (q === 'original') return platform.encodeImage(file, q); // The size is known, the bytes are only read on sending
    if (slot(file, q).promise) return slot(file, q).promise;
    const r = {};
    results.set(`${q} ${files.indexOf(file)}`, r);
    r.promise = chain.then(() => closed && !sent ? null : platform.encodeImage(file, q)).then(out => { r.size = out?.bytes.size; return out; }, e => { r.error = e; throw e; });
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
  // Animated images always go out unchanged, there is nothing to choose for them
  const moving = new Set(); Promise.all(files.map(async f => { if (await platform.isMoving(f).catch(() => false)) moving.add(f); })).then(() => { if (!closed) update(); });
  const choices = h('fieldset', { class: 'qualities' }), still = () => list.some(f => !moving.has(f));
  const send = h('button', { type: 'button', class: 'btn primary wide', onclick: () => go() });
  onHold(send, () => !send.disabled && !!menuSheet([silentItem(() => go(true))]));
  function go(silent) {
    sent = true;
    const chosen = quality;
    if (still() && !(slow && chosen === 'hd')) m.setSettings({ imageQuality: chosen }).catch(e => toast(t(e.message)));
    s.close();
    onSend(list, file => encode(file, chosen), chosen, silent, file => chosen === 'original' ? file.size : slot(file, chosen).size);
  }

  function show() {
    strip.classList.toggle('single', list.length === 1);
    strip.replaceChildren(...list.map((f, i) => {
      const img = h('img', { src: urls.get(f), alt: t('Preview {n}: {name}', { n: i + 1, name: f.name || t('Photo') }) });
      img.onerror = () => img.replaceWith(h('span', { class: 'no-preview' }, icon('image'), f.name || t('Photo')));
      return h('div', {}, img, list.length > 1 && h('button', { type: 'button', class: 'icon-btn', 'aria-label': t('Remove photo {n}', { n: i + 1 }), onclick: () => { list = list.filter(x => x !== f); show(); } }, icon('close')));
    }));
    update();
  }
  function update() {
    for (const o of options) {
      const { size, error } = sizeOf(o.q.id);
      o.input.checked = o.q.id === quality; o.input.disabled = !!error;
      o.size.textContent = error ? t('not possible') : size ? fmtSize(size) : t('working…');
    }
    const { error } = sizeOf(quality), lost = platform.QUALITIES.map(q => sizeOf(q.id).error).find(e => e?.unreadable);
    send.disabled = !!lost; if (lost) { choices.hidden = true; hint.textContent = t(lost.message); return; }
    if (error && quality !== 'original') { quality = 'original'; return update(); }
    choices.hidden = !still();
    hint.textContent = !still() ? t('Animated, {size}', { size: fmtSize(list.reduce((n, f) => n + f.size, 0)) }) : [t(platform.QUALITIES.find(q => q.id === quality).hint), moving.size > 0 && t('Animated pictures stay as they are.')].filter(Boolean).join('. ').replace('..', '.');
    send.textContent = list.length === 1 && list[0].type === 'image/gif' ? t('Send GIF') : tn(list.length, 'Send photo', 'Send {n} photos');
  }

  const s = sheet(h('div', { class: 'stack' }, strip, tagMarks(tags), choices, hint, send), {
    title: list.length > 1 ? t('Send photos') : t('Send photo'),
    onclose: () => { closed = true; if (!sent) onClose?.(); urls.forEach(u => setTimeout(() => URL.revokeObjectURL(u), 1000)); },
  });
  choices.append(h('legend', { class: 'muted small' }, list.length > 1 ? t('Quality for all photos') : t('Quality')), ...options.map(o => o.el));
  show();
  // The chosen level first, so that it is usually ready by the time of sending.
  (async () => {
    for (const q of [quality, ...platform.QUALITIES.map(x => x.id).filter(id => id !== quality)]) for (const f of files) {
      if (closed) return;
      if (q !== 'original' && list.includes(f)) await encode(f, q).then(update, update);
    }
  })();
}
