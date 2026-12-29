// Ausschnitt wählen: verschieben, zoomen, für Statusbilder auch das Format. Gezeichnet wird auf eine kleine Vorschau, zugeschnitten erst danach (platform/image.js).
import { h, icon, sheet } from './dom.js';
import { t } from './lang.js';
import { guard } from './parts.js';

const VIEW = 560, ZOOM = 4; // längste Kante der Vorschau in Bildpunkten
const FORMATS = [[0, ''], [1, '1:1'], [4 / 5, '4:5'], [3 / 4, '3:4'], [9 / 16, '9:16'], [4 / 3, '4:3'], [16 / 9, '16:9']];

/** done(Bild, x, y, w, h) bekommt den Ausschnitt in Punkten des Bildes, danach schließt sich das Blatt. free: mit Wahl des Formats, sonst ein Quadrat für ein rundes Bild. */
export async function crop(platform, file, done, { free = false, side } = {}) {
  const image = await platform.openFace(file, side), whole = image.width / image.height, at = { zoom: 1, x: image.width / 2, y: image.height / 2, ratio: free ? whole : 1 };
  const canvas = h('canvas', { class: 'crop', tabindex: '0', role: 'img', 'aria-label': t('Crop area. Move it with the arrow keys.') }), frame = h('div', { class: `crop-frame ${free ? 'free' : ''}` }, canvas), pen = canvas.getContext('2d'), fingers = new Map();
  const zoom = h('input', { type: 'range', min: '1', max: String(ZOOM), step: '0.01', value: '1', 'aria-label': t('Zoom in'), oninput: () => { at.zoom = Number(zoom.value); draw(); } });
  const size = () => { const w = Math.min(image.width, image.height * at.ratio) / at.zoom; return [w, w / at.ratio]; };
  const draw = () => {
    const [w, hi] = size(); at.x = Math.min(image.width - w / 2, Math.max(w / 2, at.x)); at.y = Math.min(image.height - hi / 2, Math.max(hi / 2, at.y));
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, canvas.width, canvas.height); pen.drawImage(image, at.x - w / 2, at.y - hi / 2, w, hi, 0, 0, canvas.width, canvas.height);
  };
  const shape = ratio => {
    at.ratio = ratio; canvas.width = Math.max(1, Math.round(VIEW * Math.min(1, ratio))); canvas.height = Math.max(1, Math.round(VIEW / Math.max(1, ratio)));
    frame.style.setProperty('--ratio', String(ratio)); draw();
  };
  const setZoom = z => { at.zoom = Math.min(ZOOM, Math.max(1, z)); zoom.value = String(at.zoom); draw(); };
  const span = () => { const [a, b] = fingers.values(); return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  const release = e => { fingers.delete(e.pointerId); };
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  canvas.addEventListener('pointermove', e => {
    const old = fingers.get(e.pointerId);
    if (!old) return;
    const before = fingers.size === 2 && span(), scale = size()[0] / canvas.clientWidth / fingers.size;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); at.x -= (e.clientX - old.x) * scale; at.y -= (e.clientY - old.y) * scale;
    if (before) setZoom(at.zoom * span() / before); else draw();
  });
  canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', e => { e.preventDefault(); setZoom(at.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
  canvas.addEventListener('keydown', e => { const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? []; if (x === undefined) return; e.preventDefault(); const [w, hi] = size(); at.x += x * w / 20; at.y += y * hi / 20; draw(); });
  const formats = free && h('div', { class: 'chips', role: 'group', 'aria-label': t('Aspect ratio') }, FORMATS.map(([ratio, label], i) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(!i), onclick: e => {
    for (const x of formats.children) x.setAttribute('aria-pressed', String(x === e.currentTarget));
    shape(ratio || whole); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  } }, label || t('Original'))));
  shape(at.ratio);
  const s = sheet(h('div', { class: 'stack' }, frame, formats, h('label', { class: 'crop-zoom' }, icon('search'), zoom),
    h('button', { class: 'btn primary wide', onclick: guard(async () => { const [w, hi] = size(); await done(image, at.x - w / 2, at.y - hi / 2, w, hi); s.close(); }) }, t('Use this')),
    h('button', { class: 'btn wide', onclick: () => s.close() }, t('Cancel'))), { title: t('Choose the crop'), onclose: () => { image.width = image.height = 0; } });
}
/** Quadrat für ein Profilbild; save(Bytes) */
export const cropFace = (platform, file, save) => crop(platform, file, async (image, x, y, w) => save(await platform.encodeFace(image, x, y, w)));
