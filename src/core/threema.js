// Reads a data backup of Threema for Android (threema-backup_….zip): all chats at once, as tables in an AES-encrypted ZIP.
// Names and columns follow the backup part of the published app, github.com/threema-ch/threema-android (backuprestore/csv), versions 7 to 27. Only the columns needed here are read, by name; a missing one simply stays empty.
// The file “identity” holds the private key to the person's Threema. It is taken off the list right away and never opened, and neither are nonces and settings.
import { mimeOf } from './chat-text.js';

const SKIP = /^(identity|settings|nonces.*|nonce_counts.*)$/;
const base = name => name.slice(name.lastIndexOf('/') + 1);
/** Is this such a backup? files: as in listZip */
export const isBackup = files => files.some(f => base(f.name) === 'contacts.csv') && files.some(f => /^(group_)?message_.*\.csv$/.test(base(f.name)) || base(f.name) === 'settings');
/** name → file, without anything secret */
export const allowed = files => new Map(files.map(f => [base(f.name), f]).filter(([name]) => !SKIP.test(name)));

/** Every field in quotes; "" is a quote, \\ a backslash. → rows by column name */
export function* table(text) {
  let head = null, row = [], cell = '', quoted = false, at = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const flush = () => { row.push(cell); cell = ''; }, line = () => { flush(); const done = row; row = []; if (!head) { head = done; return null; } return done.length > 1 || done[0] ? Object.fromEntries(head.map((k, i) => [k, done[i] ?? ''])) : null; };
  while (at < text.length) {
    if (quoted) {
      let to = at; while (to < text.length && text[to] !== '"' && text[to] !== '\\') to++;
      cell += text.slice(at, to); at = to; if (at >= text.length) break;
      const next = text[at + 1];
      if (text[at] === '\\') { if (next === '\\' || next === '"' && text[at + 2] !== undefined && !/[,\r\n]/.test(text[at + 2])) { cell += next; at += 2; } else { cell += '\\'; at++; } } else if (next === '"') { cell += '"'; at += 2; } else { quoted = false; at++; }
      continue;
    }
    const c = text[at++];
    if (c === '"') quoted = true; else if (c === ',') flush(); else if (c === '\n') { const x = line(); if (x) yield x; } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { const x = line(); if (x) yield x; }
}
const yes = x => x === '1' || x === 'true', seconds = x => { const n = Number(x) / 1000; return n > 0 && n < 1e11 ? n : 0; };
const parse = text => { try { const x = JSON.parse(text); return Array.isArray(x) ? x : []; } catch { return []; } };
const clean = s => typeof s === 'string' ? s.trim().slice(0, 100) : '';

/** people: identity → name; chats: [{ key, name, group, members }] with an existing table of messages */
export function index(files, texts) {
  const people = new Map(), ids = new Map(), used = new Set(), chats = [];
  for (const r of table(texts.contacts ?? '')) { const id = r.identity; if (!id) continue; const name = clean(`${r.firstname ?? ''} ${r.lastname ?? ''}`) || clean(r.nick_name) || id; people.set(id, used.has(name) ? `${name} (${id})` : name); used.add(name); ids.set(r.identity_id || id, id); }
  for (const [key, id] of ids) if (files.has(`message_${key}.csv`)) chats.push({ key: `message_${key}.csv`, name: people.get(id), group: false, members: [id] });
  for (const r of table(texts.groups ?? '')) { const key = `group_message_${r.group_uid || `${r.id}-${r.creator}`}.csv`; if (files.has(key)) chats.push({ key, name: clean(r.groupname) || (r.members ?? '').split(';').map(x => people.get(x)).filter(Boolean).slice(0, 4).join(', '), group: true, members: (r.members ?? '').split(';').filter(Boolean), id: r.id }); }
  return { people, chats };
}
/** Polls become text: the question and what there was to choose from */
export function pollsOf(texts) {
  const polls = new Map(), byUid = new Map();
  for (const r of table(texts.ballot ?? '')) { const x = { name: r.name ?? '', choices: [] }; polls.set(r.id, x); byUid.set(`${r.aid}-${r.creator}`, x); }
  for (const r of table(texts.ballot_choice ?? '')) byUid.get(r.ballot)?.choices.push([Number(r.order) || 0, r.name ?? '']);
  return new Map([...polls].map(([id, x]) => [id, [x.name, ...x.choices.sort((a, b) => a[0] - b[0]).map(c => `– ${c[1]}`)].join('\n')]));
}
/** 'message id' → [[name, '' for me, emoji]]; only one per person remains, as here */
export function reactionsOf(text, chat, people) {
  const all = new Map();
  for (const r of table(text ?? '')) { if (chat.group ? r.api_group_id !== chat.id : r.identity !== chat.members[0]) continue; if (!r.emoji_sequence || r.emoji_sequence.length > 24) continue; if (!all.has(r.api_message_id)) all.set(r.api_message_id, new Map()); all.get(r.api_message_id).set(r.sender_identity, r.emoji_sequence); }
  // My own identity is no contact of mine.
  return new Map([...all].map(([id, x]) => [id, [...x].map(([who, emoji]) => [people.get(who) ?? '', emoji])]));
}

/** What a row says, or null: notices of the app, calls, deleted ones */
function contentOf(r, polls) {
  if (yes(r.isstatusmessage) || seconds(r.deleted_at)) return null;
  const body = r.body ?? '', caption = (r.caption ?? '').trim();
  switch (r.type) {
    case 'TEXT': case 'CONTACT': return body.trim() && { text: body };
    case 'LOCATION': { const [lat, lon, , address, poi] = parse(body); return Number.isFinite(Number(lat)) && Number.isFinite(Number(lon)) && lat !== null && { text: [[poi, address].filter(x => typeof x === 'string' && x).join(', '), `https://www.openstreetmap.org/?mlat=${Number(lat)}&mlon=${Number(lon)}`].filter(Boolean).join('\n') }; }
    case 'BALLOT': { const [what, id] = parse(body); return what === 1 && polls.get(String(id)) ? { text: polls.get(String(id)) } : null; }
    case 'IMAGE': return { file: { name: null, mime: 'image/jpeg' }, text: caption };
    case 'VIDEO': return { file: { name: null, mime: 'video/mp4', duration: Number(parse(body)[0]) || null }, text: caption };
    case 'VOICEMESSAGE': return { file: { name: null, mime: 'audio/aac', duration: Number(parse(body)[0]) || null }, text: caption };
    case 'FILE': {
      const [, , mime, size, name, , , words, , more] = parse(body), type = typeof mime === 'string' && /^[\w.+-]{1,60}\/[\w.+-]{1,60}$/.test(mime) ? mime.toLowerCase() : mimeOf(typeof name === 'string' ? name : ''), d = Number(more?.d);
      return { file: { name: typeof name === 'string' && name ? name : null, mime: type, size: Number(size) || null, duration: d > 0 ? d : null }, text: caption || (typeof words === 'string' ? words.trim() : '') };
    }
    default: return null;
  }
}
/** → rows as in chat-text.js, plus uid (name of the medium), api and reply */
export function rowsOf(text, chat, people, polls, reactions, now = Date.now() / 1000) {
  const out = [], name = id => people.get(id) ?? id;
  for (const r of table(text)) {
    const x = contentOf(r, polls), ts = seconds(r.posted_at) || seconds(r.created_at); if (!x || !ts || ts > now + 86400) continue;
    const mine = yes(r.isoutbox), id = mine ? '' : chat.group ? r.identity : chat.members[0]; if (!mine && !id) continue;
    const row = { ts, mine, who: mine ? '' : name(id), id, api: r.apiid || null }, say = x.text?.replace(/@\[([\w*@]{8})\]/g, (all, p) => p === '@@@@@@@@' ? '@all' : people.has(p) ? `@${people.get(p)}` : all);
    const more = { edited: !!seconds(r.edited_at), reply: r.quoted_message_apiid || null, reactions: reactions.get(r.apiid) };
    if (x.file) { out.push({ ...row, ...more, edited: false, text: '', file: x.file, medium: r.uid && `${chat.group ? 'group_' : ''}message_media_${r.uid}` }); if (say) out.push({ ...row, api: null, ts: ts + .001, text: say, file: null, edited: more.edited }); } else out.push({ ...row, ...more, text: say, file: null });
  }
  return out.sort((a, b) => a.ts - b.ts);
}
