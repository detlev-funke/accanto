// The most recent chats in Android's share menu, only if turned on. For this the system gets name and picture; instead of the key it sees a meaningless number.
import { bytesToHex, utf8ToBytes } from '../core/bytes.js';
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { faceUrl, hueVar, initialsOf, NOTEBOOK } from './dom.js';
import { secret } from './lock.js';

const MOST = 4, SIZE = 216, SEEN = 144; // Android crops around the outside, only the middle two thirds are sure to be seen
const token = (m, conv) => bytesToHex(sha256(utf8ToBytes(`teilen ${m.me.pubkey} ${conv}`))).slice(0, 16);
const chats = m => m.conversations().filter(c => c.accepted && !c.out && !c.archived);
/** Conversation for a number, or undefined */
export const chatOf = (m, id) => chats(m).find(c => token(m, c.id) === id)?.id;

async function draw(c) {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d'), edge = (SIZE - SEEN) / 2; canvas.width = canvas.height = SIZE;
  const url = !c.notes && faceUrl(c.id);
  if (c.notes) {
    const g = pen.createLinearGradient(0, 0, SIZE, SIZE); g.addColorStop(0, '#a8487f'); g.addColorStop(1, '#5d2050'); pen.fillStyle = g; pen.fillRect(0, 0, SIZE, SIZE);
    pen.translate(edge, edge); pen.scale(SEEN / 48, SEEN / 48); pen.lineCap = pen.lineJoin = 'round';
    for (const [part, d] of NOTEBOOK) { const [fill, line, width] = { cover: ['#fff7f0'], back: ['#e7cfdd'], lines: [null, '#c79ab6', 1.8], mark: ['#f3bd58'], pen: ['#f3bd58', '#7a2e63', 1.2], tip: ['#4a1a3c'] }[part], p = new Path2D(d); if (fill) { pen.fillStyle = fill; pen.fill(p); } if (line) { pen.strokeStyle = line; pen.lineWidth = width; pen.stroke(p); } }
  } else {
    pen.fillStyle = `hsl(${hueVar(c.id)['--h']} 38% 42%)`; pen.fillRect(0, 0, SIZE, SIZE);
    const img = url && Object.assign(new Image(), { src: url });
    if (img && await img.decode().then(() => true, () => false)) { pen.drawImage(img, 0, 0, SIZE, SIZE); pen.drawImage(img, edge, edge, SEEN, SEEN); } else {
      pen.fillStyle = '#fff'; pen.font = `700 58px ${getComputedStyle(document.documentElement).getPropertyValue('--display') || 'sans-serif'}`; pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.fillText(initialsOf(c.name), SIZE / 2, SIZE / 2 + 3);
    }
  }
  return canvas.toDataURL('image/png').split(',')[1];
}

export function startShortcuts(ctx, native) {
  const { m } = ctx;
  if (!native.staysAwake) return; // only exists on Android
  let told = null, timer, busy = false;
  async function tell() {
    if (busy) return later();
    const list = m.me && m.settings.shareChats ? chats(m).filter(c => c.last && !secret(ctx, c.id)).slice(0, MOST) : [];
    const sign = JSON.stringify(list.map(c => [c.id, c.name, c.notes ? '' : faceUrl(c.id)])) + document.documentElement.dataset.symbol; // Changing the icon also changes the entry that Android attaches them to
    if (sign === told || list.length && !native.visible) return;
    busy = true;
    try {
      const out = []; for (const c of list) out.push({ id: token(m, c.id), name: c.name || '?', icon: await draw(c) });
      await native.chats(out); told = sign;
    } catch (e) { console.warn('Share menu', e.message); } finally { busy = false; }
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(tell, 3000); };
  m.addEventListener('change', ({ detail: { type } }) => { if (type === 'settings' || type === 'account') tell(); else if (['conversations', 'contacts', 'pics'].includes(type)) later(); });
  native.on('visible', e => { if (e.on) later(); });
  document.addEventListener('symbol', later); document.addEventListener('lock', later);
  tell();
}
