// Messenger logic: account, contacts, groups, messages, delivery, sync of own devices. No DOM.
// Memory holds the newest messages of each conversation (only text and links, never files); older ones sleep in the store, see “Memory”.
import { albumRun, isAlbum } from './album.js';
import { bytesToHex, concatBytes, hexToBytes, isHex64, randomBytes, toBase64, utf8ToBytes } from './bytes.js';
import * as backup from './backup.js';
import * as blossom from './blossom.js';
import * as channel from './channel.js';
import { iceUrl, Phone } from './call.js';
import { Finder, PACES, cleanUntil } from './find.js';
import { Fire, warmth } from './fire.js';
import { distance, isPlace, region } from './geo.js';
import { HOPS, Carry, label, listen, spans } from './carry.js';
import { Near } from './near.js';
import { arrange, cleanHealth } from './health.js';
import * as jots from './jots.js';
import * as nostr from './nostr.js';
import { cleanShots, isShown, MAX_SHOT, MAX_SHOTS, openPicture, openShot, shotInfo, slimShots } from './picture.js';
import { normalizeRelayUrl, Relay } from './relay.js';
import { Planned } from './planned.js';
import { DIARY, HEALTH } from './lock.js';
import { NOTHING, Rescue, RESCUE, Seeker } from './rescue.js';
import { Sync } from './sync.js';
import { PROJECT } from './project.js';
import * as rows from './rows.js';
import { GAMES } from '../games/index.js';
import { gather, replay, RESIGN } from './play.js';
import { Match } from './match.js';
import { areasOf } from './interests.js';
import { cut, log, who } from './trace.js';
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { withoutCode } from './markdown.js';
import { cleanModules, uses } from './modules.js';
import { cleanMembers, Crew, difference, MAX_MEMBERS, PASTS, stepOf } from './crew.js';
import { cleanTeam, Teams } from './team.js';
import { cleanMentions, mentions } from './mention.js';
import { cleanPoll, Polls } from './poll.js';
import { busyNow, cleanBusy, cleanCard, cleanFeed, cleanMail, cleanProject } from './bridge.js';
import { byDue, cleanChange, cleanTask, foldTask } from './task.js';
import { cleanExpense, freshest, FROM, handedOver, payments, balances, sharesOf, TO, versions } from './expense.js';
import { cleanMeetup, cleanMeetupChange, foldMeetup, overAt, replies, YES } from './meetup.js';
import { cleanPlaceName, cleanPlaces, placeAt } from './places.js';
import { isTaken, Past } from './past.js';
import { cleanQuiet, cleanRests, cleanState, current, quietUntil, restsOf, restUntil } from './quiet.js';
import { isLand, landOf } from './land.js';
import { cleanStyle, isColor, styleFromTag, styleToTag } from './styles.js';
import { cleanTag, extractLinks, extractTags, inThread, isTag, normalize, printable, tagTree, words } from './text.js';

const { WRAP, LIVE } = channel, VAULT = 30078;
const clampTs = (ts, from) => Math.max(from, Math.min(ts, nostr.now()));
/** [delivered, read]: the earliest known time of each */
const reachedAt = (a = [0, 0], b = [0, 0]) => [0, 1].map(i => a[i] && b[i] ? Math.min(a[i], b[i]) : a[i] || b[i]);
// Only inside encrypted envelopes; from 1010 on specific to Accanto.
const TEXT = 14, LIKES = 1030, FILE = 15, DELETE = 5, REACTION = 7, EDIT = 1010, INTRO = 1011, GROUP = 1012, TITLE = 1013, OFFER = 1014, RECEIPT = 1015, TYPING = 1016, GAME = 1017, MOVE = 1018, FIND = 1019, PLACE = 1020, SWAP = 1021, AREA = 1022, CALL = 1023, SIGNAL = 1024, CALLED = 1025, LABEL = 1026, ARENA = 1031, ASK = 1032, GIVE = 1033, PIC = 1034, SHOT = 1035, SEEN = 1036, STATE = 1037, BEACON = 1038, CREW = 1039, LEAVE = 1040, PAST = 1041, PIN = 1042, WIPE = 1043, POLL = 1044, VOTE = 1045, OPEN = 1046, RULE = 1047, TASK = 1048, CHANGE = 1049, LINK = 1050, MEETUP = 1051, EXPENSE = 1054; // CALL: invite to a call, SIGNAL: ephemeral, CALLED: what became of it
export const DEFAULTS = {
  // These relays accept envelopes and the encrypted vault, and these servers accept encrypted files (many large ones refuse them).
  relays: ['wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom'],
  blossom: ['https://blossom.ditto.pub', 'https://nostr.download', 'https://blossom.data.haus'],
  stun: 'stun:stun.cloudflare.com:3478', turn: null, // for calls; turn: { url, name, pass }
  plainStyles: false, emoticons: true, modules: {}, near: false, carry: true, background: false, shareChats: false, updates: true, receipts: true, typing: true, online: true, urgent: true, keep: 14, distance: false, notes: true, noteText: true, noteNew: true, openTopics: false, showPic: false, imageQuality: 'hd', plan: true, callLines: 0, callSqueeze: '', diaryForm: '', fireMinutes: 120, livePace: 15, liveMap: true, nearbyOpen: true, styleTweaks: {},
};
const DAY = 86400, WRAP_WINDOW = 3 * DAY, PAST_MAX = 5000, PAST_BYTES = 8_000_000, MAX_RELAYS = 6, MAX_URL = 200, MAX_ROW = 45_000, FORMER = 30 * DAY, UNPROVEN = 7 * DAY, ADDRESSES_PER_FILTER = 100, RETRY_ROWS = 60_000, WAITING = 10 * 60_000;
const SEEKING = 'rettung'; // kv: throwaway key of a device that is waiting for friends to help, see rescue.js
const SMALL = 30, WIDE_EVERY = 2 * 60_000, TYPING_EVERY = 4000, TYPING_SHOWN = 7000, DRAFT_EVERY = 1200, DRAFT_NEAR = 400, DRAFT_SHOWN = 20_000, MAX_DRAFT = 1000, MEETING = 3600, MAX_EDITS = 100, PATIENCE = 15_000, PRESENT = 20_000, CLOSING = 40, MATCH_TICK = 100, CONFIRM = 3000;
const HEARD = 10 * DAY, NEAR_DAYS = 7 * DAY, NEAR_MAX = 4000, PREFIX = 8, BLOB_DAYS = 3 * DAY, PART = 64 * 1024, MAX_BLOB = 200 * 1024 * 1024, LANE = 30; // Bluetooth // SMALL: larger groups get no “typing”, no “delivered”, and “read up to here” only every WIDE_EVERY
export const KEEPS = [7, 14, 30, 90, 0]; // days that servers should keep envelopes; 0 for no limit
const LASTING = [INTRO, GROUP, CREW, LEAVE, PAST, WIPE, OFFER, SWAP, LIKES, TITLE, PIC, SHOT, SEEN, STATE, LINK, RESCUE], LASTING_DAYS = 90, HELD = [TEXT, FILE, EDIT, DELETE, REACTION, MOVE, GAME, LABEL, PIN, POLL, VOTE, OPEN, RULE, TASK, CHANGE, MEETUP, EXPENSE], HELD_MAX = 90 * DAY; // basics that someone still depends on even after a long break; what is sent again if nobody has picked it up before it expires
const PINS = ['pin', 'decision'], NOTED = ['text', 'file', 'poll', 'task', 'meetup', 'expense']; // NOTED: can be pinned and tagged
/** Kinds that are messages of their own, and those that belong to one. STACK: all of them count, not only the newest per person, but at most this many */
const SAID = [TEXT, FILE, GAME, FIND, CALL, POLL, TASK, MEETUP, EXPENSE], STACK = { [MOVE]: 500, [VOTE]: 200, [OPEN]: 40, [RULE]: 60, [CHANGE]: 300 }, OPS = [DELETE, REACTION, EDIT, CALLED, LABEL, PIN, ...Object.keys(STACK).map(Number)];
const JOTS = ['todos', 'diary', 'health', 'pics'], SHARED = ['contacts', 'groups', 'invites', 'self', 'favorites', 'likes', ...JOTS]; // synced between own devices; JOTS (notebook and pictures) in a second vault that is not fetched in full every time
const RECENT = 200, SPARE = 100, REST = 60_000; // this many messages per conversation stay awake, this many may be added, this long loaded ones stay
const NOT_NEAR = 'Not nearby';
// Carrying (carry.js). CARRIED: what travels with others; PACK: this long a server gets the chance first; LOOK: how often to ask servers for what others handed in, in use and in the background
const CARRIED = [TEXT, FILE, ...OPS, POLL, TASK, MEETUP, EXPENSE, GAME], PACK = 2500, OFFER_AFTER = 1500, LOOK_EVERY = 10 * 60_000, LOOK_CALM = 3 * 3600_000, MAX_LOOK = 500, MAX_LANES = 4000, MAX_MATES = 100, MAX_KEPT = 1_500_000, KEPT = 12, ROUSE = 3;
const COUNTS = 'Expenses count for everyone in the chat. Only whoever entered one can delete it.';
const MAX_SAID = 60_000; // characters, a good hour of speech; also in backup.js
const OWN = ':ich', SHOTS = ':status', PIC_AGAIN = 60_000; // Pictures: suffix on the ID for what I picked myself; the same thing is repeated at most this often
const ME = 'ich', DEVICES = 'geraete', AUTO = 1; // AUTO: timestamp for guesses, any real value wins

const uniq = a => [...new Set(a)];
const meetupText = ({ title, place, note }) => [title, place?.name, note].filter(Boolean).join('\n'); // what search finds
const tagValues = (tags, name) => tags.filter(t => t[0] === name && t[1]).map(t => t[1]);
const tagValue = (tags, name) => tags.find(t => t[0] === name)?.[1];
const short = x => x.slice(0, 12);
/** Text of a gzip file, but no more than max bytes: a small file can hold a huge one */
async function unzip(bytes, max) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader(), parts = []; let n = 0;
  for (let x; !(x = await reader.read()).done;) { if ((n += x.value.length) > max) { await reader.cancel(); throw new Error('damaged'); } parts.push(x.value); }
  return new Blob(parts).text();
}
const cleanName = s => printable(s).slice(0, 60);
// Shorten long file names at the front so the extension survives.
const AREA_AGAIN = DAY * 5 / 6, NAME_AGAIN = 2 * 3600, NAME_OLD = 6 * 3600, AREA_OLD = 7 * DAY, SEEN_EVERY = 300, SEEN_OLD = 30 * DAY, SEEN_DAYS = 7, ONLINE_SHOWN = 200_000, URGENT_EVERY = 900, REFUSED = DAY; // refresh the rough location even if unchanged; how long it is valid
const PAGE = 24_000, MAX_PAGES = 200; // The list travels in pages: bytes per page, it has to fit into one message with all its wrapping
const pageId = (pubkey, n) => n ? bytesToHex(sha256(utf8ToBytes(`${pubkey}:${n}`))) : pubkey;
const shown = ({ title, why, topic }) => ({ title, why, topic });
const cleanLikes = list => list.slice(0, 500).map(x => ({ title: printable(x?.title).trim().slice(0, 80), why: printable(x?.why ?? '').trim().slice(0, 300), topic: cleanInterests([x?.topic].filter(Boolean), 1)[0] })).filter(x => x.title && x.topic);
const cleanInterests = (list, max) => { const seen = new Set(); return list.map(x => ({ id: printable(x.id).slice(0, 60), text: printable(x.text).slice(0, 40) })).filter(x => x.id && x.text && !seen.has(x.id) && seen.add(x.id)).slice(0, max); };
const cleanFileName = s => printable(s).replace(/[/\\]/g, '_').slice(-120);
const num = (s, max) => { const n = Number(s); return n > 0 && n <= max ? n : null; };
const cleanRelays = list => uniq((Array.isArray(list) ? list : []).flatMap(u => { try { const url = normalizeRelayUrl(u); return url.length <= MAX_URL ? [url] : []; } catch { return []; } })).slice(0, MAX_RELAYS);
const parse = text => { try { const x = JSON.parse(text); return x && typeof x === 'object' ? x : {}; } catch { return {}; } };
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));
const size = x => utf8ToBytes(JSON.stringify(x)).length;
const alive = row => row && row.status !== 'gone' ? row : undefined;

export class Messenger extends EventTarget {
  #mateKeys = new Map(); #lanesOf = null; #packing = false; #handing = false; #mating = false; #fleeting = new Set(); #handed = new Set(); #sk = null; #vault = null; #jots = null; #queue = Promise.resolve(); #delivering = new Set(); #receipts = new Set(); #standsNew = new Set(); #fetches = new Map(); #pending = new Map(); #sweeping = null; #lanes = new Map(); #missed = new Set(); #swapping = new Set(); #queued = 0; #getting = new Map(); #halves = new Map(); #fire = null; #finder = null; #phone = null; #match = null; #arena = new Map(); #matches = new Map(); #agreed = new Map(); #held = new Map(); #woken = new Map(); #loads = new Map(); #calm = false; #picAgain = new Map(); #foreign = new Map(); #timers = new Set(); #retryDelay = 5000; #rerouting = false;

