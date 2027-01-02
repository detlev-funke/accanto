// Backup: everything that exists only on this device, in one file, encrypted with a password.
// File: identifier, version, compressed?, rounds, salt, password check, nonce (together the header, also protected by AES-GCM), then the content: one line of JSON per database row, [table, row].
// When restoring, every row counts as foreign: whatever is not described here stays out. Anyone adding a field to the database enters it below.
import { bytesToHex, concatBytes, hexToBytes, isHex64, randomBytes, utf8ToBytes } from './bytes.js';
import { safeUrl } from './blossom.js';
import { HELPS, LEVELS, NAME_MAX, NOTE_MAX } from './health.js';
import { ENTRY_BYTES, FORM, PARTS, PAST, TODO_MAX } from './jots.js';
import { deriveKey, getPublicKey, verifyEvent } from './nostr.js';
import { cleanTeam, cleanTeamInvite } from './team.js';
import { cleanShots, openPicture } from './picture.js';
import { cleanModules } from './modules.js';
import { cleanPlaces } from './places.js';
import { cleanQuiet, cleanState } from './quiet.js';
import { cleanPlan, cleanShare } from './rescue.js';
import { marksOf, wayOf } from './rows.js';
import { cleanPoll } from './poll.js';
import { cleanTask } from './task.js';
import { cleanStored as cleanExpense } from './expense.js';
import { cleanStored } from './meetup.js';
import { withoutCode } from './markdown.js';
import { cleanStyle, isColor } from './styles.js';
import { extractLinks, isTag } from './text.js';

const { subtle } = globalThis.crypto;
const MAGIC = utf8ToBytes('accanto-sicherung'), VERSION = 1, ROUNDS = 1_000_000, MIN_ROUNDS = 600_000, MAX_ROUNDS = 10_000_000, SALT = 16, PROBE = 8, NONCE = 12;
const HEAD = MAGIC.length + 2 + 4 + SALT + PROBE + NONCE, BATCH = 500, MAX_LINE = 1_000_000, MAX_TOTAL = 2_000_000_000;
export const MIN_PASSWORD = 10;
const BROKEN = 'The file is damaged or incomplete.', HALF = 'halb';

// --- Description of the rows. Every check returns the checked value or BAD. ---
const BAD = Symbol('invalid');
const when = ok => x => ok(x) ? x : BAD, like = re => when(x => typeof x === 'string' && re.test(x));
const str = max => when(x => typeof x === 'string' && x.length <= max), num = (max = 1e11) => when(x => Number.isFinite(x) && x >= 0 && x <= max), one = (...list) => when(x => list.includes(x));
const bool = when(x => typeof x === 'boolean'), hex = when(isHex64), hex32 = like(/^[0-9a-f]{32}$/), short = like(/^[0-9a-f]{16}$/), ts = num();
const maybe = f => x => x === null ? null : f(x), or = (a, b) => x => { const y = a(x); return y === BAD ? b(x) : y; };
const list = (f, max) => x => { if (!Array.isArray(x) || x.length > max) return BAD; const all = x.map(f); return all.includes(BAD) ? BAD : all; };
const map = (key, f, max) => x => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return BAD;
  const all = Object.entries(x).map(([k, v]) => [k, f(v, k)]);
  return all.length > max || all.some(([k, v]) => !key.test(k) || v === BAD) ? BAD : Object.fromEntries(all);
};
/** Unknown and broken fields are dropped; if something from need is missing, the whole row is. base fills in what the app relies on. */
const obj = (need, fields = {}, base = {}) => (x, note) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return BAD;
  const out = structuredClone(base), all = { ...need, ...fields };
  for (const [k, f] of Object.entries(all)) {
    const v = Object.hasOwn(x, k) && x[k] !== undefined ? f(x[k]) : BAD;
    if (v !== BAD) out[k] = v; else if (k in need) return BAD; else if (x[k] !== undefined && typeof note === 'function') note(k);
  }
  if (typeof note === 'function') for (const k of Object.keys(x)) if (!(k in all) && x[k] !== undefined) note(k);
  return out;
};
const secret = x => { const sk = x instanceof Uint8Array && x.length === 32 ? x : isHex64(x) ? hexToBytes(x) : BAD; if (sk !== BAD) try { getPublicKey(sk); } catch { return BAD; } return sk; };
const HEX64 = /^[0-9a-f]{64}$/, name = str(100), relay = like(/^wss?:\/\/\S{1,194}$/), relays = list(relay, 12), code = str(4000);
const style = x => { const s = cleanStyle(x); return s ?? BAD; }, tags = list(when(x => typeof x === 'string' && isTag(x)), 50), via = list(hex, 64);
const topic = obj({ id: str(60), text: str(40) }), key = obj({ id: hex, k: hex, ts }, { seen: bool, relays });
const url = x => safeUrl(x) ?? BAD, b64 = like(/^[\w+/=-]{1,100}$/);
const file = obj({ url, mime: like(/^[\w.+-]{1,100}\/[\w.+-]{1,100}$/), key: b64, nonce: b64 },
  { x: maybe(hex), size: maybe(num()), name: maybe(str(120)), w: maybe(num(99999)), h: maybe(num(99999)), fallback: list(url, 4), duration: maybe(num(86400)), waveform: list(num(100), 100) },
  { x: null, size: null, name: null, w: null, h: null, duration: null, waveform: [] });
