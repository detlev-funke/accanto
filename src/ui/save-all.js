// Keep all photos of a gallery at once: into the phone's gallery or the chosen folder, otherwise together as a ZIP file.
import { Pace } from '../core/pace.js';
import { Zip } from '../core/zip.js';
import { fmtSize, h, iconBtn, sheet, toast } from './dom.js';
import { fileName, inGallery, keepPhoto, loadPhoto, sentHere } from './files.js';
import { t } from './lang.js';
import { guard } from './parts.js';
import { amount } from './uploads.js';
import { mayLoad } from './viewer.js';

const AT_ONCE = 3, FULL = 2e9; // bytes per ZIP file, beyond 4 GB not every program can open one

export const saveAllButton = (ctx, items) => iconBtn('download', t('Save all photos'), guard(() => saveAll(ctx, items())));

async function saveAll(ctx, items) {
  const { gallery, native, saveManually } = ctx.platform, ready = await gallery.state() === 'locked' ? await gallery.unlock() : await gallery.state() === 'ready';
  const all = items.filter(x => mayLoad(ctx, x)), list = ready ? all.filter(x => !inGallery(ctx, x) && !(native && sentHere(x))) : all, there = all.length - list.length;
  if (!list.length) return toast(t('All the photos are already in your gallery'));
  const size = list.reduce((n, x) => n + x.file.size, 0), pace = new Pace();
  let done = 0, saved = 0, how = ready && 'gallery', failed = 0, closed = false, zip = new Zip(), parts = 0;
  const bar = h('div', { class: 'progress', role: 'progressbar', 'aria-label': t('Save all photos'), 'aria-valuemin': '0', 'aria-valuemax': '100', hidden: true }), sum = h('div', { class: 'upload-sum small' });
  const go = h('button', { class: 'btn primary wide', onclick: () => run() }, t('Save'));
  const s = sheet(h('div', { class: 'stack' }, h('p', {}, t('Photos: {n}, {size}', { n: list.length, size: fmtSize(size) })),
    there > 0 && h('p', { class: 'muted small' }, t('Already in your gallery: {n}', { n: there })),
    !ready && list.length > 1 && h('p', { class: 'muted small' }, t('You’ll get them together as a ZIP file.')), bar, sum, go, h('button', { class: 'btn wide', onclick: () => s.close() }, t('Cancel'))), { title: t('Save all photos'), onclose: () => { closed = true; } });

  const draw = () => { bar.style.setProperty('--p', done / size); bar.setAttribute('aria-valuenow', String(Math.round(done / size * 100))); sum.replaceChildren(h('span', {}, t('{n} of {all}', { n: saved + failed, all: list.length })), ...amount(done, size, pace)); };
  const hand = async () => { if (zip.count) how = await saveManually(`Accanto ${new Date().toLocaleDateString('sv')}${parts++ ? ` ${parts}` : ''}.zip`, zip.blob(), 'application/zip'); zip = new Zip(); };
  async function run() {
    go.hidden = true; bar.hidden = false; pace.add(0); draw();
    const timer = setInterval(draw, 500), rest = [...list]; let stop;
    const work = async () => {
      for (let x; !closed && !stop && (x = rest.shift());) {
        let bytes; try { bytes = await loadPhoto(ctx, x); } catch (e) { console.warn('Save all', e.message); failed++; done += x.file.size; continue; }
        if (closed || stop) return;
        try {
          if (ready) await keepPhoto(ctx, x, bytes);
          else if (list.length === 1) how = await saveManually(fileName(x), bytes, x.file.mime);
          else { if (zip.size + bytes.length > FULL) await hand(); zip.add(fileName(x), bytes, x.ts); }
        } catch (e) { stop = e; return; } // no more space, for example: the next one would fail as well
        saved++; done += x.file.size; pace.add(done);
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work)); clearInterval(timer);
    if (closed) return ready && saved && toast(t('Photos saved: {n}', { n: saved }));
    s.close();
    if (stop) return toast(t(stop.message), 6000);
    if (!ready) await hand();
    if (saved && how && how !== 'shared') toast(how === 'gallery' ? t('Saved to your gallery') : t('Saved in your downloads folder'), 5000);
    if (failed) toast(t('Couldn’t be loaded: {n}', { n: failed }), 6000);
  }
}