  /** elsewhere: what the other profiles in this app are up to: { has(pubkey), calling() } */
  constructor({ store, defaults = {}, elsewhere = {} }) {
    super();
    this.store = store; this.elsewhere = elsewhere;
    this.defaults = { ...DEFAULTS, ...defaults };
    this.#reset();
  }
  #reset() {
    this.#plan = null; this.rescue?.close();
    this.settings = { ...this.defaults };
    this.past = new Past(this.store); this.msgs = new Map(); this.byConv = new Map(); this.ways = new Map(); this.#woken.clear(); this.#loads.clear(); this.ops = new Map(); this.opTargets = new Map(); this.outbox = new Map(); this.held = new Map(); this.sync?.close(); this.sync = null; this.seen = new Set();
    this.rows = Object.fromEntries(SHARED.map(t => [t, new Map()]));
    this.typers = new Map(); this.typed = new Map(); this.firstLoves = new Map(); this.leftLoves = new Map(); this.drafts = new Map(); this.draftAt = new Map(); this.#fleeting.clear(); this.games = new Map(); this.rounds = new Map(); this.recent = new Map(); this.blobs = []; this.leftovers = []; this.devices = false; this.tidied = 0; this.area = null;
    this.rescue = this.#openRescue(); this.former = []; this.relayMap = new Map(); this.routes = new Map(); this.me = null; this.#mateKeys.clear(); this.#lanesOf = null; this.#packing = this.#handing = this.#mating = false; this.carry = this.#newCarry(); this.looked = new Map(); this.#booked = {}; this.#planned = null; this.#skip = 0; this.stands = {}; this.unsent = new Map(); this.#online.clear(); this.#toldAt = null;
  }
  #emit(type, detail = {}) { this.dispatchEvent(new CustomEvent('change', { detail: { type, ...detail } })); }

  // --- Start and account ---
  async start() {
    await backup.tidy(this.store);
    const load = async (table, map) => { for (const row of await this.store.getAll(table)) map.set(row.id, row); };
    await Promise.all([this.#remind(), load('ops', this.ops), load('outbox', this.outbox), load('held', this.held), load('near', this.recent), ...SHARED.map(t => load(t, this.rows[t]))]);
    // receipts and moves for messages that never came
    for (const op of this.ops.values()) if (op.ts < nostr.now() - FORMER && (op.kind === RECEIPT || (STACK[op.kind] && !this.msgs.has(op.targets[0])))) { this.ops.delete(op.id); await this.store.delete('ops', op.id); } else this.#indexOp(op);
    const oldest = nostr.now() - 10 * DAY;
    for (const row of await this.store.getAll('seen')) row.ts < oldest ? await this.store.delete('seen', row.id) : this.seen.add(row.id);
    Object.assign(this.settings, (await this.#kv('settings')) ?? {});
    this.area = (await this.#kv('area')) ?? null; this.stands = (await this.#kv('stands')) ?? {}; this.unsent = new Map(Object.entries((await this.#kv('unsent')) ?? {})); this.lastOpen = (await this.#kv('zuletzt')) ?? 0; this.blobs = (await this.#kv('blobs')) ?? []; this.leftovers = (await this.#kv('raeumen')) ?? []; await this.#tidyNear();
    this.looked = new Map((await this.#kv('looked')) ?? []); await this.carry.load();
    const account = await this.#kv('account');
    if (account) {
      this.#setAccount(account); this.#applySelf();
      for (const c of [...this.rows.contacts.values()]) for (const o of alive(c)?._once ?? []) if (this.rows.contacts.has(o.id)) await this.#settle(o.id, c.id); // if the app quit in the middle of the move
      await this.#forget(); // If the app quit in the middle of removing, clean up the rest now
      // … or in the middle of sending: what is in the queue also belongs in the history.
      for (const { hello, event, conv, via } of this.outbox.values()) if (!hello) await (SAID.includes(event.kind) ? this.#addMessage(event, conv, true, 'pending', via) : OPS.includes(event.kind) && this.#addOp(event, conv, via));
      for (const { event, conv } of [...this.outbox.values()]) if (event.kind === CREW) await this.crew.take(event, conv); // the app quit while a group was being changed
      await this.#openSync();
      this.#connect(); this.#syncHome();
      for (const g of this.rows.groups.values()) if (this.#joined(g)) { this.crew.clear(g.id); if (g._past) this.#takePast(g.id); }
      this.#later(() => this.#tidyGifts().catch(e => console.warn('History', e.message)), 60_000);
      this.#later(() => this.polls.begin(), 4000); this.#booked = (await this.#kv('busy')) ?? {}; this.#later(() => this.#followPlan().catch(e => console.warn('Plan', e.message)), 3000);
      if (this.rows.favorites.size) this.#share(8000); // in case the app closed before sending
      for (const conv of this.byConv.keys()) if (this.#owed(conv).some(list => list.length)) this.#receiptSoon(conv);
      this.#cutGone();
      if ([...this.rows.pics.values()].some(r => r.status?.list.some(s => s.until))) this.#later(() => this.#endShots().catch(e => console.warn('Status pictures', e.message)), 50); // what expired while the app was closed
    }
    return this;
  }
  async #kv(k) { return (await this.store.get('kv', k))?.v; }
  #setKv(k, v) { return this.store.put('kv', { k, v }); }
  /** devices: vault for further own devices. If the value is missing, the account dates from when it was always on. */
  #setAccount({ sk, since, devices }) {
    this.#sk = sk; this.loginTs = since; this.devices = devices !== false;
    this.#vault = this.#vaultOf(sk); this.#jots = this.#vaultOf(sk, 'accanto/notizbuch', JOTS);
    this.me = { pubkey: nostr.getPublicKey(sk), nsec: nostr.nsecEncode(sk), name: '' };
  }
  /** How long servers should keep an envelope, in days. 0: no limit */
  #daysOf(kind, content) { const { keep } = this.settings; return kind === AREA ? Math.min(keep || 7, 7) : keep && LASTING.includes(kind) ? Math.max(keep, LASTING_DAYS) : keep; }
  async #enter(sk, devices) { const account = { sk, since: nostr.now(), devices }; this.#setAccount(account); await this.#setKv('account', account); await this.store.delete('kv', SEEKING); }

  /** Everything except pictures and files, encrypted with the password → bytes. See backup.js */
  backup(password) { return backup.pack(this.store, password); }
  /** Only while there is no account here yet. The old device may keep running: then there are two own devices. */
  async restore(bytes, password) {
    this.#vacant(); this.restoring = true;
    try {
      await backup.unpack(this.store, bytes, password, this.elsewhere.has);
      this.#reset(); await this.start();
    } finally { this.restoring = false; }
    this.#emit('account');
  }
  /** No key here yet: friends help, see rescue.js. → Seeker; the event “seeker” says when something has come */
  async seek() {
    this.#vacant(); const { relays } = this.defaults;
    return this.#seeker ??= await new Seeker({
      get: () => this.#kv(SEEKING), set: x => x ? this.#setKv(SEEKING, x) : this.store.delete('kv', SEEKING), relays, usual: relays.join() === DEFAULTS.relays.join(),
      relay: url => this.#wire(url), changed: () => this.#emit('seeker'),
    }).open();
  }
  /** Was the search left open here? Then this empty place has to stay. */
  async seeking() { return !this.me && !!await this.#kv(SEEKING); }
  /** Enough shares are here: in with the key, and connected again with those who helped. */
  async recovered() {
    const seeker = this.#seeker, found = seeker?.found; if (!found) throw new Error('key');
    await this.importAccount(nostr.nsecEncode(found.sk)); this.#seeker = null; await seeker.end();
    for (const { name, code } of found.friends) try { await this.join({ ...channel.decodeInvite(code), name }); } catch (e) { console.warn('Recovery', e.message); } // without the vault of other devices, nothing else is left
  }
  #seeker = null;
  #wire(url) { return new Relay(url, { persistent: true, signAuth: this.#authOnce() }); }
  #vacant() {
    if (this.restoring) throw new Error('Your backup is being restored right now.');
    if (this.me) throw new Error('Accanto is already set up on this device.');
  }

  async createAccount(name) {
    this.#vacant();
    await this.#enter(nostr.generateKey(), false);
    await this.#change('self', ME, { name: cleanName(name) });
    await this.#openSync(); await this.sync.fresh();
    this.#connect(); this.#emit('account');
  }
  /** Existing account: name and relays come from the encrypted vault, contacts and groups follow after connecting, or as soon as another device turns the vault on. */
  async importAccount(nsec) {
    this.#vacant();
    const sk = nostr.decodeSecret(nsec); if (this.elsewhere.has?.(nostr.getPublicKey(sk))) throw new Error('You already have a profile with this key here.');
    const vault = this.#vaultOf(sk), filter = { kinds: [VAULT], authors: [vault.pubkey], '#d': [vault.tag('self', ME)] };
    this.stopped = false;
    const answers = await Promise.allSettled(this.defaults.relays.map(url => this.#relay(url).query(filter, 5000)));
    if (answers.every(a => a.status === 'rejected')) throw new Error('Couldn’t reach any server just now. Try again in a moment.');
    const found = answers.flatMap(a => a.value ?? []).flatMap(e => vault.open(e) ?? []).filter(x => x.table === 'self').map(x => x.row);
    await this.#enter(sk, true);
    if (found.length) await this.#keep('self', found.reduce(rows.merge));
    await this.#change('self', DEVICES, { on: true }); // newer than an “off” that is still on the servers
    await this.#openSync();
    this.#connect(); this.#emit('account');
  }

  // --- Several devices: the vault is on the relays only when turned on, and only then do notes to self go there ---
  /** Off applies to all own devices: each keeps what it has. A small DEVICES entry stays so that the others find out. */
  async setDevices(on) {
    if (on === this.devices) return;
    if (!on) return void await this.#change('self', DEVICES, { on: false }); // continues in #keep and #alone
    await this.#sweeping; // otherwise the sync would take for present what is about to be deleted
    await this.#setDevices(true); await this.#setLeftovers([]); await this.sync.fresh();
    await this.#change('self', DEVICES, { on: true });
    if (this.blobs.some(b => b.mine)) { for (const b of this.blobs) if (b.mine) { b.late = true; delete b.mine; } await this.#setKv('blobs', this.blobs); }
    for (const relay of this.relayMap.values()) if (this.#live(relay)) this.#syncRows(relay);
    this.#syncHome(); this.retry(); this.#emit('settings');
  }
  async #setDevices(on) { this.devices = on; await this.#setKv('account', { ...(await this.#kv('account')), devices: on }); }
  async #setLeftovers(urls) { this.leftovers = urls; await this.#setKv('raeumen', urls); }
  /** Only this device from now on: end the sync and delete the vault everywhere it may be. */
  async #alone() {
    await this.#setDevices(false);
    for (const { desks } of this.relayMap.values()) for (const desk of desks?.values() ?? []) { desk.stop?.(); desk.stop = null; desk.turn = null; desk.loaded = false; }
    await this.#setLeftovers(uniq([...this.settings.relays, ...this.former, ...this.defaults.relays]));
    this.#sweep();
  }
  /** Deletes the vault on the relays that still have it. Any that do not answer now get their turn on the next connect. */
  #sweep() {
    if (this.devices || this.stopped || !this.leftovers.length) return;
    return this.#sweeping ??= Promise.all(this.leftovers.map(url => this.#sweepRelay(this.#relay(url)).then(ok => ok && url, () => false)))
      .then(clean => { if (!this.stopped && !this.devices) return this.#setLeftovers(this.leftovers.filter(url => !clean.includes(url))); })
      .catch(e => console.warn('Delete vault', e.message)).finally(() => { this.#sweeping = null; this.#emit('settings'); });
  }
  async #sweepRelay(relay) {
    const sign = this.rows.self.get(DEVICES), mark = this.#vault.tag('self', DEVICES), going = () => !this.devices && !this.stopped;
    if (sign && !(await relay.publish(this.#vault.seal('self', sign))).ok) return false;
    const rest = async vault => {
      const filter = { kinds: [VAULT], authors: [vault.pubkey] }, first = await relay.query(filter, 15_000), all = new Map(first.map(e => [e.id, e]));
      if (first.length) await this.#page(relay, filter, Math.min(...first.map(e => e.created_at)), e => all.set(e.id, e), going);
      return [...all.values()].filter(e => e.pubkey === vault.pubkey && tagValue(e.tags, 'd') !== mark).map(e => e.id);
    };
    for (const vault of [this.#vault, this.#jots]) {
      for (const ids of chunks(await rest(vault), 100)) if (!going() || !(await relay.publish(vault.erase(ids))).ok) return false;
      if ((await rest(vault)).length) return false;
    }
    return true;
  }
  /** Notes to self while there is only this device: they wait here in case a second one is added some day. */
  #stays(conv) { return conv === this.me?.pubkey && !this.devices; }
  async logout() { this.stop(); await this.store.clear(); this.#sk = this.#vault = this.#jots = null; this.#reset(); this.#emit('account'); }
  stop() {
    this.#seeker?.close(); this.#seeker = null; this.rescue.close(); this.#phone?.close(); this.#phone = null; this.stopped = true; this.resting = 0; this.#finder?.close(); this.#finder = null; this.#closeMatch(); this.#arena.clear(); this.#fire?.stop(); this.#fire = null; this.burning = false; this.near?.stop(); this.near = null; this.#lanes.clear(); this.#missed.clear(); this.#getting.clear(); this.#halves.clear(); this.#packing = this.#handing = this.#mating = false;
    for (const r of [...this.relayMap.values(), ...this.#foreign.values()]) r.close();
    this.#foreign.clear();
    for (const t of this.#timers) clearTimeout(t);
    this.#timers.clear(); this.#receipts.clear(); this.#wideAt.clear(); this.#cutting = null;
  }
  #later(fn, ms) { const t = setTimeout(() => { this.#timers.delete(t); fn(); }, ms); this.#timers.add(t); t.unref?.(); return t; }

  /** Contacts and groups learn the new name encrypted, nobody else does. */
  async setName(name) { await this.#change('self', ME, { name: cleanName(name) }); await this.#introduceAll(); }
  /** What I do, for example at work; everyone who learns my name sees it. Without argument mine, otherwise what the person says about themselves */
  async setRole(role) { await this.#change('self', ME, { role: cleanName(role) }); await this.#introduceAll(); this.#emit('account'); }
  role(pubkey) {
    if (!pubkey || pubkey === this.me?.pubkey) return this.rows.self.get(ME)?.role ?? '';
    const own = this.contact(pubkey)?.role; if (own) return own;
    for (const g of this.rows.groups.values()) { const role = alive(g) && g._intro?.[pubkey]?.role; if (role) return role; }
    return '';
  }
  /** Is this part of the app switched on? See modules.js */
  uses(id) { return uses(this.settings.modules, id); }
  async setSettings(patch) {
    const { relays, blossom: servers, receipts, typing, openTopics, showPic, keep, doubts, languages, stun, turn, modules, quiet, online, urgent, places, plan, ...local } = patch, mine = {};
    if (relays) { 
      mine.relays = uniq(relays.map(normalizeRelayUrl)); if (!mine.relays.length) throw new Error('You need at least one relay');
      if (mine.relays.some(url => url.length > MAX_URL)) throw new Error('This relay address is too long');
      mine.former = await this.#formerRelays(mine.relays);
    }
    if (servers) mine.blossom = uniq(servers.map(s => {
      const url = blossom.safeUrl(/^https?:/.test(s.trim()) ? s.trim() : `https://${s.trim()}`);
      if (!url) throw new Error('File servers have to start with https://');
      return url.replace(/\/$/, '');
    }));
    // servers for calls: empty means none
    if (stun !== undefined && (mine.stun = stun.trim() && iceUrl(stun, 'stun')) === null) throw new Error('That isn’t a STUN address, for example stun.example.org:3478');
    if (turn !== undefined) {
      const url = turn && iceUrl(turn.url, 'turn');
      if (turn && !url) throw new Error('That isn’t a TURN address, for example turn.example.org:3478');
      mine.turn = turn && { url, name: printable(turn.name).slice(0, 200), pass: String(turn.pass ?? '').slice(0, 500) };
    }
    Object.assign(this.settings, local);
    await this.#setKv('settings', { ...(await this.#kv('settings')), ...local });
    // What others learn about me applies to all my devices.
    if (receipts !== undefined) mine.receipts = !!receipts;
    if (typing !== undefined) mine.typing = !!typing;
    if (online !== undefined) mine.online = !!online;
    if (urgent !== undefined) mine.urgent = !!urgent;
    if (plan !== undefined) mine.plan = !!plan;
    if (KEEPS.includes(keep)) mine.keep = keep;
    if (openTopics !== undefined) mine.openTopics = !!openTopics;
    if (showPic !== undefined) mine.showPic = !!showPic;
    if (quiet) mine.quiet = this.settings.quiet = cleanQuiet(quiet);
    if (places) mine.places = this.settings.places = cleanPlaces(places);
    if (modules) { if (!uses(modules, 'live')) for (const conv of this.drafts.keys()) if (this.livesTo(conv)) this.#sendDraft(conv, null); // nothing half-written stays on their screen
      mine.modules = this.settings.modules = cleanModules(modules); if (this.burning && !uses(mine.modules, 'meet')) await this.leaveFire(); if (this.state() && !uses(mine.modules, 'presence')) await this.setState(null); }
    if (doubts) mine.doubts = cleanInterests(doubts, 500);
    if (languages) mine.languages = uniq(languages.filter(x => /^[a-z-]{2,12}$/.test(x))).slice(0, 8);
    if (Object.keys(mine).length) await this.#change('self', ME, mine);
    this.#emit('settings');
    if (this.me && (quiet || urgent !== undefined)) await this.#tellRests();
    if (this.me && places && this.area) { for (const c of this.contacts()) if (c._area) await this.#sendArea(c.id); } // renamed, deleted, or no longer for others
    if (this.me && online !== undefined) await this.#onlineSwitch();
    if (this.me && (plan !== undefined || modules)) await this.#followPlan();
    if ('near' in local) await this.#nearSwitch();
    if ('carry' in local) { if (!local.carry) await this.carry.prune(() => false, true); else this.#packSoon(0); }
    if (relays && this.me) await this.#introduceAll();
  }
  // --- Likes: what I love. Contacts get the list, strangers at the campfire only broad areas or, if I want, the categories ---
  /** [{ id, title, why, topic: { id, text }, created }], newest first */
  favorites() { return [...this.rows.favorites.values()].filter(f => alive(f) && f.topic?.id).map(({ id, title, why = '', topic, created = 0 }) => ({ id, title, why, topic, created })).sort((a, b) => b.created - a.created || (a.id < b.id ? -1 : 1)); }
  /** Without id: new. Returns the id. */
  async saveFavorite({ id = bytesToHex(randomBytes(8)), ...fields }) {
    const [item] = cleanLikes([fields]), old = this.favorites();
    if (!printable(fields.title).trim()) throw new Error('It still needs a name');
    if (!item) throw new Error('Pick a category too');
    await this.#change('favorites', id, { status: 'open', ...item, ...(!old.some(f => f.id === id) && { created: nostr.now() }) });
    const { doubts = [] } = this.settings, { topic } = item;
    if (doubts.some(d => d.id === topic.id)) await this.setSettings({ doubts: doubts.filter(d => d.id !== topic.id) }); // nobody needs to sell me on what I already love
    this.#share();
    return id;
  }
  async removeFavorite(id) { await this.#change('favorites', id, { status: 'gone', title: '', why: '', topic: null }); this.#share(); }
  // --- Just for me: to-dos and diary, rules in jots.js ---
  /** [{ id, text, done, created, from: { conv, id } | null }]: open ones in their order, then done ones, most recently done first. done: when, otherwise 0 */
  todos() {
    return [...this.rows.todos.values()].filter(x => x.text).map(({ id, text, done = 0, top = 0, created = 0, from = null }) => ({ id, text, done, top, created, from }))
      .sort((a, b) => (a.done > 0) - (b.done > 0) || b.done - a.done || b.top - a.top || (a.id < b.id ? -1 : 1));
  }
  #top() { return Math.max(Date.now() / 1000, ...[...this.rows.todos.values()].map(x => (x.top ?? 0) + .001)); }
  /** from: from which message. If it is already open on the list, it is not added again. */
  async addTodo({ text, from = null }) {
    const clean = jots.cleanTodo(text), same = from && this.todos().find(x => !x.done && x.from?.id === from.id);
    if (!clean) throw new Error('Write down what needs doing first');
    if (same) return same.id;
    const id = bytesToHex(randomBytes(8)), top = this.#top();
    await this.#change('todos', id, { text: clean, done: 0, top, created: nostr.now(), from: from && { conv: from.conv, id: from.id } });
    return id;
  }
  async saveTodo(id, text) { const clean = jots.cleanTodo(text); if (!clean) throw new Error('Write down what needs doing first'); await this.#change('todos', id, { text: clean }); }
  async tickTodo(id, on) { await this.#change('todos', id, { done: on ? nostr.now() : 0 }); }
  async raiseTodo(id) { await this.#change('todos', id, { top: this.#top() }); }
  async removeTodo(id) { await this.#change('todos', id, { text: '', from: null }); }
  async clearDone() { for (const { id, done } of this.todos()) if (done) await this.removeTodo(id); }

  /** [{ id, day: '2026-03-09', text, style, created, form, cuts, version }], newest first; form and cuts: see jots.js */
  diary() {
    return [...this.rows.diary.values()].filter(x => x.entry?.text).map(({ id, entry: { day, text, style = null, created = 0, form, cuts }, at }) => ({ id, day, text, style, created, form, cuts, version: at.entry }))
      .sort((a, b) => a.day !== b.day ? (a.day < b.day ? 1 : -1) : b.created - a.created || (a.id < b.id ? -1 : 1));
  }
  /** Without id: new. version: the version shown on opening; if another one has since come from the other device, that one stays as its own entry. Returns the entry. */
  async saveDiary({ id = bytesToHex(randomBytes(8)), version, ...fields }) {
    const entry = jots.cleanEntry(fields), row = this.rows.diary.get(id), old = row?.entry;
    if (!entry.text) throw new Error('To remove it, you can delete the entry');
    if (!jots.fits(entry.text)) throw new Error('No more fits into one entry');
    if (old?.text && version !== undefined && version !== row.at.entry && old.text !== entry.text) await this.#rescue(id, old);
    if (!old?.text || ['day', 'text', 'style', 'form', 'cuts'].some(k => JSON.stringify(old[k] ?? null) !== JSON.stringify(entry[k] ?? null))) await this.#change('diary', id, { entry: { ...entry, created: old?.created ?? nostr.now(), past: this.#past(row) } });
    if (entry.day === jots.dayOf()) await this.#plan?.written();
    return this.diary().find(x => x.id === id);
  }
  async removeDiary(id) { await this.#change('diary', id, { entry: { past: this.#past(this.rows.diary.get(id)) } }); }
  #past(row) { return row?.at.entry ? [...row.entry?.past ?? [], row.at.entry].slice(-jots.PAST) : []; }
  async #rescue(id, { day, text, style, created, form, cuts }) {
    const copy = jots.rescueId(id, { text });
    if (!this.rows.diary.has(copy)) await this.#change('diary', copy, { entry: { day, text, style, created, ...(form && { form, cuts }), past: [] } });
  }

  // --- Health diary, see health.js ---
  health() { return arrange(this.rows.health.values()); }
  /** kind: 'case' or 'step'; of: the event the measure belongs to. Returns the ID. */
  async addHealth(kind, { of = '', ...fields }) {
    const now = nostr.now(), id = bytesToHex(randomBytes(8)), clean = cleanHealth({ to: 0, level: 0, note: '', help: '', ...fields, name: fields.name ?? '', at: fields.at ?? now }, null, now);
    await this.#change('health', id, { kind: kind === 'step' ? 'step' : 'case', of, created: now, ...clean });
    return id;
  }
  async saveHealth(id, fields) { const row = this.rows.health.get(id); if (row?.name) await this.#change('health', id, cleanHealth(fields, row, nostr.now())); }
  /** An event takes its measures with it. */
  async removeHealth(id) { for (const r of [...this.rows.health.values()]) if (r.name && (r.id === id || r.of === id)) await this.#change('health', r.id, { name: '', note: '', help: '' }); }

  /** Categories with count, most frequent first: [{ id, text, n }]. Without a list: mine */
  topics(list = this.favorites()) {
    const all = new Map();
    for (const { topic } of list.toReversed()) { const x = all.get(topic.id); if (x) x.n++; else all.set(topic.id, { ...topic, n: 1 }); }
    return [...all.values()].sort((a, b) => b.n - a.n);
  }
  /** What a contact loves: [{ title, why, topic }] */
  theirFavorites(pubkey) {
    const first = this.isContact(pubkey) && alive(this.rows.likes.get(pubkey));
    return first ? Array.from({ length: Math.max(1, first.pages ?? 1) }, (_, n) => alive(this.rows.likes.get(pageId(pubkey, n)))?.items ?? []).toReversed().flat() : [];
  }
  /** My list as contacts see it, in pages. The oldest is on the first: that way a new entry changes only the last one. */
  #pages() {
    const pages = [[]]; let used = 0;
    for (const item of this.favorites().map(shown).toReversed()) {
      const n = size(item) + 1;
      if (used + n > PAGE) { pages.push([]); used = 0; }
      pages.at(-1).unshift(item); used += n;
    }
    return pages.slice(-MAX_PAGES);
  }
  /** Acquaintances over Bluetooth see the newest, as much as fits on one page; they get everything with the contact exchange. */
  #newest() { const list = []; let used = 0; for (const item of this.favorites().map(shown)) { used += size(item) + 1; if (used > PAGE) break; list.push(item); } return list; }
  /**
   * All contacts get the new list, collected instead of on every change. My devices remember together what has already been sent;
   * the device making the change goes first, the others only step in if it does not get round to it.
   */
  #share(ms = 2000) {
    clearTimeout(this.sharing); this.#timers.delete(this.sharing);
    this.sharing = this.#later(async () => {
      const pages = this.#pages(), stamps = pages.map(list => list.length ? bytesToHex(sha256(utf8ToBytes(JSON.stringify(list)))).slice(0, 16) : ''), stamp = stamps.join('.');
      const old = this.rows.self.get(ME)?.shared ?? '', before = old.split('.');
      if (!this.me || stamp === old) return;
      await this.#change('self', ME, { shared: stamp });
      const created_at = this.#introTime(), fresh = pages.map((_, n) => n).filter(n => n && stamps[n] !== before[n]);
      for (const { id } of this.contacts()) await this.#introduce(id, created_at, fresh);
    }, ms);
  }
  #profile() { const topics = this.topics(); return { areas: areasOf(topics), languages: this.settings.languages ?? [], topics, open: this.settings.openTopics }; }
  /** What determines the things strangers at the fire see. If it changes, a new comparison is made. */
  #seen() { const { areas, languages, topics, open } = this.#profile(); return JSON.stringify([areas, languages, open && topics.map(x => x.id).sort()]); }
  /** Keep reading old relays for a while: people who do not know about the move yet write there, and my other device reads there where to go. */
  async #formerRelays(next) {
    const until = nostr.now() + FORMER, left = [];
    for (const url of this.settings.relays) if (!next.includes(url) && await this.#kv(`sync:${url}`)) left.push({ url, until });
    const old = (this.rows.self.get(ME)?.former ?? []).filter(f => f.until > nostr.now() && !next.includes(f.url) && !left.some(l => l.url === f.url));
    return [...left, ...old].slice(0, MAX_RELAYS);
  }
  #applySelf() {
    const row = this.rows.self.get(ME) ?? {}, seen = this.#seen(), before = [...this.settings.relays, ...this.former].join();
    this.me.name = cleanName(row.name);
    this.settings.relays = row.relays ?? this.defaults.relays; this.settings.blossom = row.blossom ?? this.defaults.blossom;
    this.settings.receipts = row.receipts ?? this.defaults.receipts; this.settings.typing = row.typing ?? this.defaults.typing; this.settings.online = row.online ?? this.defaults.online; this.settings.urgent = row.urgent ?? this.defaults.urgent; this.settings.plan = row.plan ?? this.defaults.plan; this.settings.keep = KEEPS.includes(row.keep) ? row.keep : this.defaults.keep;
    this.settings.openTopics = row.openTopics === true; this.settings.showPic = row.showPic === true; this.settings.stun = row.stun ?? this.defaults.stun; this.settings.turn = row.turn ?? this.defaults.turn;
    this.settings.modules = cleanModules(row.modules); this.settings.quiet = cleanQuiet(row.quiet); this.settings.places = cleanPlaces(row.places); this.#stateEnds();
    for (const f of ['doubts', 'languages']) this.settings[f] = row[f] ?? [];
    if (seen !== this.#seen()) this.#fire?.update();
    this.former = (row.former ?? []).filter(f => f.until > nostr.now() && !this.settings.relays.includes(f.url)).map(f => f.url);
    if ([...this.settings.relays, ...this.former].join() !== before && this.relayMap.size) this.#connect();
  }

  // --- Sync of own devices: encrypted vault under its own key, one entry per row ---
  // The second vault (JOTS) grows over years. Each entry there carries the time of sending instead of the change, so that “everything since last time” also finds what a device only hands in late.
  #vaultOf(sk, path = 'accanto/ablage', tables = SHARED.filter(t => !JOTS.includes(t))) {
    const late = tables === JOTS, stamps = new Map(), stamp = (d, at) => { stamps.set(d, Math.max(stamps.get(d) ?? 0, at)); return at; };
    const key = nostr.deriveKey(sk, path), pubkey = nostr.getPublicKey(key), secret = nostr.deriveKey(key, 'inhalt');
    const tag = (table, id) => bytesToHex(nostr.deriveKey(key, `${table}:${id}`));
    return {
      pubkey, tag, tables, late,
      seal: (table, row) => {
        const d = tag(table, row.id), created_at = late ? stamp(d, Math.max(nostr.now(), row.v, (stamps.get(d) ?? 0) + 1)) : row.v;
        return nostr.signEvent({ kind: VAULT, tags: [['d', d]], content: nostr.encrypt44(JSON.stringify({ table, row: rows.shared(row) }), secret), created_at }, key);
      },
      erase: ids => nostr.signEvent({ kind: DELETE, tags: [...ids.map(id => ['e', id]), ['k', String(VAULT)]], content: '', created_at: nostr.now() }, key),
      open: e => {
        if (e?.pubkey !== pubkey || e.kind !== VAULT || !nostr.verifyEvent(e)) return null;
        try { const { table, row } = JSON.parse(nostr.decrypt44(e.content, secret)); if (!tables.includes(table) || tagValue(e.tags, 'd') !== tag(table, row.id)) return null; if (late) stamp(tag(table, row.id), e.created_at); return { table, row }; } catch { return null; }
      },
    };
  }
  #vaultFor(table) { return JOTS.includes(table) ? this.#jots : this.#vault; }
  /** State of a vault on a relay: { stop, loaded, at: entry → version of the row there } */
  #desk(relay, vault) { const all = relay.desks ??= new Map(); if (!all.has(vault)) all.set(vault, { at: new Map() }); return all.get(vault); }
  /** Changes a shared row here and on the other own devices. Options as for rows.patch. */
  async #change(table, id, fields, options) {
    const old = this.rows[table].get(id) ?? rows.blank(id);
    if (table === 'contacts' && fields.status === 'contact' && !old.since) fields = { ...fields, since: nostr.now(), ...this.#welcome(id, old) }; // met
    const row = rows.patch(old, fields, nostr.now(), options);
    if (row === old) return row;
    await this.#keep(table, row);
    this.#publishRow(table, row);
    return row;
  }
  async #keep(table, row) {
    const loves = table === 'likes' && this.#lovesBefore(row);
    const known = alive(this.rows[table].get(row.id)), before = table === 'favorites' && this.#seen();
    if (table === 'contacts' && row.status !== 'contact' && (row._area || row._region || row._seen || row._state || row._bridge || row._refused || row._refusedBy || row._urged || row._urgedBy || row._try)) row = { ...row, _area: undefined, _region: undefined, _seen: undefined, _state: undefined, _bridge: undefined, _refused: undefined, _refusedBy: undefined, _urged: undefined, _urgedBy: undefined, _try: undefined }; // after reconnecting, sharing does not start by itself
    this.rows[table].set(row.id, row);
    if (table === 'contacts' && known && known.status !== 'blocked' && (!alive(row) || row.status === 'blocked')) {
      // First disconnect, then change fire key and radio ID: over the old connection the person would learn the new ID.
      this.near?.part(row.id); this.#fire?.forget(row.id); this.near?.turn();
    }
    if (table === 'contacts' && known?.status === 'blocked' && alive(row) && row.status !== 'blocked') this.#later(() => this.near?.turn(), 50); // the person has written my device off as a stranger
    // Removed on the other device and reconnected right away: the old history has to go here too.
    if (alive(row) && known?.keys?.some(k => row.dead?.includes(k.id))) await this.#forget();
    await this.store.put(table, row);
    if (table === 'favorites') { if (before !== this.#seen()) this.#fire?.update(); this.#share(8000); return this.#emit('favorites'); }
    if (table === 'likes') { await this.#lovesAfter(row, loves); return this.#emit('contacts'); }
    if (table === 'pics') { if (row.id === this.me?.pubkey + SHOTS) await this.#tidyShots(); this.#watchShots(); return this.#emit('pics', { id: row.id.slice(0, 64) }); }
    if (JOTS.includes(table)) return this.#emit(table);
    if (table === 'self') { if (row.id === DEVICES && row.on === false && this.devices) await this.#alone(); this.#applySelf(); this.#emit('settings'); this.#emit('account'); return; }
    if (known && !alive(row) && table !== 'invites') await this.#forget();
    this.#emit(table); this.#emit('conversations');
    if (table !== 'invites') this.#recheck();
    this.#reroute();
    if (table === 'groups' && alive(row)) await this.crew.look(row.id);
  }
  /** Acquaintances over Bluetooth belong on this device only. */
  #private(table, row) { return !!(row._funk || row.swap || (['likes', 'pics'].includes(table) && this.rows.contacts.get(row.id.slice(0, 64))?._funk)); }
  #publishRow(table, row, relays = [...this.relayMap.values()].filter(r => r.connected && this.#desk(r, this.#vaultFor(table)).loaded)) {
    if (!this.devices || this.#private(table, row)) return;
    const vault = this.#vaultFor(table); let event;
    try { event = vault.seal(table, row); } catch (e) { return console.error('Sync', table, e); } // one broken row must not hold up the others
    const d = tagValue(event.tags, 'd');
    for (const relay of relays) relay.publish(event).then(({ ok }) => { const { at } = this.#desk(relay, vault); if (ok) at.set(d, Math.max(at.get(d) ?? 0, row.v)); else if (relay.connected) this.#later(() => this.#live(relay) && this.#syncRows(relay), RETRY_ROWS); });
    // A new device knows only the usual relays: they have to say where the rest is.
    if (table === 'self') for (const url of this.defaults.relays) if (!this.relayMap.has(url) && !this.settings.relays.includes(url)) this.#relay(url).publish(event);
  }
  /** At startup, check the usual relays to see whether another device has moved in the meantime. */
  async #syncHome() {
    if (!this.devices) return void this.#sweep();
    const filter = { kinds: [VAULT], authors: [this.#vault.pubkey], '#d': [ME, DEVICES].map(id => this.#vault.tag('self', id)) };
    await Promise.all(this.defaults.relays.filter(url => !this.relayMap.has(url)).map(async url => {
      try { for (const e of await this.#relay(url).query(filter, 5000)) this.#receiveRow(e, this.#relay(url)); } catch { /* at the next start */ }
    }));
  }
  #receiveRow(event, relay) {
    this.#queue = this.#queue.then(async () => {
      const vault = [this.#vault, this.#jots].find(v => v?.pubkey === event.pubkey), item = !this.stopped && this.devices && vault?.open(event);
      if (!item) return;
      const { table, row: remote } = item, local = this.rows[table].get(remote.id), row = local ? rows.merge(local, remote) : remote, { at } = this.#desk(relay, vault), d = tagValue(event.tags, 'd');
      at.set(d, Math.max(at.get(d) ?? 0, remote.v));
      const extra = table === 'diary' && local && jots.lost(local, remote, row);
      if (extra) await this.#rescue(row.id, extra);
      if (!local || !rows.same(row, local) || row.v !== local.v) await this.#keep(table, { ...local, ...row });
      if (row.v !== remote.v) this.#publishRow(table, row, rows.same(row, local) ? [relay] : undefined);
      else if (row.v !== local?.v) this.#later(() => this.#spread(table, row.id), 1000);
      if (['contacts', 'pics'].includes(table)) this.#cutGone();
    }).catch(e => console.error('Sync', e));
  }
  /** Something new came from a relay: whatever another relay that is already synced does not have afterwards, it gets from me. */
  #spread(table, id) {
    const vault = this.#vaultFor(table), row = vault && this.rows[table].get(id), d = row && vault.tag(table, id), behind = row ? [...this.relayMap.values()].filter(r => { const desk = this.#desk(r, vault); return this.#live(r) && desk.loaded && (desk.at.get(d) ?? 0) < row.v; }) : [];
    if (behind.length) this.#publishRow(table, row, behind);
  }
  /** Fetches the vaults of this relay and adds what is missing there. Nothing is written there before that: it could replace something unseen. */
  #syncRows(relay) { if (!this.devices) return void this.#sweep(); for (const vault of [this.#vault, this.#jots]) this.#syncDesk(relay, vault); }
  async #syncDesk(relay, vault) {
    const desk = this.#desk(relay, vault), turn = desk.turn = {}, going = () => desk.turn === turn && !this.stopped, started = nostr.now(), key = `ablage:${relay.url}`;
    desk.stop?.(); desk.loaded = false;
    // The second vault only since last time; in full once a week in case the relay lost something
    const last = vault.late ? await this.#kv(key) : null, full = !last || Math.abs(started - last.full) > 7 * DAY, since = full ? 0 : last.at - DAY;
    if (!going() || !this.#live(relay)) return;
    const filter = { kinds: [VAULT], authors: [vault.pubkey], ...(since && { since }) };
    let oldest;
    desk.at = new Map();
    const onevent = e => { oldest = Math.min(oldest ?? Infinity, e.created_at); this.#receiveRow(e, relay); };
    desk.stop = relay.subscribe(filter, {
      onevent, onclosed: () => this.#again(relay),
      oneose: async () => {
        try {
          await this.#page(relay, filter, oldest, onevent, going);
          await this.#queue;
          if (!going()) return;
          desk.loaded = true;
          for (const table of vault.tables) for (const row of this.rows[table].values()) if (row.v >= since && (desk.at.get(vault.tag(table, row.id)) ?? 0) < row.v) this.#publishRow(table, row, [relay]);
          if (vault.late) await this.#setKv(key, { at: started, full: full ? started : last.full });
        } catch { /* on the next connect */ }
      },
    });
  }

  // --- Relays ---
  relays() { return this.settings.relays.map(url => ({ url, connected: !!this.relayMap.get(url)?.connected })); }
  #live(relay) { return !this.stopped && relay.connected && this.relayMap.get(relay.url) === relay; }
  #connect() {
    this.stopped = false;
    this.routes = this.#findRoutes(); this.#nearSwitch().catch(e => console.warn('Radio', e.message));
    const urls = [...this.settings.relays, ...this.former];
    for (const [url, relay] of this.relayMap) if (!urls.includes(url)) { relay.close(); this.relayMap.delete(url); }
    for (const url of urls) {
      if (this.relayMap.has(url)) continue;
      const relay = new Relay(url, { persistent: true, calm: () => this.calm, signAuth: this.#authOnce(), onstate: r => { log('Server', () => `${new URL(r.url).host} ${r.connected ? 'connected' : 'disconnected'}`); this.#emit('relays'); if (this.#live(r)) this.#onRelayOpen(r); else this.#packSoon(); } });
      this.relayMap.set(url, relay);
      relay.connect().catch(() => {});
    }
  }
  /** If a relay demands authentication, it gets a throwaway key, never the account. */
  #authOnce() { const once = nostr.generateKey(); return (url, challenge) => nostr.signEvent({ kind: 22242, tags: [['relay', url], ['challenge', challenge]] }, once); }
  #onRelayOpen(relay) { relay.resubscribe = 5000; this.#syncRows(relay); this.#sync(relay); this.#retryDelay = 5000; this.retry(); }
  /** The relay ended a subscription although the connection is up: subscribe again with growing pauses. */
  #again(relay) {
    this.#later(() => { if (this.#live(relay)) { this.#syncRows(relay); this.#sync(relay); } }, relay.resubscribe);
    relay.resubscribe = Math.min(relay.resubscribe * 2, 300_000);
  }
  /** Page backwards, starting at until. */
  async #page(relay, filter, until, onevent, going) {
    const ids = new Set();
    while (until !== undefined && going() && !this.stopped) {
      const page = (await relay.query({ ...filter, until, limit: 500 }, 15_000, onevent)).filter(e => !ids.has(e.id));
      if (!page.length) break;
      for (const e of page) ids.add(e.id);
      const next = Math.min(...page.map(e => e.created_at));
      until = next < until ? next : until - 1;
    }
  }

  /** Address → channel: everything this account listens to. Anyone blocked or forgotten is no longer in it. */
  #findRoutes() {
    const routes = new Map(), add = (secret, route) => routes.set(channel.address(secret), { secret, ...route });
    add(this.#notesKey(), { conv: this.me.pubkey });
    for (const c of this.rows.contacts.values()) if (['contact', 'request'].includes(c.status)) {
      for (const { k, id } of c.keys ?? []) add(hexToBytes(k), { conv: c.id, key: id, ...(c._funk && { near: true }) });
      for (const { key } of c._once ?? []) add(hexToBytes(key.k), { conv: c.id, key: key.id, near: true }); // from before the accounts were exchanged, perhaps still on its way
    }
    for (const g of this.rows.groups.values()) if (this.#wanted(g)) for (const k of this.crew.keys(g)) add(hexToBytes(k), { conv: g.id, group: true });
    for (const i of this.rows.invites.values()) if (alive(i)) add(hexToBytes(i.id), { invite: i.id });
    // Last and only where nothing is yet: the key comes from the contact, who could name one that belongs to another conversation
    for (const c of this.contacts()) if (this.sharesSeen(c.id) && c._seen?.k && !routes.has(channel.address(hexToBytes(c._seen.k)))) add(hexToBytes(c._seen.k), { beacon: c._seen.k });
    return routes;
  }
  #notesKey() { return nostr.deriveKey(this.#sk, 'accanto/notizen'); }
  #reroute() {
    if (this.#rerouting || this.stopped) return;
    this.#rerouting = true;
    this.#later(() => {
      this.#rerouting = false; this.near?.refresh(); this.#rewire(); this.carry.prune(id => this.outbox.has(id)).catch(e => console.warn('Carry', e.message));
    }, 30);
  }
  #rewire() {
    const routes = this.#findRoutes(), changed = routes.size !== this.routes.size || [...routes.keys()].some(a => !this.routes.has(a));
    this.routes = routes; this.#lanesOf = null;
    // Have anything that was dropped for lack of a route (such as messages of a group only just known) offered again
    if (changed) for (const link of this.#missed) { this.#missed.delete(link); this.near?.sendTo(link, { t: 'again' }); }
    if (changed) for (const relay of this.relayMap.values()) if (this.#live(relay)) this.#sync(relay);
  }

  /** Receive new things live and load missed ones; for new addresses from the beginning. */
  async #sync(relay) {
    relay.stopSync?.(); relay.stopSync = null; relay.synced = false;
    const turn = relay.turn = {}, going = () => relay.turn === turn, key = `sync:${relay.url}`, started = nostr.now();
    const { at = 0, known = [] } = (await this.#kv(key)) ?? {}, before = new Set(known), all = [...this.routes].filter(([, r]) => !r.near).map(([a]) => a);
    this.#listenOnline(relay);
    if (!going() || !this.#live(relay)) return;
    const filters = [
      ...chunks(all.filter(a => before.has(a)), ADDRESSES_PER_FILTER).map(p => ({ kinds: [WRAP], '#p': p, since: at - WRAP_WINDOW })), // envelopes are backdated by up to 2 days
      ...chunks(all.filter(a => !before.has(a)), ADDRESSES_PER_FILTER).map(p => ({ kinds: [WRAP], '#p': p })),
    ];
    const part = new Map(filters.flatMap((f, i) => f['#p'].map(a => [a, i]))), oldest = [], receive = e => this.#receive(e);
    const live = chunks(all.filter(a => !this.routes.get(a)?.beacon), ADDRESSES_PER_FILTER).map(p => ({ kinds: [LIVE], '#p': p, limit: 0 }));
    relay.stopSync = relay.subscribe([...filters, ...live], {
      onevent: e => { if (e.kind === LIVE) return this.#receiveLive(e); const i = part.get(tagValue(e.tags, 'p')); oldest[i] = Math.min(oldest[i] ?? Infinity, e.created_at); receive(e); },
      onclosed: () => going() && this.#again(relay),
      oneose: async () => {
        try {
          for (const [i, f] of filters.entries()) await this.#page(relay, f, oldest[i], receive, going);
          await this.#queue;
          if (going() && !this.stopped) { await this.#setKv(key, { at: started, known: all }); relay.synced = true; this.sync?.meet(); this.#resend(); this.#later(() => { this.#handOn().catch(e => console.warn('Carry', e.message)); this.#lookCarried(relay); }, 3000); }
        } catch { if (going()) this.#again(relay); }
      },
    });
  }
  /** Is anything waiting that would go out over Bluetooth? conv: for this contact */
  #wants(conv, asleep) { return [...this.outbox.values()].some(e => !this.#stays(e.conv) && (conv ? this.#reaches(e.conv, conv) && !this.#handed.has(`${e.id} ${conv}`) : !this.#handed.has(`${e.id} ${e.conv}`))) || (!asleep && this.carry.wants(conv)); }
  #waiting() { return [...this.outbox.values()].some(e => !this.#stays(e.conv)); }
  /** Why the page must not sleep right now, otherwise '' */
  waking() {
    return !this.me || this.stopped ? 'no account' : this.#phone?.busy ? 'call' : this.burning ? 'campfire' : this.finding().length ? 'live location' : this.near?.busy() ? 'Bluetooth connection' : this.#swapping.size ? 'contact exchange' : this.#fetches.size ? 'file on its way'
      : [...this.relayMap.values()].some(r => r.connected && !r.synced) ? 'server still syncing' : this.#sweeping ? 'vault being deleted' : this.sync?.busy ? 'devices syncing' : this.#plan?.busy ? 'planned messages going out' : this.rescue.busy ? 'helping a friend' : this.#receipts.size && [...this.relayMap.values()].some(r => r.connected) ? 'receipt on its way' : this.#waiting() && Date.now() - this.#queued < WAITING ? 'message waiting' : '';
  }
  /**
   * What the native shell has to listen for while the page sleeps: { relays, filters, slow, minutes }, only addresses, no keys.
   * null while something is still running here. Everything received has then been processed and saved.
   */
  async watch() {
    for (let q; q !== this.#queue;) { q = this.#queue; await q; await this.store.settled?.(); } // something may have joined in the meantime
    if (this.waking()) return null;
    const relays = [...this.relayMap.values()];
    const all = [...this.routes].filter(([, r]) => !r.near && !r.beacon).map(([a]) => a); // that someone was online is no reason to wake up
    return {
      relays: relays.map(r => r.url), filters: chunks(all, ADDRESSES_PER_FILTER).map(p => JSON.stringify({ kinds: [WRAP], '#p': p })),
      slow: this.devices ? JSON.stringify({ kinds: [VAULT], authors: [this.#vault.pubkey, this.#jots.pubkey] }) : null, near: !!this.near && this.#wants(undefined, true), // otherwise nobody needs to look for other devices while asleep
      minutes: Math.min(this.#waiting() ? 30 : 360, this.rescue.minutes() ?? 360), // whatever is still waiting needs me again soon
    };
  }
  /** The page is about to go: contacts nearby learn that I am only sleeping. */
  async doze() { await this.near?.farewell(); }
  /** true while nobody is looking at the app: stretch the beats, drop old things from memory. Messages arrive just as fast. */
  get calm() { return this.#calm; }
  set calm(on) { if (on !== this.#calm) { this.#calm = on; for (const relay of this.relayMap.values()) if (this.#live(relay)) { this.#listenOnline(relay); this.#lookCarried(relay); } } if (on) this.#restSoon(0); }
  /** After the device wakes up or on “online”. */
  async wake() { if (this.me) { this.#plan?.run(); await Promise.all([...this.relayMap.values()].map(r => r.check())); this.retry(); } }

  /** Own relays stay connected; those of others only briefly. */
  #relay(url) {
    const own = this.relayMap.get(url);
    if (own) return own;
    let r = this.#foreign.get(url);
    if (!r) {
      this.#foreign.set(url, r = new Relay(url, { signAuth: this.#authOnce() }));
      const reap = () => { if (Date.now() - r.lastUsed > 30_000) { r.close(); this.#foreign.delete(url); } else this.#later(reap, 30_000); };
      this.#later(reap, 30_000);
    }
    return r;
  }
  #relaysOf(pubkey, conv) {
    if (pubkey === this.me.pubkey) return this.settings.relays;
    const group = this.#group(conv);
    const found = [group?._intro?.[pubkey]?.relays, this.contact(pubkey)?.relays, group?.members.find(m => m.pubkey === pubkey)?.relays].find(r => r?.length);
    return found ?? this.defaults.relays;
  }

  // --- Invites ---
  /** Open invites, newest first. joined: how many people came through them. */
  invites() {
    return [...this.rows.invites.values()].filter(i => alive(i) && !i.for && !i.swap && !i.team).sort((a, b) => b.created - a.created)
      .map(i => ({ ...i, joined: [...this.rows.contacts.values()].filter(c => alive(c) && c.invite === i.id).length }));
  }
  /** Open invites into a team, newest first */
  teamInvites(team) { return [...this.rows.invites.values()].filter(i => alive(i) && i.team?.id === team && i.team.until > nostr.now()).sort((a, b) => b.created - a.created); }
  async #invite(fields) { const id = channel.newSecret(); await this.#change('invites', id, { status: 'open', created: nostr.now(), ...fields }); return id; }
  newInvite(label) { return this.#invite({ label: cleanName(label) }); }
  /** Anyone already connected stays so; nobody else can join through this link. */
  revokeInvite(id) { return this.#change('invites', id, { status: 'gone' }); }
  /** Personal invites to this person are no longer valid. */
  async #closeInvites(pubkey) { for (const i of [...this.rows.invites.values()]) if (alive(i) && (i.for === pubkey || i.swap === pubkey)) await this.revokeInvite(i.id); }
  inviteCode(id) {
    const { relays } = this.settings, usual = relays.join() === this.defaults.relays.join();
    return channel.encodeInvite({ pubkey: this.me.pubkey, secret: id, relays: usual ? [] : relays.slice(0, MAX_RELAYS) });
  }
  #key(K, ts, more) { return { id: channel.address(K), k: bytesToHex(K), ts, ...more }; }
  /** Accept an invite (invite from decodeInvite). Writing works right away, even if the other person is offline. */
  async join(invite, name, guest = nostr.generateKey()) {
    const { pubkey } = invite, row = this.contact(pubkey), own = cleanName(name), key = this.#key(channel.joinKey(guest, invite), nostr.now());
    if (pubkey === this.me.pubkey) throw new Error('That’s your own invite');
    const linked = cleanRelays(invite.relays), relays = linked.length ? linked : this.defaults.relays;
    if (!row) await this.#change('contacts', pubkey, { theirs: cleanName(invite.name), relays, met: false }, { ts: this.rows.contacts.has(pubkey) ? undefined : AUTO });
    await this.#change('contacts', pubkey, { status: 'contact', ...(own && { name: own }) }, { key: { ...key, relays } });
    const event = this.#sign({ kind: INTRO, content: this.#card(pubkey), tags: [['p', pubkey]], created_at: this.#introTime() });
    await this.#enqueue({ id: `hallo:${invite.secret}`, conv: pubkey, event, hello: { guest: bytesToHex(guest), secret: invite.secret, relays, key: key.id }, via: [key.id] });
    if (row && row.status !== 'contact' && row.keys?.length) await this.#greet(pubkey); // has already sent a request themselves
    return pubkey;
  }
  /** Someone has used my invite. */
  async #onHello(K, event, inviteId) {
    const invite = alive(this.rows.invites.get(inviteId)), from = event.pubkey, row = this.rows.contacts.get(from), sure = invite?.for || invite?.swap || this.teams.valid(invite); // already decided beforehand who is coming
    if (!invite || event.kind !== INTRO || from === this.me.pubkey || tagValue(event.tags, 'p') !== this.me.pubkey || (invite.for && invite.for !== from)) return;
    const key = this.#key(K, Math.min(event.created_at, nostr.now()), { seen: true });
    if (row?.dead?.includes(key.id)) return; // this hello belongs to a forgotten connection
    // Date it as old as possible: what I decided afterwards or on another device applies.
    const ts = row && !alive(row) ? row.at.status + 1 : AUTO;
    // Blocked people stay blocked; remember the secret, otherwise we would talk past each other after unblocking.
    if (['contact', 'blocked'].includes(row?.status)) await this.#change('contacts', from, {}, { key });
    else await this.#change('contacts', from, { status: sure ? 'contact' : 'request', invite: inviteId }, { ts: sure ? Math.max(ts, invite.created) : ts, key });
    if (!this.contact(from)?.met) await this.#change('contacts', from, { met: true });
    await this.#onIntro(event, { conv: from }, row && !alive(row));
    if (invite.for) await this.#closeInvites(from);
    if (this.isContact(from) && this.teams.valid(invite)) await this.teams.welcome(from, invite);
    if (invite.swap && this.isContact(from)) await this.#settle(invite.swap, from);
    if (this.isContact(from)) await this.#greet(from); // confirms the new secret to the other side
  }

  // --- Introduction: name and relays, only within a channel ---
  // Two introductions in the same second: the later one has to win.
  #introTime() { return this.lastIntro = Math.max(nostr.now(), (this.lastIntro ?? 0) + 1); }
  /** Individual contacts also learn what I love, groups and the project do not. */
  #card(conv) {
    const group = !!this.#group(conv) || conv === PROJECT.pubkey, near = this.nearOnly(conv), pages = group ? [] : near ? [this.#newest()] : this.#pages();
    return JSON.stringify({ name: this.me.name, ...(this.role() && { role: this.role() }), ...(!near && { relays: this.settings.relays.slice(0, MAX_RELAYS) }), ...(!group && { likes: pages[0], pages: pages.length, ...this.#picHint(conv) }) });
  }
  /** pages: which further pages of the list go along, all if not given */
  async #introduce(conv, created_at = this.#introTime(), pages) {
    const all = this.isContact(conv) && !this.nearOnly(conv) && conv !== PROJECT.pubkey ? this.#pages() : [], due = (pages ?? all.map((_, n) => n)).filter(n => n && all[n]);
    const old = e => e.kind === INTRO || (e.kind === LIKES && (due.includes(Number(tagValue(e.tags, 'seite'))) || !all[Number(tagValue(e.tags, 'seite'))]));
    for (const [id, e] of this.outbox) if (e.conv === conv && !e.hello && old(e.event)) await this.#drop(id); // outdated
    await this.#dispatch(conv, { kind: INTRO, content: this.#card(conv), created_at });
    for (const n of due) await this.#dispatch(conv, { kind: LIKES, content: JSON.stringify(all[n]), tags: [['seite', String(n)]], created_at });
  }
  /** New or reconnected: the picture too, if the person may see it */
  async #greet(conv) { await this.#introduce(conv); await this.#tellPics(conv, true); if (this.#stateCard() !== '{}') await this.#tellState(conv); await this.#sendKey(conv); }
  async #introduceAll() {
    const created_at = this.#introTime();
    for (const id of [...this.contacts().map(c => c.id), ...[...this.rows.groups.values()].filter(g => this.#joined(g)).map(g => g.id)]) await this.#introduce(id, created_at);
  }
  /** Another page of a contact's list */
  async #onLikes({ content, created_at, tags }, conv) {
    const n = Number(tagValue(tags, 'seite')), items = parse(content);
    if (!this.isContact(conv) || !Number.isInteger(n) || n < 1 || n >= MAX_PAGES || !Array.isArray(items) || size(items) > MAX_ROW - 5000) return;
    await this.#change('likes', pageId(conv, n), { status: 'open', items: cleanLikes(items) }, { ts: Math.min(created_at, nostr.now() + 60) });
  }
  // New entries in a contact's list appear as a line in the history (type love, loves: [{ title, topic }]). Each device creates it itself, and it is neither sent nor counted.
  #loveKey(x) { return `${x.topic.id}\n${x.title.toLowerCase()}`; }
  #lovesBefore(row) {
    const owner = this.contact(row.id) ?? this.contacts().find(({ id }) => { for (let n = 1; n < Math.max(1, this.rows.likes.get(id)?.pages ?? 1) + 1; n++) if (pageId(id, n) === row.id) return true; return false; });
    if (!owner) return null;
    if (row.id === owner.id && !alive(this.rows.likes.get(row.id))) this.firstLoves.set(owner.id, row.v); // the first list is not news, nor are its further pages
    return { conv: owner.id, items: this.theirFavorites(owner.id) };
  }
  async #lovesAfter(row, before) {
    if (!before || !this.isContact(before.conv)) return;
    const { conv } = before, items = this.theirFavorites(conv), had = new Set(before.items.map(this.#loveKey)), has = new Set(items.map(this.#loveKey)), left = this.leftLoves.get(conv) ?? new Map();
    for (const k of had) if (!has.has(k)) left.set(k, Date.now());
    this.leftLoves.set(conv, left);
    // Deleted again or renamed: then the line about it is no longer right.
    if (left.size) for (const msg of this.#list(conv).filter(m => m.type === 'love' && !m.gone)) {
      const loves = msg.loves.filter(x => has.has(this.#loveKey(x)) || !had.has(this.#loveKey(x)));
      if (loves.length === msg.loves.length) continue;
      if (!loves.length) { await this.remove(msg.id, { everyone: false }); continue; }
      msg.loves = loves; await this.#save(msg); this.#emit('message', { message: msg, isNew: false });
    }
    // If an entry only moves to another page, it is briefly gone and not new.
    const fresh = row.v > (this.firstLoves.get(conv) ?? 0) ? items.filter(x => !had.has(this.#loveKey(x)) && !(left.get(this.#loveKey(x)) > Date.now() - 60_000)).slice(0, 50).map(({ title, topic }) => ({ title, topic })) : [];
    if (!fresh.length) return;
    const ts = Math.min(row.v, nostr.now() + 60), last = this.#list(conv).filter(m => !m.gone).at(-1);
    if (last?.type === 'love' && last.ts <= ts) {
      last.loves = [...fresh, ...last.loves].slice(0, 50); last.ts = ts;
      await this.#save(last); this.#emit('message', { message: last, isNew: false }); return this.#emit('conversations');
    }
    const id = bytesToHex(sha256(utf8ToBytes(`love:${row.id}:${row.v}`))); // the same line on all own devices
    if (this.msgs.has(id)) return;
    const msg = { id, conv, from: conv, mine: false, ts, kind: 'love', type: 'love', loves: fresh, text: '', file: null, style: null, tags: [], replyTo: null, links: [], reactions: {}, editedAt: null, deleted: false, saved: null, status: null, unread: false };
    this.#insert(msg); await this.#save(msg);
    this.#emit('message', { message: msg, isNew: true }); this.#emit('conversations');
  }
  /** Empty the pages starting at from */
  async #cutLikes(pubkey, from, ts) { for (let n = from; n < MAX_PAGES; n++) { const id = pageId(pubkey, n); if (alive(this.rows.likes.get(id))) await this.#change('likes', id, { status: 'gone', items: [] }, { ts }); } }
  async #onIntro({ pubkey, content, created_at }, { conv, group }, force) {
    const { name, role, relays, likes, pages, pic } = parse(content), card = { name: cleanName(name), role: cleanName(role), relays: cleanRelays(relays) }, ts = Math.min(created_at, nostr.now() + 60); // some leeway: two introductions in quick succession count ahead
    if (!group) {
      if (Array.isArray(likes) && size(likes) <= MAX_ROW - 5000) {
        const count = Number.isInteger(pages) && pages > 0 ? Math.min(pages, MAX_PAGES) : 1;
        await this.#change('likes', conv, { status: 'open', items: cleanLikes(likes), pages: count }, { ts: force ? undefined : ts });
        await this.#cutLikes(conv, count, ts);
      }
      return void await this.#change('contacts', conv, { theirs: card.name, role: card.role, relays: relays && card.relays, ...(typeof pic === 'boolean' && { hasPic: pic }) }, { ts: force ? undefined : ts });
    }
    const row = this.#group(conv);
    if ((row._intro?.[pubkey]?.ts ?? 0) < ts) await this.#keep('groups', { ...row, _intro: { ...row._intro, [pubkey]: { ...card, ts } } });
  }

  // --- Contacts ---
  contacts() { return [...this.rows.contacts.values()].filter(c => c.status === 'contact').sort((a, b) => this.displayName(a.id).localeCompare(this.displayName(b.id))); }
  blocked() { return [...this.rows.contacts.values()].filter(c => c.status === 'blocked'); }
  contact(pubkey) { return alive(this.rows.contacts.get(pubkey)); }
  isContact(pubkey) { return this.contact(pubkey)?.status === 'contact'; }
  /** What the person calls themselves. */
  theirName(pubkey) {
    const own = this.contact(pubkey)?.theirs;
    if (own) return own;
    for (const g of this.rows.groups.values()) { const name = alive(g) && (g._intro?.[pubkey]?.name || g.members.find(m => m.pubkey === pubkey)?.name); if (name) return name; }
    return '';
  }
  displayName(pubkey) { return pubkey === this.me?.pubkey ? this.me.name || 'Me' : this.contact(pubkey)?.name || this.theirName(pubkey) || 'Unnamed'; }
  // Muting: applies on all own devices, messages still arrive
  mutedUntil(conv) { const until = (this.#group(conv) ?? this.contact(conv))?.muted ?? 0; return until > nostr.now() ? until : 0; }
  isMuted(conv) { return !!this.mutedUntil(conv); }
  /** until: time in seconds, 0 lifts it */
  mute(conv, until) { return this.#change(this.#group(conv) ? 'groups' : 'contacts', conv, { muted: Math.max(0, Math.floor(until) || 0) }); }
  // --- Kept at the top of the list or put away in the archive. Like muting: only my own devices know ---
  /** Where a conversation keeps this: in its own row, notes to self in my profile. */
  #shelf(conv) { return conv === this.me.pubkey ? ['self', ME] : [this.#group(conv) ? 'groups' : 'contacts', conv]; }
  async #arrange(conv, fields) { await this.#change(...this.#shelf(conv), fields); this.#emit('conversations'); }
  keepOnTop(conv, on) { return this.#arrange(conv, on ? { top: true, archived: 0 } : { top: false }); }
  /** archived: everything up to this time is put away. Anything newer brings the conversation back by itself, unless it is muted. Taken from the newest message and not from the clock, so that one still on its way counts as new. */
  archive(conv, on) { return this.#arrange(conv, on ? { top: false, archived: Math.max(1, this.conversation(conv)?.ts ?? 0) } : { archived: 0 }); }
  renameContact(pubkey, name) { return this.#change('contacts', pubkey, { name: cleanName(name) }); }
  /** Show what others write here in the language of the app too, see ui/translate.js. Nobody but me learns about it. */
  translates(conv) { return !!(this.#group(conv) ?? this.contact(conv))?.translate; }
  setTranslate(conv, on) { return this.#change(this.#group(conv) ? 'groups' : 'contacts', conv, { translate: !!on }); }

  // --- Met, last nearby ---
  /** { since, inPerson, at, n }: met, first known to be face to face (0: not known, which means nothing), last in radio range, how many encounters. at and n are 0 if we have never seen each other over Bluetooth. */
  meetings(pubkey) {
    const c = this.contact(pubkey), { at = 0, n = 0 } = c?.seen ?? {};
    return { since: c?.since || c?.spark?.at || Math.min(...(c?.keys ?? []).map(k => k.ts), Infinity) || 0, inPerson: this.#firstFace(c), at: this.near?.has(pubkey) ? nostr.now() : at, n };
  }
  /** Older entries have no day of their own for it: then the campfire, or the earliest encounter still known */
  #firstFace(c) { return c?.inPerson || c?.spark?.at || (c?.seen?.n ? c.seen.at : 0); }
  /** We were standing in front of each other: paired over Bluetooth, or I scanned the code with the camera. Only I know; the first time counts. */
  async metInPerson(pubkey) { const c = this.contact(pubkey); if (this.isContact(pubkey) && !c.inPerson) await this.#change('contacts', pubkey, { inPerson: this.#firstFace(c) || nostr.now() }); }
  /** Came into radio range (on) or left it. Short dropouts are not a new encounter. */
  async #saw(conv, on) {
    if (!this.isContact(conv)) return;
    const now = nostr.now(), c = this.contact(conv), { at = 0, n = 0 } = c.seen ?? {}, fresh = !n || (on && now - at > MEETING);
    if (fresh || now - at > 600) await this.#change('contacts', conv, { seen: { at: Math.max(now, at), n: n + (fresh ? 1 : 0) }, ...(!c.inPerson && { inPerson: this.#firstFace(c) || now }) });
  }

  // --- Chat colour ---
  color(conv) { return (this.#group(conv) ?? this.contact(conv))?.color || ''; }
  setColor(conv, color) { return this.#change(this.#group(conv) ? 'groups' : 'contacts', conv, { color: isColor(color) ? color : '' }); }

  // --- Profile pictures: a small thumbnail (picture.js). Contacts see mine only once I have shared it with them; until then they only learn that there is one. ---
  // Table pics, per row pic: { data: Base64, at }: mine under my key, a contact's under theirs, and with OWN appended the one I picked for them. A group has only the latter.
  // On the contact: show 'yes' | 'no' (sees mine; empty: not decided yet), askedPic (I asked, which is also my consent), hasPic, wantsPic (the other side has one, has asked),
  // hushPic (dismissed: 1 hint, 2 request), picTold { state, at } (what I last sent).
  // A PIC message always carries the whole state: { has, yes: you see mine, ask: I would like yours, pic }.
  #pic(id) { const pic = this.rows.pics.get(id)?.pic; return pic?.data ? pic : null; }
  /** What is shown for someone, Base64 or '': my picture for the person, otherwise the one they shared */
  picture(id) {
    if (id === this.me?.pubkey) return this.#pic(id)?.data ?? '';
    if (this.#group(id)) return this.#pic(id + OWN)?.data ?? '';
    return this.contact(id) && (this.#pic(id + OWN) ?? (this.isContact(id) && this.#pic(id)))?.data || '';
  }
  /** For display on the contact. shown: sees mine, got: gave me theirs, own: I picked one myself */
  pictures(conv) {
    const { show, askedPic: asked = false, hasPic: has = false, wantsPic, hushPic: hushed = 0 } = this.contact(conv) ?? {}, shown = show === 'yes', got = !!this.#pic(conv) || this.shots(conv).length > 0;
    return { shown, got, own: !!this.#pic(conv + OWN), asked: asked && !got, has: has && !got, wants: !!wantsPic && !shown, hushed };
  }
  #setPic(id, bytes) {
    const data = bytes ? toBase64(bytes) : '';
    if (bytes && !openPicture(data)) throw new Error('Accanto can’t use this picture.');
    return this.#change('pics', id, { pic: { data, at: Math.max(nostr.now(), (this.rows.pics.get(id)?.pic?.at ?? 0) + 1) } });
  }
  /** My picture, already scaled down; null removes it. Anyone who may see it gets the new version. */
  async setPicture(bytes) { await this.#setPic(this.me.pubkey, bytes); for (const { id } of this.contacts()) await this.#tellPic(id); }
  /** Picture for a contact or a group that only I see; null: theirs again, for a group none again */
  async setPictureFor(id, bytes) { if (this.isContact(id) || this.#group(id)) await this.#setPic(id + OWN, bytes); }
  /** Share, also in answer to a request, or take back */
  async showPicture(pubkey, on) {
    if (!this.isContact(pubkey)) return;
    await this.#change('contacts', pubkey, on ? { show: 'yes' } : { show: 'no', askedPic: false, wantsPic: false }); await this.#tellPics(pubkey);
  }
  /** Ask for the picture. Mine only goes along once the other side agrees. */
  async askPicture(pubkey, on = true) {
    if (!this.isContact(pubkey)) return;
    if (on && this.contact(pubkey).wantsPic) return this.showPicture(pubkey, true); // they have already agreed
    await this.#change('contacts', pubkey, { askedPic: on, ...(on && this.contact(pubkey).show === 'no' && { show: '' }) }); await this.#tellPics(pubkey);
  }
  /** Bar in the chat dismissed; it continues on the contact page */
  hushPicture(pubkey) { return this.#change('contacts', pubkey, { hushPic: this.pictures(pubkey).wants ? 2 : 1 }); }
  /** For new contacts, if they should get my picture automatically */
  #welcome(id, old) { return this.settings.showPic && id !== PROJECT.pubkey && !old?.show && !['contact', 'blocked'].includes(old?.status) && { show: 'yes' }; }
  #picHint(conv) { const show = this.contact(conv)?.show; return show !== 'yes' && { pic: show !== 'no' && this.#hasPics }; } // anyone who may see it is about to get the picture itself
  get #hasPics() { return !!this.#pic(this.me.pubkey) || this.#shownShots.length > 0; }
  /** Sends the state if it has changed; again: also once more. */
  async #tellPics(conv, again = false) { await this.#tellPic(conv, again); await this.#tellShots(conv, again); }
  async #tellPic(conv, again = false) {
    const c = this.contact(conv), mine = this.#pic(this.me.pubkey), yes = c?.show === 'yes', has = this.#hasPics && c?.show !== 'no', ask = !!c?.askedPic;
    if (!this.#takesPics(conv)) return;
    const state = [+has, +yes, +ask, yes && mine ? mine.at : 0].join(' '), last = c.picTold || { state: '0 0 0 0', at: 0 }, at = Math.max(nostr.now(), last.at + 1, (this.lastIntro ?? 0) + 1); // always newer than the last one, even if that came from my other device, and than the hint in the introduction
    if (state === last.state && !(again && (yes || ask))) return;
    await this.#change('contacts', conv, { picTold: { state, at } }); await this.#tell(conv, PIC, { has, yes, ask, ...(yes && mine && { pic: mine.data }) }, at);
  }
  /** Anyone who has not accepted me yet would not accept a picture either. */
  #takesPics(conv) { return this.isContact(conv) && !!this.contact(conv).met && conv !== PROJECT.pubkey && !!this.#channel(conv); }
  /** The new state replaces everything of it that is still on its way. */
  async #tell(conv, kind, what, at) {
    for (const [id, e] of this.outbox) if (e.conv === conv && !e.hello && e.event.kind === kind) await this.#drop(id);
    for (const { event, ...row } of [...this.recent.values()]) if (row.conv === conv && event?.kind === kind) { this.recent.set(row.id, row); await this.store.put('near', row); }
    await this.#dispatch(conv, { kind, content: JSON.stringify(what), created_at: at });
  }
  async #onPic({ content, created_at }, conv) {
    const { has, yes, ask, pic } = parse(content), at = Math.min(created_at, nostr.now() + 60), before = this.pictures(conv);
    if (!this.isContact(conv) || conv === PROJECT.pubkey || at <= (this.rows.pics.get(conv)?.pic?.at ?? 0) || (pic !== undefined && !openPicture(pic))) return;
    await this.#change('pics', conv, { pic: { data: pic ?? '', at } }, { ts: at });
    await this.#change('contacts', conv, { hasPic: has === true || !!pic, wantsPic: ask === true }, { ts: at });
    // I only hand over mine if I asked myself or had already shared it.
    if (this.contact(conv).askedPic && (yes === true || ask === true)) await this.#change('contacts', conv, { askedPic: false, show: 'yes' });
    const now = this.pictures(conv), again = ask === true && now.shown && Date.now() - (this.#picAgain.get(conv) ?? 0) > PIC_AGAIN; // asks although it is shared: then it never arrived
    if (again) this.#picAgain.set(conv, Date.now());
    await this.#tellPics(conv, again);
    if (now.wants && !before.wants && now.hushed < 2) this.#emit('picwish', { conv });
  }
  /** A contact's pictures go with the contact. Only just newer than the last one, so that after reconnecting things sent with a slow clock count too. */
  async #cutPics(pubkey) {
    const { at } = this.rows.pics.get(pubkey)?.pic ?? {};
    if (at) await this.#change('pics', pubkey, { pic: null }, { ts: at + 1 });
    if (this.#pic(pubkey + OWN)) await this.#change('pics', pubkey + OWN, { pic: null });
    const { status } = this.rows.pics.get(pubkey + SHOTS) ?? {};
    if (status) await this.#change('pics', pubkey + SHOTS, { status: null, seen: [] }, { ts: status.at + 1 });
  }
  /** Another of my devices may have known newer pictures than the one the contact was removed on. A moment later, in case the contact is just coming back. */
  #cutGone() {
    if (this.#cutting) return;
    this.#cutting = this.#later(async () => {
      this.#cutting = null;
      for (const { id, status } of [...this.rows.contacts.values()]) if (status === 'gone') await this.#cutPics(id).catch(e => console.warn('Pictures', e.message));
    }, 1500);
  }
  #cutting = null;
  async #movePics(from, to) {
    for (const tail of ['', OWN]) {
      const pic = this.rows.pics.get(from + tail)?.pic;
      if (pic && pic.at > (this.rows.pics.get(to + tail)?.pic?.at ?? 0)) await this.#change('pics', to + tail, { pic }, { ts: tail ? undefined : pic.at });
      this.rows.pics.delete(from + tail); await this.store.delete('pics', from + tail);
    }
    const { status, seen } = this.rows.pics.get(from + SHOTS) ?? {};
    if (status && status.at > (this.rows.pics.get(to + SHOTS)?.status?.at ?? 0)) await this.#change('pics', to + SHOTS, { status, seen }, { ts: status.at });
    this.rows.pics.delete(from + SHOTS); await this.store.delete('pics', from + SHOTS);
  }

  // --- Status pictures: shared with the same people as the profile picture ---
  // Table pics under ID + SHOTS: status { list, at }, mine under my own, theirs under a contact, always the whole list (cleanShots); seen: which ones I have viewed, only my devices know that.
  // On the contact statusTold like picTold. The files are encrypted on a file server as soon as someone needs them from there, for acquaintances over Bluetooth only here (blobs, shot).
  /** A person's status pictures in their order; fresh: not viewed yet, waiting: not on a server yet. Mine include those nobody else sees: hidden, over (time expired). */
  shots(id) {
    const own = id === this.me?.pubkey, { status, seen = [] } = this.rows.pics.get(id + SHOTS) ?? {}, now = nostr.now();
    return (own || this.isContact(id)) && status?.list.filter(s => own || isShown(s, now)).map(s => ({ ...s, id: s.x, ...(own && !isShown(s, now) && (s.off ? { hidden: true } : { over: true })), fresh: !own && !seen.includes(short(s.x)), waiting: own && !s.url && this.#shotsTravel() })) || [];
  }
  get #myShots() { return this.rows.pics.get(this.me.pubkey + SHOTS)?.status?.list ?? []; }
  get #shownShots() { const now = nostr.now(); return this.#myShots.filter(s => isShown(s, now)); }
  async #setShots(change) {
    const id = this.me.pubkey + SHOTS, list = slimShots(change(this.#myShots));
    if (!cleanShots(list)) throw new Error('Accanto can’t use this picture.');
    await this.#change('pics', id, { status: { list, at: Math.max(nostr.now(), (this.rows.pics.get(id)?.status?.at ?? 0) + 1) } });
    for (const { id: conv } of this.contacts()) await this.#tellPics(conv);
  }
  /** Picture already scaled down, plus a tiny preview (Base64) and the details (shotInfo) */
  async addShot({ bytes, w, h, thumb = '', ...info }) {
    if (this.#myShots.length >= MAX_SHOTS) throw new Error('You already have 15 status photos. Remove one first.');
    return this.#putShot(bytes, (list, file) => [...list, { ...file, w, h, ts: nostr.now(), ...shotInfo(info), thumb }]);
  }
  /** A different picture in the same place, title and everything else stay. For the contacts it is a new one. */
  async replaceShot(x, { bytes, w, h, thumb = '' }) {
    if (!this.#myShots.some(s => s.x === x)) throw new Error('This photo no longer exists.');
    let url = ''; const id = await this.#putShot(bytes, (list, file) => list.map(s => s.x === x ? (url = s.url, { ...s, ...file, w, h, ts: nostr.now(), thumb }) : s));
    this.#removeFile(x, url ? [url] : []); return id;
  }
  async #putShot(bytes, change) {
    if (!openShot(bytes)) throw new Error('Accanto can’t use this picture.');
    const { me } = this, { data, key, nonce } = await blossom.encryptFile(bytes), x = await blossom.sha256Hex(data);
    await this.store.put('blobs', { id: x, data });
    if (this.me !== me) throw new Error('signed-out');
    this.blobs.push({ id: x, ts: nostr.now(), size: data.length, shot: true, wait: true }); await this.#setKv('blobs', this.blobs);
    try { await this.#setShots(list => change(list, { x, url: '', key, nonce })); } catch (e) { await this.#dropBlob(x); throw e; }
    this.#uploadLate(); return x;
  }
  /** info: which details change (shotInfo) */
  changeShot(x, info) { return this.#setShots(list => list.map(s => { if (s.x !== x) return s; const { text, title, until, style, off, ...file } = s; return { ...file, ...shotInfo({ text, title, until, style, off, ...info }) }; })); }
  /** Contacts see them in this order too; to: new position from 0 */
  moveShot(x, to) { return this.#setShots(list => { const shot = list.find(s => s.x === x), rest = list.filter(s => s.x !== x); return shot ? rest.toSpliced(to, 0, shot) : list; }); }
  async removeShot(x) {
    const shot = this.#myShots.find(s => s.x === x);
    if (shot) { await this.#setShots(list => list.filter(s => s.x !== x)); this.#removeFile(x, shot.url ? [shot.url] : []); }
  }
  /** Viewed. The other person does not find out. */
  async seeShot(id, x) {
    const list = this.shots(id);
    if (list.some(s => s.x === x && s.fresh)) await this.#change('pics', id + SHOTS, { seen: list.filter(s => !s.fresh || s.x === x).map(s => short(s.x)) });
  }
  /** The picture itself, just for viewing: it is not stored anywhere. */
  async fetchShot(id, x) {
    const s = this.shots(id).find(s => s.x === x);
    if (!s) throw new Error('This photo no longer exists.');
    const file = { ...s, url: s.url || null, max: MAX_SHOT + 16 }, msg = { conv: id, from: id, ts: s.ts, file }, bytes = file.url && !this.blobs.some(b => b.id === x) ? await this.fetchFile(msg) : await this.#nearFetch(msg), found = openShot(bytes);
    if (!found) throw new Error('Couldn’t show this photo.');
    return { bytes, mime: found.mime };
  }
  /** Does anyone need my status pictures from a server? */
  #shotsTravel() { return this.devices || this.contacts().some(c => c.show === 'yes' && !c._funk && c.id !== PROJECT.pubkey); }
  async #tellShots(conv, again = false) {
    if (!this.#takesPics(conv)) return;
    const c = this.contact(conv), near = this.nearOnly(conv), mine = c.show === 'yes' ? this.#shownShots : [], list = near ? mine.map(s => ({ ...s, url: '' })) : mine.filter(s => s.url);
    if (!near && list.length < mine.length) this.#uploadLate(); // the rest goes out after that
    const state = list.length ? short(bytesToHex(sha256(utf8ToBytes(JSON.stringify(list))))) : '', last = c.statusTold || { state: '', at: 0 }, at = Math.max(nostr.now(), last.at + 1);
    if (state === last.state && !(again && state)) return;
    await this.#change('contacts', conv, { statusTold: { state, at } }); await this.#tell(conv, SHOT, { list }, at);
  }
  async #onShots({ content, created_at }, conv) {
    const at = Math.min(created_at, nostr.now() + 60), list = cleanShots(parse(content).list)?.filter(s => isShown(s, nostr.now())), id = conv + SHOTS, { status, seen } = this.rows.pics.get(id) ?? {};
    if (!list || !this.isContact(conv) || conv === PROJECT.pubkey || at <= (status?.at ?? 0)) return;
    await this.#change('pics', id, { status: { list: list.map(s => ({ ...s, ts: Math.min(s.ts, at) })), at } }, { ts: at });
    const still = seen?.filter(s => list.some(({ x }) => short(x) === s)) ?? [];
    if (still.length < (seen?.length ?? 0)) await this.#change('pics', id, { seen: still });
  }
  /** Uploaded: now everyone who fetches it from there finds out. */
  async #shotUp(x, url) {
    if (this.#myShots.some(s => s.x === x)) return this.#setShots(list => list.map(s => s.x === x ? { ...s, url } : s));
    this.#removeFile(x, [url]); // removed in the meantime
  }
  #shotTimer = null;
  /** When the time of a status picture runs out, it disappears everywhere: at the contact along with its key, mine from the list for the others. */
  #watchShots() {
    clearTimeout(this.#shotTimer); this.#timers.delete(this.#shotTimer);
    const now = nostr.now(), mine = this.me?.pubkey + SHOTS, ends = [...this.rows.pics.values()].flatMap(r => r.status?.list.filter(s => s.until && (s.until > now || r.id !== mine)).map(s => s.until) ?? []);
    if (ends.length) this.#shotTimer = this.#later(() => this.#endShots().catch(e => console.warn('Status pictures', e.message)), Math.min(Math.max(1, Math.min(...ends) - now) * 1000 + 50, 2 ** 31 - 1));
  }
  async #endShots() {
    const now = nostr.now(), mine = this.me.pubkey + SHOTS;
    for (const { id, status, seen = [], at } of [...this.rows.pics.values()]) {
      const list = id !== mine && status?.list.filter(s => isShown(s, now));
      if (!list || list.length === status.list.length) continue;
      await this.#change('pics', id, { status: { list, at: status.at } }, { ts: at.status + 1 }); // only just newer, the next list has to win
      await this.#change('pics', id, { seen: seen.filter(s => list.some(({ x }) => short(x) === s)) });
    }
    for (const { id } of this.contacts()) await this.#tellPics(id);
    this.#watchShots(); this.#emit('pics', { id: this.me.pubkey });
  }
  /** Only what still has to go to a server or what someone could fetch over Bluetooth stays here encrypted. */
  async #tidyShots() {
    const keep = b => this.#myShots.some(s => s.x === b.id) && (b.wait || b.late || this.settings.near || this.contacts().some(c => c._funk));
    for (const b of this.blobs.filter(b => b.shot && !keep(b))) await this.#dropBlob(b.id);
  }

  /** Forget: secret and history gone. The person can no longer reach me and is not told. */
  async removeContact(pubkey) {
    this.stopFind(pubkey); await this.rescue.without(pubkey); // while the others can still hear me
    await this.#closeInvites(pubkey);
    const row = this.rows.contacts.get(pubkey), saw = this.sharesSeen(pubkey) && !this.nearOnly(pubkey), dead = [...(row?.keys ?? []).map(k => k.id), ...(row?.offer ? [this.#offer(row.offer).id] : [])];
    await this.#change('contacts', pubkey, { status: 'gone', name: '', theirs: '', relays: [], offer: null, was: null, muted: 0, since: 0, inPerson: 0, seen: null, top: false, archived: 0, color: '', translate: false, live: false, lastSeen: null, show: '', askedPic: false, hasPic: false, wantsPic: false, hushPic: 0, picTold: null, statusTold: null, ...NOTHING }, { dead });
    if (row?._once) await this.#keep('contacts', { ...this.rows.contacts.get(pubkey), _once: undefined });
    await this.#cutLikes(pubkey, 0); await this.#cutPics(pubkey); if (saw) await this.#newBeacon();
  }
  async block(pubkey) {
    this.stopFind(pubkey); await this.rescue.without(pubkey);
    const status = this.contact(pubkey)?.status;
    const saw = this.sharesSeen(pubkey) && !this.nearOnly(pubkey);
    if (status !== 'blocked') await this.#change('contacts', pubkey, { status: 'blocked', was: status ?? null, lastSeen: false, ...NOTHING });
    await this.#closeInvites(pubkey); if (saw) await this.#newBeacon();
  }
  /** Afterwards, what the person has written in the meantime arrives too, as far as it is still on the servers. */
  async unblock(pubkey) {
    const { was, keys, offer } = this.contact(pubkey) ?? {};
    if (!was || !(keys?.length || offer)) return void await this.removeContact(pubkey);
    await this.#change('contacts', pubkey, { status: was });
    if (was === 'contact' && !await this.#joinOffer(pubkey)) await this.#greet(pubkey); // catch up on moves and new names
  }

  /** Ask someone from a group to become a contact: an invite that only this person can open. May be repeated. */
  async askMember(pubkey) {
    const secret = this.asked(pubkey)?.id ?? await this.#invite({ for: pubkey }), content = nostr.encrypt44(this.inviteCode(secret), nostr.conversationKey(this.#sk, pubkey)), created_at = this.#introTime();
    for (const g of this.rows.groups.values()) if (this.#joined(g) && g.members.some(m => m.pubkey === pubkey)) await this.#dispatch(g.id, { kind: OFFER, content, created_at });
  }
  asked(pubkey) { return [...this.rows.invites.values()].find(i => alive(i) && i.for === pubkey); }
  /** A personal request is accepted by all my devices, perhaps at the same time: the guest key is derived deterministically, so all arrive at the same secret. */
  #offer(code) {
    const invite = channel.decodeInvite(code), guest = nostr.deriveKey(this.#sk, `accanto/gast:${invite.secret}`);
    return { invite, guest, id: channel.address(hexToBytes(invite.secret)), key: channel.address(channel.joinKey(guest, invite)) };
  }
  /** If there is a request not accepted yet, accept it. */
  async #joinOffer(pubkey) {
    const { offer, keys = [], dead = [] } = this.contact(pubkey) ?? {}, o = offer && this.#offer(offer);
    if (!o || keys.some(k => k.id === o.key) || dead.includes(o.key)) return false;
    await this.join(o.invite, '', o.guest);
    return true;
  }
  async #onOffer({ pubkey: from, content, created_at }) {
    let code, o;
    try { code = nostr.decrypt44(content, nostr.conversationKey(this.#sk, from)); o = this.#offer(code); } catch { return; } // for someone else
    const row = this.rows.contacts.get(from), old = row?.offer && this.#offer(row.offer).id;
    if (o.invite.pubkey !== from || row?.offer === code || row?.dead?.some(d => d === o.id || d === o.key) || row?.keys?.some(k => k.id === o.key)) return;
    // The latest request applies; remember outdated ones, otherwise a new device would take them for new again.
    const sent = Math.min(created_at, nostr.now() + 60), late = old && sent <= row.at.offer;
    if (late) return void (old !== o.id && await this.#change('contacts', from, {}, { dead: [o.id] }));
    await this.#change('contacts', from, { offer: code }, { ts: old ? sent : Math.max(sent, (row?.at.offer ?? 0) + 1), dead: old && old !== o.id ? [old] : [] });
    if (row?.status === 'contact') return void await this.#joinOffer(from);
    const relays = cleanRelays(o.invite.relays), ts = row && !alive(row) ? row.at.status + 1 : AUTO;
    await this.#change('contacts', from, { status: 'request', theirs: this.theirName(from), relays: relays.length ? relays : this.defaults.relays }, { ts });
  }

  // --- Conversations: id = account key of the contact, group id or own key (notes) ---
  #group(id) { return alive(this.rows.groups.get(id)); }
  groupCreator(id) { return this.#group(id)?.creator; }
  /** Who brought me into the group */
  groupHost(id) { const g = this.#group(id); return g?.from ?? g?.creator; }
  #list(conv) { if (!this.byConv.has(conv)) this.byConv.set(conv, []); return this.byConv.get(conv); }

  // --- Memory: of old messages only a shared placeholder per path stays in msgs ({ asleep, conv, via, gone, n }), the rest is in the store ---
  // Whoever needs an old one fetches it with #msg or #load; it then stays for a while. byConv holds only those awake.
  #place(way) {
    if (!this.ways.has(way)) { const [conv, ...via] = way.split(' '), gone = via.at(-1) === '-'; if (gone) via.pop(); this.ways.set(way, { asleep: true, way, conv, via: via.length ? via : undefined, gone, n: 0 }); }
    return this.ways.get(way);
  }
  #sleep(m) { const p = this.#place(rows.wayOf(m)); p.n++; this.msgs.set(m.id, p); }
  /** Wake rows from the store that are still asleep */
  #awake(found) {
    const fresh = new Map();
    for (const { way, marks, ...m } of found) {
      const p = this.msgs.get(m.id);
      if (!p?.asleep) continue;
      p.n--; this.msgs.set(m.id, m); this.#round(m);
      if (!m.gone) { if (!fresh.has(m.conv)) fresh.set(m.conv, []); fresh.get(m.conv).push(m); }
    }
    for (const [conv, list] of fresh) this.byConv.set(conv, this.#list(conv).concat(list).sort((a, b) => a.ts - b.ts));
  }
  /** At startup: the newest everywhere, plus whatever still has something to do */
  async #remind() {
    const ways = await this.store.ways(); await this.past.start(ways);
    await Promise.all(ways.filter(w => !isTaken(w)).map(async way => {
      const ids = await this.store.ids(way), p = this.#place(way);
      for (const id of ids) this.msgs.set(id, p);
      p.n += ids.length;
      if (!p.gone) this.#awake(await this.store.along(way, ids.at(-RECENT)));
    }));
    this.#awake(await this.store.marked('wach'));
    if ([...this.byConv.values()].some(list => list.length > RECENT + SPARE)) this.#restSoon();
  }
  /** A message, awake. Removed ones stay a placeholder with gone. */
  async #msg(id) {
    const known = this.msgs.get(id);
    if (!known?.asleep || known.gone) return known;
    const row = await this.store.get('messages', id);
    if (row && this.msgs.get(id) === known) { this.#awake([row]); this.#woken.set(id, Date.now()); this.#restSoon(); }
    return this.msgs.get(id);
  }
  /** Wake the whole history of a conversation, all of them without conv. gone: also what has been removed */
  async #load(conv, gone = false) {
    const asleep = () => [...this.ways.values()].filter(p => p.n > 0 && (!p.gone || gone) && (!conv || p.conv === conv)), key = conv ?? '';
    for (const c of conv ? [conv] : this.byConv.keys()) this.#woken.set(c, Date.now());
    if (!asleep().length) return;
    if (!this.#loads.has(key) || gone) this.#loads.set(key, Promise.all(asleep().map(async p => this.#awake(await this.store.along(p.way)))).finally(() => { this.#loads.delete(key); this.#restSoon(); }));
    await this.#loads.get(key);
    for (const c of conv ? [conv] : this.byConv.keys()) this.#woken.set(c, Date.now());
  }
  /** While a conversation is open, nothing in it falls asleep. Returns the unsubscribe function. */
  hold(conv) {
    this.#held.set(conv, (this.#held.get(conv) ?? 0) + 1);
    let on = true;
    return () => { if (!on) return; on = false; const n = this.#held.get(conv) - 1; if (n) this.#held.set(conv, n); else this.#held.delete(conv); this.#restSoon(); };
  }
  #restSoon(ms = this.#calm ? 3000 : REST) {
    const at = Date.now() + ms;
    if (this.stopped || (this.resting && this.resting <= at)) return;
    this.resting = at;
    this.#later(() => { if (this.resting !== at) return; this.resting = 0; this.#rest(); }, ms);
  }
  #rest() {
    const before = Date.now() - (this.#calm ? 2500 : REST / 2); this.past.rest(conv => this.#held.has(conv));
    for (const [key, at] of this.#woken) if (at < before) this.#woken.delete(key);
    for (const [conv, list] of this.byConv) {
      const cut = list.length - RECENT;
      if (cut <= 0 || this.#held.has(conv) || this.#woken.has(conv)) continue;
      const open = this.#small(conv), stay = list.filter((m, i) => i >= cut || this.#woken.has(m.id) || this.outbox.has(m.id) || this.#busy(m, open) || (this.#sleep(m), false));
      if (stay.length < list.length) this.byConv.set(conv, stay);
    }
    if (this.#woken.size) this.#restSoon();
  }
  /** Unread messages, games, polls, tasks, expenses, meetups to come, location shares and open receipts stay awake, requests entirely: accepting them makes receipts due. */
  #busy(m, open = this.#small(m.conv)) { return !!m.unread || ['game', 'find', 'poll', 'task', 'expense'].includes(m.type) || (!!m.meetup && overAt(this.#meetupNow(m)) > nostr.now()) || (!m.mine && !open && this.#asks(m.conv)) || this.#dues(m, open).length > 0; }
  /** Not accepted yet */
  #asks(conv) { const g = this.#group(conv); return g ? !this.#joined(g) : this.contact(conv)?.status === 'request'; }
  /** The only way into the store */
  #store(m) { return this.store.put('messages', { ...m, way: rows.wayOf(m), marks: rows.marksOf(m, !m.gone && this.#busy(m)) }); }

  /** I am in it: created it myself, accepted or was brought in by a contact. */
  #joined(g) { return !!alive(g) && !g.out && (!!g.accepted || this.isContact(g.from ?? g.creator)); }
  /** Requests too, but nothing from blocked people. */
  #wanted(g) { return !!alive(g) && (!!g.accepted || this.contact(g.from ?? g.creator)?.status !== 'blocked'); }
  /** Paths (secret, differing relays) and members (without me); null if the conversation no longer exists. */
  #channel(conv) {
    if (conv === this.me.pubkey) return { legs: [{ id: conv, K: this.#notesKey(), seen: true }], peers: [], bind: ['p', conv] };
    const group = this.#group(conv), keys = this.contact(conv)?.keys ?? [], proven = keys.find(k => k.seen);
    if (group?.out) return null;
    if (group) return { legs: [{ id: conv, K: hexToBytes(group.key), seen: true }], peers: this.#others(group), bind: ['g', conv] };
    // The other side may never have received a new secret (invite withdrawn): until they use it, everything also goes over the last proven one, after a week only over that.
    // The same applies to ones of almost the same age: with differing clocks there is no telling which is really newer.
    const legs = keys.filter(k => !proven || (k.ts >= proven.ts - DAY && (k.seen || k.ts > nostr.now() - UNPROVEN))).map(({ id, k, seen, relays }) => ({ id, K: hexToBytes(k), seen: !!seen, ...(!seen && { relays }) }));
    return legs.length ? { legs, peers: [conv], bind: ['p', conv] } : null;
  }
  #others(group) { return group.members.map(m => m.pubkey).filter(p => p !== this.me.pubkey); }
  conversation(id) {
    const group = this.#group(id), contact = this.contact(id);
    if (id !== this.me.pubkey && !group && !contact) return null;
    // A new move brings the game to the top.
    const list = this.#list(id).filter(m => !this.#hidden(m)), when = m => Math.max(m.ts, m.active ?? 0), last = list.reduce((a, m) => a && when(a) > when(m) ? a : m, this.past.last(id));
    const ts = last ? when(last) : 0, muted = this.isMuted(id), [table, key] = this.#shelf(id), { top = false, archived = 0 } = this.rows[table].get(key) ?? {};
    return {
      id, group: !!group, notes: id === this.me.pubkey, peers: group ? this.#others(group) : [id], name: group ? group.name || 'Group' : id === this.me.pubkey ? 'Notes to self' : this.displayName(id),
      last, ts, muted, top, archived: archived > 0 && (muted || ts <= archived), typing: [...(this.typers.get(id)?.keys() ?? [])], near: !!this.near?.around(id), unread: list.filter(m => m.unread && !m.deleted).length, called: list.some(m => m.unread && !m.deleted && this.calls(m)), onlyGames: list.every(m => !m.unread || m.deleted || m.type === 'game'),
      accepted: group ? !!group.out || this.#joined(group) : contact?.status !== 'request',
      out: !!group?.out, // someone took me out of the group; the history stays
      waiting: contact?.status === 'contact' && !contact.met, // has not accepted my first message yet
      nearOnly: !!contact?._funk, swap: { mine: !!contact?._funk?.mine, theirs: !!contact?._funk?.theirs }, // see offerSwap
    };
  }
  conversations() {
    const ids = [...this.rows.contacts.values()].filter(c => ['contact', 'request'].includes(c.status)).concat([...this.rows.groups.values()].filter(g => this.#wanted(g))).map(r => r.id);
    if (this.#list(this.me.pubkey).some(m => !m.gone)) ids.push(this.me.pubkey);
    return ids.map(id => this.conversation(id)).sort((a, b) => b.top - a.top || b.ts - a.ts || a.name.localeCompare(b.name));
  }
  async acceptConversation(id) {
    this.#receiptSoon(id);
    if (this.#group(id)) { await this.#change('groups', id, { accepted: true }); if (this.#group(id)._past) this.#takePast(id); return this.#introduce(id); }
    if (await this.#joinOffer(id)) return;
    await this.#change('contacts', id, { status: 'contact' }); await this.#greet(id);
  }
  /** What was typed but not sent, per chat and thread (key: conversation/thread): { text, style, replyTo, about } or null. Only on this device. */
  keepUnsent(key, d) {
    const now = JSON.stringify(d ?? null); if (now === JSON.stringify(this.unsent.get(key) ?? null)) return;
    if (d && this.conversation(key.split('/')[0])) this.unsent.set(key, JSON.parse(now)); else this.unsent.delete(key);
    this.#setKv('unsent', Object.fromEntries(this.unsent)).catch(e => console.warn('Typed text', e.message));
  }
  async #moveUnsent(from, to) {
    const mine = [...this.unsent].filter(([key]) => key.startsWith(`${from}/`)); if (!mine.length) return;
    for (const [key, d] of mine) { this.unsent.delete(key); if (to) this.unsent.set(to + key.slice(from.length), d); }
    await this.#setKv('unsent', Object.fromEntries(this.unsent));
  }
  /** For contacts only the history on this device; a group is left, on all own devices. */
  async deleteConversation(id) {
    this.stopFind(id); await this.#plan?.dropAll(id); await this.#moveUnsent(id);
    if (this.#group(id) && this.#pic(id + OWN)) await this.#change('pics', id + OWN, { pic: null });
    if (this.#group(id)) { await this.#sayGoodbye(id); return void await this.#change('groups', id, { status: 'gone', key: '', members: [], admins: [], name: '', top: false, archived: 0, translate: false }).then(() => this.#plan?.run()); }
    await this.#load(id);
    for (const m of [...this.#list(id)]) await this.remove(m.id, { everyone: false, whole: true });
    await this.past.drop(id);
    this.#emit('conversations');
  }
  /** Belongs to a conversation that no longer exists, or came only over secrets forgotten since (via). */
  #stale({ conv, via, own }) {
    if (own || conv === this.me.pubkey || this.#group(conv)) return false;
    const contact = this.contact(conv);
    return !contact || (!!via?.length && via.every(id => contact.dead?.includes(id)));
  }
  async #forget() {
    for (const conv of this.past.convs()) if (this.#stale({ conv })) await this.past.drop(conv);
    const gone = new Set();
    for (const [table, map] of [['messages', this.msgs], ['ops', this.ops], ['outbox', this.outbox], ['held', this.held], ['near', this.recent]]) for (const [id, x] of map) if (this.#stale(x)) { if (x.asleep) x.n--; else gone.add(x); map.delete(id); await this.store.delete(table, id); }
    if (!gone.size) return;
    for (const [conv, list] of this.byConv) { const rest = list.filter(m => !gone.has(m)); if (rest.length) this.byConv.set(conv, rest); else this.byConv.delete(conv); }
    for (const [target, set] of this.opTargets) { for (const op of set) if (gone.has(op)) set.delete(op); if (!set.size) this.opTargets.delete(target); }
  }
  /** The same thing came (or went) over another path. */
  async #addVia(table, x, via = []) {
    if (!via.some(id => !x.via?.includes(id))) return;
    x.via = uniq([...(x.via ?? []), ...via]);
    await (table === 'messages' ? this.#store(x) : this.store.put(table, x));
  }
  async #addWay(id, via = []) {
    const known = this.msgs.get(id);
    if (!via.some(v => !known.via?.includes(v))) return;
    const m = known.asleep && known.gone ? await this.store.get('messages', id) : await this.#msg(id);
    if (!m) return;
    await this.#addVia('messages', m, via);
    if (known.asleep && known.gone && this.msgs.get(id) === known) { known.n--; this.#sleep(m); }
  }

  // --- Groups: a shared secret that the creator gives to each member in their pair channel ---
  async createGroup(pubkeys, name) {
    const peers = uniq(pubkeys).filter(p => this.isContact(p) && !this.nearOnly(p));
    if (peers.length < 2) throw new Error('A group needs at least two contacts');
    return this.#found(peers, name);
  }
  async #found(peers, name, team) {
    if (peers.length >= MAX_MEMBERS) throw new Error(`${MAX_MEMBERS} members at most`);
    const now = nostr.now(), nonce = channel.newSecret(), id = channel.groupId(this.me.pubkey, nonce), members = [this.me.pubkey, ...peers].map(p => this.#memberCard(p));
    const group = { nonce, key: bytesToHex(randomBytes(32)), name: cleanName(name) || members.map(m => m.name).filter(Boolean).join(', ').slice(0, 60), members };
    if (size(group) > 35_000) throw new Error('The group is too big');
    await this.#change('groups', id, { ...group, ...(team && { team }), creator: this.me.pubkey, status: 'open', accepted: true, created: now }, { ts: now });
    for (const p of peers) await this.#dispatch(p, { kind: GROUP, content: JSON.stringify(group), created_at: now }); // the same time for everyone, otherwise a new name right afterwards would count for some and not for others
    return id;
  }
  async #onGroup({ pubkey: from, content, created_at }) {
    const x = parse(content), { nonce, key, name, members } = x;
    if (x.step) return this.#onArrive(x, from, created_at);
    const creator = from;
    if (!/^[0-9a-f]{32}$/.test(nonce) || !isHex64(key) || !Array.isArray(members) || members.length > MAX_MEMBERS) return;
    const id = channel.groupId(creator, nonce), all = members.filter(m => isHex64(m?.pubkey) && nostr.isPoint(m.pubkey)), keys = all.map(m => m.pubkey);
    if (this.rows.groups.has(id) || new Set(keys).size !== members.length || !keys.includes(creator) || !keys.includes(this.me.pubkey)) return;
    const clean = all.map(m => { const relays = cleanRelays(m.relays); return { pubkey: m.pubkey, name: cleanName(m.name), ...(relays.length && { relays }) }; });
    if (size(clean) > MAX_ROW) return;
    await this.#change('groups', id, { nonce, key, name: cleanName(name), members: clean, creator, status: 'open', created: created_at, ...(this.isContact(creator) && { accepted: true }) }, { ts: created_at });
  }
  /** Only what people call themselves: my own name for them is nobody's business. */
  #memberCard(pubkey) {
    const relays = this.#relaysOf(pubkey).slice(0, 3);
    return { pubkey, name: pubkey === this.me.pubkey ? this.me.name : this.theirName(pubkey), ...(relays.join() !== this.defaults.relays.join() && { relays }) };
  }
  // --- Members change, see crew.js ---
  crew = new Crew({
    me: () => this.me.pubkey, now: nostr.now, later: (fn, ms) => this.#later(fn, ms), row: id => this.#group(id),
    write: (id, fields) => this.#change('groups', id, fields), keep: (id, fields) => this.#keep('groups', { ...this.#group(id), ...fields }),
    box: (pubkey, text) => nostr.encrypt44(text, nostr.conversationKey(this.#sk, pubkey)), unbox: (pubkey, text) => nostr.decrypt44(text, nostr.conversationKey(this.#sk, pubkey)), members: list => cleanMembers(list, cleanName, cleanRelays),
    send: (id, template, own) => this.#dispatch(id, { kind: CREW, ...template }, event => this.crew.take(event, id), own), invite: (pubkey, content) => this.#dispatch(pubkey, { kind: GROUP, content }),
    notes: (id, way, lost) => this.#crewNotes(id, way, lost), again: (id, since) => this.#sendAgain(id, since),
    greet: id => { if (this.#small(id)) this.#later(() => { if (this.#joined(this.#group(id))) this.#introduce(id).catch(e => console.warn('Introduction', e.message)); }, 1000 + Math.random() * 8000); }, // newcomers learn my role and current name
    handOver: (pubkey, id, days) => this.#handOver(pubkey, id, days), settled: id => this.teams.look(id),
  });
  // --- Teams, see team.js ---
  teams = new Teams({
    me: () => this.me.pubkey, sk: () => this.#sk, rows: () => [...this.rows.groups.values()].filter(alive), row: id => this.#group(id), keep: (id, fields) => this.#keep('groups', { ...this.#group(id), ...fields }), later: (fn, ms) => this.#later(fn, ms),
    crew: this.crew, contact: id => this.rows.contacts.get(id), invite: fields => this.#invite({ ...fields, label: cleanName(fields.label) }), revoke: id => this.revokeInvite(id), add: (id, who) => this.addMembers(id, [who]), emit: (type, detail) => this.#emit(type, detail),
    meet: async (pubkey, { name, relays }, key, team) => {
      await this.#change('contacts', pubkey, { status: 'contact', theirs: cleanName(name), relays: relays?.length ? relays : this.defaults.relays, met: true, team }, { key: this.#key(key, nostr.now(), { seen: true }) });
      this.#later(() => { if (this.isContact(pubkey)) this.#greet(pubkey).catch(e => console.warn('Introduction', e.message)); }, 500 + Math.random() * 3000);
    },
  });
  async createTeam(name) { if (!cleanName(name)) throw new Error('Give it a name first'); return this.#found([], name, { groups: [], blossom: [] }); }
  /** A new group that belongs to the team, with these people from it */
  async addTeamGroup(team, pubkeys, name) {
    if (!this.teams.one(team)?.admin) throw new Error('Only admins can do that');
    if (!cleanName(name)) throw new Error('Give it a name first');
    const id = await this.#found(uniq(pubkeys).filter(p => this.isContact(p)), name); await this.teams.change(team, { add: [id] }); return id;
  }
  setTeamServers(team, urls) {
    const list = urls.map(s => blossom.safeUrl(/^https?:/.test(s.trim()) ? s.trim() : `https://${s.trim()}`)); if (list.includes(null)) throw new Error('File servers have to start with https://');
    return this.teams.change(team, { blossom: list.map(u => u.replace(/\/$/, '')) });
  }
  /** This profile was made for the invite of this person: whoever runs their team may have it deleted again. */
  setHome(pubkey) { return this.#change('self', ME, { home: pubkey }); }
  get home() { return this.rows.self.get(ME)?.home ?? ''; }
  /** Someone leaves the team: out of all its groups, and if wanted their work profile goes too. → names of the groups where I may not do that */
  async dismiss(team, pubkey, wipe) {
    const t = this.teams.one(team); if (!t || !this.crewOf(team).over(pubkey)) throw new Error('Only admins can do that');
    const left = [];
    for (const g of t.groups) if (this.#group(g)?.members.some(m => m.pubkey === pubkey)) { if (this.crewOf(g).over(pubkey)) await this.removeMember(g, pubkey); else left.push(this.conversation(g).name); }
    if (wipe && this.isContact(pubkey)) { await this.#change('contacts', pubkey, { asked: nostr.now() }); await this.#dispatch(pubkey, { kind: WIPE, content: JSON.stringify({ team }) }); }
    await this.removeMember(team, pubkey); return left;
  }
  async #onWipe({ id, pubkey: from, content, created_at }) {
    const { team, done } = parse(content), row = this.#group(team); if (!row?.team) return;
    if (done) { if (this.rows.contacts.get(from)?.asked <= created_at) await this.#notice(team, `closed:${id}`, { what: 'closed', by: from, who: [{ pubkey: from, name: this.theirName(from) }] }, created_at); return; }
    if (!this.home || this.home !== row.from || !this.crew.steps(row).some(s => s.admins.includes(from))) return; // only a profile made for this team, and only by those who run it
    const about = { by: this.displayName(from), team: row.name }, { me } = this, answer = await this.#dispatch(from, { kind: WIPE, content: JSON.stringify({ team, done: true }) });
    this.#emit('closing', about);
    for (let i = 0; i < CLOSING && this.outbox.has(answer.id); i++) await new Promise(r => setTimeout(r, 500));
    if (this.me !== me) return;
    this.#emit('closed', about); await this.logout();
  }
  /** { admins, admin: am I one, past: days of history for newcomers, over(account): can I remove this person } */
  crewOf(id) { const g = this.#group(id); return g && { admins: this.crew.admins(id), admin: !g.out && this.crew.admins(id).includes(this.me.pubkey), past: g.past ?? 0, over: p => !g.out && this.crew.over(id, p) }; }
  /** The change is in place in any case; history: false if the earlier messages could not be handed over */
  async addMembers(id, pubkeys, past) {
    const add = uniq(pubkeys).filter(p => this.isContact(p) && !this.nearOnly(p)).map(p => this.#memberCard(p));
    if (!add.length) throw new Error('Pick at least one contact');
    this.#pastFailed = false; await this.crew.change(id, { add, past }); return { history: !this.#pastFailed };
  }
  removeMember(id, pubkey) { return this.crew.change(id, { remove: [pubkey] }); }
  setAdmin(id, pubkey, on) { return this.crew.change(id, on ? { raise: [pubkey] } : { lower: [pubkey] }); }
  setPast(id, days) { return this.crew.change(id, { past: days }); }
  /** Who becomes admin when I, the only one, leave; '' if that is not needed */
  heir(id) { const g = this.#group(id), all = this.crew.admins(id); return g && all.length === 1 && all[0] === this.me.pubkey ? this.#others(g)[0] ?? '' : ''; }
  /** Leaving: the others learn it, so that they get a new key. Requests are turned down silently. */
  async #sayGoodbye(id) {
    const g = this.#group(id); if (!this.#joined(g) || !this.#others(g).length) return;
    try {
      if (!this.crewOf(id).admin) return void await this.#dispatch(id, { kind: LEAVE, content: '' }, undefined, { key: g.key, peers: this.#others(g) });
      const heir = this.heir(id); if (heir) await this.crew.change(id, { raise: [heir] });
      await this.crew.change(id, { remove: [this.me.pubkey] }, { quiet: true });
    } catch (e) { console.warn('Goodbye', e.message); }
  }
  async #onArrive(x, from, created_at) {
    const members = cleanMembers(x.members, cleanName, cleanRelays), s = x.step, admins = Array.isArray(x.admins) && x.admins.every(isHex64) && uniq(x.admins);
    if (!/^[0-9a-f]{32}$/.test(x.nonce) || !isHex64(x.key) || !isHex64(x.creator) || !members || !admins || !isHex64(s.id) || !isHex64(s.prev) || !isHex64(s.by) || !Number.isInteger(s.v) || s.v < 1 || !Number.isInteger(s.ts) || size(members) > MAX_ROW) return;
    const id = channel.groupId(x.creator, x.nonce), old = this.rows.groups.get(id), back = old && !alive(old);
    if (back && created_at <= (old.at.status ?? 0)) return; // I left after that
    const fields = this.crew.arrive({ id, key: x.key, members, admins, past: PASTS.includes(x.past) ? x.past : 0, team: cleanTeam(x.team), step: { id: s.id, v: s.v, prev: s.prev, by: s.by, ts: s.ts } }, from);
    if (!fields) return;
    if (old) await this.#keep('groups', { ...old, _steps: undefined, _wait: undefined, _left: undefined });
    // The name counts from when it was given, not from when it got here: someone may have renamed the group in between
    const named = Math.min(Number.isSafeInteger(x.named) && x.named > 0 ? x.named : created_at, created_at, nostr.now());
    await this.#change('groups', id, { nonce: x.nonce, creator: x.creator, name: cleanName(x.name), status: 'open', ...(!old && { created: created_at }), ...(this.isContact(from) && { accepted: true }), ...fields }, { times: { name: Math.max(named, back ? (old.at.name ?? 0) + 1 : 0) } });
    await this.#notice(id, `joined:${s.id}`, { what: 'add', by: from, who: [{ pubkey: this.me.pubkey, name: this.me.name }] }, created_at);
    if (this.isContact(from)) await this.#introduce(id);
    const early = this.#early.get(`${id} ${from}`); if (early) { this.#early.delete(`${id} ${from}`); await this.#onPast(early); }
  }
  // A line in the history (type crew, crew: { what, by, who, past }): each device creates it itself, it is neither sent nor counted.
  async #notice(conv, key, crew, ts) {
    const id = bytesToHex(sha256(utf8ToBytes(`crew:${conv}:${key}`))); if (this.msgs.has(id)) return;
    const msg = { id, conv, from: crew.by, mine: crew.by === this.me.pubkey, ts: Math.min(ts, nostr.now() + 60), kind: 'crew', type: 'crew', crew, text: '', file: null, style: null, tags: [], replyTo: null, links: [], reactions: {}, editedAt: null, deleted: false, saved: null, status: null, unread: false };
    this.#insert(msg); await this.#save(msg); this.#emit('message', { message: msg, isNew: true }); this.#emit('conversations');
  }
  async #crewNotes(conv, way, lost) {
    for (const s of lost) for (const what of ['add', 'remove', 'leave', 'raise', 'lower', 'past', 'files']) { const id = bytesToHex(sha256(utf8ToBytes(`crew:${conv}:${s.id}:${what}`))); if (this.msgs.has(id)) await this.remove(id, { everyone: false }); }
    const named = (step, list) => list.map(p => ({ pubkey: p, name: step.members.find(m => m.pubkey === p)?.name ?? '' }));
    for (const [i, s] of way.entries()) {
      if (!i) continue;
      const prev = way[i - 1], tell = (what, who, more) => this.#notice(conv, `${s.id}:${what}`, { what, by: s.by, who, ...more }, s.ts);
      if (s.out) { await tell('remove', [{ pubkey: this.me.pubkey, name: this.me.name }]); continue; }
      const d = difference(prev, s), left = new Map(d.left), self = d.remove.filter(p => p === s.by), out = d.remove.filter(p => p !== s.by && !left.has(p));
      if (d.add.length) await tell('add', named(s, d.add.map(m => m.pubkey)));
      if (out.length) await tell('remove', named(prev, out));
      if (self.length) await tell('leave', named(prev, self));
      for (const [p, goodbye] of left) await this.#notice(conv, `left:${goodbye}`, { what: 'leave', by: p, who: named(prev, [p]) }, s.ts);
      if (d.raise.length) await tell('raise', named(s, d.raise));
      if (d.lower.length) await tell('lower', named(s, d.lower));
      if ('past' in d) await tell('past', [], { past: d.past });
      if (d.team?.blossom) await tell('files', [], { files: d.team.blossom.map(u => new URL(u).host) });
    }
  }
  async #onLeave({ id, pubkey, created_at }, conv) {
    const g = this.#group(conv), name = stepOf(g).members.find(m => m.pubkey === pubkey)?.name ?? '';
    await this.crew.gone(conv, pubkey, id, created_at);
    await this.#notice(conv, `left:${id}`, { what: 'leave', by: pubkey, who: [{ pubkey, name }] }, created_at);
  }
  /** What I wrote since then went out under a key that not everyone who is in now has. */
  async #sendAgain(conv, since) {
    for (const { id, event, via } of [...this.held.values()].filter(x => x.conv === conv && x.event.created_at > since)) if (!this.outbox.has(id)) await this.#enqueue({ id, conv, event, via });
  }

  // --- Earlier messages for newcomers: an admin hands over what is on their device, as an encrypted file whose key only the new person gets ---
  #pastFailed = false; #taking = new Set(); #early = new Map(); // history that was here before the group itself
  async #handOver(pubkey, conv, days) {
    try {
      const since = nostr.now() - days * DAY, rowsOut = []; let bytes = 0; await this.#load(conv);
      if (days) for (const m of this.#list(conv).toReversed()) {
        if (m.ts < since || rowsOut.length >= PAST_MAX || bytes > PAST_BYTES) break;
        if (m.gone || m.deleted || !['text', 'file', 'task', 'meetup', 'expense'].includes(m.kind) || m.expense?.slim || (m.mine && m.status === 'failed')) continue;
        const { id, from, ts, kind, type, text, file, style, md, tags, replyTo, reactions, editedAt, forwarded, album, at } = m, row = { id, from, ts, kind, type, text, file, style, md, tags, replyTo, reactions, editedAt, forwarded, album, at, ...(m.task && { task: this.taskOf(m) }), ...(m.meetup && { meetup: { ...this.#meetupNow(m), replies: Object.fromEntries(this.#repliesTo(m)) } }), ...(m.expense && { expense: handedOver(...this.#expenseOps(m)) }) };
        rowsOut.push(row); bytes += size(row);
      }
      rowsOut.push(...this.#openSums(conv, new Set(rowsOut.map(r => r.id)))); if (!rowsOut.length) return;
      const zipped = new Uint8Array(await new Response(new Blob([JSON.stringify(rowsOut)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
      const { data, key, nonce } = await blossom.encryptFile(zipped), { url, hash } = await blossom.upload(this.fileServers(), data, this.#signFor);
      await this.#setKv('gaben', [...(await this.#kv('gaben')) ?? [], { url, x: hash, at: nostr.now() }]);
      await this.#dispatch(pubkey, { kind: PAST, content: JSON.stringify({ g: conv, url, x: hash, key, nonce }) });
    } catch (e) { this.#pastFailed = true; console.warn('History', e.message); }
  }
  /** Sums have to be the same for everyone, so expenses go along whatever the range is: earlier ones with who and how much, but not what for. Those who have left are no longer on the list of members, so their names go along. */
  #openSums(conv, there) {
    const all = this.#list(conv).filter(m => m.expense && !m.deleted && !m.gone && !(m.mine && m.status === 'failed')), here = this.voters(conv), names = {};
    for (const m of all) for (const { x } of versions(...this.#expenseOps(m))) for (const p of [m.from, x.by, ...Object.keys(x.for)]) if (!here.includes(p) && this.theirName(p)) names[p] = this.theirName(p);
    const rest = all.filter(m => !there.has(m.id)).slice(-PAST_MAX / 2).map(m => ({ id: m.id, from: m.from, ts: m.ts, kind: m.kind, type: m.type, text: '', expense: handedOver(...this.#expenseOps(m), true) }));
    return [...rest, ...(Object.keys(names).length ? [{ names }] : [])];
  }
  async #takeNames(conv, names) {
    const row = this.#group(conv), here = this.voters(conv), fresh = Object.entries(names && typeof names === 'object' ? names : {}).slice(0, 200).filter(([p, name]) => isHex64(p) && !here.includes(p) && cleanName(name) && !row._intro?.[p]?.name).map(([p, name]) => [p, { ...row._intro?.[p], name: cleanName(name), ts: row._intro?.[p]?.ts ?? 0 }]);
    if (fresh.length) await this.#keep('groups', { ...row, _intro: { ...row._intro, ...Object.fromEntries(fresh) } });
  }
  /** Files handed over a while ago have been picked up, or never will be */
  async #tidyGifts() {
    for (const t of this.teams.all()) this.teams.tell(t.id);
    const all = (await this.#kv('gaben')) ?? [], old = all.filter(g => g.at < nostr.now() - FORMER); if (!old.length) return;
    await Promise.all(old.map(({ url, x }) => blossom.removeBlob(url, x, this.#signFor(x)).catch(() => {}))); await this.#setKv('gaben', all.filter(g => !old.includes(g)));
  }
  async #onPast(event) {
    const { pubkey: from, content } = event;
    const { g: conv, url, x, key, nonce } = parse(content), row = this.#group(conv);
    if (!row && isHex64(conv) && this.isContact(from)) return void this.#early.set(`${conv} ${from}`, event);
    if (!row || (row.from ?? row.creator) !== from || !blossom.safeUrl(url) || !isHex64(x) || typeof key !== 'string' || typeof nonce !== 'string') return;
    await this.#keep('groups', { ...row, _past: { from, url, x, key, nonce, tries: 0 } }); this.#takePast(conv);
  }
  #takePast(conv) {
    if (this.#taking.has(conv)) return; this.#taking.add(conv);
    (async () => {
      const { _past: p } = this.#group(conv) ?? {}; if (!p) return;
      try {
        const packed = await blossom.download(p), list = JSON.parse(await unzip(packed, PAST_BYTES * 4));
        if (!Array.isArray(list)) throw new Error('damaged');
        for (const [i, x] of list.slice(0, PAST_MAX).entries()) {
          if (!this.#joined(this.#group(conv))) return;
          if (x?.names) { await this.#takeNames(conv, x.names); continue; }
          await this.#adopt('messages', { ...x, conv, mine: x?.from === this.me.pubkey, unread: false, quiet: true, noted: true, handed: p.from });
          if (i % 50 === 49) await new Promise(r => setTimeout(r));
        }
        const now = this.#group(conv); if (now) await this.#keep('groups', { ...now, _past: undefined });
      } catch (e) {
        console.warn('History', e.message); const now = this.#group(conv), tries = p.tries + 1;
        if (now) await this.#keep('groups', { ...now, _past: tries < 8 ? { ...p, tries } : undefined });
        if (tries < 8) this.#later(() => this.#takePast(conv), Math.min(30_000 * 2 ** tries, 3600_000));
      }
    })().finally(() => this.#taking.delete(conv)).catch(e => console.warn('History', e.message));
  }
  async renameGroup(id, name) {
    const title = cleanName(name);
    if (!title) throw new Error('The group needs a name');
    const event = await this.#dispatch(id, { kind: TITLE, content: title, created_at: Math.max(nostr.now(), (this.#group(id)?.at.name ?? 0) + 1) });
    await this.#change('groups', id, { name: title }, { ts: event.created_at });
  }

  /** tag: only messages of this thread; play: only what was written in this game */
  async markRead(id, tag, play) {
    const unread = this.#list(id).filter(m => m.unread && (!tag || inThread(m.tags, tag)) && (!play || this.playOf(m) === play));
    for (const m of unread) await this.#see(m);
    if (unread.length) { this.#emit('conversations'); this.#emit('read', { conv: id }); this.#receiptSoon(id); }
  }
  async #see(msg) {
    msg.unread = false;
    if (!this.settings.receipts) msg.quiet = true; // applies forever, even if the confirmation is turned on again later
    if (msg.game) msg.seenMove = this.#play(msg.id)?.news?.id;
    await this.#save(msg);
  }
  /** Writes only what still applies: the message may have been deleted here during the wait. */
  async #save(msg) { if (this.msgs.get(msg.id) === msg) await this.#store(msg); }
  /** Only this one, such as a game that is currently open. */
  async markSeen(id) { const msg = this.message(id); if (msg?.unread) { await this.#see(msg); this.#emit('conversations'); this.#emit('read', { conv: msg.conv }); this.#receiptSoon(msg.conv); } }
  /** now: only what is in memory right now */
  async messages(id, { now } = {}) { if (!now) await this.#load(id); return this.#list(id).filter(m => !this.#hidden(m)); }
  /** Not part of the history. Expenses from before my time in the group only count towards the sums. */
  #hidden(m) { return m.gone || !!m.expense?.slim || this.#double(m); }
  /** Is anything still asleep here that messages(id) would have to load first? */
  hasOlder(id) { return [...this.ways.values()].some(p => p.conv === id && !p.gone && p.n > 0); }
  /** null also for an old one that is asleep; in an open conversation (hold, messages) all are there */
  /** Like message, but also fetches an older one that is only in the store right now */
  async recall(id) { await this.#msg(id); return this.message(id) ?? (this.msgs.has(id) ? null : await this.past.find(id) ?? null); }
  message(id) { const m = this.msgs.get(id) ?? this.past.get(id); return m && !m.gone && !m.asleep ? m : null; }
  /** Who wrote it: people from a group taken over who are not known here only have a name. */
  author(msg) { return msg.who ?? this.displayName(msg.from); }
  /** The pictures sent together with this one, as far as they are awake; otherwise only the message itself */
  together(id) {
    const msg = this.message(id), list = msg?.album ? this.#list(msg.conv) : [];
    return msg?.album ? albumRun(list, list.lastIndexOf(msg), x => x.gone).filter(x => !x.deleted) : msg ? [msg] : [];
  }

  // --- Receiving ---
  /** air: 1 = straight over Bluetooth */
  #receive(wrap, air) {
    if (this.seen.has(wrap?.id) || !nostr.hasValidId(wrap)) return;
    const to = tagValue(wrap.tags, 'p'), route = this.routes.get(to) ?? this.#mine().get(to);
    if (!route) return true;
    this.seen.add(wrap.id);
    this.#queue = this.#queue.then(async () => {
      if (this.stopped) return;
      // Blocked just now, the route is still there for a moment: treat it as if it were gone, so that unblocking can fetch the envelope later.
      if (!route.group && !route.invite && this.contact(this.#who(route.conv))?.status === 'blocked') return void this.seen.delete(wrap.id);
      if (route.beacon) { this.#onBeacon(wrap, route); return void await this.store.put('seen', { id: wrap.id, ts: wrap.created_at }); }
      let K, event;
      try { ({ K, event } = route.invite ? channel.openHello(wrap, this.#sk, route.invite) : { event: channel.open(wrap, route.secret) }); } catch { /* garbage or forged */ }
      if (event) await (route.invite ? this.#onHello(K, event, route.invite) : this.#apply(event, { ...route, air: route.carried ? 2 : air, conv: this.#who(route.conv) }));
      if (route.carried) await this.carry.known(wrap);
      await this.store.put('seen', { id: wrap.id, ts: wrap.created_at });
      await new Promise(r => setTimeout(r)); // let the UI draw in between
    }).catch(e => { this.seen.delete(wrap.id); console.error('Receive', e); });
  }
  async #apply(event, route) {
    // Process first, then remember as known: if the app quits in between, it fetches it over Bluetooth once more.
    if (await this.#take(event, route) !== false && event.pubkey !== this.me?.pubkey) await this.#remember(event, this.#who(route.conv), route.key && [route.key]);
  }
  /** false: does not belong here. event is signed with the sender's account. What counts here is whether they may speak in this channel and whether it was meant for this channel. */
  async #take(signed, { conv, group, key, air }) {
    const event = this.#plain(signed);
    const { pubkey: from, kind, tags } = event, mine = from === this.me.pubkey;
    log('Mail', () => `${cut(event.id)} received from ${mine ? 'me' : who(from)}, kind ${kind}, age ${nostr.now() - event.created_at} s${this.msgs.has(event.id) ? ', already known' : ''}`);
    if (group) {
      if (tagValue(tags, 'g') !== conv || !this.#group(conv)) return false;
      if (kind === CREW) return void await this.crew.take(event, conv); // who may do that is decided by the step before
      if (!this.crew.speaks(conv, from, event.created_at) || (this.contact(from)?.status === 'blocked' && kind !== INTRO)) return false;
    } else {
      const contact = this.contact(conv);
      if ((!mine && from !== conv) || this.#who(tagValue(tags, 'p')) !== (mine ? conv : this.me.pubkey) || (conv !== this.me.pubkey && ![...contact?.keys ?? [], ...(contact?._once ?? []).map(o => o.key)].some(k => k.id === key))) return false; // secrets forgotten just now are still in the routes for a moment
      const used = !mine && contact?.keys?.find(k => k.id === key);
      if (used && !(contact.met && used.seen)) await this.#change('contacts', conv, { met: true }, { key: { ...used, seen: true } });
    }
    if (!mine && (kind === RECEIPT || HELD.includes(kind))) await this.#reached(conv, from, event.created_at);
    if (kind === TEXT || kind === FILE || (kind === FIND && conv !== this.me.pubkey) || (kind === CALL && conv !== this.me.pubkey) || (kind === GAME && !group && conv !== this.me.pubkey) || kind === POLL || kind === TASK || kind === MEETUP || (kind === EXPENSE && conv !== this.me.pubkey)) return void await this.#addMessage(event, conv, mine, null, key && [key], air);
    if (OPS.includes(kind)) return this.#addOp(event, conv, key && [key]);
    if (kind === RECEIPT) return this.#onReceipt(event, conv, key && [key]);
    if (mine && conv === this.me.pubkey && kind === ASK) return this.sync?.onAsk(parse(event.content), event.created_at);
    if (mine && conv === this.me.pubkey && kind === GIVE) return this.sync?.onGive(parse(event.content), event.created_at);
    if (kind === LEAVE && group) return mine ? undefined : this.#onLeave(event, conv);
    if (kind === TITLE && group) return void (cleanName(event.content) && await this.#change('groups', conv, { name: cleanName(event.content) }, { ts: Math.min(event.created_at, nostr.now() + 60) }));
    if (mine && kind === SEEN && !group) return this.#onOwnSeen(event, conv);
    if (kind === RESCUE && !group) return this.rescue.mail(event, conv, mine);
    if (mine) return; // the vault syncs the rest
    if (kind === SWAP && !group) return this.#onSwap(event, conv);
    if (kind === AREA && !group) return this.#onArea(event, conv);
    if (kind === SEEN && !group) return this.#onSeen(event, conv);
    if (kind === STATE && !group) return this.#onState(event, conv);
    if (kind === LINK) return this.#onLink(event, conv, group);
    if (kind === LIKES && !group) return this.#onLikes(event, conv);
    if (kind === PIC && !group) return this.#onPic(event, conv);
    if (kind === SHOT && !group) return this.#onShots(event, conv);
    if (kind === INTRO) { await this.#onIntro(event, { conv, group }); if (!group) await this.#tellPics(conv); return; } // anyone who introduces themselves has accepted me
    if (kind === GROUP && !group) return this.#onGroup(event);
    if (kind === PAST && !group) return this.#onPast(event);
    if (kind === WIPE && !group) return mine ? undefined : void this.#later(() => this.#onWipe(event).catch(e => console.warn('Close', e.message)), 0); // it ends with this profile being gone, so nobody waits for it
    if (kind === OFFER && group) return this.#onOffer(event);
  }

  // --- Receipts: “delivered” and “read”, bundled. The same ones also tell my other devices what has been read. ---
  // msg.got: { account: 1 delivered | 2 read } for own messages; msg.gotAt: { account: [when delivered, when read] }, 0 = unknown; msg.told: what I have already acknowledged (on any device).
  // msg.quiet: read quietly, the other side never learns that; msg.noted: “read” is in my notes. seenMove/notedMove: the same for the last move of a game.
  small = SMALL; wideEvery = WIDE_EVERY; #wideAt = new Map();
  /** Requests and strangers learn nothing, large groups only how far I have read. */
  #small(conv) { const g = this.#group(conv); return g ? this.#joined(g) && g.members.length <= this.small : this.isContact(conv); }
  #wide(conv) { const g = this.#group(conv); return !!g && this.#joined(g) && g.members.length > this.small; }
  /** In large groups a single receipt for the newest message read stands for everything before it. The first goes out at once, further ones wait. */
  async #sendStand(conv) {
    const last = this.#wideAt.get(conv);
    if (!this.settings.receipts || !this.#wide(conv) || last === Infinity) return;
    const me = this.me.pubkey, msg = this.#list(conv).findLast(m => !m.mine && !m.unread && !m.quiet && !m.gone && !['love', 'crew'].includes(m.type) && this.contact(m.from)?.status !== 'blocked');
    if (!msg || msg.ts <= this.loginTs - DAY || msg.ts <= (this.stands[conv]?.[me] ?? 0)) return;
    const wait = (last ?? 0) + this.wideEvery - Date.now();
    if (wait > 0) { this.#wideAt.set(conv, Infinity); return void this.#later(() => { this.#wideAt.delete(conv); this.#receiptSoon(conv); }, wait); }
    this.#wideAt.set(conv, Date.now());
    await this.#dispatch(conv, { kind: RECEIPT, content: '2', tags: [['e', msg.id]] }); this.#stand(msg, me); await this.#keepStands();
  }
  #receiptSoon(conv) {
    if (conv === this.me.pubkey || this.#receipts.has(conv)) return;
    this.#receipts.add(conv);
    const since = Date.now(), flush = () => {
      // Load first: perhaps another device sent the receipt long ago.
      const live = [...this.relayMap.values()].filter(r => this.#live(r)), ready = live.filter(r => r.synced).length;
      if (!(ready || this.#nearTo(conv).length) || (ready < live.length && Date.now() - since < PATIENCE)) return this.#later(flush, 2000);
      this.#receipts.delete(conv);
      this.#queue = this.#queue.then(() => !this.stopped && this.#sendReceipts(conv)).catch(e => console.error('Receipt', e));
    };
    this.#later(flush, 600 + Math.random() * 1200);
  }
  /** What still needs a receipt: [delivered, read, read quietly, read in requests, games with a read move] */
  #owed(conv) {
    const open = this.#small(conv), due = { here: [], read: [], quiet: [], noted: [], moves: [] };
    if (conv !== this.me.pubkey) for (const m of this.#list(conv)) for (const what of this.#dues(m, open)) due[what].push(m);
    return Object.values(due);
  }
  #dues(m, open) {
    const due = [], old = m.ts <= this.loginTs - DAY;
    if (m.gone || ['love', 'crew'].includes(m.type) || m.conv === this.me?.pubkey) return due;
    if (m.seenMove && m.seenMove !== m.notedMove) due.push('moves');
    if (m.mine || (m.told ?? 0) > 1 || old || this.contact(m.from)?.status === 'blocked') return due;
    const still = m.quiet || !this.settings.receipts, loud = open && !still;
    if (!m.unread && loud) due.push('read'); else if (!m.unread && !m.noted) due.push(still ? 'quiet' : 'noted');
    if (open && !m.told && (m.unread || !loud)) due.push('here');
    return due;
  }
  async #sendReceipts(conv) {
    const [here, read, quiet, noted, moves] = this.#owed(conv), me = this.me.pubkey;
    // Turned off means: the other side learns only “delivered”, “read” goes to my own devices alone.
    for (const m of quiet) { m.quiet = true; await this.#save(m); }
    const tell = async (list, level, target, mark, { tags = [], id = m => m.id } = {}) => {
      for (const part of chunks(list, 100)) {
        const ids = part.map(id);
        if (target === conv || !(this.nearOnly(conv) || this.#stays(target))) await this.#dispatch(target, { kind: RECEIPT, content: String(level), tags: [...(target === conv ? [] : [['c', conv]]), ...tags, ...ids.map(e => ['e', e])] });
        for (const [i, m] of part.entries()) { mark(m, ids[i]); await this.#save(m); }
      }
    };
    await tell(here, 1, conv, m => { m.told = Math.max(m.told ?? 0, 1); }); await tell(read, 2, conv, m => { m.told = 2; });
    await tell(quiet, 2, me, m => { m.noted = true; }, { tags: [['still', '1']] }); await tell(noted, 2, me, m => { m.noted = true; });
    await tell(moves, 2, me, (m, id) => { m.notedMove = id; }, { id: m => m.seenMove });
    await this.#sendStand(conv);
  }
  async #onReceipt(r, conv, via) {
    const quiet = conv === this.me.pubkey;
    if (quiet) { conv = tagValue(r.tags, 'c'); via = undefined; if (!this.conversation(conv)) return; }
    const targets = uniq(tagValues(r.tags, 'e').filter(isHex64)).slice(0, 100), missing = targets.filter(t => !this.msgs.has(t) && !this.ops.has(t));
    const op = { id: r.id, conv, via, kind: RECEIPT, quiet, still: tagValue(r.tags, 'still') === '1', from: r.pubkey, ts: r.created_at, targets: missing, content: r.content === '2' ? '2' : '1' };
    let changed = false, read = false;
    for (const t of targets) {
      const move = quiet && this.ops.get(t), msg = await this.#msg(move?.kind === MOVE ? move.targets[0] : t);
      if (!msg || msg.gone || msg.conv !== conv) continue;
      const { unread } = msg;
      if (move) { msg.seenMove = msg.notedMove = t; this.#turn(msg); } else if (!this.#receipt(msg, op)) continue;
      changed = true; read ||= unread && !msg.unread; await this.#save(msg); this.#emit('message', { message: msg, isNew: false });
    }
    if (missing.length && !this.ops.has(op.id)) { this.ops.set(op.id, op); this.#indexOp(op); await this.store.put('ops', op); }
    await this.#keepStands();
    if (changed) this.#emit('conversations');
    if (read) this.#emit('read', { conv }); // on another of my devices
  }
  // --- How far everyone in a group has read. Receipts go to the whole group, so this is known about messages from others too. ---
  /** { member: time of the newest message they have read }. Only mutual, like the receipts themselves. */
  readers(conv) {
    const g = this.#group(conv), all = this.settings.receipts && g && this.#joined(g) ? this.stands[conv] ?? {} : {};
    return Object.fromEntries(Object.entries(all).filter(([p]) => p !== this.me.pubkey && g.members.some(x => x.pubkey === p) && this.contact(p)?.status !== 'blocked'));
  }
  /** Has this person read the message, as far as the group knows? For large groups, where not every message gets its own receipt. */
  readUpTo(msg, who) { return this.#wide(msg.conv) && (this.stands[msg.conv]?.[who] ?? 0) >= msg.ts; }
  #stand({ conv, ts }, who) {
    if (!this.#group(conv)?.members.some(x => x.pubkey === who) || (this.stands[conv]?.[who] ?? 0) >= ts) return;
    this.stands = { ...this.stands, [conv]: { ...this.stands[conv], [who]: ts } }; this.#standsNew.add(conv);
  }
  async #keepStands() {
    if (!this.#standsNew.size) return;
    const convs = [...this.#standsNew]; this.#standsNew.clear();
    for (const g of Object.keys(this.stands)) if (!this.#group(g)) delete this.stands[g]; // left since then
    await this.#setKv('stands', this.stands); for (const conv of convs) this.#emit('stands', { conv });
  }
  #receipt(msg, { from, content, quiet, still, ts }) {
    const level = Number(content);
    if (level === 2 && !quiet) this.#stand(msg, from);
    if (from === this.me.pubkey) {
      if (msg.mine || ((quiet ? msg.noted : (msg.told ?? 0) >= level) && !(level === 2 && msg.unread))) return false;
      if (still) msg.quiet = true;
      if (quiet) msg.noted = true; else msg.told = Math.max(msg.told ?? 0, level);
      if (level === 2) { msg.unread = false; if (msg.game) this.#turn(msg); } // reading the invite does not mean having seen the latest move
      return true;
    }
    if (!msg.mine) return false;
    // The clock of the other side says when; never before sending and never in the future. The earliest value applies.
    const noted = reachedAt(msg.gotAt?.[from], level === 1 ? [clampTs(ts, msg.ts), 0] : [0, clampTs(ts, msg.ts)]), fresh = String(noted) !== String(msg.gotAt?.[from]);
    if (fresh) msg.gotAt = { ...msg.gotAt, [from]: noted };
    if ((msg.got?.[from] ?? 0) >= level) return fresh;
    msg.got = { ...msg.got, [from]: level };
    if (!this.#group(msg.conv) && msg.status) msg.status = 'sent'; // delivered is delivered
    return true;
  }

  // --- “Typing”: ephemeral, not saved anywhere ---
  /** Call on every keystroke; on = false when the text is empty again. draft = { text, style, tag } only goes along if I let this person read live. */
  typing(conv, on = true, draft = null) {
    const now = Date.now(), last = this.typed.get(conv) ?? 0, c = this.contact(conv);
    if (this.livesTo(conv)) return this.#sendDraft(conv, on ? draft : null);
    if (!this.settings.typing || conv === this.me.pubkey || !this.#small(conv) || (c && !c.met) || this.#group(conv)?.members.some(m => this.contact(m.pubkey)?.status === 'blocked') || (on ? now - last < TYPING_EVERY : now - last > TYPING_SHOWN)) return;
    this.typed.set(conv, on ? now : 0);
    this.#sendLive(conv, TYPING, on ? '1' : '0');
  }
  /** May this person read along while I write? Only with permission, per contact. */
  livesTo(conv) { return this.uses('live') && this.isContact(conv) && !!this.contact(conv).live && this.settings.typing; }
  async setLive(conv, on) {
    if (!on && this.livesTo(conv)) this.#sendDraft(conv, null);
    await this.#change('contacts', conv, { live: !!on });
  }
  /** What the other side is typing right now: { text, style, tag } */
  draft(conv) { return [...(this.typers.get(conv)?.values() ?? [])].find(x => x.draft)?.draft ?? null; }
  /** At most one draft per beat, always the newest. The end goes the same way so that nothing old comes after it. */
  #sendDraft(conv, draft) {
    const x = this.drafts.get(conv) ?? { at: 0, n: 0, timer: 0, shown: false };
    this.drafts.set(conv, x);
    if (!draft && !x.shown && !x.timer) return;
    x.draft = draft;
    x.timer ||= this.#later(() => {
      const { draft: d } = x;
      x.timer = 0;
      if (!d && !x.shown) return;
      x.at = Date.now(); x.n = Math.max(x.n + 1, x.at); x.shown = !!d;
      this.#sendLive(conv, TYPING, JSON.stringify({ n: x.n, ...(d && { text: d.text.slice(-MAX_DRAFT), ...(d.style && { style: d.style }), ...(d.tag && { tag: d.tag }) }) }));
    }, Math.max(0, x.at + (this.near?.has(conv) ? DRAFT_NEAR : DRAFT_EVERY) - Date.now()));
  }
  /** Remember ephemeral things only briefly: they come over several relays, but never again later. */
  #fresh(id) { if (this.#fleeting.has(id)) return false; if (this.#fleeting.size > 500) this.#fleeting.delete(this.#fleeting.values().next().value); this.#fleeting.add(id); return true; }
  /** radio: if there is a Bluetooth connection, it is enough. */
  #sendLive(conv, kind, content, radio = false) {
    const target = this.#channel(conv);
    if (!target) return;
    const { legs, bind, peers } = target, event = this.#sign({ kind, content, tags: [bind] }, conv);
    for (const l of this.#nearTo(conv)) this.near.sendTo(l.link, { t: 'w', e: channel.sealLive(event, this.#nearKey(conv, l)) });
    if (!this.nearOnly(conv) && !(radio && this.near?.has(conv))) for (const { K } of legs) {
      const wrap = channel.sealLive(event, K);
      this.#fresh(wrap.id);
      for (const url of uniq(peers.flatMap(p => this.#relaysOf(p, conv).slice(0, 2)))) this.#relay(url).publish(wrap).catch(() => {});
    }
  }
  #receiveLive(wrap) {
    const route = this.routes.get(tagValue(wrap.tags, 'p'));
    if (!route || route.invite || this.#fleeting.has(wrap.id) || !nostr.hasValidId(wrap)) return;
    this.#fresh(wrap.id);
    if (route.beacon) return void this.#onBeacon(wrap, route, true);
    let e;
    try { e = channel.open(wrap, route.secret); } catch { return; }
    const { group } = route, conv = this.#who(route.conv), from = this.#who(e.pubkey);
    if (![TYPING, PLACE, SIGNAL, ARENA].includes(e.kind) || !this.#small(conv) || Math.abs(e.created_at - nostr.now()) > 600) return;
    if (e.kind === ARENA && !group && this.#who(tagValue(e.tags, 'p')) === (from === conv ? this.me.pubkey : from === this.me.pubkey ? conv : '')) return this.#onArena(conv, from !== conv, e.content);
    if (e.kind === ARENA || (from === this.me.pubkey && !(group && e.kind === SIGNAL))) return;
    if (group ? tagValue(e.tags, 'g') !== conv || !this.#group(conv).members.some(m => m.pubkey === from) || this.contact(from)?.status === 'blocked' : from !== conv || this.#who(tagValue(e.tags, 'p')) !== this.me.pubkey) return;
    if (e.kind === SIGNAL) { const x = group ? this.#aside(from, parse(e.content)) : parse(e.content); return void (x && this.phone.heard(conv, from, x, from === this.me.pubkey)); }
    if (e.kind === PLACE) return this.#finder?.receive(conv, from, parse(e.content));
    if (!this.settings.typing) return;
    if (e.content[0] !== '{') return this.#typer(conv, from, e.content === '1');
    // Live typing: only from contacts and only in one-to-one chats
    const { n, text, style, tag } = parse(e.content), last = this.draftAt.get(from) ?? 0;
    if (group || !this.isContact(from) || !Number.isFinite(n) || (n <= last && last - n < 5000)) return; // came late
    this.draftAt.set(from, n);
    const clean = typeof text === 'string' ? text.slice(0, MAX_DRAFT) : '';
    this.#typer(conv, from, !!clean.trim(), { text: clean, style: cleanStyle(style), tag: typeof tag === 'string' && isTag(tag) ? tag : null });
  }
  #typer(conv, from, on, draft = null) {
    const list = this.typers.get(conv) ?? new Map(), known = list.has(from), wait = draft ? DRAFT_SHOWN : TYPING_SHOWN;
    if (!on && !known) return;
    if (on) { const mine = { draft }; list.set(from, mine); this.#later(() => { if (list.get(from) === mine) this.#typer(conv, from, false); }, wait); } else list.delete(from);
    this.typers.set(conv, list);
    if (known !== on) this.#emit('typing', { conv }); else if (draft) this.#emit('draft', { conv });
  }

  // --- Calls (call.js): the invite is a message, what became of it a lasting note, everything in between ephemeral ---
  /** The phone of this device; rtc is swapped out in tests. */
  get phone() {
    return this.#phone ??= new Phone({
      elsewhere: () => !!this.elsewhere.calling?.(),
      rtc: config => new this.rtc(config), change: () => { this.#emit('call'); if (!this.#phone?.busy) this.#emit('conversations'); },
      servers: () => { const { stun, turn } = this.settings; return [iceUrl(stun, 'stun') && { urls: stun }, iceUrl(turn?.url, 'turn') && { urls: turn.url, username: turn.name ?? '', credential: turn.pass ?? '' }].filter(Boolean); },
      wish: () => ({ lines: this.settings.callLines, squeeze: this.settings.callSqueeze }),
      many: conv => !!this.#group(conv), room: id => { const message = this.message(id); if (message) this.#emit('message', { message, isNew: false }); this.#emit('call'); },
      send: (conv, to, x) => { if (this.me && this.#small(conv)) this.#sendLive(conv, SIGNAL, JSON.stringify(to !== conv && this.#group(conv) ? this.#only(to, x) : x)); },
      invite: async (conv, x) => (await this.#post(conv, { kind: CALL, content: JSON.stringify(x), tags: [] })).id,
      data: (id, x) => this.#billed(id, x),
      note: async (id, x) => { const msg = await this.#msg(id); if (msg && !msg.gone && !msg.deleted) await this.#sendOp(msg, CALLED, JSON.stringify(x), [['e', id]]); },
    });
  }
  rtc = globalThis.RTCPeerConnection;
  /** In a group everyone reads along. What goes to one person is therefore encrypted once more for them; for whom and for which call is also covered by the signature. */
  #only(to, { c, s, t, n, y, ...rest }) { return { c, s, t, n, y, to, z: nostr.encrypt44(JSON.stringify(rest), nostr.conversationKey(this.#sk, to)) }; }
  /** null: not for me. Only joining and leaving count in the open, everything else has to be encrypted for me. */
  #aside(from, { c, s, t, n, y, to, z, j, e, a, v }) {
    if (to === undefined) return ['in', 'bye'].includes(y) ? { c, s, n, y, j, e, a, v } : null;
    if (to !== this.me.pubkey || typeof z !== 'string') return null;
    try { return { ...parse(nostr.decrypt44(z, nostr.conversationKey(this.#sk, from))), c, s, t: String(t), n, y }; } catch { return null; }
  }
  /** Someone was blocked or removed, or I left: then whatever is running ends too. */
  #recheck() {
    const phone = this.#phone, now = new Set([...phone?.busy ? [phone.call.conv] : [], ...[...phone?.rooms.values() ?? []].map(r => r.conv)]);
    for (const conv of now) { const g = this.#group(conv); phone.recheck(conv, who => who === null ? this.#small(conv) : !g || (g.members.some(m => m.pubkey === who) && this.contact(who)?.status !== 'blocked')); }
  }
  /** Data volume of a call on this device, in bytes; only ever added to. */
  async #billed(id, { up, down }) {
    const m = await this.#msg(id);
    if (!m?.call || m.gone || m.deleted) return;
    m.data = { up: Math.round((m.data?.up ?? 0) + up), down: Math.round((m.data?.down ?? 0) + down) };
    await this.#save(m); this.#emit('message', { message: m, isNew: false });
  }
  /** Contacts who have accepted me and can be reached by some path right now, and groups I am in; not the project, which only reads feedback. */
  canCall(conv) {
    if (this.bridge(conv)) return false; // nobody would pick up
    const g = this.#group(conv);
    if (!this.rtc || conv === this.me.pubkey || [conv, this.me.pubkey].includes(PROJECT.pubkey)) return false;
    return g ? this.#small(conv) && g.members.some(m => m.pubkey !== this.me.pubkey && this.contact(m.pubkey)?.status !== 'blocked') : this.isContact(conv) && !!this.contact(conv).met && (!this.nearOnly(conv) || !!this.near?.has(conv));
  }
  async startCall(conv, media, video) {
    if (!this.canCall(conv)) { for (const t of Object.values(media)) t?.stop(); throw new Error('You can only call contacts who have accepted you.'); }
    try { await this.phone.start(conv, media, video); } catch (e) { for (const t of Object.values(media)) t?.stop(); throw e; }
  }
  /** To a group call that is already running */
  async joinCall(id, media, video) {
    const msg = this.message(id);
    try { if (!this.canCall(msg?.conv)) throw new Error('This call is no longer there.'); this.phone.join(id, msg.conv, media, video); } catch (e) { for (const t of Object.values(media)) t?.stop(); throw e; }
    await this.markSeen(id);
  }
  async acceptCall(media) { const { id } = this.phone.call ?? {}; if (this.phone.accept(media)) await this.markSeen(id); else for (const t of Object.values(media)) t?.stop(); }
  #rings(msg, s) { if (!msg.call.how && this.rtc && this.#small(msg.conv) && ![msg.conv, this.me.pubkey].includes(PROJECT.pubkey)) this.phone.invited({ id: msg.id, conv: msg.conv, from: msg.from, ts: msg.ts, video: msg.call.video, s }); }
  /** What became of a call. how: '' open | on accepted | end connected, for secs | lost accepted, never connected | no | busy | none unanswered | same merged into the simultaneous call */
  #called(msg, ops) {
    const all = ops.map(o => ({ ...parse(o.content), from: o.from })), has = s => all.some(x => x.s === s), secs = Math.max(0, ...all.map(x => Number.isSafeInteger(x.secs) ? Math.min(x.secs, 7 * DAY) : 0)), ended = has('end');
    const met = has('on') || all.some(x => x.on === true);
    if (this.#group(msg.conv)) { // people: who took part; no means here that I declined
      const joined = all.filter(x => x.s === 'on' || x.on === true), people = uniq([msg.from, ...joined.map(x => x.from)]);
      const how = has('same') ? 'same' : !people.includes(this.me.pubkey) && all.some(x => x.s === 'no' && x.from === this.me.pubkey) ? 'no' : joined.length && people.length > 1 ? joined.some(x => x.s === 'on') ? 'on' : secs ? 'end' : 'lost' : all.some(x => x.s === 'end' && x.from === msg.from) ? 'none' : '';
      return void (msg.call = { video: msg.call.video, how, secs, people: people.slice(0, 100) });
    }
    msg.call = { video: msg.call.video, how: has('same') ? 'same' : secs || (ended && met) ? secs ? 'end' : 'lost' : met ? 'on' : has('no') ? 'no' : has('busy') ? 'busy' : ended ? 'none' : '', secs };
  }

  // --- Live location (find.js): the invite is a message, the positions are ephemeral ---
  /** { on, watching, until, pace, me, people: [{ id, here, left, pace, lat, lon, acc, at, distance, bearing, heat }], watchers: [id] } */
  find(conv) { return this.#finder?.view(conv) ?? { on: false, watching: false, until: 0, pace: 0, me: null, people: [], watchers: [] }; }
  /** Conversations in which I am sharing my location right now */
  finding() { return this.#finder?.active() ?? []; }
  /** Shares my location for minutes with everyone in the conversation who is also sharing or watching. Sends an invite if none is running here yet. */
  async startFind(conv, minutes) {
    if (!this.canFind(conv)) throw new Error('You can share your live location with contacts and in groups of up to 30 people');
    const now = nostr.now(), until = cleanUntil(now + Math.round(minutes * 60), now, now);
    this.#locator().start(conv, until, this.settings.livePace);
    if (!this.openFind(conv)) await this.#post(conv, { kind: FIND, content: JSON.stringify({ until }), tags: [] });
  }
  /** Watch while someone here has an invite running. The others see that I am watching. */
  watchFind(conv) { const open = this.canFind(conv) && this.openFind(conv); if (open) this.#locator().watch(conv, open.until); }
  unwatchFind(conv) { this.#finder?.unwatch(conv); }
  async setPace(pace) { if (!PACES.includes(pace)) return; await this.setSettings({ livePace: pace }); for (const conv of this.finding()) this.#finder.pace(conv, pace); }
  #locator() {
    const sk = this.#sk, keys = new Map(), key = pubkey => keys.get(pubkey) ?? keys.set(pubkey, nostr.conversationKey(sk, pubkey)).get(pubkey);
    return this.#finder ??= new Finder({
      me: this.me.pubkey, onchange: conv => this.#emit('find', { conv }),
      seal: (pubkey, text) => nostr.encrypt44(text, key(pubkey)), open: (pubkey, text) => nostr.decrypt44(text, key(pubkey)), noise: text => nostr.encrypt44(text, randomBytes(32)),
      slots: conv => this.#channel(conv)?.peers.length ?? 0,
      send: (conv, x) => this.#sendLive(conv, PLACE, JSON.stringify(x)),
      allowed: conv => !this.#small(conv) ? [] : (this.#group(conv)?.members.map(m => m.pubkey) ?? [conv]).filter(p => p !== this.me.pubkey && this.contact(p)?.status !== 'blocked'),
      heat: pubkey => { const all = (this.near?.peers() ?? []).filter(l => l.conv === pubkey).map(l => warmth(this.near.signal(l.id))).filter(x => x !== null); return all.length ? Math.max(...all) : null; },
    });
  }
  canFind(conv) { return conv !== this.me.pubkey && this.#small(conv) && !this.nearOnly(conv); }
  /** The running invite or undefined */
  openFind(conv) { return this.#list(conv).filter(m => m.type === 'find' && !m.deleted && !m.gone && m.until > nostr.now() + 60).sort((a, b) => b.until - a.until)[0]; }
  stopFind(conv) { this.#finder?.stop(conv); }
  /** Stop by button: if nobody else is sharing any more, my invite is over too. */
  async endFind(conv) {
    const alone = !this.find(conv).people.some(p => p.here), open = this.openFind(conv);
    this.stopFind(conv);
    if (alone && open?.mine) await this.#sendOp(open, EDIT, JSON.stringify({ until: nostr.now() }), [['e', open.id]]);
  }
  /** My location { lat, lon, acc } or null; applies to all conversations in which I am sharing. */
  // --- Distance: my rough location (geo.js, region) goes only to contacts for whom I turned it on, and only from this device ---
  sharesArea(pubkey) { return this.isContact(pubkey) && !!this.contact(pubkey)._area; }
  async shareArea(pubkey, on) {
    if (!this.isContact(pubkey) || this.nearOnly(pubkey)) throw new Error('This only works once you’ve exchanged Nostr contacts');
    if (on === this.sharesArea(pubkey)) return;
    await this.#keep('contacts', { ...this.contact(pubkey), _area: on ? { at: 0 } : undefined });
    if (on) await this.#sendArea(pubkey); else await this.#postArea(pubkey, '');
  }
  /** Does the app need my rough location right now? */
  wantsArea() { return !!this.me && this.contacts().some(c => c._area || (this.settings.distance && this.#regionOf(c))); }
  /** Exact location in, only the rough cell is kept. */
  async setArea(fix) {
    if (!isPlace(fix) || !this.wantsArea()) return;
    this.area = { ...region(fix, this.area), land: await landOf(fix).catch(() => ''), place: placeAt(fix, this.settings.places)?.id, at: nostr.now() }; await this.#setKv('area', this.area);
    for (const c of this.contacts()) if (c._area) await this.#sendArea(c.id);
    this.#emit('contacts');
  }
  async #sendArea(pubkey) {
    const row = this.contact(pubkey), { lat, lon, land = '', at } = this.area ?? {}, now = nostr.now(), name = this.#placeName(this.area, true);
    if (!row?._area || !at || (row._area.lat === lat && row._area.lon === lon && row._area.land === land && row._area.name === name && now - row._area.at < (name ? NAME_AGAIN : AREA_AGAIN))) return;
    await this.#keep('contacts', { ...row, _area: { lat, lon, land, name, at: now } });
    await this.#postArea(pubkey, JSON.stringify({ lat, lon, ...(land && { land }), ...(name && { name }) }));
  }
  /** What I call the place where I am; others: only if they may see it */
  #placeName(area, others) { const p = area?.place && this.settings.places.find(p => p.id === area.place); return p && (p.show || !others) ? p.name : undefined; }
  #postArea(conv, content) { return this.#postLatest(conv, AREA, content); }
  async #postLatest(conv, kind, content) {
    for (const [id, e] of this.outbox) if (e.conv === conv && !e.hello && e.event.kind === kind) await this.#drop(id); // outdated
    await this.#dispatch(conv, { kind, content, created_at: this.#introTime() });
  }
  async #onArea({ content, created_at }, conv) {
    const row = this.contact(conv), at = Math.min(created_at, nostr.now() + 60), x = parse(content);
    if (row?.status !== 'contact' || at <= (row._region?.at ?? 0)) return;
    await this.#keep('contacts', { ...row, _region: { at, ...(isPlace(x) && { ...region(x), ...(isLand(x.land) && { land: x.land }), ...(typeof x.name === 'string' && cleanPlaceName(x.name) && { name: cleanPlaceName(x.name) }) }) } });
  }
  /** Roughly where a contact is: { lat, lon, land: code of the country or undefined, name: what they call the place, for a few hours, at } or null. Without argument my own. */
  placeOf(pubkey) {
    const x = pubkey ? this.isContact(pubkey) ? this.#regionOf(this.contact(pubkey)) : null : this.area?.at > nostr.now() - DAY ? this.area : null, name = pubkey ? x?.name : this.#placeName(x);
    return x && { lat: x.lat, lon: x.lon, land: x.land, at: x.at, ...(name && x.at > nostr.now() - NAME_OLD && { name }) };
  }
  #regionOf(row) { return isPlace(row?._region) && row._region.at > nostr.now() - AREA_OLD ? row._region : null; }
  /** null: the person shares nothing with me. distance null: my own location is missing. at: when the person's was taken */
  distanceTo(pubkey) {
    const theirs = this.isContact(pubkey) && this.#regionOf(this.contact(pubkey)), mine = this.area?.at > nostr.now() - DAY && this.wantsArea() ? this.area : null;
    return theirs ? { at: theirs.at, distance: mine ? distance(mine, theirs) : null } : null;
  }

  // --- Online and last seen: one message for everyone ---
  // Each profile has a key of its own for this. A contact gets it once, right after connecting (SEEN: { k, at }, '' = no longer). From then on a single envelope to the address
  // that follows from the key reaches everyone who holds it. Whoever is to lose sight of me (blocked, removed, switched off) keeps the old key, so the others get a new one then.
  /** Do I show this contact when I am here? Unless set differently for this one person, the setting applies. */
  sharesSeen(pubkey) { return this.isContact(pubkey) && (this.contact(pubkey).lastSeen ?? this.settings.online); }
  /** Has the other side turned it on for me? */
  offersSeen(pubkey) { return this.isContact(pubkey) && !!this.contact(pubkey)._seen?.on; }
  /** Seconds, 0 if unknown or if one of the two does not want it */
  lastSeen(pubkey) { const ts = this.sharesSeen(pubkey) && this.offersSeen(pubkey) && Math.max(this.contact(pubkey)._seen.ts ?? 0, this.#online.get(pubkey)?.at ?? 0); return ts > nostr.now() - SEEN_OLD ? ts : 0; }
  /** Is using Accanto right now */
  online(pubkey) { return this.lastSeen(pubkey) > 0 && this.#online.get(pubkey)?.until > Date.now(); }
  async shareSeen(pubkey, on) {
    if (!this.isContact(pubkey) || this.nearOnly(pubkey)) throw new Error('This only works once you’ve exchanged Nostr contacts');
    if (on === this.sharesSeen(pubkey)) return;
    await this.#change('contacts', pubkey, { lastSeen: on }); this.#reroute();
    if (on) return this.#sendKey(pubkey, { ask: !this.contact(pubkey)._seen?.k });
    await this.#hideFrom([pubkey]);
  }
  async #onlineSwitch() {
    this.#reroute();
    if (this.settings.online) for (const { id } of this.contacts()) await this.#sendKey(id, { ask: !this.contact(id)._seen?.k });
    else await this.#hideFrom(this.contacts().filter(c => c._seen?.key !== undefined && !this.sharesSeen(c.id)).map(c => c.id));
  }
  /** They forget my time, and what I send from now on they can no longer open. */
  async #hideFrom(ids) {
    if (!ids.length) return;
    for (const id of ids) { this.#online.delete(id); await this.#keep('contacts', { ...this.contact(id), _seen: { ...this.contact(id)._seen, ts: 0, key: undefined } }); await this.#postLatest(id, SEEN, ''); }
    await this.#newBeacon();
  }
  async #newBeacon() {
    await this.#change('self', ME, { beacon: Math.max(nostr.now(), (this.rows.self.get(ME)?.beacon ?? 0) + 1) });
    for (const { id } of this.contacts()) await this.#sendKey(id);
  }
  get #beacon() { return this.rows.self.get(ME)?.beacon ?? 0; }
  #beaconKey() { return nostr.deriveKey(this.#sk, `accanto/praesenz:${this.#beacon}`); }
  /** ask: I do not have theirs (any more). Otherwise only if they do not have this one yet. */
  async #sendKey(pubkey, { ask, again } = {}) {
    const row = this.contact(pubkey); if (!this.sharesSeen(pubkey) || this.nearOnly(pubkey) || pubkey === PROJECT.pubkey || (!again && !ask && row._seen?.key === this.#beacon)) return;
    await this.#keep('contacts', { ...row, _seen: { ...row._seen, key: this.#beacon } });
    await this.#postLatest(pubkey, SEEN, JSON.stringify({ k: bytesToHex(this.#beaconKey()), ...(this.lastOpen && { at: this.lastOpen }), ...(ask && { ask: true }) }));
    if (this.#here && !ask && !this.#greeting) { this.#greeting = true; this.#later(() => { this.#greeting = false; if (this.#here) this.present().catch(e => console.warn('Online', e.message)); }, 1000); } // the new one should see it too
  }
  #here = false; #greeting = false;
  /** Someone is using the app (again and again while that is so) or has just stopped */
  async present(here = true) {
    if (!this.me) return;
    this.#here = here; await this.#tellRests();
    const to = this.contacts().filter(c => this.sharesSeen(c.id) && !this.nearOnly(c.id) && c.id !== PROJECT.pubkey); if (!to.length) return;
    const at = nostr.now(), told = this.#toldAt ??= (await this.#kv('gemeldet')) ?? 0; await this.#setKv('zuletzt', this.lastOpen = at);
    for (const { id, _seen } of to) await this.#sendKey(id, { ask: !_seen }); // someone from before this existed, or a device that knows nothing yet
    const K = this.#beaconKey(), b = channel.address(K), event = this.#sign({ kind: BEACON, tags: [['b', b]], content: JSON.stringify({ n: Date.now(), ...(here && { on: true }) }), created_at: at });
    const urls = uniq([...to.flatMap(c => this.#relaysOf(c.id).slice(0, 2)), ...this.settings.relays.slice(0, 1)]), out = wrap => { for (const url of urls) this.#relay(url).publish(wrap).catch(() => {}); };
    out(channel.sealLive(event, K));
    // For those who only look later. Leaving counts most, otherwise every few minutes is enough.
    if (at - told >= (here ? SEEN_EVERY : 60)) { await this.#setKv('gemeldet', this.#toldAt = at); out(channel.seal(event, K, Math.min(this.settings.keep || SEEN_DAYS, SEEN_DAYS))); }
  }
  #toldAt = null;
  /** Live ones only matter while someone is looking: in the background they would keep waking the phone. */
  #listenOnline(relay) {
    relay.stopOnline?.(); relay.stopOnline = null;
    const all = this.#calm ? [] : [...this.routes].filter(([, r]) => r.beacon).map(([a]) => a);
    if (all.length) relay.stopOnline = relay.subscribe(chunks(all, ADDRESSES_PER_FILTER).map(p => ({ kinds: [LIVE], '#p': p, limit: 0 })), { onevent: e => this.#receiveLive(e) });
  }
  #onBeacon(wrap, { beacon, secret }, live) {
    let e; try { e = channel.open(wrap, secret); } catch { return; }
    const who = this.#who(e.pubkey), row = this.contact(who), { n, on } = parse(e.content), at = Math.min(e.created_at, nostr.now());
    if (e.kind !== BEACON || tagValue(e.tags, 'b') !== channel.address(secret) || row?._seen?.k !== beacon || !this.sharesSeen(who) || !Number.isSafeInteger(n)) return;
    const old = this.#online.get(who) ?? { n: 0, at: 0, until: 0 }; if (n <= old.n) return;
    const now = { n, at, until: live && on === true && Math.abs(e.created_at - nostr.now()) < 600 ? Date.now() + ONLINE_SHOWN : 0 }, was = old.until > Date.now(); this.#online.set(who, now);
    if (now.until) this.#later(() => { if (this.#online.get(who) === now) this.#gone(who); }, ONLINE_SHOWN + 50);
    if (!now.until) this.#gone(who); else if (!was) this.#emit('seen', { conv: who });
  }
  /** Not here any more: from now on it is “last seen” */
  #gone(who) {
    const row = this.contact(who), at = this.#online.get(who)?.at ?? 0;
    if (row?._seen && at > (row._seen.ts ?? 0)) this.#keep('contacts', { ...row, _seen: { ...row._seen, ts: at } }).catch(e => console.warn('Last seen', e.message));
    this.#emit('seen', { conv: who });
  }
  async #onSeen({ content, created_at }, conv) {
    const row = this.contact(conv), old = row?._seen, stamp = Math.min(created_at, nostr.now() + 60), on = content !== '', { at, k, ask } = parse(content);
    if (row?.status !== 'contact' || stamp <= (old?.stamp ?? 0)) return;
    const next = { ...old, stamp, on, k: on ? isHex64(k) ? k : old?.k : undefined, ts: !on ? 0 : Number.isSafeInteger(at) && at > (old?.ts ?? 0) ? Math.min(at, nostr.now()) : old?.ts ?? 0 };
    if (!on) this.#online.delete(conv);
    await this.#keep('contacts', { ...row, _seen: next }); this.#emit('seen', { conv }); if (next.k !== old?.k) this.#reroute();
    if (on) await this.#sendKey(conv, { again: ask === true });
  }
  /** Another of my devices has already handed it over */
  async #onOwnSeen({ content }, conv) { const row = this.contact(conv); if (row?.status === 'contact' && parse(content).k === bytesToHex(this.#beaconKey())) await this.#keep('contacts', { ...row, _seen: { ...row._seen, key: this.#beacon } }); }

  // --- Urgent: gets through quiet times and absence, only between contacts and only if the other side allows it ---
  /** Whether a contact holds back notifications right now: null or { until: ms, why: '' | 'closed' (never lets urgent ones through) | 'refused' | 'soon', again: ms from when another one is possible } */
  away(pubkey, now = Date.now()) {
    if (!this.isContact(pubkey)) return null;
    const row = this.contact(pubkey), x = row._state, s = this.state(pubkey), hold = s?.hold ? s.until ? s.until * 1000 : Infinity : 0, end = Math.max(hold, restUntil(x?.rest, now)), until = Number.isFinite(end) && end ? Math.max(end, restUntil(x?.rest, end)) : end;
    if (!until) return null;
    const refused = ((row._refusedBy ?? 0) + REFUSED) * 1000, soon = ((row._urged ?? 0) + URGENT_EVERY) * 1000;
    return { until, ...(x?.closed ? { why: 'closed', again: Infinity } : refused > now ? { why: 'refused', again: refused } : soon > now ? { why: 'soon', again: soon } : { why: '', again: 0 }) };
  }
  /** Does it get through here? Checked on this side too: the other app may have been changed. */
  #through(row, ts) { return this.settings.urgent && ts - (row._refused ?? 0) > REFUSED && ts - (row._urgedBy ?? 0) >= URGENT_EVERY; }
  /** “Can’t right now” is still possible: nothing has been answered yet */
  canRefuse(msg) { return !!msg?.urgent && !msg.mine && !msg.deleted && !msg.gone && this.isContact(msg.conv) && msg.ts > nostr.now() - REFUSED && !this.#list(msg.conv).some(x => x.mine && !x.gone && x.ts >= msg.ts); }
  async refuse(id, text) { const msg = await this.recall(id); if (this.canRefuse(msg)) { await this.send(msg.conv, { text, replyTo: id, refused: true }); await this.markRead(msg.conv); } }

  // --- Status: what I am up to, for all contacts. Kind 1037: { s, text, until }, {} = nothing any more. It runs out by itself on both sides. ---
  /** Mine without argument, otherwise that of a contact; null when there is none or it has run out */
  state(pubkey) { return current(pubkey ? this.isContact(pubkey) ? this.contact(pubkey)._state : null : this.rows.self.get(ME)?.state); }
  async setState(state) { this.#skip = this.#planned?.until ?? 0; await this.#putState(state); }
  async #putState(state, auto) {
    const mine = cleanState(state); if (mine && auto) mine.auto = true; await this.#change('self', ME, { state: mine ?? {} }); this.#stateEnds(); this.#emit('state');
    for (const { id } of this.contacts()) await this.#tellState(id);
  }
  /** The status and, because whoever writes should know, when this profile keeps quiet and whether urgent messages still get through */
  #stateCard() { const { quiet, urgent } = this.settings, rest = restsOf(quiet); const { auto, ...state } = this.state() ?? {}; return JSON.stringify({ ...state, ...(rest.length && { rest }), ...(!urgent && { closed: true }) }); }
  async #tellState(conv) { if (!this.nearOnly(conv)) await this.#postLatest(conv, STATE, this.#stateCard()); }
  /** Quiet times changed, here or because the clocks did */
  async #tellRests() {
    const now = JSON.stringify([restsOf(this.settings.quiet), this.settings.urgent]), told = this.rows.self.get(ME)?.rests ?? '[[],true]'; if (now === told) return;
    await this.#change('self', ME, { rests: now });
    for (const { id } of this.contacts()) await this.#tellState(id);
  }
  async #onState({ content, created_at }, conv) {
    const row = this.contact(conv), stamp = Math.min(created_at, nostr.now() + 60); if (row?.status !== 'contact' || stamp <= (row._state?.stamp ?? 0)) return;
    await this.#keep('contacts', { ...row, _state: { ...cleanState(parse(content)), rest: cleanRests(parse(content).rest), closed: parse(content).closed === true, stamp } }); this.#stateEnds(); this.#emit('state', { conv });
  }
  /** Tell everyone who shows a status when the next one runs out. */
  #stateEnds() {
    clearTimeout(this.#stateTimer); this.#timers.delete(this.#stateTimer);
    const ends = [this.rows.self.get(ME)?.state, ...this.contacts().map(c => c._state)].map(x => x?.until ?? 0).filter(ts => ts > nostr.now()); if (!ends.length) return;
    this.#stateTimer = this.#later(() => { this.#stateEnds(); this.#emit('state'); this.#followPlan().catch(e => console.warn('Plan', e.message)); }, Math.min(Math.min(...ends) - Date.now() / 1000 + .5, 86400) * 1000);
  }
  #stateTimer = null; #online = new Map();

  // --- Bridges to awork, Jira, calendars and Personio, see bridge.js. Kind 1050. To the bridge: { mail, feed } about me, { group, project, open } for a group. From it: a card about itself, my busy times, and in groups the project. ---
  /** What this contact offers as a bridge, or null */
  bridge(pubkey) { return this.isContact(pubkey) ? this.contact(pubkey)._bridge ?? null : null; }
  bridges() { return this.contacts().filter(c => c._bridge).map(c => c.id); }
  /** The machines in a group: [{ id, project: { id, name, url } or null }] */
  bridgesIn(conv) { const g = this.#group(conv); return Object.entries(g?._bridges ?? {}).filter(([id]) => g.members.some(m => m.pubkey === id)).map(([id, x]) => ({ id, project: x.project ?? null })); }
  /** Tell the bridge who I am in the other programs. What is left out stays as it is, '' takes it back. */
  async linkMe(pubkey, { mail, feed }) {
    if (!this.bridge(pubkey)) throw new Error('This isn’t a bridge');
    if (mail && !cleanMail(mail)) throw new Error('That isn’t an email address'); if (feed && !cleanFeed(feed)) throw new Error('The calendar address has to start with https://');
    await this.#change('contacts', pubkey, { bridge: true }); // only a bridge I have set up myself may touch my status
    await this.#dispatch(pubkey, { kind: LINK, content: JSON.stringify({ ...(mail !== undefined && { mail: cleanMail(mail) }), ...(feed !== undefined && { feed: feed && cleanFeed(feed) }) }), created_at: this.#introTime() });
  }
  /** project: its id or ''; open: bring in what is still to do there */
  async linkGroup(conv, pubkey, project, open = false) { if (!this.crew.admins(conv).includes(this.me.pubkey)) throw new Error('Only admins can do that'); await this.#dispatch(pubkey, { kind: LINK, content: JSON.stringify({ group: conv, project, open }), created_at: this.#introTime() }); }
  /** As a bridge: to one person or into a group */
  async tellLink(conv, x) { await this.#postLatest(conv, LINK, JSON.stringify(x)); }
  async #onLink({ content, created_at, pubkey: from }, conv, group) {
    const x = parse(content), at = Math.min(created_at, nostr.now() + 60); if (!x || typeof x !== 'object') return;
    if (group) {
      const all = this.#group(conv)._bridges ?? {}; if (at < (all[from]?.at ?? 0)) return;
      await this.#keep('groups', { ...this.#group(conv), _bridges: { ...all, [from]: { at, project: cleanProject(x.project) } } }); return void this.#emit('conversations');
    }
    const row = this.contact(conv), card = cleanCard(x); if (row?.status !== 'contact') return;
    if (!card) return void this.#emit('link', { conv, x });
    if (at < (row._bridge?.at ?? 0)) return;
    await this.#keep('contacts', { ...row, _bridge: { ...card, at } });
    if (row.bridge) { this.#booked = { ...this.#booked, [conv]: cleanBusy(x.busy) }; await this.#setKv('busy', this.#booked); await this.#followPlan(); }
    this.#emit('contacts');
  }
  #booked = {}; #planned = null; #skip = 0; #planTimer = null;
  /** The status follows the calendar, unless I have set one myself or taken this one back. */
  async #followPlan() {
    clearTimeout(this.#planTimer); this.#timers.delete(this.#planTimer); if (!this.me || this.stopped) return;
    const on = this.settings.plan && this.uses('presence'), list = on ? Object.entries(this.#booked).flatMap(([id, x]) => this.bridge(id) && this.contact(id).bridge ? x : []) : [], plan = busyNow(list), now = this.state();
    this.#planned = plan.s ? plan : null;
    if (Number.isFinite(plan.next)) this.#planTimer = this.#later(() => this.#followPlan().catch(e => console.warn('Plan', e.message)), Math.min(plan.next - Date.now() / 1000 + .5, 86400) * 1000);
    if (now && !now.auto) return;
    if (plan.s && plan.until > this.#skip) { if (now?.s !== plan.s || now.until !== plan.until) await this.#putState({ s: plan.s, until: plan.until, hold: plan.s === 'meeting' }, true); }
    else if (now) await this.#putState(null);
  }
  /** Until when (ms) this profile wants no notifications: quiet times and a status that asks for it. 0: it does. */
  hushed(now = Date.now()) {
    if (!this.me) return 0;
    const { hold, until } = this.state() ?? {}, dnd = hold ? until ? until * 1000 : Infinity : 0, end = Math.max(dnd, quietUntil(this.settings.quiet, now));
    return Number.isFinite(end) && end ? Math.max(end, quietUntil(this.settings.quiet, end)) : end;
  }
  setPlace(fix) { this.#finder?.place(fix); }

  // --- Games: the invite is a message, each move a message belonging to it ---
  /** again: id of the finished game this is another round of */
  async invitePlay(conv, game, again) {
    if (!Object.hasOwn(GAMES, game) || !this.isContact(conv)) throw new Error('You can play with your contacts');
    return this.#post(conv, { kind: GAME, content: JSON.stringify({ game }), tags: again ? [['again', again]] : [] });
  }
  // Another round: if both press at the same moment, there are two invites to the same round. Both devices then pick the same one, the other disappears.
  #round(m) { if (m.game && m.again) { if (!this.rounds.has(m.again)) this.rounds.set(m.again, new Set()); this.rounds.get(m.again).add(m.id); } }
  /** The one that counts: the one with more moves, otherwise the smaller id. */
  #chosen(again, conv, game) {
    const moves = x => this.#play(x.id)?.moves.length ?? 0;
    return [...(this.rounds.get(again) ?? [])].map(id => this.message(id)).filter(x => x?.game === game && x.conv === conv).reduce((a, b) => a && (moves(a) - moves(b) || (a.id < b.id ? 1 : -1)) > 0 ? a : b, null);
  }
  #double(m) { return !!m.game && !!m.again && this.#chosen(m.again, m.conv, m.game)?.id !== m.id; }
  /** Id of the game a message was written in, even if that was the one that disappeared */
  playOf(m) { return m.play && (this.game(m.play)?.id ?? m.play); }
  /** The round after this one that is still open, or null; last: the most recent finished one, which the next round follows. */
  #after(id) {
    let last = this.game(id);
    for (let x; last && (x = this.#chosen(last.id, last.conv, last.game));) { last = this.#play(x.id); if (!last.over) return { open: last, last }; }
    return { open: null, last };
  }
  nextRound(id) { return this.#after(id).open; }
  /** Another round: joins the one the other person has already started → id */
  async playAgain(id) {
    const { open, last } = this.#after(id);
    if (!last) throw new Error('You can play with your contacts');
    const msg = open ?? await this.invitePlay(last.conv, last.game, last.id);
    return this.game(msg.id)?.id ?? msg.id;
  }
  /** { id, game, engine, conv, players: [starts, sent the invite], me: 0|1, state, moves, last, news: the last move someone needs to hear of, turn: is it my turn?, over }; null if the game does not exist here. Of a double round always the one that counts. */
  game(id) { const x = this.message(id); return this.#play(x?.game && x.again ? this.#chosen(x.again, x.conv, x.game)?.id : id); }
  #play(id) {
    const msg = this.message(id), engine = Object.hasOwn(GAMES, msg?.game ?? '') ? GAMES[msg.game] : null;
    if (!engine || msg.deleted) return null;
    const ops = this.#opsFor(id).filter(o => o.kind === MOVE && o.conv === msg.conv);
    if (this.games.get(id)?.count !== ops.length) {
      const players = msg.mine ? [msg.conv, msg.from] : [this.me.pubkey, msg.from], me = players.indexOf(this.me.pubkey);
      const now = (engine.live || engine.free ? gather : replay)(engine, id, players, ops.map(o => ({ id: o.id, from: o.from, prev: o.prev, move: o.content, ts: o.ts })));
      this.games.set(id, { count: ops.length, id, game: msg.game, engine, conv: msg.conv, players, me, ...now, news: now.moves.findLast(x => !engine.quiet?.(x.move, x.player === me)), turn: !now.state.over && (engine.due ? engine.due(now.state, me) : now.state.turn === me), over: now.state.over });
    }
    return this.games.get(id);
  }
  /** All games with contacts: first those where it is my turn, then the running ones, then the finished ones, the most recent first in each. */
  plays() {
    const rank = g => g.over ? 2 : g.turn ? 0 : 1, at = g => g.moves.at(-1)?.ts ?? this.message(g.id).ts;
    return [...this.msgs.values()].filter(x => x.game && this.isContact(x.conv) && !this.veiled(x.conv)).filter(x => !this.#double(x)).map(x => this.#play(x.id)).filter(Boolean).sort((a, b) => rank(a) - rank(b) || at(b) - at(a));
  }
  async playMove(id, move) {
    const g = this.game(id), msg = this.message(g?.id);
    if (g && !this.isContact(g.conv)) throw new Error('Accept the request first, then you can play');
    if (!g || (g.over && !g.engine.live) || !((move === RESIGN && !g.engine.live && !g.engine.free) || g.engine.play(g.state, g.me, move) || (g.turn && !g.told && g.engine.tell?.(g.state, move)))) throw new Error('You can’t make that move right now');
    await this.#dispatch(g.conv, { kind: MOVE, content: move, tags: [['e', g.id], ['prev', g.last]], created_at: Math.max(nostr.now(), Math.min(g.moves.at(-1)?.ts ?? msg.ts, nostr.now() + 60) + 1) }, (event, via) => this.#addOp(event, g.conv, via));
    return this.game(id);
  }
  // Real time (match.js): ephemeral like “typing”, only the result is sent as a move.
  /** The playing field of this game or null if there is nothing left to play there. Then match.look(true); on leaving match.look(false). */
  openMatch(id) {
    const g = this.game(id);
    if (!g?.engine.live || g.moves.length || !this.isContact(g.conv)) return null;
    if (this.#match?.id !== id || this.#match.phase === 'zu') {
      this.#closeMatch();
      const conv = () => this.game(id)?.conv, match = this.#match = new Match({
        seat: g.me, near: () => !!this.near?.has(conv()), onchange: what => this.#emit('match', { id, what }),
        send: (x, important) => { const to = conv(); if (to && this.isContact(to)) this.#sendLive(to, ARENA, JSON.stringify({ g: id, ...x }), !important); },
        ondone: (score, lost) => this.#report(id, `ergebnis ${score.join(':')}`, lost ? 0 : CONFIRM),
      });
      match.id = id;
    }
    clearInterval(this.arenaTimer);
    this.arenaTimer = setInterval(() => { const x = this.#match; x?.tick(); if (!x || x.idle) clearInterval(this.arenaTimer); if (x?.idle && x.away) this.#match = null; }, MATCH_TICK);
    this.arenaTimer.unref?.();
    return this.#match;
  }
  #closeMatch() { const x = this.#match; this.#match = null; clearInterval(this.arenaTimer); x?.quit(); }
  /** Is a real-time game running right now? */
  inMatch() { return !!this.#match?.playing; }
  /** Is the other person on the playing field of this game right now? */
  awaits(id) { return Date.now() - (this.#arena.get(id) ?? 0) < PRESENT; }
  /** The loser reports it immediately. The winner does so only if that report does not come or says something else. */
  #report(id, move, wait) {
    const run = () => { const g = this.game(id); if (g && !g.moves.some(x => x.player === g.me || x.move === move)) this.playMove(id, move).catch(e => console.warn('Result', e.message)); };
    wait ? this.#later(run, wait) : run();
  }
  #onArena(conv, mine, content) {
    if (content.length > 400) return;
    const x = parse(content), g = typeof x.g === 'string' && this.msgs.get(x.g)?.conv === conv ? this.#play(x.g) : null;
    if (!g?.engine.live) return;
    const { id } = g;
    if (!mine && !g.over) {
      const was = this.awaits(id), now = !(x.t === 'aus' || (x.t === 'da' && x.w === 1));
      const check = () => this.#later(() => { if (this.awaits(id)) check(); else if (this.#arena.delete(id)) this.#emit('field', { id }); }, PRESENT / 4);
      if (now) { if (!this.#arena.has(id)) check(); this.#arena.set(id, Date.now()); } else this.#arena.set(id, 0);
      if (was !== now) this.#emit('field', { id });
    }
    if (this.#match?.id === id) this.#match.receive(x, mine);
  }
  /** Whether a game is waiting for me follows from its last move alone, not from when that arrived here. */
  #turn(msg) {
    const g = this.#play(msg.id), last = g?.news;
    if (!last) return;
    if (g.over && this.#match?.id === g.id && !['fertig', 'zu'].includes(this.#match.phase)) this.#closeMatch(); // called off or resigned
    msg.active = Math.min(last.ts, nostr.now() + 60);
    if (this.#opsFor(last.id).some(o => o.kind === RECEIPT && o.quiet)) msg.seenMove = msg.notedMove = last.id;
    msg.unread = msg.game && last.player !== g.me && !(g.engine.live && g.moves.some(x => x.player === g.me)) && last.id !== msg.seenMove && last.ts > this.loginTs - DAY;
  }
  /** For hidden things in games: only my own devices can read it. */
  sealForMe(text) { return nostr.encrypt44(text, nostr.deriveKey(this.#sk, 'accanto/spiel')); }
  openForMe(sealed) { try { return nostr.decrypt44(sealed, nostr.deriveKey(this.#sk, 'accanto/spiel')); } catch { return null; } }

  /** air: came over Bluetooth, 1 straight from the sender, 2 passed on by others */
  async #addMessage(signed, conv, mine, status = null, via, air) {
    const r = this.#plain(signed);
    if (this.msgs.has(r.id)) return void await this.#addWay(r.id, via);
    const game = r.kind === GAME ? printable(parse(r.content).game).slice(0, 20) : undefined;
    if (game === '') return;
    const again = game && isHex64(tagValue(r.tags, 'again')) ? tagValue(r.tags, 'again') : undefined;
    const until = r.kind === FIND ? cleanUntil(Number(parse(r.content).until), r.created_at, nostr.now()) : undefined;
    const poll = r.kind === POLL ? cleanPoll(parse(r.content)) : undefined, task = r.kind === TASK ? cleanTask(parse(r.content)) : undefined, meetup = r.kind === MEETUP ? cleanMeetup(parse(r.content)) : undefined, expense = r.kind === EXPENSE ? cleanExpense(parse(r.content), !this.#group(conv)) : undefined; if ([poll, task, meetup, expense].includes(null)) return;
    const text = r.kind === TEXT ? r.content : poll?.title ?? task?.title ?? expense?.title ?? (meetup ? meetupText(meetup) : ''), sort = game ? 'game' : until ? 'find' : r.kind === CALL ? 'call' : poll ? 'poll' : task ? 'task' : meetup ? 'meetup' : expense ? 'expense' : 'text', file = r.kind === FILE ? parseFile(r) : null;
    const msg = {
      id: r.id, conv, from: r.pubkey, mine, ts: Math.min(r.created_at, nostr.now() + 60), kind: file ? 'file' : sort, type: file ? fileType(file.mime) : sort, game, ...(poll && { poll }), ...(task && { task }), ...(meetup && { meetup }), ...(expense && { expense }), ...(again && { again }), until, ...(r.kind === CALL && { call: { video: parse(r.content).video === true } }),
      text: r.kind === FILE && !file ? r.content : text, file, style: styleFromTag(r.tags.find(t => t[0] === 'style')), tags: messageTags(r), replyTo: parseReply(r.tags), ...((r.kind === TEXT || file) && parseAbout(r.tags)), ...((r.kind === TEXT || file) && isHex64(tagValue(r.tags, 'play')) && { play: tagValue(r.tags, 'play') }),
      ...(file && fileType(file.mime) === 'image' && isAlbum(tagValue(r.tags, 'album')) && { album: tagValue(r.tags, 'album') }),
      ...((r.kind === TEXT || r.kind === TASK || file) && r.tags.some(t => t[0] === 'silent') && { silent: true }), ...((r.kind === TEXT || file) && this.isContact(conv) && r.tags.some(t => t[0] === 'urgent') && { urgent: true }), ...(r.kind === TEXT && r.tags.some(t => t[0] === 'refused') && { refused: true }), ...((r.kind === TEXT || file) && r.tags.some(t => t[0] === 'forwarded') && { forwarded: true }), ...(mine && conv === this.me.pubkey && r.tags.some(t => t[0] === 'diary') && { diary: true }),
      ...(r.kind === TEXT && this.#group(conv) && cleanMentions(r.tags).length && { at: cleanMentions(r.tags) }), ...(isMd(r) && { md: true }), links: r.kind === TEXT ? extractLinks(isMd(r) ? withoutCode(text) : text) : [], reactions: {}, editedAt: null, deleted: false, saved: null, status, via, ...(air && !mine && { air }), unread: !mine && r.created_at > this.loginTs - DAY,
    };
    if (this.#recalled(msg)) return void await this.#bury(msg); // already taken back before it arrived
    if ((msg.urgent || msg.refused) && this.isContact(conv)) {
      const row = this.contact(conv), late = field => Math.max(row[field] ?? 0, msg.ts); if (msg.urgent && !mine && this.#through(row, msg.ts)) msg.through = true;
      if (msg.refused || mine || msg.through) await this.#keep('contacts', { ...row, [msg.refused ? mine ? '_refused' : '_refusedBy' : mine ? '_urged' : '_urgedBy']: late(msg.refused ? mine ? '_refused' : '_refusedBy' : mine ? '_urged' : '_urgedBy') });
    }
    this.#insert(msg);
    await this.#save(msg);
    // Receipts that ran ahead are now included.
    await this.#keepStands();
    for (const o of this.#opsFor(msg.id)) if (o.kind === RECEIPT) {
      this.opTargets.get(msg.id).delete(o); o.targets = o.targets.filter(t => t !== msg.id);
      if (o.targets.length) await this.store.put('ops', o); else { this.ops.delete(o.id); await this.store.delete('ops', o.id); }
    }
    if (!mine) { this.#typer(conv, r.pubkey, false); this.#receiptSoon(conv); }
    if (msg.call && !mine) this.#rings(msg, parse(r.content).s);
    this.#emit('message', { message: msg, isNew: true }); this.#emit('conversations');
    return msg;
  }

  // Edits, deletions and reactions can arrive before the original: save first, then fold.
  #indexOp(op) { for (const t of op.targets) { if (!this.opTargets.has(t)) this.opTargets.set(t, new Set()); this.opTargets.get(t).add(op); } }
  #opsFor(id) { return [...(this.opTargets.get(id) ?? [])]; }
  async #addOp(signed, conv, via) {
    const r = this.#plain(signed);
    if (this.ops.has(r.id)) return void await this.#addVia('ops', this.ops.get(r.id), via);
    const targets = tagValues(r.tags, 'e').filter(isHex64);
    if (!targets.length) return;
    const before = kind => this.#opsFor(targets.at(-1)).filter(o => o.kind === kind && o.from === r.pubkey && o.conv === conv);
    let was = []; // times of earlier edits
    const recall = r.kind === DELETE && r.tags.some(t => t[0] === 'recall'); // taken back: the note disappears too
    if (r.kind === DELETE) { if (targets.every(t => this.#opsFor(t).some(o => o.kind === DELETE && o.from === r.pubkey && (o.recall || !recall)))) return; } else if (STACK[r.kind]) { if (before(r.kind).length >= STACK[r.kind] || r.content.length > (r.kind === MOVE ? 3000 : 20_000)) return; } else {
      // Only the latest edit or reaction per person counts; do not even collect older ones. Of older edits only the time stays.
      const newer = (a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1), others = before(r.kind);
      const latest = others.find(o => newer(o, { id: r.id, ts: r.created_at }) > 0);
      if (latest) { if (r.kind === EDIT && latest.content && !editTimes([latest]).includes(r.created_at)) await this.#keepOp(Object.assign(latest, { was: editTimes([latest], [r.created_at]).slice(0, -1) })); return; }
      if (r.kind === EDIT) was = editTimes(others);
      for (const o of others) { this.ops.delete(o.id); this.opTargets.get(targets.at(-1)).delete(o); await this.store.delete('ops', o.id); }
    }
    const op = { id: r.id, conv, via, kind: r.kind, from: r.pubkey, ts: r.created_at, targets: r.kind === DELETE ? targets : targets.slice(-1), content: r.kind === DELETE ? '' : r.kind === REACTION ? r.content.slice(0, 64) : r.content };
    if (r.kind === LABEL) op.tags = messageTags(r);
    if (r.kind === PIN) op.content = PINS.includes(r.content) ? r.content : '';
    if (r.kind === MOVE) op.prev = tagValue(r.tags, 'prev');
    if (recall) op.recall = true;
    if (r.kind === EDIT) Object.assign(op, { style: styleFromTag(r.tags.find(t => t[0] === 'style')), tags: messageTags(r), ...(isMd(r) && { md: true }), ...(was.length && { was }) });
    await this.#keepOp(op);
    if (r.kind === MOVE) this.#typer(conv, r.pubkey, false);
    if (r.kind === CHANGE) { await this.#assigned(op); await this.#rescheduled(op); }
    if (r.kind === CALLED) this.#phone?.noted(op.targets[0], r.pubkey, r.pubkey === this.me.pubkey, parse(op.content));
  }
  async #keepOp(op) {
    this.ops.set(op.id, op); this.#indexOp(op);
    await this.store.put('ops', op);
    // Deleted means deleted: the texts of earlier or late edits disappear too.
    for (const t of op.targets) {
      const own = this.#opsFor(t).filter(o => o.from === op.from);
      if (own.some(o => o.kind === DELETE)) for (const o of own) if (o.kind === EDIT && o.content) { Object.assign(o, { content: '', tags: [], was: undefined }); await this.store.put('ops', o); }
    }
    const affected = new Set(op.targets.flatMap(t => this.msgs.has(t) ? [t] : this.ops.get(t)?.targets ?? []));
    for (const id of affected) {
      const msg = await this.#msg(id);
      if (!msg || msg.gone) continue;
      if (this.#recalled(msg)) { await this.#vanish(msg); continue; }
      const x = msg.file?.x; this.#fold(msg); if (msg.deleted && this.blobs.some(b => b.kept && b.id === x)) await this.#dropBlob(x);
      if (op.kind === MOVE) this.#turn(msg);
      await this.#save(msg);
      if (msg.deleted) for (const o of this.#opsFor(id)) if (STACK[o.kind] && o.kind !== MOVE && o.content) { o.content = ''; await this.store.put('ops', o); }
      this.#emit('message', { message: msg, isNew: false });
      if (msg.poll && [VOTE, OPEN, RULE].includes(op.kind)) this.#tend(id);
      if (msg.kind === 'meetup') this.#plan?.run(); // a reminder may have to move or go
    }
    if (affected.size) this.#emit('conversations');
  }
  #recalled(msg) { return this.#opsFor(msg.id).some(o => o.kind === DELETE && o.recall && o.from === msg.from && o.conv === msg.conv); }
  #fold(msg) {
    const ops = this.#opsFor(msg.id).filter(o => o.conv === msg.conv);
    if (ops.some(o => o.kind === DELETE && o.from === msg.from)) {
      Object.assign(msg, { deleted: true, text: '', file: null, game: undefined, call: undefined, poll: undefined, task: undefined, meetup: undefined, expense: undefined, type: 'text', links: [], reactions: {}, style: null, pin: undefined, tags: msg.tags, editedAt: null, said: undefined, data: undefined, about: undefined });
      return;
    }
    const byTime = (a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1);
    const edit = ops.filter(o => o.kind === EDIT && o.from === msg.from && msg.kind === 'text').sort(byTime).at(-1);
    if (edit) Object.assign(msg, { text: edit.content, style: edit.style, tags: edit.tags, md: edit.md, links: extractLinks(edit.md ? withoutCode(edit.content) : edit.content), editedAt: edit.ts });
    const label = ops.filter(o => o.kind === LABEL && this.contact(o.from)?.status !== 'blocked').sort(byTime).at(-1);
    if (label && NOTED.includes(msg.kind)) msg.tags = uniq([...tagsIn(msg), ...label.tags]).slice(0, 20);
    const pin = ops.filter(o => o.kind === PIN && this.contact(o.from)?.status !== 'blocked').sort(byTime).at(-1); msg.pin = pin?.content || undefined;
    if (msg.task) msg.text = this.taskOf(msg).title; if (msg.meetup) msg.text = meetupText(this.#meetupNow(msg)); if (msg.expense) msg.text = msg.expense.slim ? '' : versions(...this.#expenseOps(msg)).at(-1).x.title;
    if (msg.type === 'find') { const end = ops.filter(o => o.kind === EDIT && o.from === msg.from).sort(byTime).at(-1), until = Number(parse(end?.content ?? '{}').until); if (until > 0) msg.until = Math.min(msg.until, until); }
    if (msg.call) this.#called(msg, ops.filter(o => o.kind === CALLED));
    for (const o of ops) if (o.kind === RECEIPT) this.#receipt(msg, o);
    msg.reactions = {};
    for (const o of ops.filter(o => o.kind === REACTION).sort(byTime)) {
      if (this.#opsFor(o.id).some(d => d.kind === DELETE && d.from === o.from)) continue;
      msg.reactions[o.from] = { '+': '👍', '': '👍', '-': '👎' }[o.content] ?? [...new Intl.Segmenter().segment(o.content)].slice(0, 2).map(s => s.segment).join('').slice(0, 24);
    }
  }

  // --- Sending ---
  /** Anyone who knows me only over Bluetooth sees my throwaway key instead of the account. */
  #sign(template, conv) { return nostr.signEvent(template, this.contact(conv)?._funk?.sk ?? this.#sk); }
  /** Signs, binds to the conversation and delivers. */
  /** own: { key, peers } for something that has to go out over a certain group key */
  async #dispatch(conv, { tags = [], ...template }, onsigned, own) {
    const target = own ? this.#ownWay(conv, own) : this.#channel(conv);
    if (!target) throw new Error('Conversation not found');
    const event = this.#sign({ ...template, tags: [target.bind, ...tags] }, conv);
    if (utf8ToBytes(JSON.stringify(event)).length > 40_000) throw new Error([GROUP, CREW].includes(template.kind) ? 'The group is too big' : 'The message is too long');
    const via = this.contact(conv) ? target.legs.map(l => l.id) : undefined, entry = { id: event.id, conv, event, via, ...(own && { own }) };
    // First the queue, then the display: if the app quits in between, it is still sent and shown at startup.
    await this.#enqueue(entry, () => onsigned?.(event, via));
    return event;
  }
  #ownWay(conv, { key, peers }) { return { legs: [{ id: conv, K: hexToBytes(key), seen: true }], peers, bind: ['g', conv] }; }
  /** step: in which state of the group it was written. Whoever joins later does not get it. */
  async #enqueue(entry, shown) { this.#queued = Date.now(); if (!entry.own && this.#group(entry.conv)) entry.step ??= stepOf(this.#group(entry.conv)).id; log('Mail', () => `${cut(entry.id)} to ${who(entry.conv)}, kind ${entry.hello ? 'hello' : entry.event.kind}, ${this.near?.has(entry.conv) ? 'reachable over Bluetooth' : 'not nearby'}`); this.outbox.set(entry.id, entry); await this.store.put('outbox', entry); await shown?.(); if (!this.outbox.has(entry.id)) return; this.#nearShare(entry).catch(e => console.error('Radio', e)); this.#deliver(entry); this.#packSoon([...this.relayMap.values()].some(r => r.connected) ? PACK : 0); }
  async #drop(id) { this.outbox.delete(id); for (const x of this.#handed) if (x.startsWith(id)) this.#handed.delete(x); await this.store.delete('outbox', id); await this.carry.drop(id); }
  /** Over which paths and to whom something waiting goes; null if the conversation is gone */
  #targetOf(entry) { const era = !entry.own && entry.step && this.#group(entry.conv) ? this.crew.era(entry.conv, entry.step) : null, own = entry.own ?? era; return era === undefined ? null : own ? this.#ownWay(entry.conv, own) : this.#channel(entry.conv); }
  /**
   * One envelope per path for everyone, to at least one relay of each recipient. done remembers “recipient path” so that retries do not store anything twice.
   * Delivered means: over all proven paths, or over any path if none is proven. Unproven ones run alongside until they work or expire.
   */
  async #deliver(entry) {
    if (this.#delivering.has(entry.id) || this.nearOnly(entry.conv)) return; // waiting for Bluetooth, see #nearSend
    if (this.#stays(entry.conv)) { const msg = await this.#msg(entry.id); if (msg && !msg.gone) await this.#setStatus(msg, 'sent'); return; }
    const { hello } = entry, target = this.#targetOf(entry);
    // A hello is done with once the other side already uses the secret, and expires at some point.
    if (!target || (hello && (entry.event.created_at < nostr.now() - FORMER || this.contact(entry.conv)?.keys?.some(k => k.id === hello.key && k.seen)))) return this.#drop(entry.id);
    this.#delivering.add(entry.id);
    const legs = hello ? [{ id: hello.key, relays: hello.relays }] : target.legs, all = hello ? [entry.conv] : uniq([...target.peers, this.me.pubkey]), done = new Set(entry.done);
    const has = (pubkey, leg) => done.has(`${pubkey} ${leg.id}`), open = legs.filter(leg => !all.every(p => has(p, leg))), days = this.#daysOf(entry.event.kind, entry.event.content);
    try {
      await Promise.all(open.map(async leg => {
        const wrap = hello ? channel.sealHello(entry.event, hexToBytes(hello.guest), { pubkey: entry.conv, secret: hello.secret }, days && LASTING_DAYS) : channel.seal(entry.event, leg.K, days), jobs = new Map();
        if (!hello) this.seen.add(wrap.id);
        const publish = url => {
          if (!jobs.has(url)) jobs.set(url, this.#relay(url).publish(wrap).then(r => { if (!r.ok) throw new Error(`${url}: ${r.reason}`); }));
          return jobs.get(url);
        };
        await Promise.all(all.filter(p => !has(p, leg)).map(async pubkey => {
          const urls = pubkey !== this.me.pubkey && leg.relays?.length ? leg.relays : this.#relaysOf(pubkey, entry.conv);
          try { await Promise.any(urls.map(publish)); done.add(`${pubkey} ${leg.id}`); log('Mail', () => `${cut(entry.id)} is on a server for ${pubkey === this.me.pubkey ? 'me' : who(pubkey)}`); } catch (e) { log('Mail', () => `${cut(entry.id)} not accepted by any server`); console.warn('Delivery', e.errors?.map(x => x.message).join('; ')); }
        }));
      }));
    } finally { this.#delivering.delete(entry.id); }
    if (this.stopped || !this.outbox.has(entry.id)) return;
    entry.done = [...done];
    const must = legs.filter(l => l.seen), arrived = p => this.msgs.get(entry.id)?.got?.[p] || (must.length ? must.every(l => has(p, l)) : legs.some(l => has(p, l)));
    const msg = await this.#msg(entry.id);
    if (msg && !msg.gone) {
      const online = [...this.relayMap.values()].some(r => r.connected);
      if (entry.via) await this.#addVia('messages', msg, legs.map(l => l.id)); // including ones added later
      await this.#setStatus(msg, (target.peers.length ? target.peers : all).every(arrived) ? 'sent' : online ? 'failed' : 'pending');
    }
    if (legs.every(leg => all.every(p => has(p, leg)))) { await this.#hold(entry, target.peers); return this.#drop(entry.id); }
    await this.store.put('outbox', entry);
    if (!this.retryPlanned) {
      this.retryPlanned = true;
      this.#later(() => { this.retryPlanned = false; this.retry(); }, this.#retryDelay);
      this.#retryDelay = Math.min(this.#retryDelay * 2, 300_000);
    }
  }
  async #setStatus(msg, status) {
    if (msg.status === status) return;
    msg.status = status; await this.#save(msg);
    this.#emit('message', { message: msg, isNew: false });
  }
  // --- Resending: servers keep envelopes only for a while. If the other side was away that long, the same thing goes out once more shortly before. ---
  /** Remembers what was sent until something newer has come from everyone: anyone who writes or sends a receipt later has picked it up before. */
  async #hold({ id, conv, event, via, hello, step }, peers) {
    if (hello || !HELD.includes(event.kind) || event.created_at < nostr.now() - HELD_MAX) return void await this.#unhold(id);
    const got = this.msgs.get(id)?.got ?? {}, before = this.held.get(id)?.left, left = peers.filter(p => !got[p] && (!before || before.includes(p))), row = { id, conv, event, via, at: nostr.now(), left, ...(step && { step }) };
    if (!left.length) return void await this.#unhold(id);
    this.held.set(id, row); await this.store.put('held', row);
  }
  async #unhold(id) { if (this.held.delete(id)) await this.store.delete('held', id); }
  async #reached(conv, from, at) {
    for (const x of this.held.values()) if (x.conv === conv && x.event.created_at < at && x.left.includes(from)) {
      x.left = x.left.filter(p => p !== from);
      if (x.left.length) await this.store.put('held', x); else await this.#unhold(x.id);
    }
  }
  #resend() {
    const before = nostr.now() - (Math.min(this.settings.keep || 30, 30) - 1) * DAY;
    for (const { id, conv, event, via, at, left, step } of [...this.held.values()]) if (at < before && !this.outbox.has(id)) {
      const target = this.#channel(conv);
      if (!target) { this.#unhold(id).catch(() => {}); continue; }
      log('Mail', () => `${cut(id)} not picked up yet, sending again`);
      const others = [this.me.pubkey, ...target.peers.filter(p => !left.includes(p))], entry = { id, conv, event, via, step, done: target.legs.flatMap(l => others.map(p => `${p} ${l.id}`)) };
      this.#enqueue(entry).catch(e => console.warn('Resend', e.message));
    }
  }

  // --- Planned messages, see planned.js ---
  #plan = null;
  async #openPlan() {
    this.#plan = await new Planned({
      store: this.store, now: nostr.now, later: (fn, ms) => this.#later(fn, ms), me: () => this.me?.pubkey,
      exists: conv => conv === this.me?.pubkey || this.isContact(conv) || this.#joined(this.#group(conv)),
      send: ({ conv, clock, ...x }) => this.send(conv, { ...x, planned: true, diary: !!clock }),
      sent: async row => { await this.#load(row.conv); return this.#list(row.conv).some(m => m.mine && !m.gone && m.text === row.text && m.ts >= row.begun - 5); },
      remove: id => this.remove(id, { everyone: true, trace: false }), meets: id => this.#meets(id), wrote: day => this.diary().some(x => x.day === day), changed: x => this.#emit('planned', x),
    }).load();
    this.#later(() => this.#plan?.run(), 300); // the relays should be there first
  }
  /** [{ id, conv, at, text, silent, late, failed, … }], the next one first; all without conv */
  planned(conv) { return this.#plan?.list(conv) ?? []; }
  /** What goes out by itself, including the diary reminder (with clock) */
  dues() { return this.#plan?.next() ?? []; }
  /** fields: as for send, plus at in seconds */
  plan(conv, fields) { return this.#plan.add(conv, fields); }
  /** Remind me of a meetup, in my notes. The reminder moves along with it and goes when it is called off. at 0: no more */
  remindMeetup(id, at) { return this.#plan.attach(id, at); }
  /** When I will be reminded, or 0 */
  reminderOf(id) { return this.#plan?.attached(id)?.at ?? 0; }
  /** changes: { at, text, silent } */
  replan(id, changes) { return this.#plan.change(id, changes); }
  unplan(id) { return this.#plan.drop(id); }
  sendPlanned(id) { return this.#plan.now(id); }
  /** '21:00' or '': a daily reminder in the notes to self if there is nothing in the diary yet */
  get diaryClock() { return this.#plan?.clock ?? ''; }
  remindDiary(clock, text) { return this.#plan.remind(clock, text); }

  // --- Sync of own devices after a long break, see sync.js ---
  /** Always there, so that pages can ask it right after signing in; it starts in #openSync. */
  #openRescue() {
    const friends = () => this.contacts().filter(c => !this.nearOnly(c.id) && c.id !== PROJECT.pubkey && !this.bridge(c.id) && !!this.#channel(c.id));
    return new Rescue({
      sk: () => this.#sk, name: () => this.me.name, since: () => this.loginTs, now: nostr.now, later: (fn, ms) => this.#later(fn, ms), alone: () => !this.devices, contacts: friends, contact: id => this.isContact(id) ? this.contact(id) : undefined,
      plan: () => this.rows.self.get(ME)?.rescue ?? null, setPlan: rescue => this.#change('self', ME, { rescue }), mark: (id, fields, ts) => this.#change('contacts', id, fields, { ts }), keep: (id, fields) => this.#keep('contacts', { ...this.contact(id), ...fields }),
      send: (id, x) => this.#dispatch(id, { kind: RESCUE, content: JSON.stringify(x), created_at: this.#introTime() }), invite: async id => this.inviteCode(this.asked(id)?.id ?? await this.#invite({ for: id })),
      relay: url => this.#wire(url), relays: () => this.defaults.relays, get: k => this.#kv(k), set: (k, v) => this.#setKv(k, v), emit: (what, detail) => this.#emit('rescue', { what, ...detail }),
    });
  }
  async #openSync() {
    await this.#openPlan();
    const send = (kind, x) => this.#dispatch(this.me.pubkey, { kind, content: JSON.stringify(x), created_at: nostr.now() });
    const live = () => [...this.relayMap.values()].filter(r => this.#live(r));
    this.sync = await new Sync({
      store: this.store, now: nostr.now, later: (fn, ms) => this.#later(fn, ms), get: k => this.#kv(k), set: (k, v) => this.#setKv(k, v), on: () => !!this.me && this.devices && !this.stopped,
      ready: patient => { const all = live(), done = all.filter(r => r.synced && (!this.devices || this.#desk(r, this.#vault).loaded)); return done.length > 0 && (patient || done.length === all.length); },
      ask: x => send(ASK, x), give: x => send(GIVE, x),
      upload: async bytes => { const { data, key, nonce } = await blossom.encryptFile(bytes), { url, hash } = await blossom.upload(this.fileServers(), data, this.#signFor); return { url, x: hash, key, nonce }; },
      download: file => { if (!blossom.safeUrl(file.url) || !isHex64(file.x)) throw new Error('incomplete'); return blossom.download(file); },
      remove: ({ url, x }) => blossom.removeBlob(url, x, this.#signFor(x)).catch(() => {}),
      wants: ({ id, conv, type, took }) => !took && !['love', 'crew'].includes(type) && !this.outbox.has(id) && (conv === this.me.pubkey || !!this.#group(conv) || (this.isContact(conv) && !this.nearOnly(conv))),
      take: (table, row) => this.#adopt(table, row), changed: (what, detail) => this.#emit('sync', { what, ...detail }),
    }, this.where).load();
    await this.rescue.load();
    const beat = () => { this.sync?.meet(); this.#later(beat, 3600_000); }; // if the app runs for days on end, it was not away
    this.#later(beat, 3600_000);
  }
  /** A row from another own device. true if it was missing here. */
  async #adopt(table, raw) {
    const row = backup.check(table, raw);
    if (!row || row.gone || row.took || (row.conv !== this.me.pubkey && !this.#group(row.conv) && (!this.isContact(row.conv) || this.nearOnly(row.conv)))) return false;
    if (table === 'ops') {
      if (this.ops.has(row.id)) return false;
      await this.#keepOp(row); return true;
    }
    const known = this.msgs.has(row.id) && await this.#msg(row.id);
    if (known) {
      if (known.gone) return false;
      const { unread } = known, before = JSON.stringify([known.unread, known.got, known.gotAt, known.told, known.noted, known.quiet]);
      if (row.quiet) known.quiet = true; // read quietly over there: otherwise this device would give it away
      if (!row.unread) known.unread = false;
      for (const [p, level] of Object.entries(row.got ?? {})) if ((known.got?.[p] ?? 0) < level) known.got = { ...known.got, [p]: level };
      for (const [p, at] of Object.entries(row.gotAt ?? {})) known.gotAt = { ...known.gotAt, [p]: reachedAt(known.gotAt?.[p], at) };
      known.told = Math.max(known.told ?? 0, row.told ?? 0) || undefined; known.noted ||= row.noted;
      if (known.expense && row.expense) { const now = freshest(known.expense, row.expense); if (now !== known.expense) { known.expense = now; this.#fold(known); await this.#save(known); this.#emit('message', { message: known, isNew: false }); } }
      if (JSON.stringify([known.unread, known.got, known.gotAt, known.told, known.noted, known.quiet]) !== before) { await this.#save(known); this.#emit('message', { message: known, isNew: false }); this.#emit('conversations'); if (unread && !known.unread) this.#emit('read', { conv: known.conv }); }
      return false;
    }
    const { way, marks, ...msg } = row;
    msg.status = null; // not sent from this device
    if (msg.ts > nostr.now() - 14 * DAY) { delete msg.moved; msg.saved = null; } // Newer ones go into the gallery here too, older ones load only when viewed
    if (this.#recalled(msg)) { await this.#bury(msg); return false; }
    this.#insert(msg);
    await this.#save(msg);
    this.#emit('message', { message: msg, isNew: true, late: true }); this.#emit('conversations');
    return true;
  }
  #insert(msg) {
    this.msgs.set(msg.id, msg); this.#round(msg);
    const list = this.#list(msg.conv); let i = list.length;
    while (i && list[i - 1].ts > msg.ts) i--;
    list.splice(i, 0, msg);
    if (list.length > RECENT + SPARE) this.#restSoon(5000);
    this.#fold(msg); this.#turn(msg);
  }
  retry() { this.#uploadLate(); for (const entry of this.outbox.values()) this.#deliver(entry); }

  // Timestamps only have seconds and clocks differ: new messages still always come after what is already visible.
  #nextTs(conv) { const last = this.#list(conv).at(-1); return Math.max(nostr.now(), last ? last.ts + 1 : 0); }
  /** Whom I can mention in a group: { id, name: what they call themselves }; everyone: the word for all, in the language of the app */
  get everyone() { return 'everyone'; }
  people(conv) { const g = this.#group(conv); return g ? [...this.#others(g).map(id => ({ id, name: this.theirName(id) })).filter(p => p.name), { id: 'all', name: this.everyone }] : []; }
  /** Does this message mean me? named: by name, not just as one of all */
  calls(msg, named) { return !msg.mine && !!msg.at?.some(p => p.id === this.me.pubkey || (!named && p.id === 'all')); }
  /** about: entry from “What I love” that this is about: { title, topic }; play: id of the game it was written in */
  async #post(conv, { kind, content, tags, replyTo, thread, hashtags = [], play, about, silent, urgent, forwarded, planned }) {
    const all = [...tags, ...(silent ? [['silent', '1']] : []), ...(urgent && !silent && this.isContact(conv) ? [['urgent', '1']] : []), ...(forwarded ? [['forwarded', '1']] : []), ...(play ? [['play', play]] : [])], [item] = about ? cleanLikes([about]) : [];
    if (item) all.push(['love', item.title, item.topic.id, item.topic.text]);
    if (kind === TEXT && this.#group(conv)) for (const { id, name } of mentions(tags.includes(MD) ? withoutCode(content) : content, this.people(conv))) all.push(['at', id, name]);
    if (replyTo) all.push(['e', replyTo, '', 'reply']);
    for (const t of uniq([...(kind === TEXT ? extractTags(tags.includes(MD) ? withoutCode(content) : content) : []), ...(thread ? [cleanTag(thread)] : []), ...hashtags.map(cleanTag)])) all.push(['t', t]);
    let msg;
    await this.#dispatch(conv, { kind, content, tags: all, created_at: this.#nextTs(conv) }, async (event, via) => { msg = await this.#addMessage(event, conv, true, 'pending', via); });
    if (!planned) await this.markRead(conv, thread && cleanTag(thread), play); // sent by itself: nobody has read anything there
    return msg;
  }
  /** md: formatted, see markdown.js; silent: arrives without a sound; forwarded: forwarded, nobody says from whom; planned: went out by itself; diary: diary reminder */
  send(convId, { text, style, md, replyTo, thread, play, about, silent, urgent, refused, forwarded, planned, diary }) {
    if (this.livesTo(convId) && !planned) this.#sendDraft(convId, null); // the draft is now a message
    const tag = styleToTag(cleanStyle(style));
    return this.#post(convId, { kind: TEXT, content: text, tags: [...(tag ? [tag] : []), ...(md ? [MD] : []), ...(diary ? [['diary', '1']] : []), ...(refused ? [['refused', '1']] : [])], replyTo, thread, play, about, silent, urgent, forwarded, planned });
  }
  #signFor = hash => { const key = nostr.deriveKey(this.#sk, `blossom:${hash}`), pass = this.teams.pass(hash); return e => nostr.signEvent({ ...e, tags: [...e.tags, ...pass] }, key); };
  /** Where files go: the team's own servers if it has any, otherwise the ones from the settings */
  fileServers() { return this.teams.files()?.urls ?? this.settings.blossom; }
  /** album: common mark of pictures sent together (album.js); saved: reference if exactly this file is already in the gallery; hashtags: further threads it belongs to, from the text written along with it */
  async sendFile(convId, { bytes, mime, name, w, h, duration, waveform, replyTo, thread, hashtags, play, about, silent, urgent, forwarded, album, saved: there }, onProgress) {
    if (!this.#channel(convId)) throw new Error('Conversation not found');
    const enc = await blossom.sealFile({ file: bytes }), { hash } = enc, servers = this.fileServers(), image = /^image\//.test(mime) && { bytes, mime, key: enc.key, nonce: enc.nonce, saved: there }, url = await this.#putFile(convId, enc.data, hash, onProgress, image);
    const tags = [['file-type', mime || 'application/octet-stream'], ['encryption-algorithm', 'aes-gcm'], ['decryption-key', enc.key], ['decryption-nonce', enc.nonce], ['x', hash], ['ox', enc.ox], ['size', String(blossom.lengthOf(bytes))]];
    // If the file only gets to a server later, it is not yet certain which one.
    if (this.blobs.some(b => b.id === hash && (b.late || b.only || b.mine))) for (const s of servers.slice(1, 5)) tags.push(['fallback', `${s}/${hash}`]);
    if (name) tags.push(['name', name]);
    if (w && h) tags.push(['dim', `${w}x${h}`]);
    if (duration) tags.push(['duration', String(duration)]);
    if (waveform?.length) tags.push(['waveform', waveform.join(' ')]);
    if (isAlbum(album)) tags.push(['album', album]);
    const msg = await this.#post(convId, { kind: FILE, content: url, tags, replyTo, thread, hashtags, play, about, silent, urgent, forwarded }), saved = there ?? this.blobs.find(b => b.id === hash)?.saved;
    if (saved) await this.setSaved(msg.id, saved);
    return msg;
  }

  /** Edits, deletions and reactions go to all members as a message of their own. */
  async #sendOp(msg, kind, content, tags, after = 0) {
    const lastOp = Math.max(0, ...this.#opsFor(msg.id).filter(o => o.from === this.me.pubkey).map(o => o.ts));
    await this.#dispatch(msg.conv, { kind, content, tags, created_at: Math.max(nostr.now(), lastOp + 1, after) }, (event, via) => this.#addOp(event, msg.conv, via));
  }
  async edit(id, { text, style, md }) {
    await this.#msg(id); const msg = this.message(id);
    if (!msg?.mine || msg.kind !== 'text' || msg.deleted) throw new Error('This message can’t be edited');
    const inline = tagsIn(msg), styleTag = styleToTag(cleanStyle(style));
    const tags = uniq([...extractTags(md ? withoutCode(text) : text), ...msg.tags.filter(t => !inline.includes(t))]); // the message keeps its thread
    await this.#sendOp(msg, EDIT, text, [['e', id], ...(styleTag ? [styleTag] : []), ...(md ? [MD] : []), ...tags.map(t => ['t', t])]);
  }
  /** Tag messages afterwards, also those from others. Each time the whole list is sent and the newest one counts; what is in the text stays. */
  async tag(ids, { add = [], remove = [] }) {
    for (const id of ids) {
      await this.#msg(id); const msg = this.message(id);
      if (!msg || msg.deleted || !NOTED.includes(msg.kind)) continue;
      const inline = tagsIn(msg), gone = remove.map(cleanTag), had = msg.tags.filter(x => !inline.includes(x));
      const tags = uniq([...had.filter(x => !gone.includes(x)), ...add.map(cleanTag).filter(x => isTag(x) && !inline.includes(x))]).slice(0, 20 - inline.length);
      if (tags.length === had.length && tags.every(x => had.includes(x))) continue;
      const last = Math.max(0, ...this.#opsFor(id).filter(o => o.kind === LABEL).map(o => o.ts)); // the newest wins, whoever it came from
      await this.#sendOp(msg, LABEL, '', [['e', id], ...tags.map(x => ['t', x])], last + 1);
    }
  }
  /** Pin a message or record it as a decision, '' takes it off the list; everyone in the chat may, the newest counts. */
  async pin(id, what) {
    await this.#msg(id); const msg = this.message(id);
    if (!msg || msg.deleted || !NOTED.includes(msg.kind) || (msg.pin ?? '') === what || (what && !PINS.includes(what))) return;
    await this.#sendOp(msg, PIN, what, [['e', id]], Math.max(0, ...this.#opsFor(id).filter(o => o.kind === PIN).map(o => o.ts)) + 1);
  }
  /** Everything pinned in one chat or in all of them, the newest first: [{ msg, what, by, ts }] */
  async pinned(conv) {
    const last = new Map(); for (const o of this.ops.values()) if (o.kind === PIN && (!conv || o.conv === conv) && this.contact(o.from)?.status !== 'blocked') { const x = last.get(o.targets[0]); if (!x || o.ts > x.ts || (o.ts === x.ts && o.id > x.id)) last.set(o.targets[0], o); }
    const out = [];
    for (const o of [...last.values()].filter(o => o.content).sort((a, b) => b.ts - a.ts)) { const msg = await this.recall(o.targets[0]); if (msg && !msg.deleted && msg.conv === o.conv && !this.veiled(msg.conv) && this.conversation(msg.conv)?.accepted) out.push({ msg, what: o.content, by: o.from, ts: o.ts }); }
    return out;
  }
  // --- Polls and poker, see poll.js ---
  polls = new Polls({
    me: () => this.me?.pubkey, now: nostr.now, later: (fn, ms) => this.#later(fn, ms), msg: id => this.recall(id), people: conv => this.voters(conv),
    ops: id => { const all = this.#opsFor(id), of = kind => all.filter(o => o.kind === kind && o.content); return { votes: of(VOTE), opens: of(OPEN), rules: of(RULE) }; },
    mine: () => uniq([...this.ops.values()].filter(o => o.kind === VOTE && o.from === this.me?.pubkey).map(o => o.targets[0]).concat([...this.msgs.values()].filter(m => m.poll?.hidden && m.mine).map(m => m.id))),
    post: (conv, poll, thread) => this.#post(conv, { kind: POLL, content: JSON.stringify(poll), tags: [], thread }),
    vote: (msg, x) => this.#sendOp(msg, VOTE, x, [['e', msg.id]]), open: (msg, x) => this.#sendOp(msg, OPEN, x, [['e', msg.id]]), rule: (msg, x) => this.#sendOp(msg, RULE, x, [['e', msg.id]]),
    seal: text => this.sealForMe(text), unseal: sealed => this.openForMe(sealed), changed: id => { const message = this.message(id); if (message) this.#emit('message', { message, isNew: false }); },
    done: async (msg, pick) => { if (pick === undefined) return; if (msg.poll.kind === 'decide') await this.pin(msg.id, 'decision'); else if (msg.poll.task) await this.changeTask(msg.poll.task, { size: [msg.poll.options[pick], msg.poll.unit].filter(Boolean).join(' ') }); },
  });
  /** Everyone who can vote or take on a task in this chat */
  voters(conv) { const machines = this.bridgesIn(conv).map(b => b.id); return this.#group(conv)?.members.map(m => m.pubkey).filter(p => !machines.includes(p)) ?? uniq([this.me.pubkey, conv]); }
  #tend(id) { this.#later(() => this.polls.tend(id).catch(e => console.warn('Poll', e.message)), 60); }

  // --- Shared tasks, see task.js ---
  /** As it stands now. Whoever is no longer in the chat no longer looks after it. */
  taskOf(msg) { const x = foldTask(msg.task, this.#opsFor(msg.id).filter(o => o.kind === CHANGE && o.conv === msg.conv).map(o => ({ id: o.id, from: o.from, ts: o.ts, x: cleanChange(parse(o.content)) }))); return x.who && !this.voters(msg.conv).includes(x.who) ? { ...x, who: '' } : x; }
  /** Of one chat or of all: [{ id, conv, from, ts, task }], open ones first and by day, the ones done last with the newest first */
  tasks(conv) {
    const all = (conv ? this.#list(conv) : [...this.byConv.values()].flat()).filter(m => m.task && !m.deleted && !m.gone && !this.veiled(m.conv) && this.conversation(m.conv)?.accepted && this.contact(m.from)?.status !== 'blocked').map(m => ({ id: m.id, conv: m.conv, from: m.from, ts: m.ts, task: this.taskOf(m) }));
    return [...all.filter(x => !x.task.done).sort(byDue), ...all.filter(x => x.task.done).sort((a, b) => (b.task.doneAt ?? 0) - (a.task.doneAt ?? 0))];
  }
  addSharedTask(conv, x, { thread, replyTo, silent } = {}) { const { done, ...task } = cleanTask(x) ?? {}; if (!task.title) throw new Error('Write down what needs doing'); return this.#post(conv, { kind: TASK, content: JSON.stringify(task), tags: [], thread, replyTo, silent }); }
  async changeTask(id, x) {
    const msg = await this.recall(id); if (!msg?.task) throw new Error('Message not available');
    const now = this.taskOf(msg), change = Object.fromEntries(Object.entries(cleanChange(x)).filter(([k, v]) => v !== (now[k] ?? ''))); if (!Object.keys(change).length) return;
    await this.#sendOp(msg, CHANGE, JSON.stringify(change), [['e', id]], (now.changed ?? 0) + 1);
  }
  async #assigned(op) {
    if (op.from === this.me.pubkey || cleanChange(parse(op.content)).who !== this.me.pubkey || op.ts < nostr.now() - DAY) return;
    const message = await this.recall(op.targets[0]); if (message?.task && !message.deleted && this.taskOf(message).who === this.me.pubkey) this.#emit('assigned', { message, by: op.from });
  }
  // --- Meetups, see meetup.js: answers travel like those to a poll, changes like those to a task ---
  #meetupNow(msg) { return foldMeetup(msg.meetup, this.#opsFor(msg.id).filter(o => o.kind === CHANGE && o.conv === msg.conv && o.from === msg.from).map(o => ({ id: o.id, ts: o.ts, x: cleanMeetupChange(parse(o.content)) }))); }
  #repliesTo(msg, x = this.#meetupNow(msg)) { return replies(x, msg.from, this.#opsFor(msg.id).filter(o => o.kind === VOTE && o.conv === msg.conv).map(o => ({ id: o.id, from: o.from, ts: o.ts, a: parse(o.content).a })), this.voters(msg.conv)); }
  /** As it stands: { id, conv, title, when, place, note, off, dates: [{ at, end, who: [[can’t], [maybe], [coming]] }], set: only one date left, mine: { start: level } or null, left: no answer yet, host, over, open, coming }; null if it is not one or is not awake */
  meetupOf(msg) {
    if (!msg?.meetup || msg.deleted || !this.me) return null;
    const x = this.#meetupNow(msg), all = this.#repliesTo(msg, x), me = this.me.pubkey, mine = all.get(me) ?? null, over = overAt(x) <= nostr.now(), set = x.when.length === 1, off = !!x.off;
    return { id: msg.id, conv: msg.conv, from: msg.from, title: x.title, when: x.when, place: x.place, note: x.note, off, over, set, mine, host: msg.from === me, open: !off && !over, coming: set && !off && mine?.[x.when[0].at] === YES,
      dates: x.when.map(d => ({ ...d, who: [0, 1, 2].map(level => [...all].filter(([, a]) => a[d.at] === level).map(([who]) => who)) })), left: this.voters(msg.conv).filter(p => !all.has(p)) };
  }
  /** What I have agreed to and what is still to come, in one chat or in all, the next one first */
  meetups(conv) {
    return (conv ? this.#list(conv) : [...this.byConv.values()].flat()).filter(m => m.meetup && !m.deleted && !m.gone && !this.veiled(m.conv) && this.conversation(m.conv)?.accepted).map(m => this.meetupOf(m)).filter(x => x.coming && !x.over).sort((a, b) => a.when[0].at - b.when[0].at);
  }
  #dated(x) { if (x.when.some(d => d.at <= nostr.now())) throw new Error('That time has already passed'); return x; }
  async suggestMeetup(conv, x, { thread, replyTo } = {}) { const meetup = cleanMeetup(x); if (!meetup) throw new Error('Something is still missing'); return this.#post(conv, { kind: MEETUP, content: JSON.stringify(this.#dated(meetup)), tags: [], thread, replyTo }); }
  async #meetup(id, host) { const msg = await this.recall(id), x = this.meetupOf(msg); if (!x || (host && !x.host)) throw new Error('Message not available'); return { msg, x }; }
  /** Only what is different goes out. Leaving a single date settles it. */
  async changeMeetup(id, fields) {
    const { msg, x } = await this.#meetup(id, true), change = Object.fromEntries(Object.entries(cleanMeetupChange(fields)).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(x[k]))); if (!Object.keys(change).length) return;
    if (change.when && !change.when.every(d => x.when.some(o => o.at === d.at))) this.#dated(change);
    await this.#sendOp(msg, CHANGE, JSON.stringify(change), [['e', id]]);
  }
  /** levels: { start: NO, MAYBE or YES }, added to what I have answered so far */
  async answerMeetup(id, levels) {
    const { msg, x } = await this.#meetup(id); if (!x.open) throw new Error('It’s over');
    await this.#sendOp(msg, VOTE, JSON.stringify({ r: 1, a: Object.fromEntries(Object.entries({ ...x.mine, ...levels }).filter(([at]) => x.when.some(d => d.at === Number(at)))) }), [['e', id]]);
  }
  /** Whoever suggested it has settled, moved or called it off */
  async #rescheduled(op) {
    const x = cleanMeetupChange(parse(op.content)); if (op.from === this.me.pubkey || !(x.when || x.off || 'place' in x) || op.ts < nostr.now() - DAY) return;
    const message = await this.recall(op.targets[0]), now = this.meetupOf(message); if (!now || now.over || op.from !== message.from || (!x.when && now.mine && !Object.values(now.mine).some(Boolean))) return; // whoever can’t come does not need to hear where it is
    this.#emit('rescheduled', { message });
  }
  /** What a reminder says; the app adds date and place in its language */
  meetupLine(x) { return x.title; }
  /** For a reminder: when it starts and what to say; null: nothing to remind of any more */
  #meets(id) { const msg = this.message(id), x = msg && this.conversation(msg.conv) && this.meetupOf(msg), [{ at }] = x?.when ?? [{}]; return !x?.open || !x.set || !x.mine?.[at] ? null : { start: at, text: this.meetupLine(x) }; }
  // --- Shared expenses, see expense.js ---
  /** What versions() and handedOver() work with: as it was entered, and every change by the same person */
  #expenseOps(msg) { const pair = !this.#group(msg.conv); return [msg.expense, msg.ts, this.#opsFor(msg.id).filter(o => o.kind === CHANGE && o.conv === msg.conv && o.from === msg.from).map(o => ({ id: o.id, ts: o.ts, x: cleanExpense(parse(o.content), pair) }))]; }
  /** As it stands: { id, conv, from, ts, mine, slim, title, sum, cur, by, day, back, off, fixed: { person: own share }, shares: [[person, amount]], steps: all it has been, the newest last }; null if it is not one or is not awake */
  expenseOf(msg) {
    if (!msg?.expense || msg.deleted || !this.me) return null;
    const me = this.me.pubkey, who = { [FROM]: msg.from, [TO]: msg.from === me ? msg.conv : me }, at = p => who[p] ?? p;
    const steps = versions(...this.#expenseOps(msg)).map(({ ts, x }) => ({ ts, title: x.title, sum: x.sum, cur: x.cur, by: at(x.by), day: x.day, back: !!x.back, off: !!x.off, fixed: Object.fromEntries(Object.entries(x.for).filter(([, n]) => n !== null).map(([p, n]) => [at(p), n])), shares: sharesOf(x).map(([p, n]) => [at(p), n]) }));
    return { ...steps.at(-1), id: msg.id, conv: msg.conv, from: msg.from, ts: msg.ts, mine: msg.from === me, slim: !!msg.expense.slim, steps };
  }
  /** All of a chat, also deleted ones, in the order they were entered */
  expenses(conv) { return this.#list(conv).filter(m => m.expense && !m.deleted && !m.gone).map(m => this.expenseOf(m)); }
  /** What would make everyone even: [{ cur, from, to, sum }], my own first */
  evenOut(conv, all = this.expenses(conv)) {
    const me = this.me.pubkey, mine = x => x.from === me || x.to === me;
    return [...balances(all)].flatMap(([cur, b]) => payments(b).map(x => ({ cur, ...x }))).sort((a, b) => mine(b) - mine(a));
  }
  #asEntered(conv, x) {
    const pair = !this.#group(conv), key = p => !pair ? p : p === this.me.pubkey ? FROM : p === conv ? TO : p, out = cleanExpense({ ...x, by: key(x.by), for: Object.fromEntries(Object.entries(x.for ?? {}).map(([p, n]) => [key(p), n])) }, pair);
    if (!out) throw new Error('Something is still missing'); return out;
  }
  /** x: { title, sum, cur, by, for: { person: share or null }, day, back } */
  async addExpense(conv, x, { thread, replyTo } = {}) { if (conv === this.me.pubkey) throw new Error('Conversation not found'); return this.#post(conv, { kind: EXPENSE, content: JSON.stringify(this.#asEntered(conv, x)), tags: [], thread, replyTo }); }
  /** The whole new state goes out, never only parts of it: a sum and its shares belong together */
  async changeExpense(id, x) {
    const msg = await this.recall(id); if (!msg?.expense || !msg.mine || msg.deleted) throw new Error('Message not available');
    const { ts, x: now } = versions(...this.#expenseOps(msg)).at(-1), next = x.off ? { ...now, off: true } : this.#asEntered(msg.conv, x); if (JSON.stringify(next) === JSON.stringify(now)) return;
    await this.#sendOp(msg, CHANGE, JSON.stringify(next), [['e', id]], ts + 1);
  }
  /** When a message was edited, oldest first. What it said before is not part of this. */
  editTimes(id) {
    const msg = this.message(id);
    if (!msg?.editedAt || msg.deleted) return [];
    return editTimes(this.#opsFor(id).filter(o => o.kind === EDIT && o.from === msg.from && o.conv === msg.conv), [msg.editedAt]);
  }
  async react(id, emoji) {
    await this.#msg(id); const msg = this.message(id);
    if (!msg || msg.deleted) return;
    if (emoji) return this.#sendOp(msg, REACTION, emoji, [['e', id], ['k', msg.kind === 'file' ? '15' : '14']]);
    const mine = this.#opsFor(id).filter(o => o.kind === REACTION && o.from === this.me.pubkey);
    if (mine.length) await this.#sendOp(msg, DELETE, '', [...mine.map(o => ['e', o.id]), ['k', '7']]);
  }
  /** whole: with the entire chat; everyone: for everyone; trace false: take back, then not even “Message deleted” stays. */
  async remove(id, { everyone, trace = true, whole = false }) {
    const msg = await this.recall(id);
    if (!msg) return;
    if (msg.took) { await this.past.bury(msg); this.#emit('message', { message: { ...msg, gone: true }, isNew: false }); return this.#emit('conversations'); }
    const counts = !whole && !!msg.expense && !this.expenseOf(msg).off; if (counts && !everyone) throw new Error(COUNTS);
    if (everyone) {
      if (!msg.mine) throw new Error('You can only delete your own messages for everyone');
      const { file } = msg, waiting = this.outbox.get(id);
      // The copy to my own other devices counts too.
      const reached = !waiting || !!waiting.done?.length || !!msg.got || !!this.recent.get(id)?.sent;
      if (file?.x) this.#removeFile(file.x, [file.url, ...(file.fallback ?? [])]);
      if (counts && reached) return this.changeExpense(id, { off: true }); // stays as deleted, so that everyone can follow the sums
      await this.#cancel(id);
      if (reached || this.#delivering.has(id)) return this.#sendOp(msg, DELETE, '', [['e', id], ['k', file ? '15' : '14'], ...(trace ? [] : [['recall', '1']])]);
    } else {
      if (msg.mine && msg.file?.x && this.outbox.has(id) && !this.recent.get(id)?.sent) await this.#dropBlob(msg.file.x);
      await this.#cancel(id);
    }
    await this.#vanish(msg);
  }
  /** The tombstone prevents a relay from bringing it back. */
  async #bury({ id, conv, ts }) { const stone = { id, conv, ts, gone: true }; this.#sleep(stone); await this.#store(stone); }
  /** Make it disappear from this device, without a trace in the history */
  async #vanish(msg) {
    if (this.blobs.some(b => b.kept && b.id === msg.file?.x)) await this.#dropBlob(msg.file.x);
    this.byConv.set(msg.conv, this.#list(msg.conv).filter(m => m.id !== msg.id));
    await this.#bury(msg); if (msg.kind === 'meetup') this.#plan?.run();
    this.#emit('message', { message: { ...msg, gone: true }, isNew: false }); this.#emit('conversations');
  }
  /** Cancel a waiting delivery, along with any edits and reactions to it that are still waiting. */
  async #cancel(id) {
    for (const [key, { event }] of this.outbox) if (key === id || (event.kind !== DELETE && OPS.includes(event.kind) && tagValues(event.tags, 'e').includes(id))) { await this.#drop(key); this.recent.delete(key); await this.store.delete('near', key); }
    for (const [key, { event }] of this.held) if (key === id || (event.kind !== DELETE && OPS.includes(event.kind) && tagValues(event.tags, 'e').includes(id))) await this.#unhold(key);
  }

  // --- Nearby: the same envelopes, only over Bluetooth instead of relays (near.js) ---
  // recent briefly holds what I sent myself (event) and what I already know: on meeting again, both sides compare what the other is missing.
  // The relays still get everything as soon as there is a network, so that the other side's other devices see it too.
  /** Radio of the native shell; there is none in the browser. */
  async useRadio(radio) { this.radio = radio; await this.#nearSwitch(); }
  async #nearSwitch() {
    const want = !!(this.radio && (this.settings.near || this.burning) && this.me && !this.stopped);
    if (!want) { this.near?.stop(); this.near = null; this.#emit('near'); this.#emit('conversations'); return; }
    if (this.near) return;
    const near = this.near = new Near({
      radio: this.radio, me: this.me.pubkey,
      contacts: () => [
        ...[...this.rows.contacts.values()].filter(c => ['contact', 'blocked'].includes(c.status) && c.keys?.length).map(c => ({ conv: c.id, keys: c.keys.map(k => hexToBytes(k.k)), ...(c._funk && { me: c._funk.me, them: c.id }), ...(c.status === 'blocked' && { send: false, still: true }) })),
        // If the other side has not noticed the exchange of accounts yet, they recognise me only by the old secret.
        ...[...this.rows.contacts.values()].filter(c => c.status === 'contact').flatMap(c => (c._once ?? []).map(o => ({ conv: c.id, keys: [hexToBytes(o.key.k)], me: o.me, them: o.id }))),
        { conv: 'selbst', keys: [nostr.deriveKey(this.#sk, 'accanto/selbst')], me: 'selbst', them: 'selbst', still: true }, // my other devices
        ...this.#mates(), ...(this.#fire?.rows() ?? []),
      ],
      onpeer: (conv, on, link) => { this.#emit('near', { conv }); this.#emit('conversations'); if (on) { this.#nearOffer(link); this.#later(() => this.#carryTo(link, conv), OFFER_AFTER); } else this.#nearLost(link); this.#later(() => this.#saw(conv, on).catch(e => console.error('Encounter', e)), on ? 2000 : 0); }, // first the messages, then the note
      onmessage: (conv, head, body, link) => (conv ? this.#onNear(conv, head, body, link) : this.#onPairing(head, link)).catch(e => console.warn('Radio', e.message)),
      onpair: () => this.#emit('nearby'), onaround: conv => { this.#emit('near', { conv }); this.#emit('conversations'); },
      calm: () => this.calm, wants: conv => this.#wants(conv),
      onagreed: (link, card, out) => this.#onAgreed(link, card, out).catch(e => console.warn('Radio', e.message)),
    });
    // What is still waiting for a relay may also go out over Bluetooth
    for (const { conv, event, hello, via, step } of [...this.outbox.values()]) if (!hello) await this.#remember(event, conv, via, true, step);
    if (this.near !== near) return;
    try { await near.start(); } catch (e) { if (this.near === near) this.near = null; this.#emit('near'); throw e; }
    this.#emit('near'); this.#packSoon();
  }
  #reaches(conv, peer) { const g = this.#group(conv); return conv === peer || !!(g && this.#joined(g) && g.members.some(m => m.pubkey === peer)); }
  /** Something remembered for later: in a group only for those who were in it at the time */
  #meant({ conv, step }, peer) { return this.#reaches(conv, peer) && (!step || conv === peer || !!this.crew.crowd(conv, step)?.includes(peer)); }
  /** Connections to all devices that may read this conversation: [{ link, conv: contact, K }] */
  #nearTo(conv) { return this.near && conv !== this.me.pubkey ? this.near.peers().filter(l => this.#reaches(conv, l.conv)) : []; }
  #nearKey(conv, l) { const g = this.#group(conv); return g ? hexToBytes(g.key) : l.K; }
  async #remember(event, conv, via, own, step) {
    if (!this.near || conv === this.me.pubkey || this.recent.has(event.id)) return;
    const row = { id: event.id, conv, via, ts: nostr.now(), ...(own && { event, ...(this.#group(conv) && { step: step ?? stepOf(this.#group(conv)).id }) }) };
    this.recent.set(row.id, row); await this.store.put('near', row);
    if (row.ts > this.tidied + 3600) await this.#tidyNear();
  }
  async #tidyNear() {
    this.tidied = nostr.now();
    for (const [id, r] of this.recent) if (r.ts < nostr.now() - (r.event ? NEAR_DAYS : HEARD) && !this.outbox.has(id)) { this.recent.delete(id); await this.store.delete('near', id); }
    const keep = this.blobs.filter(b => b.mine || b.shot || b.ts > nostr.now() - (b.late || b.only ? NEAR_DAYS : BLOB_DAYS));
    if (keep.length === this.blobs.length) return;
    for (const b of this.blobs) if (!keep.includes(b)) await this.store.delete('blobs', b.id);
    this.blobs = keep; await this.#setKv('blobs', keep);
  }
  async #nearShare({ conv, event, hello, via, step }) {
    if (!this.near || hello || conv === this.me.pubkey) return;
    // stop offering deleted ones
    if (event.kind === DELETE) for (const id of tagValues(event.tags, 'e')) if (this.recent.get(id)?.event) { const { event: _, ...row } = this.recent.get(id); this.recent.set(id, row); await this.store.put('near', row); }
    await this.#remember(event, conv, via, true, step);
    for (const l of this.#nearTo(conv)) if (!step || this.#meant({ conv, step }, l.conv)) this.#nearSend(this.recent.get(event.id), l);
    if (event.kind !== RECEIPT || this.nearOnly(conv)) this.near?.rouse(peer => this.#reaches(conv, peer));
  }
  async #nearSend(row, l) {
    if (!row?.event || !this.near) return;
    // Remember even before sending: if it is deleted now, the other side has to find out too.
    if (!row.sent) { row.sent = true; await this.store.put('near', row); if (this.recent.get(row.id) !== row) return; }
    const there = await this.near?.sendTo(l.link, { t: 'w', e: channel.seal(row.event, this.#nearKey(row.conv, l)) });
    if (there) { this.#handed.add(`${row.id} ${l.conv}`); if (this.outbox.has(row.id) && !this.#absent(this.outbox.get(row.id)).length) await this.carry.drop(row.id); }
    if (!there || !this.nearOnly(row.conv) || !this.outbox.has(row.id)) return;
    await this.#drop(row.id);
    log('Mail', `${cut(row.id)} delivered over Bluetooth`); await this.#msg(row.id); const msg = this.message(row.id); if (msg) await this.#setStatus(msg, 'sent');
  }
  #nearOffer(link) {
    const l = this.near?.peers().find(x => x.link === link);
    if (!l) return;
    this.#nearHello(l.conv);
    const ids = [...this.recent.values()].filter(r => r.event && this.#meant(r, l.conv)).slice(-NEAR_MAX).map(r => hexToBytes(r.id.slice(0, PREFIX * 2)));
    if (ids.length) this.near.sendTo(link, { t: 'have' }, concatBytes(...ids));
    for (const c of [l.conv, ...[...this.rows.groups.keys()].filter(g => this.#reaches(g, l.conv))]) if (this.#owed(c).some(list => list.length)) this.#receiptSoon(c);
  }
  /** My hello to an invite that came over Bluetooth also goes back that way. */
  #nearHello(conv) {
    for (const { event, hello, conv: c } of this.outbox.values()) if (hello && c === conv) for (const l of this.near?.peers().filter(l => l.conv === conv) ?? []) this.near.sendTo(l.link, { t: 'w', e: channel.sealHello(event, hexToBytes(hello.guest), { pubkey: conv, secret: hello.secret }) });
  }
  #nearLost(link) { this.carry.closed(link); this.#lanes.delete(`${link} post`); this.#lanes.delete(`${link} datei`); this.#getting.delete(link); this.#missed.delete(link); for (const [key, fn] of [...this.#fetches]) if (key.startsWith(`${link} `)) fn(null); }
  /** Handle a peer's requests one after another and accept only a limited number, otherwise it could cripple the app. Files (kind) do not hold up the sync. */
  #lane(link, kind, job) {
    const key = `${link} ${kind}`, lane = this.#lanes.get(key) ?? { busy: Promise.resolve(), waiting: 0, sent: new Map() };
    this.#lanes.set(key, lane);
    if (lane.waiting >= LANE) return false;
    lane.waiting++;
    lane.busy = lane.busy.then(() => this.#lanes.get(key) === lane && job(lane)).catch(e => console.warn('Radio', e.message)).finally(() => { lane.waiting--; });
    return true;
  }
  async #onNear(peer, head, body, link) {
    const prefixes = () => Array.from({ length: Math.min(NEAR_MAX, Math.floor(body.length / PREFIX)) }, (_, i) => bytesToHex(body.subarray(i * PREFIX, (i + 1) * PREFIX)));
    if (head.t === 'w') {
      if (head.e?.kind === LIVE) this.#receiveLive(head.e); else if (this.#receive(head.e, 1)) this.#missed.add(link);
    } else if (['post', 'her', 'trag'].includes(head.t)) this.carry.heard(link, peer, head, body);
    else if (head.t === 'again') this.#lane(link, 'post', () => this.#nearOffer(link));
    else if (head.t === 'have') this.#lane(link, 'post', async () => {
      await this.#queue;
      const known = new Set([this.recent, this.msgs, this.ops].flatMap(map => [...map.keys()].map(id => id.slice(0, PREFIX * 2)))), missing = prefixes().filter(p => !known.has(p));
      if (missing.length) await this.near?.sendTo(link, { t: 'want' }, concatBytes(...missing.map(hexToBytes)));
    });
    else if (head.t === 'want') this.#lane(link, 'post', async lane => {
      const want = new Set(prefixes());
      for (const r of [...this.recent.values()]) {
        const l = this.near?.peers().find(x => x.link === link), times = lane.sent.get(r.id) ?? 0;
        if (!l) return;
        if (!r.event || times >= 3 || !want.has(r.id.slice(0, PREFIX * 2)) || !this.#meant(r, peer)) continue;
        lane.sent.set(r.id, times + 1);
        await this.#nearSend(r, l);
      }
    });
    else if (head.t === 'get' && isHex64(head.x)) {
      const none = () => this.near?.sendTo(link, { t: 'none', x: head.x });
      if (!this.#lane(link, 'datei', async () => {
        const shot = this.#myShots.find(s => s.x === head.x && s.url), data = await this.#blobData(head.x, peer) ?? await this.#passFile(head.x, peer) ?? (shot && await blossom.fetchRaw(shot.url).catch(() => undefined)), n = data ? Math.ceil(data.length / PART) : 0;
        if (!n) { log('File', `${cut(head.x)} requested, not available here`); return none(); }
        log('File', `${cut(head.x)} requested, sending ${n} parts from ${head.from ?? 0}`);
        const from = Number.isInteger(head.from) && head.from > 0 && head.from < n ? head.from : 0;
        for (let i = from; i < n; i++) if (!await this.near?.sendTo(link, { t: 'part', x: head.x, i, n }, data.subarray(i * PART, (i + 1) * PART))) return;
      })) none();
    } else if (head.t === 'part' || head.t === 'none') this.#fetches.get(`${link} ${head.x}`)?.(head, body);
  }

  // --- Carrying for others, see carry.js and docs/ARCHITEKTUR.md: what gets to no server goes along with the phones nearby ---
  #newCarry() {
    return new Carry({
      store: this.store, now: nostr.now, later: (fn, ms) => this.#later(fn, ms), on: () => this.settings.carry, trusts: p => this.#trusts(p),
      links: () => (this.near?.peers() ?? []).map(({ link, conv }) => ({ link, peer: conv })), send: async (link, head, body) => !!await this.near?.sendTo(link, head, body),
      mine: to => { const r = this.#mine().get(to); return r && (r.group ? 'group' : 'pair'); }, take: async e => { this.#receive(e); await this.#queue; },
      leaving: async own => { const row = this.recent.get(own); if (row && !row.sent) { row.sent = true; await this.store.put('near', row); } }, // taking it back now has to reach the others too
      given: async own => { const msg = await this.#msg(own); if (!msg || msg.gone || !this.outbox.has(own)) return; msg.porters = Math.min(99, (msg.porters ?? 0) + 1); await this.#save(msg); this.#emit('message', { message: msg, isNew: false }); },
      news: () => { let n = 0; this.near?.rouse(peer => this.carry.wants(peer) && n++ < ROUSE); this.#handOn().catch(e => console.warn('Carry', e.message)); },
    });
  }
  /** Whoever carries for me and I for them: contacts with an account, and members of my groups */
  #trusts(pubkey) { return this.isContact(pubkey) ? !this.nearOnly(pubkey) : this.#companions().includes(pubkey); }
  /** Members of my groups who are not contacts recognise me by a key only the two of us can work out. Not while looking for new people: there they are to find each other like anyone else. */
  #mates() {
    if (this.burning || this.searching) return [];
    // One key takes a few milliseconds: work them out one at a time instead of stopping everything
    const all = this.#companions(), next = all.find(p => !this.#mateKeys.has(p));
    if (next && !this.#mating) { this.#mating = true; this.#later(() => { this.#mating = false; this.#mateKeys.set(next, nostr.deriveKey(nostr.sharedSecret(this.#sk, next), 'accanto/gruppe-nah')); if (this.#mates().length === all.length) this.near?.refresh(); }, 20); }
    return next ? [] : all.map(conv => ({ conv, keys: [this.#mateKeys.get(conv)] }));
  }
  #companions() {
    const all = new Set();
    for (const g of this.rows.groups.values()) if (this.#joined(g) && g.members.length <= SMALL) for (const { pubkey } of g.members) if (pubkey !== this.me.pubkey && !['contact', 'blocked'].includes(this.contact(pubkey)?.status) && all.size < MAX_MATES) all.add(pubkey);
    return [...all];
  }
  /** Changing address → channel, for everyone who could write to me */
  #mine() {
    const now = nostr.now(), stamp = spans(now).join();
    if (this.#lanesOf?.stamp === stamp) return this.#lanesOf.map;
    const map = new Map(), add = (k, from, route) => { const secret = hexToBytes(k); if (map.size < MAX_LANES) for (const to of listen(secret, from, now)) map.set(to, { secret, carried: true, ...route }); };
    if (this.me) {
      for (const c of [...this.contacts()].sort((a, b) => (this.#list(b.id).at(-1)?.ts ?? 0) - (this.#list(a.id).at(-1)?.ts ?? 0))) if (!this.nearOnly(c.id)) for (const { k, id } of (c.keys ?? []).slice(0, 3)) add(k, c.id, { conv: c.id, key: id });
      for (const g of this.rows.groups.values()) if (this.#joined(g)) for (const k of uniq([g.key, ...(g._steps ?? []).slice(-2).map(s => s.key)]).filter(Boolean)) for (const p of this.#others(g)) if (this.contact(p)?.status !== 'blocked') add(k, p, { conv: g.id, group: true });
    }
    this.#lanesOf = { stamp, map }; return map;
  }
  /** Who does not have it yet, as far as I know */
  #absent(entry) { const got = this.msgs.get(entry.id)?.got ?? {}; return (this.#targetOf(entry)?.peers ?? []).filter(p => !got[p] && !this.#handed.has(`${entry.id} ${p}`)); }
  #packSoon(ms = PACK) { if (this.#packing || !this.near || this.stopped) return; this.#packing = true; this.#later(() => { this.#packing = false; this.#pack().catch(e => console.warn('Carry', e.message)); }, ms); }
  /** What is waiting and gets to no server is sealed once for carrying, so that it stays the same one on all ways. */
  async #pack() {
    if (!this.near || !this.settings.carry || [...this.relayMap.values()].some(r => r.connected)) return;
    for (const entry of [...this.outbox.values()]) {
      const { id, conv, event } = entry;
      if (entry.hello || entry.own || !CARRIED.includes(event.kind) || conv === this.me.pubkey || this.nearOnly(conv) || event.created_at < nostr.now() - 4 * DAY || this.carry.has(id) || !this.#absent(entry).length) continue;
      const { legs } = this.#targetOf(entry), { K } = legs.find(l => l.seen) ?? legs[0];
      await this.carry.add(id, conv, channel.sealCarried(event, K, label(K, event.pubkey, nostr.now())), HOPS - 1 - (randomBytes(1)[0] & 1));
    }
  }
  #carryTo(link, peer) { if (this.near?.peers().some(l => l.link === link)) this.carry.tidy().then(() => this.carry.offer(link, peer)).catch(e => console.warn('Carry', e.message)); }
  /** I have internet: whatever I carry for others goes onto my servers, unchanged. */
  async #handOn() {
    await this.carry.tidy();
    if (this.#handing || !this.settings.carry) return;
    this.#handing = true;
    try {
      for (const { id, e } of this.carry.waiting()) {
        const relays = [...this.relayMap.values()].filter(r => this.#live(r)); if (!relays.length) return;
        if ((await Promise.all(relays.map(r => r.publish(e)))).some(r => r.ok)) await this.carry.posted(id);
      }
    } finally { this.#handing = false; }
  }
  /** Has someone with internet handed in something for me? While the app is in use the question stays open and is renewed every LOOK_CALM, in the background it is only asked that often. */
  #lookCarried(relay) {
    clearTimeout(relay.lookAgain);
    if (this.calm) { relay.looking?.(); relay.looking = null; } else if (relay.looking) return;
    const calm = this.calm, wait = (this.looked.get(relay.url) ?? 0) + (calm ? LOOK_CALM : LOOK_EVERY) - Date.now(), all = [...this.#mine().keys()].slice(0, MAX_LOOK);
    if (!this.#live(relay) || calm && wait > 0) return;
    const again = ms => { relay.lookAgain = this.#later(() => { relay.looking?.(); relay.looking = null; this.#lookCarried(relay); }, ms); };
    if (wait > 0 || !all.length) return void again(Math.max(wait, 60_000));
    this.looked.set(relay.url, Date.now()); this.#setKv('looked', [...this.looked]).catch(() => {});
    const stop = relay.subscribe(chunks(all, ADDRESSES_PER_FILTER).map(p => ({ kinds: [WRAP], '#p': p })), { onevent: e => this.#receive(e), oneose: () => { if (calm) stop(); }, onclosed: () => { relay.looking = null; } });
    if (!calm) { relay.looking = stop; again(LOOK_CALM); }
  }

  // Files that someone nearby still wants to fetch or that still have to go to a server. Pictures are in the phone's gallery for this: only the reference is here,
  // they are encrypted anew when needed. Audio recordings and other files stay encrypted in the database for a few days.
  /** Gallery of the device, set by the UI: { save(bytes, mime) → reference or null, read(reference) → bytes or null } */
  album = null;
  /** Encrypted version or undefined, for example if the picture was deleted or changed in the gallery */
  async #blobData(x, peer) {
    const b = this.blobs.find(b => b.id === x && (!b.kept || !peer || this.#reaches(b.kept, peer)));
    if (!b?.saved) return b && (await this.store.get('blobs', x))?.data;
    const bytes = await this.album?.read(b.saved).catch(() => null);
    if (!bytes) return;
    const { data } = await blossom.encryptFile(bytes, hexToBytes(b.key), hexToBytes(b.nonce));
    return await blossom.sha256Hex(data) === x ? data : undefined;
  }
  /** A picture someone else sent to a group we share, from my gallery: whoever missed it gets it from me */
  async #passFile(x, peer) {
    for (const g of this.rows.groups.values()) if (this.#reaches(g.id, peer)) {
      const m = this.#list(g.id).find(m => m.file?.x === x && m.saved && !m.moved && !m.deleted && !m.gone), { key, nonce } = m?.file ?? {};
      const bytes = isHex64(key) && /^[0-9a-f]{24}$/.test(nonce) ? await this.album?.read(m.saved).catch(() => null) : null; if (!bytes) continue;
      const { data } = await blossom.encryptFile(bytes, hexToBytes(key), hexToBytes(nonce)); if (await blossom.sha256Hex(data) === x) return data;
    }
  }
  /** Fetched nearby in a group: keep it a few days for the others, still encrypted */
  async #keepFile(x, conv, data) {
    if (!this.#group(conv) || data.length > MAX_KEPT || this.blobs.some(b => b.id === x)) return;
    await this.store.put('blobs', { id: x, data }); this.blobs.push({ id: x, ts: nostr.now(), size: data.length, kept: conv });
    for (const b of this.blobs.filter(b => b.kept).slice(0, -KEPT)) await this.#dropBlob(b.id);
    await this.#setKv('blobs', this.blobs);
  }
  async #putFile(conv, data, hash, onProgress, image) {
    const { me } = this, servers = this.fileServers(), mine = this.#stays(conv), only = this.nearOnly(conv), near = only || mine || (this.near && conv !== me.pubkey);
    let late = false, url;
    if (only || mine) url = `${servers[0]}/${hash}`; // is only here until the other side fetches it over Bluetooth or you exchange accounts
    else try { ({ url } = await blossom.upload(servers, data, this.#signFor, onProgress, hash)); } catch (e) {
      if (!near || !servers.length || [...this.relayMap.values()].some(r => r.connected)) throw e;
      late = true; url = `${servers[0]}/${hash}`; // Blossom addresses are already fixed by the content
    }
    if (this.me !== me) throw new Error('signed-out');
    if (near) {
      const saved = image && (image.saved ?? await this.album?.save(await blossom.bytesOf(image.bytes), image.mime).catch(e => console.warn('Gallery', e.message)));
      if (!saved) await this.store.put('blobs', { id: hash, data: await blossom.bytesOf(data) });
      this.blobs.push({ id: hash, ts: nostr.now(), size: blossom.lengthOf(data), late, ...(only && { only }), ...(mine && { mine }), ...(saved && { saved, key: image.key, nonce: image.nonce }) });
      await this.#setKv('blobs', this.blobs);
    }
    return url;
  }
  async #dropBlob(x) {
    if (!this.blobs.some(b => b.id === x)) return;
    this.blobs = this.blobs.filter(b => b.id !== x);
    await this.store.delete('blobs', x); await this.#setKv('blobs', this.blobs);
  }
  #removeFile(x, urls) { const only = this.blobs.some(b => b.id === x && (b.only || b.mine || b.wait)); this.#dropBlob(x).catch(() => {}); if (only) return; const sign = this.#signFor(x); for (const url of urls) blossom.removeBlob(url, x, sign).catch(() => {}); }
  async #uploadLate() {
    if (this.uploading) return;
    this.uploading = true;
    const { me } = this, tried = new Set();
    try {
      const next = () => { if (this.#shotsTravel()) for (const b of this.blobs) if (b.wait) { b.late = true; delete b.wait; } return this.blobs.find(x => x.late && !tried.has(x.id)); };
      for (let b; b = next();) { // including what is added in the meantime
        tried.add(b.id);
        const data = await this.#blobData(b.id);
        if (!data || !this.blobs.includes(b)) continue;
        try {
          const { url } = await blossom.upload(this.fileServers(), data, this.#signFor);
          if (this.me !== me) return;
          if (!this.blobs.includes(b)) { this.#removeFile(b.id, [url]); continue; } // deleted for everyone in the meantime
          b.late = false; await this.#setKv('blobs', this.blobs);
          if (b.shot) await this.#shotUp(b.id, url);
        } catch { /* on the next attempt */ }
      }
    } finally { this.uploading = false; }
  }
  async #nearFetch({ file, from, conv }) {
    const { x } = file ?? {}, own = from === this.me.pubkey;
    const mine = (own || this.blobs.some(b => b.id === x && b.kept)) && await this.#blobData(x);
    if (mine) return blossom.unpack(file, mine);
    if (!x || own || !this.#holders(from, conv).length) throw blossom.passing(new Error(NOT_NEAR));
    return this.#pending.get(x) ?? this.#pending.set(x, this.#nearLoad(file, from, conv).finally(() => this.#pending.delete(x))).get(x);
  }
  /** Who may have the file: whoever sent it, and in a group everyone else who is there */
  #holders(from, conv) { const all = this.near?.peers() ?? []; return [...all.filter(l => l.conv === from), ...(this.#group(conv) ? all.filter(l => l.conv !== from && this.#reaches(conv, l.conv)) : [])]; }
  /** If the contact has several devices with them, the file may be on only one. */
  async #nearLoad(file, from, conv) {
    let last = blossom.passing(new Error(NOT_NEAR));
    // Broken off, but another connection is already up (both had dialled): continue there right away, because nobody is going to reconnect
    for (let round = 0; round < 4; round++) {
      let torn = false;
      for (const { link, conv: who } of this.#holders(from, conv)) try { const data = await this.#nearGet(file.x, link), bytes = await blossom.unpack(file, data); await this.#keepFile(file.x, conv, data).catch(e => console.warn('File', e.message)); return bytes; } catch (e) { log('File', `${cut(file.x)} over connection ${link}: ${e.message}`); if (!torn && (who === from || last.message === NOT_NEAR)) last = e; torn ||= !!e.passing; if (who !== from) blossom.passing(last); }
      if (!torn || this.stopped) break;
      await new Promise(r => setTimeout(r, 150));
    }
    throw last;
  }
  /** One file after another: the time limit starts only when it is its turn. */
  #nearGet(x, link) {
    const turn = (this.#getting.get(link) ?? Promise.resolve()).then(() => this.#nearGetNow(x, link));
    this.#getting.set(link, turn.catch(() => {}));
    return turn;
  }
  #nearGetNow(x, link) {
    if (!this.near?.peers().some(l => l.link === link)) return Promise.reject(blossom.passing(new Error(NOT_NEAR)));
    return new Promise((resolve, reject) => {
      const key = `${link} ${x}`, parts = this.#halves.get(x) ?? [], torn = 'The nearby transfer was cut off'; let size = parts.reduce((n, p) => n + p.length, 0), timer;
      this.#halves.delete(x);
      const keep = () => { if (!parts.length || size > MAX_BLOB / 10) return; this.#halves.set(x, parts); if (this.#halves.size > 3) this.#halves.delete(this.#halves.keys().next().value); }; // continue there after a break
      const end = (fn, value) => { clearTimeout(timer); this.#fetches.delete(key); fn(value); }, wait = () => { clearTimeout(timer); timer = setTimeout(() => { keep(); end(reject, blossom.passing(new Error(torn))); }, 30_000); timer.unref?.(); };
      this.#fetches.set(key, (head, body) => {
        if (!head) keep();
        if (!head || head.t === 'none') return end(reject, head ? new Error('The file isn’t available nearby anymore either') : blossom.passing(new Error(torn)));
        if (head.i === 0 && parts.length) { parts.length = 0; size = 0; }
        size += body.length;
        if (head.i !== parts.length || size > MAX_BLOB) return end(reject, new Error('The nearby transfer went wrong'));
        parts.push(body); wait(); this.#emit('part', { x, done: parts.length / head.n });
        if (parts.length === head.n) end(resolve, concatBytes(...parts));
      });
      log('File', `${cut(x)} fetching over connection ${link}, ${parts.length} parts already here`);
      wait(); this.near.sendTo(link, { t: 'get', x, ...(parts.length && { from: parts.length }) });
    });
  }

  // --- Campfire (fire.js) ---
  /** { on, until, burn: seconds, people: [{ id, contact, name, heat, areas, languages, topics: [{ id, text, both }] categories shown openly, heart }] } */
  fire() { return this.#fire?.view() ?? { on: false, until: 0, burn: 0, people: [] }; }
  async lightFire() {
    if (this.#fire) return this.feedFire();
    if (!this.radio) throw new Error('The campfire is only in the Android app');
    this.burning = true;
    try { await this.#nearSwitch(); } catch (e) { this.burning = false; throw e; }
    if (this.#fire || !this.near) return;
    this.#fire = new Fire({
      near: this.near, calm: () => this.calm, minutes: () => this.settings.fireMinutes, profile: () => this.#profile(),
      people: () => { const all = new Map(this.near?.peers().map(l => [l.conv, l.id])); return [...all].map(([id, radio]) => ({ id, name: this.displayName(id), radio })); }, name: id => this.displayName(id),
      onchange: () => this.#emit('fire'), onend: () => this.leaveFire().catch(() => {}), onrefused: () => this.#emit('refused'),
      onmatch: (spark, link) => { this.#matches.set(link, { spark }); this.near?.sendTo(link, { t: 'karte', name: this.me.name, topics: this.topics().slice(0, 300).map(({ id, text }) => ({ id, text })) }); },
    });
    this.near.gather(this.#fire); this.near.refresh(); // see #mates
    this.#emit('fire');
  }
  feedFire() { this.#fire?.feed(); }
  async leaveFire() { const fire = this.#fire; this.#fire = null; this.burning = false; this.#matches.clear(); fire?.stop(); this.near?.gather(null); this.near?.refresh(); this.#emit('fire'); await this.#nearSwitch(); }
  giveHeart(id, on) { this.#fire?.heart(id, on); }
  /** Spark I am looking at right now, or null */
  lookAtSpark(id) { this.#fire?.look(id); }
  hideSpark(id) { this.#fire?.hide(id); }

  // New contacts: both search, compare the code and confirm. Then a personal invite travels over the encrypted connection.
  searchNearby(on) { this.#agreed.clear(); this.searching = !!on; this.near?.pair(on ? { name: this.me.name } : null); this.near?.refresh(); }
  nearby() { return this.near?.found() ?? []; }
  /** Too many attempts in this search: perhaps just a crowd, perhaps someone is trying out codes. */
  get crowded() { return !!this.near?.crowded; }
  confirmNearby(link) { return this.near?.confirm(link, this.#myCard(link)); }
  /** Signed with the account over this connection, otherwise someone could pass themselves off as another person. */
  #myCard(link) { return { pubkey: this.me.pubkey, name: this.me.name, s: this.near.prove(link, this.#sk) }; }
  /** Both have confirmed the code. Whoever dialled invites the other. */
  async #onAgreed(link, { pubkey, name, s }, out) {
    if (!isHex64(pubkey) || !nostr.isPoint(pubkey) || pubkey === this.me.pubkey || !this.near?.proven(link, pubkey, s)) return;
    this.#agreed.set(link, { pubkey, name: cleanName(name), out });
    if (!out) return;
    const id = this.asked(pubkey)?.id ?? await this.#invite({ for: pubkey });
    this.#rewire(); // the answer can also come over a relay in case Bluetooth breaks off right away
    this.near?.sendTo(link, { t: 'invite', code: this.inviteCode(id) });
  }
  async #onPairing(head, link) {
    if (head.t === 'karte') { // Campfire: both have waved
      const match = this.#matches.get(link);
      if (!match || match.card) return;
      match.card = true;
      return this.#befriend(link, match.spark, head);
    }
    const peer = this.#agreed.get(link);
    if (!peer) return;
    if (head.t === 'invite' && !peer.out && !peer.joined) {
      const invite = channel.decodeInvite(String(head.code));
      if (invite.pubkey !== peer.pubkey) return;
      peer.joined = true;
      await this.join({ ...invite, name: peer.name });
      const { event, hello } = this.outbox.get(`hallo:${invite.secret}`) ?? {};
      if (hello) await this.near?.sendTo(link, { t: 'w', e: channel.sealHello(event, hexToBytes(hello.guest), invite) });
      await this.#paired(peer.pubkey);
    } else if (head.t === 'w' && peer.out && !peer.joined) {
      peer.joined = true;
      this.#receive(head.e); await this.#queue;
      if (!this.isContact(peer.pubkey)) return;
      this.near?.refresh(); this.near?.renew(link, peer.pubkey);
      await this.#paired(peer.pubkey);
    }
  }
  async #paired(pubkey) {
    await this.#closeInvites(pubkey); // perhaps I had sent an invite in an earlier attempt
    await this.metInPerson(pubkey);
    this.#emit('paired', { conv: pubkey });
  }

  // --- Acquaintances: people who found each other at the fire first write only over Bluetooth ---
  // Both know only the throwaway key of that fire from each other; it stands wherever the account would otherwise be. None of this goes to a relay or to my own other devices.
  // _funk: { me, sk, mine: I would like to exchange accounts, theirs, at, heard, code }. If both want to, the smaller key invites the other (SWAP), and the acquaintance
  // becomes an ordinary contact (#settle). _once remembers the old keys there, because messages from before still carry them.
  nearOnly(conv) { return !!this.contact(conv)?._funk; }
  /** Throwaway key → account if I know whose it is; everything else stays. */
  #who(pubkey) {
    for (const c of this.rows.contacts.values()) if (alive(c) && (c._funk || c._once)) {
      if (c._funk?.me === pubkey || c._once?.some(o => o.me === pubkey)) return this.me.pubkey;
      if (c._once?.some(o => o.id === pubkey)) return c.id;
    }
    return pubkey;
  }
  #plain(event) { const pubkey = this.#who(event.pubkey); return pubkey === event.pubkey ? event : { ...event, pubkey }; }
  /** Where a conversation is now, in case the acquaintance has become a contact in the meantime */
  movedTo(conv) { const now = this.me && this.#who(conv); return now && now !== conv && now !== this.me.pubkey ? now : null; }
  async #befriend(link, spark, { name, topics }) {
    const conv = spark.p, old = this.rows.contacts.get(conv), first = !alive(old);
    if (old?.status === 'blocked') { this.#fire?.hide(spark.id); return this.near?.rest(link, true); }
    const theirs = new Set(cleanInterests(Array.isArray(topics) ? topics : [], 300).map(x => x.id)), [warm, cold] = [this.topics(), this.settings.doubts ?? []].map(list => list.filter(x => theirs.has(x.id)).map(x => x.text));
    // No pause until the entry is made: right after that the other side shows that they have the new secret.
    const saved = first && this.#keep('contacts', { ...rows.patch(old ?? rows.blank(conv), { status: 'contact', theirs: cleanName(name), relays: [], met: true, since: nostr.now(), inPerson: nostr.now(), ...this.#welcome(conv), spark: { at: nostr.now(), warm, cold } }, nostr.now(), { key: this.#key(nostr.deriveKey(spark.K, 'accanto/bekannt'), nostr.now(), { seen: true }) }), _funk: { me: spark.me, sk: spark.sk } });
    const found = this.#fire?.done(spark.id, conv);
    this.near?.refresh(); this.#rewire(); this.near?.renew(link, conv);
    await saved;
    if (!found) return;
    const on = !this.settings.near; // otherwise the new contact would be gone as soon as I am no longer visible
    if (on) await this.setSettings({ near: true });
    this.#emit('sparked', { conv, warm, cold, on });
    if (first) await this.#greet(conv);
  }
  /** Exchange accounts: only when both want it does anyone learn anything. After that, writing also works over the internet. */
  async offerSwap(conv, on = true) {
    const f = this.contact(conv)?._funk;
    if (!f || !!f.mine === on) return;
    const at = Math.max(nostr.now(), (f.at ?? 0) + 1);
    await this.#noteSwap(conv, { mine: on, at });
    await this.#dispatch(conv, { kind: SWAP, content: on ? '1' : '0', created_at: at });
    await this.#swap(conv);
  }
  async #noteSwap(conv, fields) { const row = this.contact(conv); await this.#keep('contacts', { ...row, _funk: { ...row._funk, ...fields } }); }
  async #onSwap({ content, created_at }, conv) {
    const f = this.contact(conv)?._funk;
    if (!f) return;
    if (content.length > 1) await this.#noteSwap(conv, { code: content.slice(0, 4000), theirs: true }); // their invite: they want to, even if the “1” is still on its way
    else if (created_at > (f.heard ?? 0)) await this.#noteSwap(conv, { theirs: content === '1', heard: created_at });
    const now = this.contact(conv)?._funk;
    if (!f.theirs && now?.theirs && !now.mine) this.#emit('swap', { conv });
    await this.#swap(conv);
  }
  async #swap(conv) {
    const f = this.contact(conv)?._funk;
    if (!f?.mine || !f.theirs || this.#swapping.has(conv)) return;
    this.#swapping.add(conv);
    try {
      if (f.code) {
        let invite; try { invite = channel.decodeInvite(f.code); } catch { return; }
        if (invite.pubkey === this.me.pubkey || this.contact(invite.pubkey)?.status === 'blocked') return;
        await this.join({ ...invite, name: this.theirName(conv) });
        await this.#settle(conv, invite.pubkey);
        this.#nearHello(invite.pubkey);
      } else if (f.me < conv && !f.invited) {
        const id = await this.#invite({ swap: conv });
        await this.#rewire();
        await this.#dispatch(conv, { kind: SWAP, content: this.inviteCode(id) });
        await this.#noteSwap(conv, { invited: true });
      }
    } finally { this.#swapping.delete(conv); }
  }
  /** The acquaintance from has become the contact to: history and connection move over. May be repeated in case the app quit halfway through. */
  async #settle(from, to) {
    if (this.rows.contacts.get(from)?._funk) await this.#load(from, true);
    const old = this.rows.contacts.get(from), row = this.rows.contacts.get(to);
    if (!old?._funk || !alive(row)) return;
    // Everything in memory in one go, so that nothing ends up under the old name in between
    const { _funk: { me, sk }, keys: [key], name, spark } = old, moved = [];
    for (const [table, map] of [['messages', this.msgs], ['ops', this.ops], ['outbox', this.outbox], ['near', this.recent]]) for (const x of map.values()) if (x.conv === from) {
      x.conv = to; if (x.from === from) x.from = to;
      for (const f of ['got', 'reactions']) if (x[f]?.[from] !== undefined) { const { [from]: value, ...rest } = x[f]; x[f] = { ...rest, [to]: value }; }
      moved.push([table, x]);
    }
    this.byConv.set(to, [...this.#list(to), ...this.#list(from)].sort((a, b) => a.ts - b.ts)); this.byConv.delete(from);
    for (const [id, g] of this.games) if (g.conv === from) this.games.delete(id);
    this.rows.contacts.set(to, { ...row, _once: [...(row._once ?? []).filter(o => o.id !== from), { id: from, me, sk, key }] }); this.rows.contacts.delete(from); this.rows.likes.delete(from);
    this.near?.rename(from, to); this.#fire?.rename(from, to); await this.#plan?.rename(from, to); await this.#moveUnsent(from, to);
    await this.store.put('contacts', this.rows.contacts.get(to)); await this.#movePics(from, to);
    for (const [table, x] of moved) if ({ messages: this.msgs, ops: this.ops, outbox: this.outbox, near: this.recent }[table].get(x.id) === x) await (table === 'messages' ? this.#store(x) : this.store.put(table, x));
    await this.store.delete('contacts', from); await this.store.delete('likes', from);
    await this.#change('contacts', to, { met: true, ...Object.fromEntries(['muted', 'top', 'archived'].filter(f => old[f]).map(f => [f, old[f]])), ...(old.since && { since: old.since }), ...(this.#firstFace(old) && !row.inPerson && { inPerson: this.#firstFace(old) }), ...(old.seen && { seen: old.seen }), ...(old.color && { color: old.color }), ...(old.translate && { translate: true }), ...(old.live && { live: true }), ...Object.fromEntries(['show', 'askedPic', 'hasPic', 'wantsPic', 'hushPic', 'picTold'].filter(f => old[f]).map(f => [f, old[f]])), ...(spark && { spark }), ...(name && !row.name && { name }) });
    await this.#closeInvites(from);
    // What was only here so far may now go to a server, then it also arrives without being nearby.
    const files = new Set(this.#list(to).map(m => m.file?.x)); if (this.blobs.some(b => b.only && files.has(b.id))) { for (const b of this.blobs) if (b.only && files.has(b.id)) { b.late = b.only; delete b.only; } await this.#setKv('blobs', this.blobs); }
    if (old.statusTold) await this.#change('contacts', to, { statusTold: { state: '', at: old.statusTold.at } }); // it did not yet say there where the status pictures are
    this.near?.refresh(); this.#rewire(); this.retry(); await this.#tellShots(to);
    this.#emit('moved', { from, to }); this.#emit('contacts'); this.#emit('conversations');
  }

  // --- Files, search, overviews ---
  /** Without a network over Bluetooth first, otherwise only if the server does not have it. */
  async fetchFile(msg) {
    if (msg.took) throw new Error('Not on this device');
    if (this.nearOnly(msg.conv) || this.blobs.some(b => b.mine && b.id === msg.file?.x)) return this.#nearFetch(msg);
    const ways = [() => blossom.download(msg.file), () => this.#nearFetch(msg)];
    if (![...this.relayMap.values()].some(r => r.connected)) ways.reverse();
    let last;
    for (const way of ways) try { return await way(); } catch (e) { if (!last || (e.message !== NOT_NEAR && !(last.passing && last.message !== NOT_NEAR))) last = e; } // a broken connection nearby says more than “not on the server”
    throw msg.ts > nostr.now() - DAY ? blossom.passing(last) : last; // just sent: perhaps the other side is still uploading it
  }
  async setSaved(id, name) { if (this.past.get(id)) { await this.setMedium(id, name); return this.#emit('message', { message: this.past.get(id), isNew: false }); } const m = await this.#msg(id); if (m && !m.gone) { m.saved = name; delete m.moved; await this.#store(m); this.#emit('message', { message: m, isNew: false }); } }

  /** What is said in a voice message. Stays on this device. It may have been deleted during recognition. */
  async setSaid(id, text) {
    const m = await this.#msg(id);
    if (m?.type !== 'audio' || m.gone || m.deleted) return;
    if (text) m.said = text.slice(0, MAX_SAID); else delete m.said;
    await this.#save(m); this.#emit('message', { message: m, isNew: false });
  }

  /** Overviews and the search leave out what the app lock hides right now, see lock.js: id of a conversation, DIARY or HEALTH */
  veiled = () => false;
  async #visible(conv) { await this.#load(conv); return (conv ? this.#list(conv) : [...this.byConv.values()].flat().filter(m => this.contact(m.from)?.status !== 'blocked')).filter(m => !this.veiled(m.conv)).filter(m => !m.gone && !m.deleted && !['love', 'crew'].includes(m.type)); }
  /** Hashtags to suggest: first those of this conversation, then those from others; frequent use counts, but fades with the days. latest: simply the ones written last. */
  async usedTags(conv, latest = false) {
    const rank = list => {
      const tags = new Map(), now = nostr.now();
      for (const m of list) if (!m.gone && !m.deleted) for (const tag of m.tags ?? []) { const e = tags.get(tag) ?? { n: 0, ts: 0 }; e.n++; e.ts = Math.max(e.ts, m.ts); tags.set(tag, e); }
      const weight = ({ n, ts }) => latest ? ts : n / (1 + Math.max(0, now - ts) / DAY);
      return [...tags].sort((a, b) => weight(b[1]) - weight(a[1]) || (a[0] < b[0] ? -1 : 1)).map(([tag]) => tag);
    };
    return uniq([...rank(await this.#visible(conv)), ...rank([...this.byConv].flatMap(([id, list]) => id === conv || this.veiled(id) || this.contact(id)?.status === 'blocked' ? [] : list))]).slice(0, 500);
  }
  /** All hashtags from all chats as a tree, see tagTree() */
  async allTags() { return tagTree((await this.#visible()).filter(m => m.tags.length && this.contact(m.conv)?.status !== 'blocked' && this.conversation(m.conv))); }
  /** Received pictures that are not in the gallery yet */
  async unsaved() { const found = await this.store.marked('bild'); this.#awake(found); this.#restSoon(); return found.map(({ id }) => this.message(id)).filter(Boolean); }
  /** from, to: seconds, see span.js. With a time span it also works without a search term, then everything from it comes; contacts have no time and are left out. */
  async search(query, { conv, limit = 200, from = -Infinity, to = Infinity, wanted } = {}) {
    const terms = words(query), always = from === -Infinity && to === Infinity, during = ts => ts >= from && ts < to;
    if (!terms.length && always) return { conversations: [], messages: [], todos: [], diary: [], health: [] };
    const hit = text => { const s = normalize(text); return terms.every(t => s.includes(t)); };
    const fits = m => during(m.ts) && (terms.length || m.text || m.file) && hit(`${m.text} ${m.about?.title ?? ''} ${m.said ?? ''} ${m.file?.name ?? ''} ${m.tags.map(t => `#${t}`).join(' ')}`);
    const messages = [...(await this.#visible(conv)).filter(fits), ...await this.#older(conv, fits, wanted)].sort((a, b) => b.ts - a.ts).slice(0, limit);
    const conversations = conv || !always ? [] : this.conversations().filter(c => hit(`${c.name} ${c.peers.map(p => `${this.displayName(p)} ${this.theirName(p)}`).join(' ')}`));
    const mine = !conv || conv === this.me.pubkey, own = (list, at) => mine ? list.filter(x => during(at(x)) && hit(x.text)) : [];
    return { conversations, messages, todos: own(this.todos(), x => x.created), diary: this.veiled(DIARY) ? [] : own(this.diary(), x => jots.noonOf(x.day)), health: this.veiled(HEALTH) ? [] : own(this.health().map(x => ({ ...x, text: [x.name, ...(x.steps ?? []).map(s => s.name), x.note].filter(Boolean).join(', ') })), x => x.at) };
  }
  async media({ conv, type, from = -Infinity, to = Infinity }) {
    const fits = m => m.ts >= from && m.ts < to && (type === 'link' ? m.links.length : m.type === type);
    return [...(await this.#visible(conv)).filter(fits), ...await this.#older(conv, fits, undefined, this.past.media(conv, type))].sort((a, b) => b.ts - a.ts); // what the export did not contain cannot be shown either
  }
  /** What fits among the messages taken over from elsewhere. wanted() → false: someone is already looking for something else, no need to read on */
  async #older(conv, fits, wanted = () => true, parts = this.past.scan(conv)) {
    const found = []; for await (const part of parts) if (!wanted()) break; else for (const { way, marks, ...m } of part) if (fits(m) && !this.veiled(m.conv) && (conv || (this.contact(m.from)?.status !== 'blocked' && this.contact(m.conv)?.status !== 'blocked'))) found.push(this.past.get(m.id) ?? m);
    return found;
  }

  // --- Chats from other messengers, see takeover.js and past.js ---
  /** rows: of one conversation and one source. Nothing of it is sent, nothing becomes unread. → how many were new */
  async takeOver(rows) {
    const [{ conv, took } = {}] = rows, whole = this.#group(conv) || this.isContact(conv) && !this.nearOnly(conv);
    if (!whole || rows.some(r => r.conv !== conv || r.took !== took || !backup.check('messages', { ...r, medium: undefined }))) throw new Error('This conversation no longer exists.');
    return this.past.add(rows);
  }
  /** After the last of them: the chat and the list take notice. */
  async tookOver(conv, took) { await this.past.measure(conv, took); this.#emit('past', { conv }); this.#emit('conversations'); }
  /** Its picture or file is in the gallery now. file: what the file says about it, if it did not when it was first taken over */
  async setMedium(id, saved, file) { const m = await this.past.find(id); if (m && m.file) { m.saved = saved; m.file = { ...m.file, ...file }; m.type = fileType(m.file.mime); delete m.moved; await this.past.put(m); } }
  /** Back out in one step, everything from this source in this conversation */
  async dropTaken(conv, took) { await this.past.drop(conv, took); this.#emit('past', { conv }); this.#emit('conversations'); }
}

// --- Reading other people's messages: accept nothing unchecked ---
const MD = ['format', 'md'], isMd = r => [TEXT, EDIT].includes(r.kind) && r.tags.some(t => t[0] === 'format' && t[1] === 'md');
/** Hashtags in the text itself */
export const tagsIn = msg => msg.kind !== 'text' ? [] : extractTags(msg.md ? withoutCode(msg.text) : msg.text);
const messageTags = r => uniq([...(r.kind === TEXT ? extractTags(isMd(r) ? withoutCode(r.content) : r.content) : []), ...tagValues(r.tags, 't').map(cleanTag).filter(isTag)]).slice(0, 20);
function parseAbout(tags) {
  const [, title, id, text] = tags.find(t => t[0] === 'love') ?? [], [item] = title ? cleanLikes([{ title, topic: { id, text } }]) : [];
  return item && { about: { title: item.title, topic: item.topic } };
}
function parseReply(tags) {
  const refs = tags.filter(t => t[0] === 'e' && isHex64(t[1]));
  return (refs.find(t => t[3] === 'reply') ?? refs.at(-1))?.[1] ?? null;
}
/** All times of these edits, the most recent MAX_EDITS, oldest first */
const editTimes = (ops, more = []) => [...new Set([...ops.flatMap(o => [...o.was ?? [], o.ts]), ...more])].sort((a, b) => a - b).slice(-MAX_EDITS);
const IMAGE = /^image\/(jpeg|png|webp|gif|avif)$/, AUDIO = /^audio\/[\w.+-]+$/;
const fileType = mime => IMAGE.test(mime) ? 'image' : AUDIO.test(mime) ? 'audio' : 'file';
function parseFile({ content, tags }) {
  const get = name => tagValue(tags, name), url = blossom.safeUrl(content.trim());
  if (!url || get('encryption-algorithm') !== 'aes-gcm' || !get('decryption-key') || !get('decryption-nonce')) return null;
  const dim = get('dim')?.match(/^(\d{1,5})x(\d{1,5})$/), mime = (get('file-type') ?? '').toLowerCase().split(';')[0].trim();
  return {
    url, mime: /^[\w.+-]+\/[\w.+-]+$/.test(mime) ? mime : 'application/octet-stream', key: get('decryption-key'), nonce: get('decryption-nonce'), x: isHex64(get('x')) ? get('x') : null,
    size: num(get('size'), 1e11), name: cleanFileName(get('name')) || null, w: dim ? num(dim[1], 99999) : null, h: dim ? num(dim[2], 99999) : null,
    ...(tagValues(tags, 'fallback').length && { fallback: tagValues(tags, 'fallback').flatMap(u => blossom.safeUrl(u) ?? []).slice(0, 4) }),
    duration: num(get('duration'), 86400), waveform: (get('waveform') ?? '').split(' ').map(Number).filter(n => n >= 0 && n <= 100).slice(0, 100),
  };
}
