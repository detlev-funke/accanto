// Pictures, voice messages and files in a bubble. Nothing is loaded until it is needed.
import { fmtDuration, fmtSize, h, icon, iconBtn, toast } from './dom.js';
import { BUBBLE, canOpen, fileBytes, fileUrl, imageUrl, onceReachable, openFile, saveFile, trusted } from './files.js';
import { num, t } from './lang.js';
import { createPlayer } from '../platform/player.js';

/** Reserve space in advance so nothing jumps while loading. */
export function imageBox(el, w, h) {
  const ratio = w && h ? Math.min(3, Math.max(0.5, w / h)) : 1;
  el.style.setProperty('--ar', ratio);
  el.style.setProperty('--w', `${Math.round(Math.min(320, 380 * ratio, Math.max(w || 240, 120)))}px`);
  return el;
}

const percent = x => num(x, { style: 'percent', maximumFractionDigits: 0 });
/** While a file comes over Bluetooth, piece by piece: fn gets 0 to 1. Returns how to stop listening. */
function onPart(msg, view, fn) {
  const heard = ({ detail: { type, x, done } }) => { if (type === 'part' && x === msg.file?.x) fn(done); };
  view.m.addEventListener('change', heard); return () => view.m.removeEventListener('change', heard);
}

export function imageNode(msg, view) {
  const box = imageBox(h('div', { class: 'image' }), msg.file.w, msg.file.h);
  let turn = 0;
  const load = async () => {
    const mine = ++turn, bar = h('div', { class: 'progress', role: 'progressbar', 'aria-label': t('Loading photo'), 'aria-valuemin': '0', 'aria-valuemax': '100' });
    box.replaceChildren(h('span', { class: 'spinner', role: 'status', 'aria-label': t('Loading photo') }));
    const off = onPart(msg, view, done => { if (mine !== turn) return; if (!bar.isConnected) box.replaceChildren(bar); bar.style.setProperty('--p', done); bar.setAttribute('aria-valuenow', String(Math.round(done * 100))); });
    const retry = text => box.replaceChildren(h('button', { type: 'button', class: 'image-ask', onclick: load }, icon('retry'), h('span', {}, text), h('b', {}, t('Try again'))));
    try {
      const img = h('img', { alt: msg.mine ? t('Photo from you') : t('Photo from {name}', { name: view.m.displayName(msg.from) }), decoding: 'async', src: await imageUrl(view.ctx, msg, BUBBLE), draggable: 'false' });
      await img.decode().catch(() => { if (!img.naturalWidth) throw new Error(t('Couldn’t show this photo')); });
      view.loaded.add(msg.id);
      box.replaceChildren(h('button', { type: 'button', class: 'image-open', 'aria-label': t('View full screen'), onclick: () => view.viewImage(msg) }, img));
    } catch (e) { retry(t(e.message)); if (mine < 10) onceReachable(view.ctx, e, load, () => box.isConnected && mine === turn); } finally { off(); }
  };
  if (trusted(view.ctx, msg) || view.loaded.has(msg.id)) view.observe(box, load);
  else box.append(h('button', { type: 'button', class: 'image-ask', onclick: load }, icon('image'), h('b', {}, t('Load photo')), msg.file.size && h('span', {}, fmtSize(msg.file.size))));
  return box;
}

export function fileNode(msg, view) {
  const { file } = msg, ext = file.name?.match(/\.(\w{1,5})$/)?.[1];
  const save = iconBtn('download', t('Save file'), async () => { save.disabled = true; await saveFile(view.ctx, msg); save.disabled = false; });
  const parts = [h('span', { class: 'file-sign' }, icon('file')),
    h('span', { class: 'grow' }, h('span', { class: 'file-name' }, file.name || t('File')), h('span', { class: 'file-info' }, [ext?.toUpperCase(), file.size && fmtSize(file.size)].filter(Boolean).join(' · ')))];
  return h('div', { class: 'file' }, canOpen(view.ctx, msg) ? h('button', { type: 'button', class: 'file-open', title: t('Open'), onclick: async e => {
    const btn = e.currentTarget, sign = btn.firstElementChild, old = [...sign.childNodes]; btn.disabled = true; sign.replaceChildren(h('span', { class: 'spinner', role: 'status', 'aria-label': t('Loading…') }));
    const info = btn.querySelector('.file-info'), was = info.textContent, off = onPart(msg, view, done => { info.textContent = percent(done); });
    await openFile(view.ctx, msg); off(); info.textContent = was; sign.replaceChildren(...old); btn.disabled = false;
  } }, parts) : parts, save);
}

// --- Voice messages: only one plays at a time. ---
const player = createPlayer();
let active = null; // {id, node, tick, reset}
let rate = 1;
const RATES = [1, 1.5, 2], speedLabel = () => `${num(rate)}×`;
for (const type of ['timeupdate', 'play', 'pause']) player.addEventListener(type, () => active?.tick());
player.addEventListener('ended', () => { const a = active; active = null; a?.reset(); });
export const playing = () => !player.paused;
/** Stops everything, with id only this message (e.g. because it was deleted). */
export function stopAudio(id) {
  if (id && active?.id !== id) return;
  player.pause(); active?.reset(); active = null;
}

export function audioNode(msg, view) {
  const { file } = msg, bars = file.waveform?.length ? file.waveform : Array(48).fill(12);
  let total = file.duration || 0, at = 0, frame;
  const mine = () => active?.node === el;
  const wave = h('span', { class: 'wave-bars', 'aria-hidden': 'true' }, bars.map(v => h('i', { vars: { '--v': Math.max(6, v) } })));
  const seek = h('input', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': t('Position in the voice message') });
  const time = h('span', { class: 'voice-time' }), speed = h('button', { type: 'button', class: 'voice-speed', 'aria-label': t('Speed') });
  const button = iconBtn('play', t('Play'), () => toggle(), { class: 'icon-btn voice-play' });

  const show = () => {
    const p = total ? Math.min(1, at / total) : 0;
    seek.value = p * 1000;
    seek.setAttribute('aria-valuetext', t('{n} of {max}', { n: fmtDuration(at), max: fmtDuration(total) }));
    [...wave.children].forEach((b, i) => b.classList.toggle('on', i < p * bars.length));
    time.textContent = fmtDuration(mine() && at ? at : total);
    speed.textContent = speedLabel();
  };
  let shown = false;
  const showButton = playing => {
    if (playing === shown) return;
    shown = playing;
    button.replaceChildren(icon(playing ? 'pause' : 'play'));
    button.title = playing ? t('Pause') : t('Play'); button.setAttribute('aria-label', button.title);
  };
  // timeupdate comes only four times a second; in between, the waveform advances with every frame.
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
    const off = onPart(msg, view, done => { if (done < 1) time.textContent = percent(done); else show(); });
    try {
      const url = await fileUrl(view.ctx, msg);
      if (!mine()) return;
      player.src = url; player.bytes = () => fileBytes(view.ctx, msg);
      player.playbackRate = player.defaultPlaybackRate = rate;
      if (start) player.currentTime = start;
      await player.play();
    } catch (e) {
      if (e.name === 'AbortError') return; // another one was tapped
      if (mine()) active = null;
      reset();
      toast(e.name === 'NotSupportedError' ? t('Your browser can’t play this recording') : t(e.message));
    } finally { off(); show(); el.classList.remove('loading'); }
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
