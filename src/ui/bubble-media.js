// Bilder, Sprachnachrichten und Dateien in einer Blase. Geladen wird erst, wenn es nötig ist.
import { fmtDuration, fmtSize, h, icon, iconBtn, toast } from './dom.js';
import { BUBBLE, fileUrl, imageUrl, onceReachable, saveFile, trusted } from './files.js';
import { num, t } from './lang.js';

/** Platz vorab reservieren, damit beim Laden nichts springt. */
export function imageBox(el, w, h) {
  const ratio = w && h ? Math.min(3, Math.max(0.5, w / h)) : 1;
  el.style.setProperty('--ar', ratio);
  el.style.setProperty('--w', `${Math.round(Math.min(320, 380 * ratio, Math.max(w || 240, 120)))}px`);
  return el;
}

export function imageNode(msg, view) {
  const box = imageBox(h('div', { class: 'image' }), msg.file.w, msg.file.h);
  let turn = 0;
  const load = async () => {
    const mine = ++turn;
    box.replaceChildren(h('span', { class: 'spinner', role: 'status', 'aria-label': t('Bild wird geladen') }));
    const retry = text => box.replaceChildren(h('button', { type: 'button', class: 'image-ask', onclick: load }, icon('retry'), h('span', {}, text), h('b', {}, t('Nochmal versuchen'))));
    try {
      const img = h('img', { alt: msg.mine ? t('Bild von dir') : t('Bild von {name}', { name: view.m.displayName(msg.from) }), decoding: 'async', src: await imageUrl(view.ctx, msg, BUBBLE), draggable: 'false' });
      await img.decode().catch(() => { if (!img.naturalWidth) throw new Error(t('Das Bild lässt sich nicht anzeigen')); });
      view.loaded.add(msg.id);
      box.replaceChildren(h('button', { type: 'button', class: 'image-open', 'aria-label': t('Bild groß ansehen'), onclick: () => view.viewImage(msg) }, img));
    } catch (e) { retry(t(e.message)); if (mine < 10) onceReachable(view.ctx, e, load, () => box.isConnected && mine === turn); }
  };
  if (trusted(view.ctx, msg) || view.loaded.has(msg.id)) view.observe(box, load);
  else box.append(h('button', { type: 'button', class: 'image-ask', onclick: load }, icon('image'), h('b', {}, t('Bild laden')), msg.file.size && h('span', {}, fmtSize(msg.file.size))));
  return box;
}

export function fileNode(msg, view) {
  const { file } = msg, ext = file.name?.match(/\.(\w{1,5})$/)?.[1];
  const save = iconBtn('download', t('Datei sichern'), async () => { save.disabled = true; await saveFile(view.ctx, msg); save.disabled = false; });
  return h('div', { class: 'file' }, h('span', { class: 'file-sign' }, icon('file')),
    h('div', { class: 'grow' }, h('div', { class: 'file-name' }, file.name || t('Datei')), h('div', { class: 'file-info' }, [ext?.toUpperCase(), file.size && fmtSize(file.size)].filter(Boolean).join(' · '))), save);
}

// --- Sprachnachrichten: Es spielt immer nur eine. ---
const player = new Audio();
let active = null; // {id, node, tick, reset}
let rate = 1;
const RATES = [1, 1.5, 2], speedLabel = () => `${num(rate)}×`;
for (const type of ['timeupdate', 'play', 'pause']) player.addEventListener(type, () => active?.tick());
player.addEventListener('ended', () => { const a = active; active = null; a?.reset(); });
export const playing = () => !player.paused;
/** Hält alles an, mit id nur diese Nachricht (z. B. weil sie gelöscht wurde). */
export function stopAudio(id) {
  if (id && active?.id !== id) return;
  player.pause(); active?.reset(); active = null;
}

export function audioNode(msg, view) {
  const { file } = msg, bars = file.waveform?.length ? file.waveform : Array(48).fill(12);
  let total = file.duration || 0, at = 0, frame;
  const mine = () => active?.node === el;
  const wave = h('span', { class: 'wave-bars', 'aria-hidden': 'true' }, bars.map(v => h('i', { vars: { '--v': Math.max(6, v) } })));
  const seek = h('input', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': t('Position in der Sprachnachricht') });
  const time = h('span', { class: 'voice-time' }), speed = h('button', { type: 'button', class: 'voice-speed', 'aria-label': t('Geschwindigkeit') });
  const button = iconBtn('play', t('Abspielen'), () => toggle(), { class: 'icon-btn voice-play' });

  const show = () => {
    const p = total ? Math.min(1, at / total) : 0;
    seek.value = p * 1000;
    seek.setAttribute('aria-valuetext', t('{n} von {max}', { n: fmtDuration(at), max: fmtDuration(total) }));
    [...wave.children].forEach((b, i) => b.classList.toggle('on', i < p * bars.length));
    time.textContent = fmtDuration(mine() && at ? at : total);
    speed.textContent = speedLabel();
  };
  let shown = false;
  const showButton = playing => {
    if (playing === shown) return;
    shown = playing;
    button.replaceChildren(icon(playing ? 'pause' : 'play'));
    button.title = playing ? t('Anhalten') : t('Abspielen'); button.setAttribute('aria-label', button.title);
  };
  // timeupdate kommt nur viermal pro Sekunde; dazwischen läuft die Wellenform mit jedem Bild weiter.
  const tick = () => {
    cancelAnimationFrame(frame);
    if (!mine()) return;
    at = player.currentTime;
    if (!file.duration && Number.isFinite(player.duration)) total = player.duration;
    showButton(!player.paused); show();
    if (!player.paused) frame = requestAnimationFrame(tick);
  };
  const reset = () => { cancelAnimationFrame(frame); at = 0; showButton(false); show(); };
  async function toggle() {
    if (mine()) return player.paused ? player.play() : player.pause();
    const start = at;
    player.pause(); active?.reset();
    active = { id: msg.id, node: el, tick, reset };
    el.classList.add('loading');
    try {
      const url = await fileUrl(view.ctx, msg);
      if (!mine()) return;
      player.src = url;
      player.playbackRate = player.defaultPlaybackRate = rate;
      if (start) player.currentTime = start;
      await player.play();
    } catch (e) {
      if (e.name === 'AbortError') return; // eine andere wurde angetippt
      if (mine()) active = null;
      reset();
      toast(e.name === 'NotSupportedError' ? t('Dein Browser kann diese Aufnahme nicht abspielen') : t(e.message));
    } finally { el.classList.remove('loading'); }
  }
  seek.addEventListener('input', () => { at = seek.value / 1000 * total; if (mine()) player.currentTime = at; show(); });
  speed.addEventListener('click', () => {
    rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    player.playbackRate = player.defaultPlaybackRate = rate;
    document.querySelectorAll('.voice-speed').forEach(b => { b.textContent = speedLabel(); });
  });
  const el = h('div', { class: 'voice' }, button,
    h('div', { class: 'voice-main' }, h('div', { class: 'wave' }, wave, seek), h('div', { class: 'voice-foot' }, time, file.name && h('span', { class: 'ellipsis' }, file.name))), speed);
  show();
  return el;
}
