// Takes over chats from WhatsApp and Threema: opens the exported file, says what is in it and turns it into messages for this app. Runs in a worker (takeover-worker.js), because files can have tens of thousands of messages.
// Nothing of it is ever sent: these messages have their own kind and their own path in the database (“took”), see rows.js and past.js.
import { bytesToHex, utf8ToBytes } from './bytes.js';
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { readChat } from './chat-text.js';
import { extractLinks } from './text.js';
import { allowed, index, isBackup, pollsOf, reactionsOf, rowsOf } from './threema.js';
import { listZip, readZip } from './unzip.js';

const MAX_TEXT = 300_000_000, MAX_SAID = 60_000, MAX_MEDIUM = 300_000_000, IMAGE = /^image\/(jpeg|png|webp|gif|avif)$/, AUDIO = /^audio\//;
const UNKNOWN = 'There’s no chat in this file.';
const hash = text => bytesToHex(sha256(utf8ToBytes(text)));
/** Somebody from a group who is not known here: a key that cannot belong to anyone, always the same for the same name */
export const strangerOf = name => hash(`accanto/took ${name}`);
const decode = b => new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8').decode(b);
const base = name => name.slice(name.lastIndexOf('/') + 1), junk = name => name.startsWith('__MACOSX/') || base(name).startsWith('._');
/** 'WhatsApp Chat mit Anna.zip' → everything that might be the name of the chat, without the ending */
const stem = name => base(name ?? '').replace(/\.(zip|txt)$/i, '').replace(/ ?\(\d+\)$/, '').normalize('NFC');
const titleOf = name => stem(name).match(/^WhatsApp[ -]Chat(?: -| mit| with| met| con| com| avec)? (.+)$/i)?.[1] ?? stem(name).match(/^(?:Chat de WhatsApp con|Conversa do WhatsApp com|Discussion WhatsApp avec|Chat WhatsApp con) (.+)$/i)?.[1] ?? stem(name).match(/^Threema_(.+)_[\d-]+$/)?.[1]?.replace(/_/g, ' ') ?? '';
// Turkish “ben” is missing on purpose: it is a first name too
const SELF = /^(me|ich|moi|io|yo|jag|jeg|minä|ik|ja|já|eu|я|én|εγώ|you|du)$/i;

let now = null; // the file that is open: { blob, files, password, chats, read(chat, order) }

/** file: Blob or File. loose: pictures and files that came next to it instead of in an archive, as when shared from WhatsApp. → { locked } or { source, all, chats: [{ key, name, group, n, from, to, media, people: [{ name, n }], known: mine is marked in it, self: presumably my name, ask: possible orders of day and month }] } */
async function open({ file, name = file.name, password, loose = [] }) {
  now = null;
  const zip = new TextDecoder('latin1').decode(await file.slice(0, 4).arrayBuffer()) === 'PK\x03\x04';
  const files = zip ? (await listZip(file)).filter(f => !junk(f.name)) : [], backup = zip && isBackup(files);
  const known = backup ? allowed(files) : new Map([...loose.map(f => [f.name, { name: f.name, size: f.size, loose: f }]), ...files.map(f => [base(f.name), f])]), get = async f => decode(await readZip(file, f, password, MAX_TEXT));
  try {
    now = { blob: file, files: known, password, ...(backup ? await openBackup(known, get) : await openChat(file, name, zip, known, get)) };
  } catch (e) { if (e.message === 'locked') return { locked: true }; throw e; }
  if (!now.chats.length) throw new Error(UNKNOWN);
  return { source: now.source, all: backup, chats: now.chats };
}
async function openChat(file, name, zip, files, get) {
  const inside = zip ? [...files.values()].filter(f => /\.txt$/i.test(f.name)).sort((a, b) => rank(b) - rank(a) || b.size - a.size)[0] : null;
  if (zip && !inside) throw new Error(UNKNOWN);
  if (!zip && file.size > MAX_TEXT) throw new Error(UNKNOWN);
  const text = inside ? await get(inside) : decode(new Uint8Array(await file.arrayBuffer())), names = new Set(files.keys()), title = titleOf(inside?.name) || titleOf(name);
  const read = order => readChat(text, { names, order, title, threema: base(inside?.name ?? name ?? '') === 'messages.txt' });
  let last = read(), lastOrder; if (!last?.rows.length) throw new Error(UNKNOWN);
  const { source, people, known, ask, rows } = last, other = people.length === 2 && people.find(p => p.name === title), self = known ? undefined : (people.find(p => SELF.test(p.name)) ?? (other && people.find(p => p !== other)))?.name;
  return {
    source, chats: [{ ...summary('', rows, files), name: title || (people.length === 1 && known ? people[0].name : ''), group: people.length > (known ? 1 : 2), known, self, people, ask }],
    read(_, order) { if (order !== lastOrder) { last = read(order); lastOrder = order; } return last.rows; },
  };
}
const rank = f => /^_chat\.txt$/i.test(base(f.name)) ? 3 : /whatsapp/i.test(f.name) ? 2 : base(f.name) === 'messages.txt' ? 1 : 0;
function summary(key, rows, files) {
  let bytes = 0, media = 0, from = Infinity, to = -Infinity;
  for (const r of rows) { if (r.ts < from) from = r.ts; if (r.ts > to) to = r.ts; const f = mediumOf(r, files); if (f) { media++; bytes += f.size; } }
  return { key, n: rows.length, from, to, media, bytes };
}
const mediumOf = (r, files) => r.file && files.get(r.medium ?? r.file.name) || null;