const spark = obj({ at: ts }, { warm: list(str(40), 100), cold: list(str(40), 100) }, { warm: [], cold: [] });
const event = when(e => { try { return isHex64(e.id) && Number.isInteger(e.kind) && JSON.stringify(e).length <= 60_000 && verifyEvent(e); } catch { return false; } });

/** Row that syncs between the user's own devices: every field with a timestamp (rows.js) */
const row = (id, fields, own = {}) => {
  const check = obj({ id, v: ts }, { at: x => x, ...fields, ...own });
  return (x, note) => {
    const r = check(x, note);
    if (r !== BAD) r.at = Object.fromEntries(Object.keys(fields).filter(f => f in r && ts(x.at?.[f]) !== BAD).map(f => [f, x.at[f]]));
    return r;
  };
};
const status = one('open', 'gone'), state = one('contact', 'request', 'blocked', 'gone');
const color = or(one(''), when(isColor));
const told = maybe(obj({ state: str(40), at: ts })); // what a contact last received of my pictures
const aid = one('', 'asked', 'yes', 'no'); // friends help with the secret key, see rescue.js
const contact = row(hex, { aid, parts: list(x => cleanShare(x) ?? BAD, 3), beat: ts, halt: ts, mate: aid, has: maybe(obj({ set: short, at: ts })), gave: ts, status: state, invite: str(64), met: bool, bridge: bool, theirs: name, name, role: name, relays, offer: maybe(code), was: maybe(state), spark, muted: ts, top: bool, archived: ts, since: ts, inPerson: ts, seen: maybe(obj({ at: ts, n: num(1e6) })), team: hex, asked: ts, color, translate: bool, live: bool, lastSeen: maybe(bool), show: one('', 'yes', 'no'), askedPic: bool, hasPic: bool, wantsPic: bool, hushPic: num(2), picTold: told, statusTold: told }, {
  keys: list(key, 64), dead: list(hex, 100_000),
  _funk: obj({ me: hex, sk: secret }, { mine: bool, theirs: bool, at: ts, heard: ts, code, invited: bool }), _once: list(obj({ id: hex, me: hex, sk: secret, key }), 100),
});
const FILE_TYPE = [[/^image\/(jpeg|png|webp|gif|avif)$/, 'image'], [/^audio\//, 'audio'], [/./, 'file']];
const settled = obj({}, { done: bool, doneAt: ts, doneBy: or(hex, one('')), changed: ts }), task = x => { const now = cleanTask(x), end = settled(x ?? {}); return now && end !== BAD ? { ...now, ...end } : BAD; };
const message = obj({ id: hex, conv: hex, from: hex, mine: bool, ts, kind: one('text', 'file', 'game', 'find', 'call', 'love', 'crew', 'poll', 'task', 'meetup', 'expense'), type: one('text', 'image', 'audio', 'file', 'game', 'find', 'call', 'love', 'crew', 'poll', 'task', 'meetup', 'expense'), text: str(60_000) }, {
  game: str(20), poll: x => cleanPoll(x) ?? BAD, task, meetup: x => cleanStored(x) ?? BAD, expense: x => cleanExpense(x) ?? BAD, until: ts, call: obj({ video: bool }, { how: one('', 'on', 'end', 'lost', 'no', 'busy', 'none', 'same'), secs: num(), people: list(hex, 100) }), file: maybe(file), style: maybe(style), md: bool, tags, replyTo: maybe(hex), reactions: map(HEX64, str(24), 200), editedAt: maybe(ts), deleted: bool, saved: maybe(str(1000)), status: maybe(one('pending', 'sent', 'failed')),
  via, unread: bool, quiet: bool, silent: bool, urgent: bool, through: bool, refused: bool, forwarded: bool, diary: bool, play: hex, again: hex, album: short, pin: one('pin', 'decision'), at: list(obj({ id: or(hex, one('all')), name }), 20), handed: hex, crew: obj({ what: one('add', 'remove', 'leave', 'raise', 'lower', 'past', 'files', 'closed'), by: hex, who: list(obj({ pubkey: hex, name }), 100) }, { past: num(3650), files: list(str(200), 5) }), told: num(2), noted: bool, seenMove: hex, notedMove: hex, got: map(HEX64, one(1, 2), 200), gotAt: map(HEX64, when(x => Array.isArray(x) && x.length === 2 && x.every(n => Number.isSafeInteger(n) && n >= 0)), 200), active: ts, moved: bool, said: str(60_000), about: obj({ title: str(80), topic }), loves: list(obj({ title: str(80), topic }), 50), data: obj({ up: num(1e15), down: num(1e15) }),
}, { file: null, style: null, tags: [], replyTo: null, reactions: {}, editedAt: null, deleted: false, saved: null, status: null, unread: false });
// Taken over from another messenger (takeover.js): a kind of its own, so that older versions of Accanto leave these rows out instead of taking them for sent ones
const SOURCE = one('whatsapp', 'threema'), plainFile = obj({ mime: like(/^[\w.+-]{1,100}\/[\w.+-]{1,100}$/) }, { url: one(''), key: one(''), nonce: one(''), x: one(null), size: maybe(num()), name: maybe(str(120)), w: maybe(num(99999)), h: maybe(num(99999)), duration: maybe(num(1e6)), waveform: list(num(100), 0) }, { url: '', key: '', nonce: '', x: null, size: null, name: null, w: null, h: null, duration: null, waveform: [] });
const taken = obj({ id: hex, conv: hex, from: hex, mine: bool, ts, kind: one('took'), took: SOURCE, type: one('text', 'image', 'audio', 'file'), text: str(60_000) }, { who: name, file: maybe(plainFile), replyTo: maybe(hex), reactions: map(HEX64, str(24), 200), editedAt: maybe(ts), saved: maybe(str(1000)), moved: bool, style: one(null), tags: list(hex, 0), deleted: one(false), status: one(null), unread: one(false) },
  { file: null, style: null, tags: [], replyTo: null, reactions: {}, editedAt: null, deleted: false, saved: null, status: null, unread: false });
const stone = obj({ id: hex, conv: hex, ts, gone: one(true) }, { via, took: SOURCE });
const hello = obj({ guest: hex, secret: hex32, relays, key: hex }), entry = obj({ id: str(80), conv: hex, event }, { via, done: list(str(140), 1000), hello, own: obj({ key: hex, peers: list(hex, 100) }), step: hex });
const tweak = (x, id) => { const s = cleanStyle({ ...x, id }); return s ? { size: s.size, ink: s.ink, paper: s.paper, ...(s.deco && { deco: s.deco }) } : BAD; };

const TABLES = {
  messages(x, note) {
    const { way, marks, links, ...rest } = x;
    if (x.gone) { const m = stone(rest, note); return m === BAD ? BAD : { ...m, way: wayOf(m), marks: [] }; }
    if (x.took) {
      const m = taken(rest, note); if (m === BAD || !m.file !== (m.type === 'text')) return BAD;
      if (m.saved) m.moved = true; // as below
      return { ...m, links: extractLinks(m.text), way: wayOf(m), marks: marksOf({ ...m, links: extractLinks(m.text) }) };
    }
    const m = message(rest, note);
    if (m === BAD) return BAD;
    const type = m.kind !== 'file' ? m.kind : m.file ? FILE_TYPE.find(([re]) => re.test(m.file.mime))[1] : 'file';
    if (!m.deleted) m.type = type;
    if (m.type !== 'audio') delete m.said;
    if (m.type !== 'call') delete m.data;
    if (m.type !== 'love') delete m.loves; else if (!m.loves?.length) return BAD;
    for (const k of ['poll', 'task', 'meetup', 'expense']) if (m.type !== k) delete m[k]; else if (!m[k]) return BAD;
    if (m.type !== 'crew') delete m.crew; else if (!m.crew) return BAD;
    // The reference may come from another device and point to an unrelated picture here, see ui/files.js
    if (m.saved) m.moved = true;
    m.links = m.kind === 'text' ? extractLinks(m.md ? withoutCode(m.text) : m.text) : [];
    return { ...m, way: wayOf(m), marks: marksOf(m, Array.isArray(marks) && marks.includes('wach')) };
  },
  ops: obj({ id: hex, conv: hex, kind: one(5, 7, 1010, 1015, 1018, 1025, 1026, 1042, 1045, 1046, 1047, 1049), from: hex, ts, targets: list(hex, 1000), content: str(60_000) }, { via, prev: str(80), style: maybe(style), md: bool, tags, was: list(ts, 100), quiet: bool, still: bool, recall: bool }),
  contacts: contact,
  groups: row(hex, { status, nonce: hex32, key: or(hex, one('')), name, members: list(obj({ pubkey: hex, name }, { relays }), 100), creator: hex, accepted: bool, created: ts, muted: ts, top: bool, archived: ts, color, translate: bool, admins: list(hex, 100), team: x => cleanTeam(x) ?? BAD, past: num(3650), out: ts, from: hex, step: obj({ id: hex, v: num(1e9), prev: hex, by: hex, ts }) }),
  invites: row(hex32, { status, created: ts, label: name, for: hex, swap: hex, team: x => cleanTeamInvite(x) ?? BAD }),
  self: row(one('ich', 'geraete'), { rescue: maybe(x => cleanPlan(x) ?? BAD), on: bool, top: bool, archived: ts, name, home: hex, role: name, relays, former: list(obj({ url: relay, until: ts }), 12), blossom: list(url, 20), receipts: bool, typing: bool, online: bool, urgent: bool, plan: bool, beacon: ts, rests: str(3000), modules: x => x && typeof x === 'object' ? cleanModules(x) : BAD, quiet: x => x && typeof x === 'object' ? cleanQuiet(x) : BAD, places: x => Array.isArray(x) ? cleanPlaces(x) : BAD, state: x => x && typeof x === 'object' ? cleanState(x) ?? {} : BAD, openTopics: bool, showPic: bool, keep: one(0, 7, 14, 30, 90), doubts: list(topic, 500), languages: list(str(12), 8), stun: str(260), turn: maybe(obj({ url: str(260) }, { name: str(200), pass: str(500) })), shared: str(4000) }),
  favorites: row(short, { status, title: str(80), why: str(300), topic: maybe(topic), created: ts }),
  todos: row(short, { text: str(TODO_MAX), done: ts, top: ts, created: ts, from: maybe(obj({ conv: hex, id: hex })) }),
  diary: row(short, { entry: obj({ past: list(ts, PAST) }, { day: like(/^\d{4}-\d\d-\d\d$/), text: str(ENTRY_BYTES), style: maybe(style), created: ts, form: like(FORM), cuts: list(num(ENTRY_BYTES), PARTS) }) }),
  health: row(short, { kind: one('case', 'step'), name: str(NAME_MAX), begin: ts, to: ts, level: num(LEVELS), note: str(NOTE_MAX), of: or(one(''), short), help: one('', ...HELPS), created: ts }),
  likes: row(hex, { status, items: list(obj({ title: str(80), why: str(300), topic }), 500), pages: num(200) }),
  pics: row(like(/^[0-9a-f]{64}(:ich|:status)?$/), { pic: maybe(obj({ data: x => x === '' || openPicture(x) ? x : BAD, at: ts })), status: maybe(obj({ list: x => cleanShots(x) ?? BAD, at: ts })), seen: list(like(/^[0-9a-f]{12}$/), 10) }),
  outbox: entry,
  held: obj({ id: hex, conv: hex, event, at: ts, left: list(hex, 100) }, { via, step: hex }),
};
const KV = {
  stands: map(HEX64, map(HEX64, ts, 100), 5000),
  account: obj({ sk: secret, since: ts }, { devices: bool }),
  settings: obj({}, { plainStyles: bool, emoticons: bool, notes: bool, noteText: bool, noteNew: bool, carry: bool, imageQuality: one('sd', 'hd', 'xd', 'full', 'original'), callLines: one(0, 360, 480, 720, 1080, 2160), callSqueeze: one('', 'high', 'medium', 'low'), diaryForm: or(one(''), like(FORM)), fireMinutes: num(1440), livePace: num(300), liveMap: bool, nearbyOpen: bool, styleTweaks: map(/^[a-z0-9-]{1,20}$/, tweak, 80) }),
};
/**
 * Left out on purpose: seen, near and sync: (only notes to avoid duplicate work; also geraet and abgleich, because wherever a backup is restored is a new device; the app recognises duplicates by the messages themselves and queries the servers in full once),
 * the app lock (lock.js, next to the list of profiles: it protects this one device. In a backup, a restored phone could ask for a PIN nobody knows any more, and its check value could be tried out at leisure),
 * planned (otherwise two devices would send the same thing), hilfe (the same with a share of a friend’s key that is about to go out), rettung (a throwaway key from before there was an account here), unsent (half-typed messages belong to the device they were typed on), carry (what is taken along for others belongs to this device and expires within days; looked and carried are notes about it), porters and air (how a message travelled), blobs (files belong in the gallery), the user's own rough location and whatever depends on this device's permissions.
 */
const LEFT = { messages: ['porters', 'air'], groups: ['_steps', '_wait', '_left', '_past', '_told', '_bridges'], contacts: ['_area', '_region', '_seen', '_state', '_bridge', '_refused', '_refusedBy', '_urged', '_urgedBy', '_try'], settings: ['near', 'background', 'distance', 'shareChats', 'updates'] };
/** Checked row or null; also for what another of the user's own devices sends (sync.js) */
export const check = (table, x) => { const row = checked(table, x); return row === BAD ? null : row; };
const checked = (table, x, odd) => { const f = Object.hasOwn(KV, table) ? KV[table] : Object.hasOwn(TABLES, table) && TABLES[table]; return f && x && typeof x === 'object' ? f(x, k => { if (!LEFT[table]?.includes(k)) odd?.add(`${table}.${k}`); }) : BAD; };

// --- Encrypting ---
const gzip = typeof CompressionStream === 'function';
async function keyOf(password, salt, rounds) {
  const base = await subtle.importKey('raw', utf8ToBytes(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const master = new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, 256));
  return { probe: deriveKey(master, 'accanto/probe').slice(0, PROBE), key: await subtle.importKey('raw', deriveKey(master, 'accanto/sicherung'), 'AES-GCM', false, ['encrypt', 'decrypt']) };
}
const streamOf = lines => new ReadableStream({ async pull(c) { try { const { done, value } = await lines.next(); if (done) c.close(); else c.enqueue(value); } catch (e) { c.error(e); } } });
const toBytes = async stream => new Uint8Array(await new Response(stream).arrayBuffer());
const plain = (_, x) => x instanceof Uint8Array ? bytesToHex(x) : x;

async function* linesFrom(store, odd) {
  const line = (table, x) => `${JSON.stringify([table, x], plain)}\n`;
  for (const k of Object.keys(KV)) { const v = (await store.get('kv', k))?.v, x = v ? checked(k, v, odd) : BAD; if (x !== BAD) yield utf8ToBytes(line(k, x)); }
  for (const table of Object.keys(TABLES)) for (let last, rows; (rows = await store.part(table, last, BATCH)).length; last = rows.at(-1).id) {
    let text = '';
    for (const r of rows) {
      const x = checked(table, r, odd);
      if (x === BAD) { odd.add(table); continue; }
      const { way, links, ...rest } = x; // is worked out anew when restoring
      text += line(table, table === 'messages' ? rest : x);
    }
    if (text) yield utf8ToBytes(text);
  }
}

/** Everything into one file. Throws if the password is too short. */
export async function pack(store, password) {
  if (password.length < MIN_PASSWORD) throw new Error('The password needs at least 10 characters.');
  await store.settled?.();
  const salt = randomBytes(SALT), nonce = randomBytes(NONCE), rounds = new Uint8Array(4), odd = new Set();
  new DataView(rounds.buffer).setUint32(0, ROUNDS);
  const { key, probe } = await keyOf(password, salt, ROUNDS), head = concatBytes(MAGIC, Uint8Array.of(VERSION, gzip ? 1 : 0), rounds, salt, probe, nonce), rows = streamOf(linesFrom(store, odd));
  const body = await toBytes(gzip ? rows.pipeThrough(new CompressionStream('gzip')) : rows);
  if (odd.size) console.warn('Missing from the backup (backup.js):', [...odd].join(', '));
  return concatBytes(head, new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: head }, key, body)));
}

