// Pictures sent together as one tile. Each picture remains its own message with its own actions, reactions and delivery status.
import { sameAlbum } from '../core/album.js';
import { forwardedNote, loveNote, meta, quote, reached, threadChips } from './bubble.js';
import { fmtDay, fmtTime, h, hueVar, icon, iconBtn, sheet } from './dom.js';
import { BUBBLE, imageUrl, inGallery, onceReachable, saveFiles, trusted } from './files.js';
import { t, tn } from './lang.js';
import { thumbnails } from './media.js';
import { forward } from './forward.js';
import { askRemove, delivery } from './message-actions.js';
import { albumSum, dropUpload, retryUpload } from './uploads.js';
import { allowLoad } from './viewer.js';

const SHOWN = 4;
const count = n => tn(n, '{n} photo', '{n} photos');

/** End of the run that starts at position i in list */
export function albumEnd(list, i) { let end = i + 1; while (sameAlbum(list[end - 1], list[end])) end++; return end; }

/** The smaller, the further from the goal: failed, on its way, sent, delivered, read */
const stage = (msg, m) => ({ failed: -2, pending: -1 })[msg.status] ?? reached(msg, m).all;

/** run: messages of this tile, ups: those of its pictures still uploading (uploads.js) */
export function albumBubble(run, ups, view, { first, last, going }) {
  const { m } = view, live = run.filter(x => !x.deleted), gone = run.length - live.length, head = run[0], mine = !head || head.mine;
  const all = [...live, ...ups], shown = all.slice(0, SHOWN), more = all.length > SHOWN ? all.length - SHOWN + 1 : 0, failed = ups.filter(u => u.error);
  const cells = shown.map((x, i) => {
    const rest = more && i === SHOWN - 1 ? all.slice(i) : [x], reacts = [...new Set(rest.flatMap(y => Object.values(y.reactions ?? {})))].slice(0, 3);
    return h('div', { class: 'album-cell', role: 'group', 'aria-label': t('{n} of {max}', { n: i + 1, max: all.length }), 'data-item': x.id },
      x.node ?? view.mediaNode(x, () => picture(x, view), 'album'),
      rest.length > 1 && h('span', { class: 'album-more' }, h('span', { 'aria-hidden': 'true' }, `+${more}`), h('span', { class: 'visually-hidden' }, tn(more, '{n} more photo', '{n} more photos'))),
      reacts.length > 0 && h('span', { class: 'album-reacts' }, reacts.join('')));
  });
  // The bottom shows what holds for all pictures. Any that lag behind carry their own mark.
  const worst = live.reduce((a, b) => stage(b, m) < stage(a, m) ? b : a, live[0]);
  if (mine && live.length > 1) shown.forEach((x, i) => {
    if (x.status === 'failed') cells[i].append(h('span', { class: 'album-state failed' }, icon('warn', t('Not delivered'))));
    else if (x.status === 'pending' && live.some(y => y.status !== 'pending')) cells[i].append(h('span', { class: 'album-state' }, icon('clock', t('Sending'))));
  });

  const answers = live.find(x => x.replyTo), talks = live.find(x => x.about), tags = [...new Set(live.flatMap(x => x.tags))].filter(tag => tag !== view.tag), name = head && m.displayName(head.from);
  const box = h('div', { class: `bubble ${mine ? 'own' : 'other'} type-image type-album ${failed.length ? 'upload-failed' : ''}` },
    view.group && !mine && first && h('button', { type: 'button', class: 'msg-name', vars: hueVar(head.from), onclick: () => view.ctx.go(`contact/${head.from}`) }, name),
    threadChips(tags, view, !going && live[0]?.play),
    live.some(x => x.forwarded) && forwardedNote(),
    answers && quote(m.message(answers.replyTo), answers, view),
    talks && loveNote(talks, view),
    cells.length > 0 && h('div', { class: 'album', 'data-n': shown.length }, cells),
    gone > 0 && h('p', { class: 'msg-gone album-gone' }, icon('trash'), tn(gone, '{n} photo deleted', '{n} photos deleted')),
    ups.length > failed.length && h('div', { class: 'upload-note upload-album' }, albumSum(ups[0].album)),
    failed.length > 0 && h('div', { class: 'upload-note' }, h('p', {}, icon('warn'), failed[0].error), h('div', { class: 'upload-actions' },
      h('button', { type: 'button', class: 'chip', onclick: () => failed.forEach(u => retryUpload(view.ctx, u)) }, icon('retry'), t('Retry')),
      h('button', { type: 'button', class: 'chip', onclick: () => failed.forEach(dropUpload) }, t('Discard')))),
    head && (live.length ? meta({ ...worst, ts: run.at(-1).ts, editedAt: null }, view) : h('div', { class: 'meta' }, h('time', {}, fmtTime(head.ts)))));

  if (!head) return h('div', { class: 'msg own first last upload' }, h('div', { class: 'msg-line' }, box));
  return h('div', { class: `msg ${mine ? 'own' : 'other'} ${first ? 'first' : ''} ${last ? 'last' : ''}`, 'data-id': `+${head.id}`, role: 'article', 'aria-label': `${mine ? t('You') : name}, ${fmtDay(head.ts)} ${fmtTime(head.ts)}, ${count(all.length)}` },
    h('span', { class: 'swipe-hint' }, icon('reply')),
    h('div', { class: 'msg-line' }, box, view.around(run.at(-1)), iconBtn('more', t('More about these photos'), () => view.albumActions(run), { class: 'icon-btn msg-more' })));
}