async function openBackup(files, get) {
  const texts = {}; for (const k of ['contacts', 'groups', 'ballot', 'ballot_choice', 'contact_reactions', 'group_reactions']) if (files.has(`${k}.csv`)) texts[k] = await get(files.get(`${k}.csv`));
  const { people, chats } = index(files, texts), polls = pollsOf(texts), out = [], load = async chat => rowsOf(await get(files.get(chat.key)), chat, people, polls, reactionsOf(chat.group ? texts.group_reactions : texts.contact_reactions, chat, people));
  for (const chat of chats) {
    const rows = await load(chat); if (!rows.length) continue;
    const count = new Map(); for (const r of rows) if (!r.mine) count.set(r.who, (count.get(r.who) ?? 0) + 1);
    out.push({ ...summary(chat.key, rows, files), name: chat.name, group: chat.group, known: true, people: [...count].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n) });
  }
  // Only one chat at a time is in memory, whoever has all of Threema in one file would otherwise run out of it.
  const all = new Map(chats.map(c => [c.key, c])); return { source: 'threema', chats: out.sort((a, b) => b.to - a.to), read: key => load(all.get(key)) };
}

/** Turns one chat into rows for the database and keeps them ready for next(). conv: conversation here, me: own key, self: my name in the file, who: { name: key of the person here } */
async function make({ key, conv, me, self, who = {}, order }) {
  if (!now) throw new Error(UNKNOWN);
  const rows = await now.read(key, order), known = now.chats.find(c => c.key === key)?.known, same = new Map(), byApi = new Map(), out = [];
  for (const r of rows) {
    const mine = known ? !!r.mine : r.who === self, text = (r.text ?? '').slice(0, MAX_SAID), file = r.file && shape(r.file, mediumOf(r, now.files));
    // The same file again, or a later one with the same beginning, must end up at the same ids. Minutes, because not every export has seconds.
    // For files only that there is one: without media the export does not even name them.
    const sig = JSON.stringify([now.source, conv, Math.floor(r.ts / 60), mine ? '' : r.who, file ? 1 : 0, text]), nth = same.get(sig) ?? 0; same.set(sig, nth + 1);
    const id = hash(`accanto/took ${nth} ${sig}`), from = mine ? me : who[r.who] ?? strangerOf(r.who);
    if (r.api) byApi.set(r.api, id);
    out.push({ id, conv, from, ...(!mine && !who[r.who] && { who: r.who.slice(0, 100) }), mine, ts: r.ts, kind: 'took', took: now.source, type: !file ? 'text' : IMAGE.test(file.mime) ? 'image' : AUDIO.test(file.mime) ? 'audio' : 'file', text, file, style: null, tags: [], links: file ? [] : extractLinks(text), replyTo: r.reply ? byApi.get(r.reply) ?? null : null, reactions: Object.fromEntries((r.reactions ?? []).map(([name, emoji]) => [name ? who[name] : me, emoji]).filter(([id]) => id)), editedAt: r.edited ? Math.floor(r.ts) : null, deleted: false, saved: null, status: null, unread: false, ...(mediumOf(r, now.files) && { medium: r.medium ?? r.file.name }) });
  }
  now.made = out; return { n: out.length };
}
// Recordings are only called after their number, which says nothing in the chat.
const RECORDING = /^(PTT-|WhatsApp (Ptt|Audio)|\d+-AUDIO-|voice-|audio-)/i;
const shape = (file, there) => ({ url: '', key: '', nonce: '', x: null, mime: file.mime, name: file.name && !(AUDIO.test(file.mime) && RECORDING.test(file.name)) ? base(file.name.replace(/\\/g, '/')).slice(-120) : null, size: there?.size || file.size || null, w: null, h: null, duration: file.duration ?? null, waveform: [] });
/** The next n rows, [] at the end. medium: where its picture or file is in the archive */
function next({ from, n }) { return now?.made?.slice(from, from + n) ?? []; }
/** One file from the archive */
async function medium({ name }) { const f = now?.files.get(name); if (!f) throw new Error('The file is damaged or incomplete.'); return f.loose ? new Uint8Array(await f.loose.arrayBuffer()) : readZip(now.blob, f, now.password, MAX_MEDIUM); }

const JOBS = { open, make, next, medium, close() { now = null; } };
/** One step; everything about the open file stays here. */
export const step = ({ job, ...rest }) => JOBS[job](rest);