// --- Restoring ---
async function open(bytes, password) {
  if (bytes.length < MAGIC.length || MAGIC.some((b, i) => bytes[i] !== b)) throw new Error('This isn’t an Accanto backup.');
  if (bytes[MAGIC.length] > VERSION) throw new Error('This backup comes from a newer version of Accanto. Update the app and try again.');
  if (bytes.length < HEAD + 16) throw new Error(BROKEN);
  let at = MAGIC.length + 1;
  const cut = n => bytes.slice(at, at += n), [packed] = cut(1), rounds = new DataView(cut(4).buffer).getUint32(0), salt = cut(SALT), probe = cut(PROBE), nonce = cut(NONCE);
  if (rounds < MIN_ROUNDS || rounds > MAX_ROUNDS || packed > 1) throw new Error(BROKEN);
  const own = await keyOf(password, salt, rounds);
  if (own.probe.some((b, i) => b !== probe[i])) throw new Error('The password is wrong.');
  let body;
  try { body = await subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: bytes.subarray(0, HEAD) }, own.key, bytes.subarray(HEAD)); } catch { throw new Error(BROKEN); }
  const stream = new Response(body).body;
  if (packed && !gzip) throw new Error('This browser is too old for backups.');
  return packed ? stream.pipeThrough(new DecompressionStream('gzip')) : stream;
}
async function* linesOf(stream) {
  const reader = stream.getReader(), text = new TextDecoder('utf-8', { fatal: true });
  let rest = '', total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((total += value.length) > MAX_TOTAL) throw new Error(BROKEN);
    const parts = (rest + text.decode(value, { stream: true })).split('\n');
    rest = parts.pop();
    if (rest.length > MAX_LINE) throw new Error(BROKEN);
    yield* parts;
  }
  if (rest) throw new Error(BROKEN);
}