/** One picture of the tile: loads as soon as it gets near the viewport */
function picture(msg, view) {
  const el = h('div', { class: 'album-picture' });
  let turn = 0;
  const load = el.load = async () => {
    const mine = ++turn;
    el.replaceChildren(h('span', { class: 'spinner', role: 'status', 'aria-label': t('Loading photo') }));
    try {
      const img = h('img', { alt: msg.mine ? t('Photo from you') : t('Photo from {name}', { name: view.m.displayName(msg.from) }), decoding: 'async', src: await imageUrl(view.ctx, msg, BUBBLE), draggable: 'false' });
      await img.decode().catch(() => { if (!img.naturalWidth) throw new Error(t('Couldn’t show this photo')); });
      view.loaded.add(msg.id);
      el.replaceChildren(h('button', { type: 'button', class: 'image-open', 'aria-label': t('View full screen'), onclick: () => view.viewAlbum(msg) }, img));
    } catch (e) {
      const text = t(e.message);
      el.replaceChildren(h('button', { type: 'button', class: 'image-ask', title: text, 'aria-label': `${text}. ${t('Try again')}`, onclick: load }, icon('retry')));
      if (mine < 10) onceReachable(view.ctx, e, load, () => el.isConnected && mine === turn);
    }
  };
  if (trusted(view.ctx, msg) || view.loaded.has(msg.id)) view.observe(el, load);
  // From strangers: one tap loads the whole tile, not each picture separately.
  else el.append(h('button', { type: 'button', class: 'image-ask', 'aria-label': t('Load photos'), onclick: () => {
    view.albumOf(msg).forEach(allowLoad);
    for (const x of el.closest('.album').querySelectorAll('.album-picture')) if (!x.querySelector('img')) x.load?.();
  } }, icon('image'), h('b', {}, t('Load'))));
  return el;
}

/** All pictures of the tile, including those behind “+n”: tap for a single one, below that what applies to all */
export function openAlbumActions(view, run) {
  const { ctx, m } = view, live = run.filter(x => !x.deleted), open = live.filter(x => !inGallery(ctx, x)), tiles = thumbnails(ctx);
  if (!live.length) return askRemove(m, run);
  const row = (name, label, act, danger) => h('button', { type: 'button', class: `row ${danger ? 'danger' : ''}`, onclick: () => { s.close(); act(); } }, icon(name), h('span', { class: 'grow' }, label));
  const s = sheet(h('div', { class: 'stack' }, delivery(m, live), h('p', { class: 'muted small' }, t('Tap a photo to reply, react or delete just that one.')),
    h('div', { class: 'grid album-pick' }, live.map(x => tiles.tile(x, () => { s.close(); view.actions(m.message(x.id) ?? x); }))),
    h('div', {}, row('forward', t('Forward'), () => forward(ctx, live)), row('check', t('Select'), () => view.select(live)), open.length > 0 && row('download', open.length < live.length ? t('Save the rest') : t('Save all'), () => saveFiles(ctx, open)), row('trash', t('Delete all'), () => askRemove(m, run), true))), { title: count(live.length), onclose: tiles.stop });
}
