// Nachrichten weiterleiten: aussuchen, wer sie bekommt, dann gehen sie der Reihe nach durch die Warteschlange (uploads.js).
// Dateien werden neu verschlüsselt und neu hochgeladen: Löscht jemand das Original, bleibt die Kopie, und kein Server sieht, dass beide dasselbe sind.
import { newAlbum } from '../core/album.js';
import { normalize } from '../core/text.js';
import { avatar, h, icon, sheet, toast } from './dom.js';
import { BUBBLE, TILE, fileBytes, readyUrl } from './files.js';
import { t, tn } from './lang.js';
import { enqueue } from './uploads.js';

/** Spiele, Anrufe und Standorte gehören in ihren Chat. */
export const canForward = msg => !msg.deleted && (msg.type === 'text' ? !!msg.text : ['image', 'audio', 'file'].includes(msg.type) && !!msg.file);

const foreign = msg => !msg.mine || !!msg.forwarded;

/** Alle Chats zum Aussuchen: make(id, Name, Bild) baut die Zeile. search: Suchfeld, nur bei längeren Listen */
export function chatList(m, make) {
  const mine = m.me.pubkey, chats = m.conversations().filter(c => c.accepted && c.id !== mine);
  const rows = [...chats.map(c => [make(c.id, c.name, avatar(c.id, c.name, { group: c.group })), normalize(c.name)]), [make(mine, t('Notes to self'), avatar(mine, '', { notes: true })), normalize(t('Notes to self'))]];
  const none = h('p', { class: 'muted', hidden: true }, t('No one by that name.'));
  const search = h('input', { class: 'input', type: 'search', placeholder: t('Search contacts'), 'aria-label': t('Search contacts'), oninput: () => {
    const q = normalize(search.value.trim());
    for (const [el, name] of rows) el.hidden = !name.includes(q);
    none.hidden = rows.some(([el]) => !el.hidden);
  } });
  return { search: rows.length > 7 && search, list: h('div', { class: 'rows' }, rows.map(r => r[0])), none };
}

/** hint false: ohne „Weitergeleitet“ */
function send(ctx, conv, msgs, hint) {
  const albums = Map.groupBy(msgs.filter(x => x.album), x => x.album);
  for (const [key, list] of albums) albums.set(key, list.length > 1 ? newAlbum() : undefined);
  enqueue(ctx, conv, msgs.map(msg => {
    const { text, style, file } = msg, forwarded = hint && foreign(msg);
    if (msg.type === 'text') return { kind: 'text', label: text, style, prepare: () => ({ text, style, forwarded }) };
    const { mime, name, w, h: high, duration, waveform, size } = file;
    return { kind: msg.type, src: msg.type === 'image' && (readyUrl(msg, BUBBLE) ?? readyUrl(msg, TILE)), label: name || t('File'), w, h: high, duration, size, album: albums.get(msg.album),
      prepare: async () => ({ bytes: new Uint8Array(await fileBytes(ctx, msg)), mime, name, w, h: high, duration, waveform, saved: msg.moved ? undefined : msg.saved ?? undefined, forwarded }) };
  }));
}

/** done(conv): conv ist der Chat, wenn es nur einer war */
export function forward(ctx, list, done = conv => conv && ctx.go(`chat/${conv}`)) {
  const { m } = ctx, msgs = list.filter(canForward), to = new Set();
  const note = h('span', { class: 'block muted small', role: 'status' }), hint = h('input', { type: 'checkbox', role: 'switch', checked: true, onchange: () => say() });
  const say = () => { note.textContent = hint.checked ? t('They’ll see that it was forwarded, but not who wrote it.') : t('It’ll look like it came from you.'); };
  const go = h('button', { type: 'button', class: 'btn primary wide', disabled: true, onclick: () => {
    s.close();
    for (const conv of to) send(ctx, conv, msgs, hint.checked);
    const [first] = to;
    toast(to.size > 1 ? tn(to.size, 'Forwarded to {n} chat', 'Forwarded to {n} chats') : t('Forwarded to {name}', { name: first === m.me.pubkey ? t('Notes to self') : m.conversation(first).name }));
    done(to.size > 1 ? null : first);
  } }, t('Send'));
  const { search, list: rows, none } = chatList(m, (id, name, face) => {
    const el = h('button', { type: 'button', class: 'row', role: 'checkbox', 'aria-checked': 'false', onclick: () => { if (!to.delete(id)) to.add(id); el.setAttribute('aria-checked', String(to.has(id))); go.disabled = !to.size; } },
      face, h('span', { class: 'grow ellipsis' }, name), h('span', { class: 'tick' }, icon('check')));
    return el;
  });
  say();
  const s = sheet(h('div', { class: 'stack forward' }, search, h('div', { class: 'forward-list' }, rows, none),
    msgs.length < list.length && h('p', { class: 'muted small' }, t('Games, calls and locations stay here.')),
    msgs.some(foreign) && h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Show “Forwarded”'), note), hint), go), { title: t('Forward to') });
}