/** After an interrupted restore (app was closed) only part of it is there; that has to go before anyone starts afresh. */
export const tidy = async store => { if (await store.get('kv', HALF)) await store.clear(); };

/** Only the secret key from a backup; nothing changes on the device. */
export async function secretOf(bytes, password) {
  const stream = await open(bytes, password);
  try {
    for await (const line of linesOf(stream)) { const parts = JSON.parse(line); if (parts?.[0] === 'account') { const row = checked(...parts); if (row !== BAD) return row.sk; } }
  } catch { /* below */ }
  throw new Error(BROKEN);
}

const TAKEN = 'You already have a profile with this key here.';
/** taken(pubkey): another profile in this app already uses this key. Restores a backup into an empty store. If it does not fully succeed, the store stays empty. */
export async function unpack(store, bytes, password, taken) {
  const stream = await open(bytes, password), kv = {}, wait = new Map();
  const flush = async table => { const rows = wait.get(table); if (rows?.length) { wait.set(table, []); await store.fill(table, rows); } };
  await store.clear(); await store.put('kv', { k: HALF, v: true });
  try {
    for await (const line of linesOf(stream)) {
      const parts = JSON.parse(line), [table, x] = Array.isArray(parts) ? parts : [], row = checked(table, x);
      if (row === BAD) continue;
      if (Object.hasOwn(KV, table)) { if (table === 'account' && taken?.(getPublicKey(row.sk))) throw new Error(TAKEN); kv[table] = row; if (table === 'account') store.use?.(row); continue; } // use: sealed.js seals the following rows with it
      if (!wait.has(table)) wait.set(table, []);
      if (wait.get(table).push(row) >= BATCH) await flush(table);
    }
    for (const table of wait.keys()) await flush(table);
    if (!kv.account) throw new Error(BROKEN);
    for (const [k, v] of Object.entries(kv)) await store.put('kv', { k, v });
    await store.delete('kv', HALF);
  } catch (e) {
    await store.clear().catch(() => {});
    throw new Error(e?.name === 'QuotaExceededError' ? 'Your device is out of space.' : e?.message === TAKEN ? TAKEN : BROKEN, { cause: e });
  }
}
