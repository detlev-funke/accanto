// Messenger-Logik: Konto, Kontakte, Gruppen, Nachrichten, Zustellung, Abgleich eigener Geräte. Kein DOM.
// Im Arbeitsspeicher liegen je Gespräch die neuesten Nachrichten (nur Text und Links, nie Dateien); ältere schlafen im Store, siehe „Gedächtnis“.
import { albumRun, isAlbum } from './album.js';
import { bytesToHex, concatBytes, hexToBytes, isHex64, randomBytes, toBase64, utf8ToBytes } from './bytes.js';
import * as backup from './backup.js';
import * as blossom from './blossom.js';
import * as channel from './channel.js';
import { iceUrl, Phone } from './call.js';
import { Finder, PACES, cleanUntil } from './find.js';
import { Fire, warmth } from './fire.js';
import { distance, isPlace, region } from './geo.js';
import { Near } from './near.js';
import { arrange, cleanHealth } from './health.js';
import * as jots from './jots.js';
import * as nostr from './nostr.js';
import { cleanShots, isShown, MAX_SHOT, MAX_SHOTS, openPicture, openShot, shotInfo, slimShots } from './picture.js';
import { normalizeRelayUrl, Relay } from './relay.js';
import { Planned } from './planned.js';
import { Sync } from './sync.js';
import { PROJECT } from './project.js';
import * as rows from './rows.js';
import { GAMES } from '../games/index.js';
import { gather, replay, RESIGN } from './play.js';
import { Match } from './match.js';
import { areasOf } from './interests.js';
import { cut, log, who } from './trace.js';
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { cleanStyle, isColor, styleFromTag, styleToTag } from './styles.js';
import { cleanTag, extractLinks, extractTags, inThread, isTag, normalize, printable, tagTree, words } from './text.js';

const { WRAP, LIVE } = channel, VAULT = 30078;
const clampTs = (ts, from) => Math.max(from, Math.min(ts, nostr.now()));
/** [angekommen, gelesen]: je die früheste bekannte Zeit */
const reachedAt = (a = [0, 0], b = [0, 0]) => [0, 1].map(i => a[i] && b[i] ? Math.min(a[i], b[i]) : a[i] || b[i]);
// Nur innerhalb verschlüsselter Umschläge; ab 1010 Accanto-eigen.
const TEXT = 14, LIKES = 1030, FILE = 15, DELETE = 5, REACTION = 7, EDIT = 1010, INTRO = 1011, GROUP = 1012, TITLE = 1013, OFFER = 1014, RECEIPT = 1015, TYPING = 1016, GAME = 1017, MOVE = 1018, FIND = 1019, PLACE = 1020, SWAP = 1021, AREA = 1022, CALL = 1023, SIGNAL = 1024, CALLED = 1025, ARENA = 1031, ASK = 1032, GIVE = 1033, PIC = 1034, SHOT = 1035, SEEN = 1036; // CALL: Einladung zum Anruf, SIGNAL: flüchtig, CALLED: was aus ihm wurde
export const DEFAULTS = {
  // Diese Relays nehmen Umschläge und die verschlüsselte Ablage an und diese Server verschlüsselte Dateien (viele große lehnen sie ab).
  relays: ['wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom'],
  blossom: ['https://blossom.ditto.pub', 'https://nostr.download', 'https://blossom.data.haus'],
  stun: 'stun:stun.cloudflare.com:3478', turn: null, // für Anrufe; turn: { url, name, pass }
  plainStyles: false, emoticons: true, near: false, background: false, shareChats: false, updates: true, receipts: true, typing: true, keep: 14, distance: false, notes: true, noteText: true, noteNew: true, openTopics: false, showPic: false, imageQuality: 'hd', diaryForm: '', fireMinutes: 120, livePace: 15, liveMap: true, nearbyOpen: true, styleTweaks: {},
};
const DAY = 86400, WRAP_WINDOW = 3 * DAY, MAX_MEMBERS = 100, MAX_RELAYS = 6, MAX_URL = 200, MAX_ROW = 45_000, FORMER = 30 * DAY, UNPROVEN = 7 * DAY, ADDRESSES_PER_FILTER = 100, RETRY_ROWS = 60_000, WAITING = 10 * 60_000;
const SMALL = 20, TYPING_EVERY = 4000, TYPING_SHOWN = 7000, DRAFT_EVERY = 1200, DRAFT_NEAR = 400, DRAFT_SHOWN = 20_000, MAX_DRAFT = 1000, MEETING = 3600, MAX_MOVES = 500, PATIENCE = 15_000, PRESENT = 20_000, MATCH_TICK = 100, CONFIRM = 3000;
const HEARD = 10 * DAY, NEAR_DAYS = 7 * DAY, NEAR_MAX = 4000, PREFIX = 8, BLOB_DAYS = 3 * DAY, PART = 64 * 1024, MAX_BLOB = 200 * 1024 * 1024, LANE = 30; // Funk // SMALL: Größere Gruppen bekommen weder Häkchen noch „tippt gerade“
export const KEEPS = [7, 14, 30, 90, 0]; // Tage, die Server Umschläge aufheben sollen; 0 ohne Grenze
const LASTING = [INTRO, GROUP, OFFER, SWAP, LIKES, TITLE, PIC, SHOT, SEEN], LASTING_DAYS = 90, HELD = [TEXT, FILE, EDIT, DELETE, REACTION, MOVE, GAME], HELD_MAX = 90 * DAY; // Grundlagen, auf die auch jemand nach langer Pause noch angewiesen ist; was nachgeschickt wird, falls es bis zum Ablauf niemand abgeholt hat
const JOTS = ['todos', 'diary', 'health', 'pics'], SHARED = ['contacts', 'groups', 'invites', 'self', 'favorites', 'likes', ...JOTS]; // gleichen sich zwischen den eigenen Geräten ab; JOTS (Notizbuch und Bilder) in einer zweiten Ablage, die nicht jedes Mal ganz geholt wird
const RECENT = 200, SPARE = 100, REST = 60_000; // so viele Nachrichten je Gespräch bleiben wach, so viele dürfen dazukommen, so lange bleibt Geladenes
const NOT_NEAR = 'Not nearby';
const MAX_SAID = 60_000; // Zeichen, gut eine Stunde Sprache; steht auch in backup.js
const OWN = ':ich', SHOTS = ':status', PIC_AGAIN = 60_000; // Bilder: Zusatz an der Kennung für das, was ich mir selbst ausgesucht habe; so oft höchstens dasselbe noch einmal
const ME = 'ich', DEVICES = 'geraete', AUTO = 1; // AUTO: Zeitstempel für Vermutungen, jede echte Angabe gewinnt

const uniq = a => [...new Set(a)];
const tagValues = (tags, name) => tags.filter(t => t[0] === name && t[1]).map(t => t[1]);
const tagValue = (tags, name) => tags.find(t => t[0] === name)?.[1];
const short = x => x.slice(0, 12);
const cleanName = s => printable(s).slice(0, 60);
// Lange Dateinamen vorn kürzen, damit die Endung erhalten bleibt.
const AREA_AGAIN = DAY * 5 / 6, AREA_OLD = 7 * DAY, SEEN_EVERY = 300, SEEN_OLD = 30 * DAY; // groben Ort auch unverändert auffrischen; so lange gilt er
const PAGE = 24_000, MAX_PAGES = 200; // Die Liste reist in Seiten: Byte je Seite, sie muss mit allen Hüllen in eine Nachricht passen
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
  #fleeting = new Set(); #handed = new Set(); #sk = null; #vault = null; #jots = null; #queue = Promise.resolve(); #delivering = new Set(); #receipts = new Set(); #fetches = new Map(); #pending = new Map(); #sweeping = null; #lanes = new Map(); #missed = new Set(); #swapping = new Set(); #queued = 0; #getting = new Map(); #halves = new Map(); #fire = null; #finder = null; #phone = null; #match = null; #arena = new Map(); #matches = new Map(); #agreed = new Map(); #held = new Map(); #woken = new Map(); #loads = new Map(); #calm = false; #picAgain = new Map(); #foreign = new Map(); #timers = new Set(); #retryDelay = 5000; #rerouting = false;

  constructor({ store, defaults = {} }) {
    super();
    this.store = store;
    this.defaults = { ...DEFAULTS, ...defaults };
    this.#reset();
  }
  #reset() {
    this.#plan = null;
    this.settings = { ...this.defaults };
    this.msgs = new Map(); this.byConv = new Map(); this.ways = new Map(); this.#woken.clear(); this.#loads.clear(); this.ops = new Map(); this.opTargets = new Map(); this.outbox = new Map(); this.held = new Map(); this.sync?.close(); this.sync = null; this.seen = new Set();
    this.rows = Object.fromEntries(SHARED.map(t => [t, new Map()]));
    this.typers = new Map(); this.typed = new Map(); this.firstLoves = new Map(); this.leftLoves = new Map(); this.drafts = new Map(); this.draftAt = new Map(); this.#fleeting.clear(); this.games = new Map(); this.recent = new Map(); this.blobs = []; this.leftovers = []; this.devices = false; this.tidied = 0; this.area = null;
    this.former = []; this.relayMap = new Map(); this.routes = new Map(); this.me = null;
  }
  #emit(type, detail = {}) { this.dispatchEvent(new CustomEvent('change', { detail: { type, ...detail } })); }

  // --- Start und Konto ---
  async start() {
    await backup.tidy(this.store);
    const load = async (table, map) => { for (const row of await this.store.getAll(table)) map.set(row.id, row); };
    await Promise.all([this.#remind(), load('ops', this.ops), load('outbox', this.outbox), load('held', this.held), load('near', this.recent), ...SHARED.map(t => load(t, this.rows[t]))]);
    // Quittungen und Züge zu Nachrichten, die nie kamen
    for (const op of this.ops.values()) if (op.ts < nostr.now() - FORMER && (op.kind === RECEIPT || (op.kind === MOVE && !this.msgs.has(op.targets[0])))) { this.ops.delete(op.id); await this.store.delete('ops', op.id); } else this.#indexOp(op);
    const oldest = nostr.now() - 10 * DAY;
    for (const row of await this.store.getAll('seen')) row.ts < oldest ? await this.store.delete('seen', row.id) : this.seen.add(row.id);
    Object.assign(this.settings, (await this.#kv('settings')) ?? {});
    this.area = (await this.#kv('area')) ?? null; this.lastOpen = (await this.#kv('zuletzt')) ?? 0; this.blobs = (await this.#kv('blobs')) ?? []; this.leftovers = (await this.#kv('raeumen')) ?? []; await this.#tidyNear();
    const account = await this.#kv('account');
    if (account) {
      this.#setAccount(account); this.#applySelf();
      for (const c of [...this.rows.contacts.values()]) for (const o of alive(c)?._once ?? []) if (this.rows.contacts.has(o.id)) await this.#settle(o.id, c.id); // ging die App mitten im Umzug aus
      await this.#forget(); // Ging die App mitten im Entfernen aus, den Rest jetzt aufräumen
      // … oder mitten im Senden: Was in der Warteschlange steht, gehört auch in den Verlauf.
      for (const { hello, event, conv, via } of this.outbox.values()) if (!hello) await ([TEXT, FILE, GAME, FIND, CALL].includes(event.kind) ? this.#addMessage(event, conv, true, 'pending', via) : [DELETE, REACTION, EDIT, MOVE, CALLED].includes(event.kind) && this.#addOp(event, conv, via));
      await this.#openSync();
      this.#connect(); this.#syncHome();
      if (this.rows.favorites.size) this.#share(8000); // falls die App vor dem Verschicken zuging
      for (const conv of this.byConv.keys()) if (this.#owed(conv).some(list => list.length)) this.#receiptSoon(conv);
      if ([...this.rows.pics.values()].some(r => r.status?.list.some(s => s.until))) this.#later(() => this.#endShots().catch(e => console.warn('Statusbilder', e.message)), 50); // was ablief, während die App zu war
    }
    return this;
  }
  async #kv(k) { return (await this.store.get('kv', k))?.v; }
  #setKv(k, v) { return this.store.put('kv', { k, v }); }
  /** devices: Ablage für weitere eigene Geräte. Fehlt die Angabe, stammt das Konto aus der Zeit, als sie immer an war. */
  #setAccount({ sk, since, devices }) {
    this.#sk = sk; this.loginTs = since; this.devices = devices !== false;
    this.#vault = this.#vaultOf(sk); this.#jots = this.#vaultOf(sk, 'accanto/notizbuch', JOTS);
    this.me = { pubkey: nostr.getPublicKey(sk), nsec: nostr.nsecEncode(sk), name: '' };
  }
  /** So lange sollen Server einen Umschlag aufheben, in Tagen. 0: ohne Grenze */
  #daysOf(kind, content) { const { keep } = this.settings; if (kind === SEEN && content) return Math.min(keep || 7, 7); return kind === AREA ? Math.min(keep || 7, 7) : keep && LASTING.includes(kind) ? Math.max(keep, LASTING_DAYS) : keep; }
  async #enter(sk, devices) { const account = { sk, since: nostr.now(), devices }; this.#setAccount(account); await this.#setKv('account', account); }

  /** Alles außer Bildern und Dateien, mit dem Kennwort verschlüsselt → Bytes. Siehe backup.js */
  backup(password) { return backup.pack(this.store, password); }
  /** Nur solange hier noch kein Konto ist. Das alte Gerät darf weiterlaufen: Dann sind es zwei eigene Geräte. */
  async restore(bytes, password) {
    this.#vacant(); this.restoring = true;
    try {
      await backup.unpack(this.store, bytes, password);
      this.#reset(); await this.start();
    } finally { this.restoring = false; }
    this.#emit('account');
  }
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
  /** Vorhandenes Konto: Name und Relays kommen aus der verschlüsselten Ablage, Kontakte und Gruppen folgen nach dem Verbinden – oder sobald ein anderes Gerät die Ablage einschaltet. */
  async importAccount(nsec) {
    this.#vacant();
    const sk = nostr.decodeSecret(nsec), vault = this.#vaultOf(sk), filter = { kinds: [VAULT], authors: [vault.pubkey], '#d': [vault.tag('self', ME)] };
    this.stopped = false;
    const answers = await Promise.allSettled(this.defaults.relays.map(url => this.#relay(url).query(filter, 5000)));
    if (answers.every(a => a.status === 'rejected')) throw new Error('Couldn’t reach any server just now. Try again in a moment.');
    const found = answers.flatMap(a => a.value ?? []).flatMap(e => vault.open(e) ?? []).filter(x => x.table === 'self').map(x => x.row);
    await this.#enter(sk, true);
    if (found.length) await this.#keep('self', found.reduce(rows.merge));
    await this.#change('self', DEVICES, { on: true }); // jünger als ein „aus“, das noch auf den Servern steht
    await this.#openSync();
    this.#connect(); this.#emit('account');
  }

  // --- Mehrere Geräte: Nur eingeschaltet liegt die Ablage auf den Relays, und nur dann gehen Notizen an mich dorthin ---
  /** Aus gilt für alle eigenen Geräte: Jedes behält, was es hat. Ein kleiner Eintrag DEVICES bleibt stehen, damit die anderen davon erfahren. */
  async setDevices(on) {
    if (on === this.devices) return;
    if (!on) return void await this.#change('self', DEVICES, { on: false }); // weiter in #keep und #alone
    await this.#sweeping; // sonst hielte der Abgleich für vorhanden, was gleich noch gelöscht wird
    await this.#setDevices(true); await this.#setLeftovers([]); await this.sync.fresh();
    await this.#change('self', DEVICES, { on: true });
    if (this.blobs.some(b => b.mine)) { for (const b of this.blobs) if (b.mine) { b.late = true; delete b.mine; } await this.#setKv('blobs', this.blobs); }
    for (const relay of this.relayMap.values()) if (this.#live(relay)) this.#syncRows(relay);
    this.#syncHome(); this.retry(); this.#emit('settings');
  }
  async #setDevices(on) { this.devices = on; await this.#setKv('account', { ...(await this.#kv('account')), devices: on }); }
  async #setLeftovers(urls) { this.leftovers = urls; await this.#setKv('raeumen', urls); }
  /** Ab jetzt nur noch dieses Gerät: Abgleich beenden und die Ablage überall löschen, wo sie liegen kann. */
  async #alone() {
    await this.#setDevices(false);
    for (const { desks } of this.relayMap.values()) for (const desk of desks?.values() ?? []) { desk.stop?.(); desk.stop = null; desk.turn = null; desk.loaded = false; }
    await this.#setLeftovers(uniq([...this.settings.relays, ...this.former, ...this.defaults.relays]));
    this.#sweep();
  }
  /** Löscht die Ablage auf den Relays, auf denen sie noch liegt. Wer gerade nicht antwortet, kommt beim nächsten Verbinden dran. */
  #sweep() {
    if (this.devices || this.stopped || !this.leftovers.length) return;
    return this.#sweeping ??= Promise.all(this.leftovers.map(url => this.#sweepRelay(this.#relay(url)).then(ok => ok && url, () => false)))
      .then(clean => { if (!this.stopped && !this.devices) return this.#setLeftovers(this.leftovers.filter(url => !clean.includes(url))); })
      .catch(e => console.warn('Ablage löschen', e.message)).finally(() => { this.#sweeping = null; this.#emit('settings'); });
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
  /** Notizen an mich, solange es nur dieses Gerät gibt: Sie warten hier, falls einmal ein zweites dazukommt. */
  #stays(conv) { return conv === this.me?.pubkey && !this.devices; }
  async logout() { this.stop(); await this.store.clear(); this.#sk = this.#vault = this.#jots = null; this.#reset(); this.#emit('account'); }
  stop() {
    this.#phone?.close(); this.#phone = null; this.stopped = true; this.resting = 0; this.#finder?.close(); this.#finder = null; this.#closeMatch(); this.#arena.clear(); this.#fire?.stop(); this.#fire = null; this.burning = false; this.near?.stop(); this.near = null; this.#lanes.clear(); this.#missed.clear(); this.#getting.clear(); this.#halves.clear();
    for (const r of [...this.relayMap.values(), ...this.#foreign.values()]) r.close();
    this.#foreign.clear();
    for (const t of this.#timers) clearTimeout(t);
    this.#timers.clear(); this.#receipts.clear();
  }
  #later(fn, ms) { const t = setTimeout(() => { this.#timers.delete(t); fn(); }, ms); this.#timers.add(t); t.unref?.(); return t; }

  /** Kontakte und Gruppen erfahren den neuen Namen verschlüsselt, sonst niemand. */
  async setName(name) { await this.#change('self', ME, { name: cleanName(name) }); await this.#introduceAll(); }
  async setSettings(patch) {
    const { relays, blossom: servers, receipts, typing, openTopics, showPic, keep, doubts, languages, stun, turn, ...local } = patch, mine = {};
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
    // Server für Anrufe: leer heißt keiner
    if (stun !== undefined && (mine.stun = stun.trim() && iceUrl(stun, 'stun')) === null) throw new Error('That isn’t a STUN address, for example stun.example.org:3478');
    if (turn !== undefined) {
      const url = turn && iceUrl(turn.url, 'turn');
      if (turn && !url) throw new Error('That isn’t a TURN address, for example turn.example.org:3478');
      mine.turn = turn && { url, name: printable(turn.name).slice(0, 200), pass: String(turn.pass ?? '').slice(0, 500) };
    }
    Object.assign(this.settings, local);
    await this.#setKv('settings', { ...(await this.#kv('settings')), ...local });
    // Was andere über mich erfahren, gilt für alle meine Geräte.
    if (receipts !== undefined) mine.receipts = !!receipts;
    if (typing !== undefined) mine.typing = !!typing;
    if (KEEPS.includes(keep)) mine.keep = keep;
    if (openTopics !== undefined) mine.openTopics = !!openTopics;
    if (showPic !== undefined) mine.showPic = !!showPic;
    if (doubts) mine.doubts = cleanInterests(doubts, 500);
    if (languages) mine.languages = uniq(languages.filter(x => /^[a-z-]{2,12}$/.test(x))).slice(0, 8);
    if (Object.keys(mine).length) await this.#change('self', ME, mine);
    this.#emit('settings');
    if ('near' in local) await this.#nearSwitch();
    if (relays && this.me) await this.#introduceAll();
  }
  // --- Vorlieben: wofür ich brenne. Kontakte bekommen die Liste, Fremde am Lagerfeuer nur grobe Bereiche oder, wenn ich will, die Kategorien ---
  /** [{ id, title, why, topic: { id, text }, created }], neueste zuerst */
  favorites() { return [...this.rows.favorites.values()].filter(f => alive(f) && f.topic?.id).map(({ id, title, why = '', topic, created = 0 }) => ({ id, title, why, topic, created })).sort((a, b) => b.created - a.created || (a.id < b.id ? -1 : 1)); }
  /** Ohne id: neu. Liefert die id. */
  async saveFavorite({ id = bytesToHex(randomBytes(8)), ...fields }) {
    const [item] = cleanLikes([fields]), old = this.favorites();
    if (!printable(fields.title).trim()) throw new Error('It still needs a name');
    if (!item) throw new Error('Pick a category too');
    await this.#change('favorites', id, { status: 'open', ...item, ...(!old.some(f => f.id === id) && { created: nostr.now() }) });
    const { doubts = [] } = this.settings, { topic } = item;
    if (doubts.some(d => d.id === topic.id)) await this.setSettings({ doubts: doubts.filter(d => d.id !== topic.id) }); // was ich liebe, muss mir niemand mehr schmackhaft machen
    this.#share();
    return id;
  }
  async removeFavorite(id) { await this.#change('favorites', id, { status: 'gone', title: '', why: '', topic: null }); this.#share(); }
  // --- Nur für mich: To-dos und Tagebuch, Regeln in jots.js ---
  /** [{ id, text, done, created, from: { conv, id } | null }]: Offenes in seiner Reihenfolge, dann Erledigtes, zuletzt Erledigtes zuerst. done: wann, sonst 0 */
  todos() {
    return [...this.rows.todos.values()].filter(x => x.text).map(({ id, text, done = 0, top = 0, created = 0, from = null }) => ({ id, text, done, top, created, from }))
      .sort((a, b) => (a.done > 0) - (b.done > 0) || b.done - a.done || b.top - a.top || (a.id < b.id ? -1 : 1));
  }
  #top() { return Math.max(Date.now() / 1000, ...[...this.rows.todos.values()].map(x => (x.top ?? 0) + .001)); }
  /** from: aus welcher Nachricht. Steht sie schon offen auf der Liste, kommt sie nicht noch einmal dazu. */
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

  /** [{ id, day: '2026-03-09', text, style, created, form, cuts, version }], neueste zuerst; form und cuts: siehe jots.js */
  diary() {
    return [...this.rows.diary.values()].filter(x => x.entry?.text).map(({ id, entry: { day, text, style = null, created = 0, form, cuts }, at }) => ({ id, day, text, style, created, form, cuts, version: at.entry }))
      .sort((a, b) => a.day !== b.day ? (a.day < b.day ? 1 : -1) : b.created - a.created || (a.id < b.id ? -1 : 1));
  }
  /** Ohne id: neu. version: Fassung, die beim Öffnen dastand; kam inzwischen eine andere vom anderen Gerät, bleibt die als eigener Eintrag. Liefert den Eintrag. */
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

  // --- Gesundheitstagebuch, siehe health.js ---
  health() { return arrange(this.rows.health.values()); }
  /** kind: 'case' oder 'step'; of: Ereignis, zu dem die Maßnahme gehört. Liefert die Kennung. */
  async addHealth(kind, { of = '', ...fields }) {
    const now = nostr.now(), id = bytesToHex(randomBytes(8)), clean = cleanHealth({ to: 0, level: 0, note: '', help: '', ...fields, name: fields.name ?? '', at: fields.at ?? now }, null, now);
    await this.#change('health', id, { kind: kind === 'step' ? 'step' : 'case', of, created: now, ...clean });
    return id;
  }
  async saveHealth(id, fields) { const row = this.rows.health.get(id); if (row?.name) await this.#change('health', id, cleanHealth(fields, row, nostr.now())); }
  /** Mit einem Ereignis gehen auch seine Maßnahmen. */
  async removeHealth(id) { for (const r of [...this.rows.health.values()]) if (r.name && (r.id === id || r.of === id)) await this.#change('health', r.id, { name: '', note: '', help: '' }); }

  /** Kategorien mit Anzahl, häufigste zuerst: [{ id, text, n }]. Ohne Liste: meine */
  topics(list = this.favorites()) {
    const all = new Map();
    for (const { topic } of list.toReversed()) { const x = all.get(topic.id); if (x) x.n++; else all.set(topic.id, { ...topic, n: 1 }); }
    return [...all.values()].sort((a, b) => b.n - a.n);
  }
  /** Wofür ein Kontakt brennt: [{ title, why, topic }] */
  theirFavorites(pubkey) {
    const first = this.isContact(pubkey) && alive(this.rows.likes.get(pubkey));
    return first ? Array.from({ length: Math.max(1, first.pages ?? 1) }, (_, n) => alive(this.rows.likes.get(pageId(pubkey, n)))?.items ?? []).toReversed().flat() : [];
  }
  /** Meine Liste, wie Kontakte sie sehen, in Seiten. Das Älteste steht auf der ersten: So ändert ein neuer Eintrag nur die letzte. */
  #pages() {
    const pages = [[]]; let used = 0;
    for (const item of this.favorites().map(shown).toReversed()) {
      const n = size(item) + 1;
      if (used + n > PAGE) { pages.push([]); used = 0; }
      pages.at(-1).unshift(item); used += n;
    }
    return pages.slice(-MAX_PAGES);
  }
  /** Bekanntschaften über Funk sehen das Neueste, so viel auf eine Seite passt; alles bekommen sie mit dem Kontakttausch. */
  #newest() { const list = []; let used = 0; for (const item of this.favorites().map(shown)) { used += size(item) + 1; if (used > PAGE) break; list.push(item); } return list; }
  /**
   * Alle Kontakte bekommen die neue Liste, gesammelt statt bei jeder Änderung. Meine Geräte merken sich gemeinsam, was schon verschickt ist;
   * das ändernde Gerät ist zuerst dran, die anderen springen nur ein, falls es nicht mehr dazu kommt.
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
  /** Wovon abhängt, was Fremde am Feuer sehen. Ändert es sich, wird neu verglichen. */
  #seen() { const { areas, languages, topics, open } = this.#profile(); return JSON.stringify([areas, languages, open && topics.map(x => x.id).sort()]); }
  /** Alte Relays noch eine Weile mitlesen: Dorthin schreiben Leute, die den Umzug noch nicht kennen, und dort liest mein anderes Gerät, wohin es geht. */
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
    this.settings.receipts = row.receipts ?? this.defaults.receipts; this.settings.typing = row.typing ?? this.defaults.typing; this.settings.keep = KEEPS.includes(row.keep) ? row.keep : this.defaults.keep;
    this.settings.openTopics = row.openTopics === true; this.settings.showPic = row.showPic === true; this.settings.stun = row.stun ?? this.defaults.stun; this.settings.turn = row.turn ?? this.defaults.turn;
    for (const f of ['doubts', 'languages']) this.settings[f] = row[f] ?? [];
    if (seen !== this.#seen()) this.#fire?.update();
    this.former = (row.former ?? []).filter(f => f.until > nostr.now() && !this.settings.relays.includes(f.url)).map(f => f.url);
    if ([...this.settings.relays, ...this.former].join() !== before && this.relayMap.size) this.#connect();
  }

  // --- Abgleich der eigenen Geräte: verschlüsselte Ablage unter einem eigenen Schlüssel, ein Eintrag je Zeile ---
  // Die zweite Ablage (JOTS) wächst über Jahre. Dort trägt jeder Eintrag die Zeit des Verschickens statt der Änderung, damit „alles seit dem letzten Mal“ auch findet, was ein Gerät erst spät nachreicht.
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
  /** Stand einer Ablage auf einem Relay: { stop, loaded, at: Eintrag → Fassung der Zeile dort } */
  #desk(relay, vault) { const all = relay.desks ??= new Map(); if (!all.has(vault)) all.set(vault, { at: new Map() }); return all.get(vault); }
  /** Ändert eine geteilte Zeile hier und auf den anderen eigenen Geräten. Optionen wie rows.patch. */
  async #change(table, id, fields, options) {
    const old = this.rows[table].get(id) ?? rows.blank(id);
    if (table === 'contacts' && fields.status === 'contact' && !old.since) fields = { ...fields, since: nostr.now(), ...this.#welcome(id, old) }; // kennengelernt
    const row = rows.patch(old, fields, nostr.now(), options);
    if (row === old) return row;
    await this.#keep(table, row);
    this.#publishRow(table, row);
    return row;
  }
  async #keep(table, row) {
    const loves = table === 'likes' && this.#lovesBefore(row);
    const known = alive(this.rows[table].get(row.id)), before = table === 'favorites' && this.#seen();
    if (table === 'contacts' && row.status !== 'contact' && (row._area || row._region || row._seen)) row = { ...row, _area: undefined, _region: undefined, _seen: undefined }; // nach dem Wiederverbinden beginnt das Teilen nicht von selbst
    this.rows[table].set(row.id, row);
    if (table === 'contacts' && known && known.status !== 'blocked' && (!alive(row) || row.status === 'blocked')) {
      // Erst trennen, dann Feuerschlüssel und Funkkennung wechseln: Über die alte Verbindung erführe die Person die neue Kennung.
      this.near?.part(row.id); this.#fire?.forget(row.id); this.near?.turn();
    }
    if (table === 'contacts' && known?.status === 'blocked' && alive(row) && row.status !== 'blocked') this.#later(() => this.near?.turn(), 50); // die Person hat mein Gerät als fremd abgehakt
    // Auf dem anderen Gerät entfernt und gleich neu verbunden: Der alte Verlauf muss auch hier weg.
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
  }
  /** Bekanntschaften über Funk gehören nur auf dieses Gerät. */
  #private(table, row) { return !!(row._funk || row.swap || (['likes', 'pics'].includes(table) && this.rows.contacts.get(row.id.slice(0, 64))?._funk)); }
  #publishRow(table, row, relays = [...this.relayMap.values()].filter(r => r.connected && this.#desk(r, this.#vaultFor(table)).loaded)) {
    if (!this.devices || this.#private(table, row)) return;
    const vault = this.#vaultFor(table); let event;
    try { event = vault.seal(table, row); } catch (e) { return console.error('Abgleich', table, e); } // eine kaputte Zeile darf die übrigen nicht aufhalten
    const d = tagValue(event.tags, 'd');
    for (const relay of relays) relay.publish(event).then(({ ok }) => { const { at } = this.#desk(relay, vault); if (ok) at.set(d, Math.max(at.get(d) ?? 0, row.v)); else if (relay.connected) this.#later(() => this.#live(relay) && this.#syncRows(relay), RETRY_ROWS); });
    // Ein neues Gerät kennt nur die üblichen Relays: Dort muss stehen, wo der Rest liegt.
    if (table === 'self') for (const url of this.defaults.relays) if (!this.relayMap.has(url) && !this.settings.relays.includes(url)) this.#relay(url).publish(event);
  }
  /** Beim Start auf den üblichen Relays nachsehen, ob ein anderes Gerät inzwischen umgezogen ist. */
  async #syncHome() {
    if (!this.devices) return void this.#sweep();
    const filter = { kinds: [VAULT], authors: [this.#vault.pubkey], '#d': [ME, DEVICES].map(id => this.#vault.tag('self', id)) };
    await Promise.all(this.defaults.relays.filter(url => !this.relayMap.has(url)).map(async url => {
      try { for (const e of await this.#relay(url).query(filter, 5000)) this.#receiveRow(e, this.#relay(url)); } catch { /* beim nächsten Start */ }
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
    }).catch(e => console.error('Abgleich', e));
  }
  /** Neues kam von einem Relay: Was ein anderes, schon abgeglichenes Relay danach nicht auch hat, bekommt es von mir. */
  #spread(table, id) {
    const vault = this.#vaultFor(table), row = vault && this.rows[table].get(id), d = row && vault.tag(table, id), behind = row ? [...this.relayMap.values()].filter(r => { const desk = this.#desk(r, vault); return this.#live(r) && desk.loaded && (desk.at.get(d) ?? 0) < row.v; }) : [];
    if (behind.length) this.#publishRow(table, row, behind);
  }
  /** Holt die Ablagen dieses Relays und ergänzt, was dort fehlt. Vorher wird dort nichts geschrieben: Es könnte Ungesehenes ersetzen. */
  #syncRows(relay) { if (!this.devices) return void this.#sweep(); for (const vault of [this.#vault, this.#jots]) this.#syncDesk(relay, vault); }
  async #syncDesk(relay, vault) {
    const desk = this.#desk(relay, vault), turn = desk.turn = {}, going = () => desk.turn === turn && !this.stopped, started = nostr.now(), key = `ablage:${relay.url}`;
    desk.stop?.(); desk.loaded = false;
    // Die zweite Ablage nur seit dem letzten Mal; einmal die Woche ganz, falls dem Relay etwas verloren ging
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
        } catch { /* beim nächsten Verbinden */ }
      },
    });
  }

  // --- Relays ---
  relays() { return this.settings.relays.map(url => ({ url, connected: !!this.relayMap.get(url)?.connected })); }
  #live(relay) { return !this.stopped && relay.connected && this.relayMap.get(relay.url) === relay; }
  #connect() {
    this.stopped = false;
    this.routes = this.#findRoutes(); this.#nearSwitch().catch(e => console.warn('Funk', e.message));
    const urls = [...this.settings.relays, ...this.former];
    for (const [url, relay] of this.relayMap) if (!urls.includes(url)) { relay.close(); this.relayMap.delete(url); }
    for (const url of urls) {
      if (this.relayMap.has(url)) continue;
      const relay = new Relay(url, { persistent: true, calm: () => this.calm, signAuth: this.#authOnce(), onstate: r => { log('Server', () => `${new URL(r.url).host} ${r.connected ? 'verbunden' : 'getrennt'}`); this.#emit('relays'); if (this.#live(r)) this.#onRelayOpen(r); } });
      this.relayMap.set(url, relay);
      relay.connect().catch(() => {});
    }
  }
  /** Verlangt ein Relay eine Anmeldung, bekommt es einen Wegwerfschlüssel, nie das Konto. */
  #authOnce() { const once = nostr.generateKey(); return (url, challenge) => nostr.signEvent({ kind: 22242, tags: [['relay', url], ['challenge', challenge]] }, once); }
  #onRelayOpen(relay) { relay.resubscribe = 5000; this.#syncRows(relay); this.#sync(relay); this.#retryDelay = 5000; this.retry(); }
  /** Das Relay hat ein Abo beendet, obwohl die Verbindung steht: mit wachsender Pause neu anmelden. */
  #again(relay) {
    this.#later(() => { if (this.#live(relay)) { this.#syncRows(relay); this.#sync(relay); } }, relay.resubscribe);
    relay.resubscribe = Math.min(relay.resubscribe * 2, 300_000);
  }
  /** Seitenweise nach hinten blättern, ab until. */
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

  /** Adresse → Kanal: alles, worauf dieses Konto hört. Wer blockiert oder vergessen ist, steht nicht mehr drin. */
  #findRoutes() {
    const routes = new Map(), add = (secret, route) => routes.set(channel.address(secret), { secret, ...route });
    add(this.#notesKey(), { conv: this.me.pubkey });
    for (const c of this.rows.contacts.values()) if (['contact', 'request'].includes(c.status)) {
      for (const { k, id } of c.keys ?? []) add(hexToBytes(k), { conv: c.id, key: id, ...(c._funk && { near: true }) });
      for (const { key } of c._once ?? []) add(hexToBytes(key.k), { conv: c.id, key: key.id, near: true }); // von vor dem Austausch der Konten, vielleicht noch unterwegs
    }
    for (const g of this.rows.groups.values()) if (this.#wanted(g)) add(hexToBytes(g.key), { conv: g.id, group: true });
    for (const i of this.rows.invites.values()) if (alive(i)) add(hexToBytes(i.id), { invite: i.id });
    return routes;
  }
  #notesKey() { return nostr.deriveKey(this.#sk, 'accanto/notizen'); }
  #reroute() {
    if (this.#rerouting || this.stopped) return;
    this.#rerouting = true;
    this.#later(() => {
      this.#rerouting = false; this.near?.refresh(); this.#rewire();
    }, 30);
  }
  #rewire() {
    const routes = this.#findRoutes(), changed = routes.size !== this.routes.size || [...routes.keys()].some(a => !this.routes.has(a));
    this.routes = routes;
    // Was mangels Weg verworfen wurde (etwa Nachrichten einer eben erst bekannten Gruppe), noch einmal anbieten lassen
    if (changed) for (const link of this.#missed) { this.#missed.delete(link); this.near?.sendTo(link, { t: 'again' }); }
    if (changed) for (const relay of this.relayMap.values()) if (this.#live(relay)) this.#sync(relay);
  }

  /** Neues live empfangen und Verpasstes nachladen; für neue Adressen von Anfang an. */
  async #sync(relay) {
    relay.stopSync?.(); relay.stopSync = null; relay.synced = false;
    const turn = relay.turn = {}, going = () => relay.turn === turn, key = `sync:${relay.url}`, started = nostr.now();
    const { at = 0, known = [] } = (await this.#kv(key)) ?? {}, before = new Set(known), all = [...this.routes].filter(([, r]) => !r.near).map(([a]) => a);
    if (!going() || !this.#live(relay)) return;
    const filters = [
      ...chunks(all.filter(a => before.has(a)), ADDRESSES_PER_FILTER).map(p => ({ kinds: [WRAP], '#p': p, since: at - WRAP_WINDOW })), // Umschläge sind bis zu 2 Tage rückdatiert
      ...chunks(all.filter(a => !before.has(a)), ADDRESSES_PER_FILTER).map(p => ({ kinds: [WRAP], '#p': p })),
    ];
    const part = new Map(filters.flatMap((f, i) => f['#p'].map(a => [a, i]))), oldest = [], receive = e => this.#receive(e);
    const live = chunks(all, ADDRESSES_PER_FILTER).map(p => ({ kinds: [LIVE], '#p': p, limit: 0 }));
    relay.stopSync = relay.subscribe([...filters, ...live], {
      onevent: e => { if (e.kind === LIVE) return this.#receiveLive(e); const i = part.get(tagValue(e.tags, 'p')); oldest[i] = Math.min(oldest[i] ?? Infinity, e.created_at); receive(e); },
      onclosed: () => going() && this.#again(relay),
      oneose: async () => {
        try {
          for (const [i, f] of filters.entries()) await this.#page(relay, f, oldest[i], receive, going);
          await this.#queue;
          if (going() && !this.stopped) { await this.#setKv(key, { at: started, known: all }); relay.synced = true; this.sync?.meet(); this.#resend(); }
        } catch { if (going()) this.#again(relay); }
      },
    });
  }
  /** Wartet etwas, das über Funk hinausginge? conv: für diesen Kontakt */
  #wants(conv) { return [...this.outbox.values()].some(e => !this.#stays(e.conv) && (conv ? this.#reaches(e.conv, conv) && !this.#handed.has(`${e.id} ${conv}`) : !this.#handed.has(`${e.id} ${e.conv}`))); }
  #waiting() { return [...this.outbox.values()].some(e => !this.#stays(e.conv)); }
  /** Warum die Seite gerade nicht schlafen darf, sonst '' */
  waking() {
    return !this.me || this.stopped ? 'kein Konto' : this.#phone?.busy ? 'Anruf' : this.burning ? 'Lagerfeuer' : this.finding().length ? 'Live-Standort' : this.near?.busy() ? 'Bluetooth-Verbindung' : this.#swapping.size ? 'Kontakttausch' : this.#fetches.size ? 'Datei unterwegs'
      : [...this.relayMap.values()].some(r => r.connected && !r.synced) ? 'Server gleicht noch ab' : this.#sweeping ? 'Ablage wird gelöscht' : this.sync?.busy ? 'Geräte gleichen sich ab' : this.#plan?.busy ? 'Geplantes geht raus' : this.#waiting() && Date.now() - this.#queued < WAITING ? 'Nachricht wartet' : '';
  }
  /**
   * Worauf die native Hülle hören muss, während die Seite schläft: { relays, filters, slow, minutes } – nur Adressen, keine Schlüssel.
   * null, solange hier noch etwas läuft. Alles Empfangene ist dann verarbeitet und gespeichert.
   */
  async watch() {
    await this.#queue; await this.store.settled?.();
    if (this.waking()) return null;
    const relays = [...this.relayMap.values()];
    const all = [...this.routes].filter(([, r]) => !r.near).map(([a]) => a);
    return {
      relays: relays.map(r => r.url), filters: chunks(all, ADDRESSES_PER_FILTER).map(p => JSON.stringify({ kinds: [WRAP], '#p': p })),
      slow: this.devices ? JSON.stringify({ kinds: [VAULT], authors: [this.#vault.pubkey, this.#jots.pubkey] }) : null, near: !!this.near && this.#wants(), // sonst braucht im Schlaf niemand nach anderen Geräten zu suchen
      minutes: this.#waiting() ? 30 : 360, // was noch wartet, braucht mich bald wieder
    };
  }
  /** Gleich ist die Seite weg: Die Kontakte in der Nähe erfahren, dass ich nur schlafe. */
  async doze() { await this.near?.farewell(); }
  /** true, solange niemand auf die App schaut: Takte strecken, Altes aus dem Speicher nehmen. Nachrichten kommen genauso schnell. */
  get calm() { return this.#calm; }
  set calm(on) { this.#calm = on; if (on) this.#restSoon(0); }
  /** Nach dem Aufwachen des Geräts oder „online“. */
  async wake() { if (this.me) { this.#plan?.run(); await Promise.all([...this.relayMap.values()].map(r => r.check())); this.retry(); } }

  /** Eigene Relays bleiben verbunden; fremde nur kurz. */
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

  // --- Einladungen ---
  /** Offene Einladungen, neueste zuerst. joined: wie viele darüber gekommen sind. */
  invites() {
    return [...this.rows.invites.values()].filter(i => alive(i) && !i.for && !i.swap).sort((a, b) => b.created - a.created)
      .map(i => ({ ...i, joined: [...this.rows.contacts.values()].filter(c => alive(c) && c.invite === i.id).length }));
  }
  async #invite(fields) { const id = channel.newSecret(); await this.#change('invites', id, { status: 'open', created: nostr.now(), ...fields }); return id; }
  newInvite(label) { return this.#invite({ label: cleanName(label) }); }
  /** Wer schon verbunden ist, bleibt es; über diesen Link kommt niemand mehr dazu. */
  revokeInvite(id) { return this.#change('invites', id, { status: 'gone' }); }
  /** Persönliche Einladungen an diese Person gelten nicht mehr. */
  async #closeInvites(pubkey) { for (const i of [...this.rows.invites.values()]) if (alive(i) && (i.for === pubkey || i.swap === pubkey)) await this.revokeInvite(i.id); }
  inviteCode(id) {
    const { relays } = this.settings, usual = relays.join() === this.defaults.relays.join();
    return channel.encodeInvite({ pubkey: this.me.pubkey, secret: id, relays: usual ? [] : relays.slice(0, MAX_RELAYS) });
  }
  #key(K, ts, more) { return { id: channel.address(K), k: bytesToHex(K), ts, ...more }; }
  /** Einladung annehmen (invite aus decodeInvite). Schreiben geht sofort, auch wenn der andere offline ist. */
  async join(invite, name, guest = nostr.generateKey()) {
    const { pubkey } = invite, row = this.contact(pubkey), own = cleanName(name), key = this.#key(channel.joinKey(guest, invite), nostr.now());
    if (pubkey === this.me.pubkey) throw new Error('That’s your own invite');
    const linked = cleanRelays(invite.relays), relays = linked.length ? linked : this.defaults.relays;
    if (!row) await this.#change('contacts', pubkey, { theirs: cleanName(invite.name), relays, met: false }, { ts: this.rows.contacts.has(pubkey) ? undefined : AUTO });
    await this.#change('contacts', pubkey, { status: 'contact', ...(own && { name: own }) }, { key: { ...key, relays } });
    const event = this.#sign({ kind: INTRO, content: this.#card(pubkey), tags: [['p', pubkey]], created_at: this.#introTime() });
    await this.#enqueue({ id: `hallo:${invite.secret}`, conv: pubkey, event, hello: { guest: bytesToHex(guest), secret: invite.secret, relays, key: key.id }, via: [key.id] });
    if (row && row.status !== 'contact' && row.keys?.length) await this.#greet(pubkey); // hat selbst schon angefragt
    return pubkey;
  }
  /** Jemand hat meine Einladung benutzt. */
  async #onHello(K, event, inviteId) {
    const invite = alive(this.rows.invites.get(inviteId)), from = event.pubkey, row = this.rows.contacts.get(from), sure = invite?.for || invite?.swap; // schon vorher entschieden, wer kommt
    if (!invite || event.kind !== INTRO || from === this.me.pubkey || tagValue(event.tags, 'p') !== this.me.pubkey || (invite.for && invite.for !== from)) return;
    const key = this.#key(K, Math.min(event.created_at, nostr.now()), { seen: true });
    if (row?.dead?.includes(key.id)) return; // dieses Hallo gehört zu einer vergessenen Verbindung
    // So alt wie möglich datieren: Was ich danach oder auf einem anderen Gerät entschieden habe, gilt.
    const ts = row && !alive(row) ? row.at.status + 1 : AUTO;
    // Blockierte bleiben blockiert; das Geheimnis merken, sonst redeten wir nach dem Entsperren aneinander vorbei.
    if (['contact', 'blocked'].includes(row?.status)) await this.#change('contacts', from, {}, { key });
    else await this.#change('contacts', from, { status: sure ? 'contact' : 'request', invite: inviteId }, { ts: sure ? Math.max(ts, invite.created) : ts, key });
    if (!this.contact(from)?.met) await this.#change('contacts', from, { met: true });
    await this.#onIntro(event, { conv: from }, row && !alive(row));
    if (invite.for) await this.#closeInvites(from);
    if (invite.swap && this.isContact(from)) await this.#settle(invite.swap, from);
    if (this.isContact(from)) await this.#greet(from); // bestätigt der Gegenseite das neue Geheimnis
  }

  // --- Vorstellen: Name und Relays, nur innerhalb eines Kanals ---
  // Zwei Vorstellungen in derselben Sekunde: Die spätere muss gewinnen.
  #introTime() { return this.lastIntro = Math.max(nostr.now(), (this.lastIntro ?? 0) + 1); }
  /** Einzelne Kontakte erfahren auch, wofür ich brenne, Gruppen und das Projekt nicht. */
  #card(conv) {
    const group = !!this.#group(conv) || conv === PROJECT.pubkey, near = this.nearOnly(conv), pages = group ? [] : near ? [this.#newest()] : this.#pages();
    return JSON.stringify({ name: this.me.name, ...(!near && { relays: this.settings.relays.slice(0, MAX_RELAYS) }), ...(!group && { likes: pages[0], pages: pages.length, ...this.#picHint(conv) }) });
  }
  /** pages: welche weiteren Seiten der Liste mitgehen, ohne Angabe alle */
  async #introduce(conv, created_at = this.#introTime(), pages) {
    const all = this.isContact(conv) && !this.nearOnly(conv) && conv !== PROJECT.pubkey ? this.#pages() : [], due = (pages ?? all.map((_, n) => n)).filter(n => n && all[n]);
    const old = e => e.kind === INTRO || (e.kind === LIKES && (due.includes(Number(tagValue(e.tags, 'seite'))) || !all[Number(tagValue(e.tags, 'seite'))]));
    for (const [id, e] of this.outbox) if (e.conv === conv && !e.hello && old(e.event)) await this.#drop(id); // überholt
    await this.#dispatch(conv, { kind: INTRO, content: this.#card(conv), created_at });
    for (const n of due) await this.#dispatch(conv, { kind: LIKES, content: JSON.stringify(all[n]), tags: [['seite', String(n)]], created_at });
  }
  /** Neu oder wieder verbunden: auch das Bild, falls die Person es sehen darf */
  async #greet(conv) { await this.#introduce(conv); await this.#tellPics(conv, true); }
  async #introduceAll() {
    const created_at = this.#introTime();
    for (const id of [...this.contacts().map(c => c.id), ...[...this.rows.groups.values()].filter(g => this.#joined(g)).map(g => g.id)]) await this.#introduce(id, created_at);
  }
  /** Eine weitere Seite der Liste eines Kontakts */
  async #onLikes({ content, created_at, tags }, conv) {
    const n = Number(tagValue(tags, 'seite')), items = parse(content);
    if (!this.isContact(conv) || !Number.isInteger(n) || n < 1 || n >= MAX_PAGES || !Array.isArray(items) || size(items) > MAX_ROW - 5000) return;
    await this.#change('likes', pageId(conv, n), { status: 'open', items: cleanLikes(items) }, { ts: Math.min(created_at, nostr.now() + 60) });
  }
  // Neues in der Liste eines Kontakts steht als Zeile im Verlauf (type love, loves: [{ title, topic }]). Sie entsteht auf jedem Gerät selbst und wird weder verschickt noch gezählt.
  #loveKey(x) { return `${x.topic.id}\n${x.title.toLowerCase()}`; }
  #lovesBefore(row) {
    const owner = this.contact(row.id) ?? this.contacts().find(({ id }) => { for (let n = 1; n < Math.max(1, this.rows.likes.get(id)?.pages ?? 1) + 1; n++) if (pageId(id, n) === row.id) return true; return false; });
    if (!owner) return null;
    if (row.id === owner.id && !alive(this.rows.likes.get(row.id))) this.firstLoves.set(owner.id, row.v); // die erste Liste ist keine Neuigkeit, auch nicht ihre weiteren Seiten
    return { conv: owner.id, items: this.theirFavorites(owner.id) };
  }
  async #lovesAfter(row, before) {
    if (!before || !this.isContact(before.conv)) return;
    const { conv } = before, items = this.theirFavorites(conv), had = new Set(before.items.map(this.#loveKey)), has = new Set(items.map(this.#loveKey)), left = this.leftLoves.get(conv) ?? new Map();
    for (const k of had) if (!has.has(k)) left.set(k, Date.now());
    this.leftLoves.set(conv, left);
    // Wieder gelöscht oder umbenannt: Dann stimmt die Zeile dazu nicht mehr.
    if (left.size) for (const msg of this.#list(conv).filter(m => m.type === 'love' && !m.gone)) {
      const loves = msg.loves.filter(x => has.has(this.#loveKey(x)) || !had.has(this.#loveKey(x)));
      if (loves.length === msg.loves.length) continue;
      if (!loves.length) { await this.remove(msg.id, { everyone: false }); continue; }
      msg.loves = loves; await this.#save(msg); this.#emit('message', { message: msg, isNew: false });
    }
    // Rückt ein Eintrag nur auf eine andere Seite, ist er kurz weg und nicht neu.
    const fresh = row.v > (this.firstLoves.get(conv) ?? 0) ? items.filter(x => !had.has(this.#loveKey(x)) && !(left.get(this.#loveKey(x)) > Date.now() - 60_000)).slice(0, 50).map(({ title, topic }) => ({ title, topic })) : [];
    if (!fresh.length) return;
    const ts = Math.min(row.v, nostr.now() + 60), last = this.#list(conv).filter(m => !m.gone).at(-1);
    if (last?.type === 'love' && last.ts <= ts) {
      last.loves = [...fresh, ...last.loves].slice(0, 50); last.ts = ts;
      await this.#save(last); this.#emit('message', { message: last, isNew: false }); return this.#emit('conversations');
    }
    const id = bytesToHex(sha256(utf8ToBytes(`love:${row.id}:${row.v}`))); // auf allen eigenen Geräten dieselbe Zeile
    if (this.msgs.has(id)) return;
    const msg = { id, conv, from: conv, mine: false, ts, kind: 'love', type: 'love', loves: fresh, text: '', file: null, style: null, tags: [], replyTo: null, links: [], reactions: {}, editedAt: null, deleted: false, saved: null, status: null, unread: false };
    this.#insert(msg); await this.#save(msg);
    this.#emit('message', { message: msg, isNew: true }); this.#emit('conversations');
  }
  /** Seiten ab from leeren */
  async #cutLikes(pubkey, from, ts) { for (let n = from; n < MAX_PAGES; n++) { const id = pageId(pubkey, n); if (alive(this.rows.likes.get(id))) await this.#change('likes', id, { status: 'gone', items: [] }, { ts }); } }
  async #onIntro({ pubkey, content, created_at }, { conv, group }, force) {
    const { name, relays, likes, pages, pic } = parse(content), card = { name: cleanName(name), relays: cleanRelays(relays) }, ts = Math.min(created_at, nostr.now() + 60); // etwas Luft: zwei Vorstellungen kurz nacheinander zählen vor
    if (!group) {
      if (Array.isArray(likes) && size(likes) <= MAX_ROW - 5000) {
        const count = Number.isInteger(pages) && pages > 0 ? Math.min(pages, MAX_PAGES) : 1;
        await this.#change('likes', conv, { status: 'open', items: cleanLikes(likes), pages: count }, { ts: force ? undefined : ts });
        await this.#cutLikes(conv, count, ts);
      }
      return void await this.#change('contacts', conv, { theirs: card.name, relays: relays && card.relays, ...(typeof pic === 'boolean' && { hasPic: pic }) }, { ts: force ? undefined : ts });
    }
    const row = this.#group(conv);
    if ((row._intro?.[pubkey]?.ts ?? 0) < ts) await this.#keep('groups', { ...row, _intro: { ...row._intro, [pubkey]: { ...card, ts } } });
  }

  // --- Kontakte ---
  contacts() { return [...this.rows.contacts.values()].filter(c => c.status === 'contact').sort((a, b) => this.displayName(a.id).localeCompare(this.displayName(b.id))); }
  blocked() { return [...this.rows.contacts.values()].filter(c => c.status === 'blocked'); }
  contact(pubkey) { return alive(this.rows.contacts.get(pubkey)); }
  isContact(pubkey) { return this.contact(pubkey)?.status === 'contact'; }
  /** So nennt sich die Person selbst. */
  theirName(pubkey) {
    const own = this.contact(pubkey)?.theirs;
    if (own) return own;
    for (const g of this.rows.groups.values()) { const name = alive(g) && (g._intro?.[pubkey]?.name || g.members.find(m => m.pubkey === pubkey)?.name); if (name) return name; }
    return '';
  }
  displayName(pubkey) { return pubkey === this.me?.pubkey ? this.me.name || 'Me' : this.contact(pubkey)?.name || this.theirName(pubkey) || 'Unnamed'; }
  // Stummschalten: gilt auf allen eigenen Geräten, Nachrichten kommen weiter an
  mutedUntil(conv) { const until = (this.#group(conv) ?? this.contact(conv))?.muted ?? 0; return until > nostr.now() ? until : 0; }
  isMuted(conv) { return !!this.mutedUntil(conv); }
  /** until: Zeitpunkt in Sekunden, 0 hebt es auf */
  mute(conv, until) { return this.#change(this.#group(conv) ? 'groups' : 'contacts', conv, { muted: Math.max(0, Math.floor(until) || 0) }); }
  renameContact(pubkey, name) { return this.#change('contacts', pubkey, { name: cleanName(name) }); }
  // --- Kennengelernt, zuletzt in der Nähe ---
  /** { since, at, n }: kennengelernt, zuletzt in Funkweite, wie oft begegnet. at und n sind 0, wenn wir uns noch nie über Funk gesehen haben. */
  meetings(pubkey) {
    const c = this.contact(pubkey), { at = 0, n = 0 } = c?.seen ?? {};
    return { since: c?.since || c?.spark?.at || Math.min(...(c?.keys ?? []).map(k => k.ts), Infinity) || 0, at: this.near?.has(pubkey) ? nostr.now() : at, n };
  }
  /** In Funkweite gekommen (on) oder gegangen. Kurze Aussetzer sind keine neue Begegnung. */
  async #saw(conv, on) {
    if (!this.isContact(conv)) return;
    const now = nostr.now(), { at = 0, n = 0 } = this.contact(conv).seen ?? {}, fresh = !n || (on && now - at > MEETING);
    if (fresh || now - at > 600) await this.#change('contacts', conv, { seen: { at: Math.max(now, at), n: n + (fresh ? 1 : 0) } });
  }

  // --- Chatfarbe ---
  color(conv) { return (this.#group(conv) ?? this.contact(conv))?.color || ''; }
  setColor(conv, color) { return this.#change(this.#group(conv) ? 'groups' : 'contacts', conv, { color: isColor(color) ? color : '' }); }

  // --- Profilbilder: ein kleines Vorschaubild (picture.js). Kontakte sehen meins erst, wenn ich es für sie freigegeben habe; bis dahin erfahren sie nur, dass es eins gibt. ---
  // Tabelle pics, je Zeile pic: { data: Base64, at }: unter meinem Schlüssel meins, unter dem eines Kontakts seins, mit OWN dahinter das, was ich mir für ihn ausgesucht habe. Eine Gruppe hat nur Letzteres.
  // Am Kontakt: show 'yes' | 'no' (sieht meins; leer: noch nicht entschieden), askedPic (ich habe gefragt, das ist zugleich meine Zusage), hasPic, wantsPic (die Gegenseite hat eins, hat gefragt),
  // hushPic (weggeklickt: 1 Hinweis, 2 Anfrage), picTold { state, at } (was ich zuletzt geschickt habe).
  // Eine Nachricht PIC trägt immer den ganzen Stand: { has, yes: du siehst meins, ask: ich möchte deins, pic }.
  #pic(id) { const pic = this.rows.pics.get(id)?.pic; return pic?.data ? pic : null; }
  /** Was für jemanden angezeigt wird, Base64 oder '': mein Bild für die Person, sonst ihr freigegebenes */
  picture(id) {
    if (id === this.me?.pubkey) return this.#pic(id)?.data ?? '';
    if (this.#group(id)) return this.#pic(id + OWN)?.data ?? '';
    return this.contact(id) && (this.#pic(id + OWN) ?? (this.isContact(id) && this.#pic(id)))?.data || '';
  }
  /** Für die Anzeige beim Kontakt. shown: sieht meins, got: hat mir seins gegeben, own: Ich habe mir eins ausgesucht */
  pictures(conv) {
    const { show, askedPic: asked = false, hasPic: has = false, wantsPic, hushPic: hushed = 0 } = this.contact(conv) ?? {}, shown = show === 'yes', got = !!this.#pic(conv) || this.shots(conv).length > 0;
    return { shown, got, own: !!this.#pic(conv + OWN), asked: asked && !got, has: has && !got, wants: !!wantsPic && !shown, hushed };
  }
  #setPic(id, bytes) {
    const data = bytes ? toBase64(bytes) : '';
    if (bytes && !openPicture(data)) throw new Error('Accanto can’t use this picture.');
    return this.#change('pics', id, { pic: { data, at: Math.max(nostr.now(), (this.rows.pics.get(id)?.pic?.at ?? 0) + 1) } });
  }
  /** Mein Bild, fertig verkleinert; null entfernt es. Wer es sehen darf, bekommt die neue Fassung. */
  async setPicture(bytes) { await this.#setPic(this.me.pubkey, bytes); for (const { id } of this.contacts()) await this.#tellPic(id); }
  /** Bild für einen Kontakt oder eine Gruppe, das nur ich sehe; null: wieder seins, bei der Gruppe wieder keins */
  async setPictureFor(id, bytes) { if (this.isContact(id) || this.#group(id)) await this.#setPic(id + OWN, bytes); }
  /** Freigeben, auch als Antwort auf eine Anfrage, oder zurücknehmen */
  async showPicture(pubkey, on) {
    if (!this.isContact(pubkey)) return;
    await this.#change('contacts', pubkey, on ? { show: 'yes' } : { show: 'no', askedPic: false, wantsPic: false }); await this.#tellPics(pubkey);
  }
  /** Um das Bild bitten. Meins geht erst mit, wenn die Gegenseite zustimmt. */
  async askPicture(pubkey, on = true) {
    if (!this.isContact(pubkey)) return;
    if (on && this.contact(pubkey).wantsPic) return this.showPicture(pubkey, true); // sie hat schon zugestimmt
    await this.#change('contacts', pubkey, { askedPic: on, ...(on && this.contact(pubkey).show === 'no' && { show: '' }) }); await this.#tellPics(pubkey);
  }
  /** Leiste im Chat weggeklickt; auf der Kontaktseite geht es weiter */
  hushPicture(pubkey) { return this.#change('contacts', pubkey, { hushPic: this.pictures(pubkey).wants ? 2 : 1 }); }
  /** Für neue Kontakte, wenn sie mein Bild von selbst bekommen sollen */
  #welcome(id, old) { return this.settings.showPic && id !== PROJECT.pubkey && !old?.show && !['contact', 'blocked'].includes(old?.status) && { show: 'yes' }; }
  #picHint(conv) { const show = this.contact(conv)?.show; return show !== 'yes' && { pic: show !== 'no' && this.#hasPics }; } // wer es sehen darf, bekommt es gleich selbst
  get #hasPics() { return !!this.#pic(this.me.pubkey) || this.#shownShots.length > 0; }
  /** Schickt den Stand, wenn er sich geändert hat; again: auch noch einmal. */
  async #tellPics(conv, again = false) { await this.#tellPic(conv, again); await this.#tellShots(conv, again); }
  async #tellPic(conv, again = false) {
    const c = this.contact(conv), mine = this.#pic(this.me.pubkey), yes = c?.show === 'yes', has = this.#hasPics && c?.show !== 'no', ask = !!c?.askedPic;
    if (!this.#takesPics(conv)) return;
    const state = [+has, +yes, +ask, yes && mine ? mine.at : 0].join(' '), last = c.picTold || { state: '0 0 0 0', at: 0 }, at = Math.max(nostr.now(), last.at + 1, (this.lastIntro ?? 0) + 1); // immer jünger als das Letzte, auch wenn das von meinem anderen Gerät kam, und als der Hinweis in der Vorstellung
    if (state === last.state && !(again && (yes || ask))) return;
    await this.#change('contacts', conv, { picTold: { state, at } }); await this.#tell(conv, PIC, { has, yes, ask, ...(yes && mine && { pic: mine.data }) }, at);
  }
  /** Wer mich noch nicht angenommen hat, nähme auch kein Bild. */
  #takesPics(conv) { return this.isContact(conv) && !!this.contact(conv).met && conv !== PROJECT.pubkey && !!this.#channel(conv); }
  /** Der neue Stand löst alles ab, was davon noch unterwegs ist. */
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
    // Meins gebe ich nur her, wenn ich selbst gefragt oder es schon freigegeben hatte.
    if (this.contact(conv).askedPic && (yes === true || ask === true)) await this.#change('contacts', conv, { askedPic: false, show: 'yes' });
    const now = this.pictures(conv), again = ask === true && now.shown && Date.now() - (this.#picAgain.get(conv) ?? 0) > PIC_AGAIN; // fragt trotz Freigabe: Dann ist es nie angekommen
    if (again) this.#picAgain.set(conv, Date.now());
    await this.#tellPics(conv, again);
    if (now.wants && !before.wants && now.hushed < 2) this.#emit('picwish', { conv });
  }
  /** Mit dem Kontakt gehen seine Bilder. Nur knapp jünger als das letzte, damit nach dem Wiederverbinden auch zählt, was mit nachgehender Uhr kommt. */
  async #cutPics(pubkey) {
    const { at } = this.rows.pics.get(pubkey)?.pic ?? {};
    if (at) await this.#change('pics', pubkey, { pic: null }, { ts: at + 1 });
    if (this.#pic(pubkey + OWN)) await this.#change('pics', pubkey + OWN, { pic: null });
    const { status } = this.rows.pics.get(pubkey + SHOTS) ?? {};
    if (status) await this.#change('pics', pubkey + SHOTS, { status: null, seen: [] }, { ts: status.at + 1 });
  }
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

  // --- Statusbilder: dieselbe Freigabe wie das Profilbild ---
  // Tabelle pics unter Kennung + SHOTS: status { list, at }, bei mir selbst meine, beim Kontakt seine, jeweils die ganze Liste (cleanShots); seen: welche ich angesehen habe, das wissen nur meine Geräte.
  // Am Kontakt statusTold wie picTold. Die Dateien liegen verschlüsselt auf einem Datei-Server, sobald sie jemand von dort braucht, für Bekanntschaften über Funk nur hier (blobs, shot).
  /** Statusbilder einer Person in ihrer Reihenfolge; fresh: noch nicht angesehen, waiting: noch nicht auf einem Server. Bei mir stehen auch die, die sonst niemand sieht: hidden, over (Zeit abgelaufen). */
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
  /** Fertig verkleinertes Bild, dazu eine winzige Vorschau (Base64) und die Angaben (shotInfo) */
  async addShot({ bytes, w, h, thumb = '', ...info }) {
    if (this.#myShots.length >= MAX_SHOTS) throw new Error('You already have 15 status photos. Remove one first.');
    return this.#putShot(bytes, (list, file) => [...list, { ...file, w, h, ts: nostr.now(), ...shotInfo(info), thumb }]);
  }
  /** Ein anderes Bild am selben Platz, Titel und alles andere bleiben. Für die Kontakte ist es ein neues. */
  async replaceShot(x, { bytes, w, h, thumb = '' }) {
    if (!this.#myShots.some(s => s.x === x)) throw new Error('This photo no longer exists.');
    let url = ''; const id = await this.#putShot(bytes, (list, file) => list.map(s => s.x === x ? (url = s.url, { ...s, ...file, w, h, ts: nostr.now(), thumb }) : s));
    this.#removeFile(x, url ? [url] : []); return id;
  }
  async #putShot(bytes, change) {
    if (!openShot(bytes)) throw new Error('Accanto can’t use this picture.');
    const { me } = this, { data, key, nonce } = await blossom.encryptFile(bytes), x = await blossom.sha256Hex(data);
    await this.store.put('blobs', { id: x, data });
    if (this.me !== me) throw new Error('Abgemeldet');
    this.blobs.push({ id: x, ts: nostr.now(), size: data.length, shot: true, wait: true }); await this.#setKv('blobs', this.blobs);
    try { await this.#setShots(list => change(list, { x, url: '', key, nonce })); } catch (e) { await this.#dropBlob(x); throw e; }
    this.#uploadLate(); return x;
  }
  /** info: was sich an den Angaben ändert (shotInfo) */
  changeShot(x, info) { return this.#setShots(list => list.map(s => { if (s.x !== x) return s; const { text, title, until, style, off, ...file } = s; return { ...file, ...shotInfo({ text, title, until, style, off, ...info }) }; })); }
  /** In dieser Reihenfolge sehen es auch die Kontakte; to: neuer Platz ab 0 */
  moveShot(x, to) { return this.#setShots(list => { const shot = list.find(s => s.x === x), rest = list.filter(s => s.x !== x); return shot ? rest.toSpliced(to, 0, shot) : list; }); }
  async removeShot(x) {
    const shot = this.#myShots.find(s => s.x === x);
    if (shot) { await this.#setShots(list => list.filter(s => s.x !== x)); this.#removeFile(x, shot.url ? [shot.url] : []); }
  }
  /** Angesehen. Die andere Person erfährt davon nichts. */
  async seeShot(id, x) {
    const list = this.shots(id);
    if (list.some(s => s.x === x && s.fresh)) await this.#change('pics', id + SHOTS, { seen: list.filter(s => !s.fresh || s.x === x).map(s => short(s.x)) });
  }
  /** Das Bild selbst, nur zum Ansehen: Es wird nirgends abgelegt. */
  async fetchShot(id, x) {
    const s = this.shots(id).find(s => s.x === x);
    if (!s) throw new Error('This photo no longer exists.');
    const file = { ...s, url: s.url || null, max: MAX_SHOT + 16 }, msg = { conv: id, from: id, ts: s.ts, file }, bytes = file.url && !this.blobs.some(b => b.id === x) ? await this.fetchFile(msg) : await this.#nearFetch(msg), found = openShot(bytes);
    if (!found) throw new Error('Couldn’t show this photo.');
    return { bytes, mime: found.mime };
  }
  /** Braucht jemand meine Statusbilder von einem Server? */
  #shotsTravel() { return this.devices || this.contacts().some(c => c.show === 'yes' && !c._funk && c.id !== PROJECT.pubkey); }
  async #tellShots(conv, again = false) {
    if (!this.#takesPics(conv)) return;
    const c = this.contact(conv), near = this.nearOnly(conv), mine = c.show === 'yes' ? this.#shownShots : [], list = near ? mine.map(s => ({ ...s, url: '' })) : mine.filter(s => s.url);
    if (!near && list.length < mine.length) this.#uploadLate(); // danach geht der Rest hinaus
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
  /** Hochgeladen: Jetzt erfahren es alle, die es von dort holen. */
  async #shotUp(x, url) {
    if (this.#myShots.some(s => s.x === x)) return this.#setShots(list => list.map(s => s.x === x ? { ...s, url } : s));
    this.#removeFile(x, [url]); // inzwischen entfernt
  }
  #shotTimer = null;
  /** Läuft die Zeit eines Statusbilds ab, verschwindet es überall: beim Kontakt samt Schlüssel, meins aus der Liste für die anderen. */
  #watchShots() {
    clearTimeout(this.#shotTimer); this.#timers.delete(this.#shotTimer);
    const now = nostr.now(), mine = this.me?.pubkey + SHOTS, ends = [...this.rows.pics.values()].flatMap(r => r.status?.list.filter(s => s.until && (s.until > now || r.id !== mine)).map(s => s.until) ?? []);
    if (ends.length) this.#shotTimer = this.#later(() => this.#endShots().catch(e => console.warn('Statusbilder', e.message)), Math.min(Math.max(1, Math.min(...ends) - now) * 1000 + 50, 2 ** 31 - 1));
  }
  async #endShots() {
    const now = nostr.now(), mine = this.me.pubkey + SHOTS;
    for (const { id, status, seen = [], at } of [...this.rows.pics.values()]) {
      const list = id !== mine && status?.list.filter(s => isShown(s, now));
      if (!list || list.length === status.list.length) continue;
      await this.#change('pics', id, { status: { list, at: status.at } }, { ts: at.status + 1 }); // nur knapp jünger, die nächste Liste muss gewinnen
      await this.#change('pics', id, { seen: seen.filter(s => list.some(({ x }) => short(x) === s)) });
    }
    for (const { id } of this.contacts()) await this.#tellPics(id);
    this.#watchShots(); this.#emit('pics', { id: this.me.pubkey });
  }
  /** Verschlüsselt hier liegen bleibt nur, was noch auf einen Server soll oder jemand über Funk holen könnte. */
  async #tidyShots() {
    const keep = b => this.#myShots.some(s => s.x === b.id) && (b.wait || b.late || this.settings.near || this.contacts().some(c => c._funk));
    for (const b of this.blobs.filter(b => b.shot && !keep(b))) await this.#dropBlob(b.id);
  }

  /** Vergessen: Geheimnis und Verlauf weg. Die Person erreicht mich nicht mehr und erfährt nichts davon. */
  async removeContact(pubkey) {
    this.stopFind(pubkey); // solange die anderen mich noch hören
    await this.#closeInvites(pubkey);
    const row = this.rows.contacts.get(pubkey), dead = [...(row?.keys ?? []).map(k => k.id), ...(row?.offer ? [this.#offer(row.offer).id] : [])];
    await this.#change('contacts', pubkey, { status: 'gone', name: '', theirs: '', relays: [], offer: null, was: null, muted: 0, since: 0, seen: null, color: '', live: false, lastSeen: false, show: '', askedPic: false, hasPic: false, wantsPic: false, hushPic: 0, picTold: null, statusTold: null }, { dead });
    if (row?._once) await this.#keep('contacts', { ...this.rows.contacts.get(pubkey), _once: undefined });
    await this.#cutLikes(pubkey, 0); await this.#cutPics(pubkey);
  }
  async block(pubkey) {
    this.stopFind(pubkey);
    const status = this.contact(pubkey)?.status;
    if (status !== 'blocked') await this.#change('contacts', pubkey, { status: 'blocked', was: status ?? null, lastSeen: false });
    await this.#closeInvites(pubkey);
  }
  /** Danach kommt auch an, was die Person inzwischen geschrieben hat, soweit es noch auf den Servern liegt. */
  async unblock(pubkey) {
    const { was, keys, offer } = this.contact(pubkey) ?? {};
    if (!was || !(keys?.length || offer)) return void await this.removeContact(pubkey);
    await this.#change('contacts', pubkey, { status: was });
    if (was === 'contact' && !await this.#joinOffer(pubkey)) await this.#greet(pubkey); // Umzüge und neue Namen nachholen
  }

  /** Jemanden aus einer Gruppe als Kontakt anfragen: eine Einladung, die nur diese Person öffnen kann. Darf man wiederholen. */
  async askMember(pubkey) {
    const secret = this.asked(pubkey)?.id ?? await this.#invite({ for: pubkey }), content = nostr.encrypt44(this.inviteCode(secret), nostr.conversationKey(this.#sk, pubkey)), created_at = this.#introTime();
    for (const g of this.rows.groups.values()) if (this.#joined(g) && g.members.some(m => m.pubkey === pubkey)) await this.#dispatch(g.id, { kind: OFFER, content, created_at });
  }
  asked(pubkey) { return [...this.rows.invites.values()].find(i => alive(i) && i.for === pubkey); }
  /** Eine persönliche Anfrage nehmen alle meine Geräte an, vielleicht gleichzeitig: Der Gastschlüssel ist fest abgeleitet, so kommen alle auf dasselbe Geheimnis. */
  #offer(code) {
    const invite = channel.decodeInvite(code), guest = nostr.deriveKey(this.#sk, `accanto/gast:${invite.secret}`);
    return { invite, guest, id: channel.address(hexToBytes(invite.secret)), key: channel.address(channel.joinKey(guest, invite)) };
  }
  /** Liegt eine noch nicht angenommene Anfrage vor, annehmen. */
  async #joinOffer(pubkey) {
    const { offer, keys = [], dead = [] } = this.contact(pubkey) ?? {}, o = offer && this.#offer(offer);
    if (!o || keys.some(k => k.id === o.key) || dead.includes(o.key)) return false;
    await this.join(o.invite, '', o.guest);
    return true;
  }
  async #onOffer({ pubkey: from, content, created_at }) {
    let code, o;
    try { code = nostr.decrypt44(content, nostr.conversationKey(this.#sk, from)); o = this.#offer(code); } catch { return; } // für jemand anderen
    const row = this.rows.contacts.get(from), old = row?.offer && this.#offer(row.offer).id;
    if (o.invite.pubkey !== from || row?.offer === code || row?.dead?.some(d => d === o.id || d === o.key) || row?.keys?.some(k => k.id === o.key)) return;
    // Es gilt die jüngste Anfrage; überholte merken, sonst hielte ein neues Gerät sie wieder für neu.
    const sent = Math.min(created_at, nostr.now() + 60), late = old && sent <= row.at.offer;
    if (late) return void (old !== o.id && await this.#change('contacts', from, {}, { dead: [o.id] }));
    await this.#change('contacts', from, { offer: code }, { ts: old ? sent : Math.max(sent, (row?.at.offer ?? 0) + 1), dead: old && old !== o.id ? [old] : [] });
    if (row?.status === 'contact') return void await this.#joinOffer(from);
    const relays = cleanRelays(o.invite.relays), ts = row && !alive(row) ? row.at.status + 1 : AUTO;
    await this.#change('contacts', from, { status: 'request', theirs: this.theirName(from), relays: relays.length ? relays : this.defaults.relays }, { ts });
  }

  // --- Gespräche: id = Kontoschlüssel des Kontakts, Gruppen-id oder der eigene Schlüssel (Notizen) ---
  #group(id) { return alive(this.rows.groups.get(id)); }
  groupCreator(id) { return this.#group(id)?.creator; }
  #list(conv) { if (!this.byConv.has(conv)) this.byConv.set(conv, []); return this.byConv.get(conv); }

  // --- Gedächtnis: Von alten Nachrichten bleibt in msgs nur ein gemeinsamer Platzhalter je Weg ({ asleep, conv, via, gone, n }), der Rest liegt im Store ---
  // Wer eine alte braucht, holt sie mit #msg oder #load; sie bleibt dann eine Weile. In byConv stehen nur die wachen.
  #place(way) {
    if (!this.ways.has(way)) { const [conv, ...via] = way.split(' '), gone = via.at(-1) === '-'; if (gone) via.pop(); this.ways.set(way, { asleep: true, way, conv, via: via.length ? via : undefined, gone, n: 0 }); }
    return this.ways.get(way);
  }
  #sleep(m) { const p = this.#place(rows.wayOf(m)); p.n++; this.msgs.set(m.id, p); }
  /** Zeilen aus dem Store aufwecken, soweit sie noch schlafen */
  #awake(found) {
    const fresh = new Map();
    for (const { way, marks, ...m } of found) {
      const p = this.msgs.get(m.id);
      if (!p?.asleep) continue;
      p.n--; this.msgs.set(m.id, m);
      if (!m.gone) { if (!fresh.has(m.conv)) fresh.set(m.conv, []); fresh.get(m.conv).push(m); }
    }
    for (const [conv, list] of fresh) this.byConv.set(conv, this.#list(conv).concat(list).sort((a, b) => a.ts - b.ts));
  }
  /** Beim Start: überall die neuesten, dazu was noch etwas zu erledigen hat */
  async #remind() {
    await Promise.all((await this.store.ways()).map(async way => {
      const ids = await this.store.ids(way), p = this.#place(way);
      for (const id of ids) this.msgs.set(id, p);
      p.n += ids.length;
      if (!p.gone) this.#awake(await this.store.along(way, ids.at(-RECENT)));
    }));
    this.#awake(await this.store.marked('wach'));
    if ([...this.byConv.values()].some(list => list.length > RECENT + SPARE)) this.#restSoon();
  }
  /** Eine Nachricht, wach. Entferntes bleibt ein Platzhalter mit gone. */
  async #msg(id) {
    const known = this.msgs.get(id);
    if (!known?.asleep || known.gone) return known;
    const row = await this.store.get('messages', id);
    if (row && this.msgs.get(id) === known) { this.#awake([row]); this.#woken.set(id, Date.now()); this.#restSoon(); }
    return this.msgs.get(id);
  }
  /** Den ganzen Verlauf eines Gesprächs aufwecken, ohne conv alle. gone: auch, was entfernt ist */
  async #load(conv, gone = false) {
    const asleep = () => [...this.ways.values()].filter(p => p.n > 0 && (!p.gone || gone) && (!conv || p.conv === conv)), key = conv ?? '';
    for (const c of conv ? [conv] : this.byConv.keys()) this.#woken.set(c, Date.now());
    if (!asleep().length) return;
    if (!this.#loads.has(key) || gone) this.#loads.set(key, Promise.all(asleep().map(async p => this.#awake(await this.store.along(p.way)))).finally(() => { this.#loads.delete(key); this.#restSoon(); }));
    await this.#loads.get(key);
    for (const c of conv ? [conv] : this.byConv.keys()) this.#woken.set(c, Date.now());
  }
  /** Solange ein Gespräch offen ist, schläft darin nichts ein. Liefert die Abmeldung. */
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
    const before = Date.now() - (this.#calm ? 2500 : REST / 2);
    for (const [key, at] of this.#woken) if (at < before) this.#woken.delete(key);
    for (const [conv, list] of this.byConv) {
      const cut = list.length - RECENT;
      if (cut <= 0 || this.#held.has(conv) || this.#woken.has(conv)) continue;
      const open = this.#small(conv), stay = list.filter((m, i) => i >= cut || this.#woken.has(m.id) || this.outbox.has(m.id) || this.#busy(m, open) || (this.#sleep(m), false));
      if (stay.length < list.length) this.byConv.set(conv, stay);
    }
    if (this.#woken.size) this.#restSoon();
  }
  /** Ungelesenes, Spiele, Suchen und offene Quittungen bleiben wach, Anfragen ganz: Mit dem Annehmen werden Quittungen fällig. */
  #busy(m, open = this.#small(m.conv)) { return !!m.unread || ['game', 'find'].includes(m.type) || (!m.mine && !open && this.#asks(m.conv)) || this.#dues(m, open).length > 0; }
  /** Noch nicht angenommen */
  #asks(conv) { const g = this.#group(conv); return g ? !this.#joined(g) : this.contact(conv)?.status === 'request'; }
  /** Der einzige Weg in den Store */
  #store(m) { return this.store.put('messages', { ...m, way: rows.wayOf(m), marks: rows.marksOf(m, !m.gone && this.#busy(m)) }); }

  /** Ich bin drin: selbst angelegt, angenommen oder von einem Kontakt geholt. */
  #joined(g) { return !!alive(g) && (!!g.accepted || this.isContact(g.creator)); }
  /** Auch Anfragen, aber nichts von Blockierten. */
  #wanted(g) { return !!alive(g) && (!!g.accepted || this.contact(g.creator)?.status !== 'blocked'); }
  /** Wege (Geheimnis, abweichende Relays) und Mitglieder (ohne mich); null, wenn es das Gespräch nicht mehr gibt. */
  #channel(conv) {
    if (conv === this.me.pubkey) return { legs: [{ id: conv, K: this.#notesKey(), seen: true }], peers: [], bind: ['p', conv] };
    const group = this.#group(conv), keys = this.contact(conv)?.keys ?? [], proven = keys.find(k => k.seen);
    if (group) return { legs: [{ id: conv, K: hexToBytes(group.key), seen: true }], peers: group.members.map(m => m.pubkey).filter(p => p !== this.me.pubkey), bind: ['g', conv] };
    // Ein neues Geheimnis hat die Gegenseite vielleicht nie bekommen (Einladung zurückgezogen): Bis sie es benutzt, geht alles auch über das letzte bewährte, nach einer Woche nur noch darüber.
    // Dasselbe gilt für fast gleich alte: Welches wirklich neuer ist, lässt sich bei abweichenden Uhren nicht sagen.
    const legs = keys.filter(k => !proven || (k.ts >= proven.ts - DAY && (k.seen || k.ts > nostr.now() - UNPROVEN))).map(({ id, k, seen, relays }) => ({ id, K: hexToBytes(k), seen: !!seen, ...(!seen && { relays }) }));
    return legs.length ? { legs, peers: [conv], bind: ['p', conv] } : null;
  }
  conversation(id) {
    const group = this.#group(id), contact = this.contact(id);
    if (id !== this.me.pubkey && !group && !contact) return null;
    // Ein neuer Zug holt die Partie nach oben.
    const list = this.#list(id).filter(m => !m.gone), when = m => Math.max(m.ts, m.active ?? 0), last = list.reduce((a, m) => a && when(a) > when(m) ? a : m, null);
    return {
      id, group: !!group, notes: id === this.me.pubkey, peers: group ? this.#channel(id).peers : [id], name: group ? group.name || 'Group' : id === this.me.pubkey ? 'Notes to self' : this.displayName(id),
      last, ts: last ? when(last) : 0, muted: this.isMuted(id), typing: [...(this.typers.get(id)?.keys() ?? [])], near: !!this.near?.around(id), unread: list.filter(m => m.unread && !m.deleted).length,
      accepted: group ? this.#joined(group) : contact?.status !== 'request',
      waiting: contact?.status === 'contact' && !contact.met, // hat meine erste Nachricht noch nicht angenommen
      nearOnly: !!contact?._funk, swap: { mine: !!contact?._funk?.mine, theirs: !!contact?._funk?.theirs }, // siehe offerSwap
    };
  }
  conversations() {
    const ids = [...this.rows.contacts.values()].filter(c => ['contact', 'request'].includes(c.status)).concat([...this.rows.groups.values()].filter(g => this.#wanted(g))).map(r => r.id);
    if (this.#list(this.me.pubkey).some(m => !m.gone)) ids.push(this.me.pubkey);
    return ids.map(id => this.conversation(id)).sort((a, b) => b.ts - a.ts || a.name.localeCompare(b.name));
  }
  async acceptConversation(id) {
    this.#receiptSoon(id);
    if (this.#group(id)) { await this.#change('groups', id, { accepted: true }); return this.#introduce(id); }
    if (await this.#joinOffer(id)) return;
    await this.#change('contacts', id, { status: 'contact' }); await this.#greet(id);
  }
  /** Bei Kontakten nur der Verlauf auf diesem Gerät; eine Gruppe wird verlassen, auf allen eigenen Geräten. */
  async deleteConversation(id) {
    this.stopFind(id); await this.#plan?.dropAll(id);
    if (this.#group(id) && this.#pic(id + OWN)) await this.#change('pics', id + OWN, { pic: null });
    if (this.#group(id)) return void await this.#change('groups', id, { status: 'gone', key: '', members: [], name: '' });
    await this.#load(id);
    for (const m of [...this.#list(id)]) await this.remove(m.id, { everyone: false });
    this.#emit('conversations');
  }
  /** Gehört zu einem Gespräch, das es nicht mehr gibt, oder kam nur über inzwischen vergessene Geheimnisse (via). */
  #stale({ conv, via }) {
    if (conv === this.me.pubkey || this.#group(conv)) return false;
    const contact = this.contact(conv);
    return !contact || (!!via?.length && via.every(id => contact.dead?.includes(id)));
  }
  async #forget() {
    const gone = new Set();
    for (const [table, map] of [['messages', this.msgs], ['ops', this.ops], ['outbox', this.outbox], ['held', this.held], ['near', this.recent]]) for (const [id, x] of map) if (this.#stale(x)) { if (x.asleep) x.n--; else gone.add(x); map.delete(id); await this.store.delete(table, id); }
    if (!gone.size) return;
    for (const [conv, list] of this.byConv) { const rest = list.filter(m => !gone.has(m)); if (rest.length) this.byConv.set(conv, rest); else this.byConv.delete(conv); }
    for (const [target, set] of this.opTargets) { for (const op of set) if (gone.has(op)) set.delete(op); if (!set.size) this.opTargets.delete(target); }
  }
  /** Dasselbe kam (oder ging) über einen weiteren Weg. */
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

  // --- Gruppen: ein gemeinsames Geheimnis, das der Ersteller jedem Mitglied im jeweiligen Paar-Kanal gibt ---
  async createGroup(pubkeys, name) {
    const peers = uniq(pubkeys).filter(p => this.isContact(p) && !this.nearOnly(p));
    if (peers.length < 2) throw new Error('A group needs at least two contacts');
    if (peers.length >= MAX_MEMBERS) throw new Error(`${MAX_MEMBERS} members at most`);
    const nonce = channel.newSecret(), id = channel.groupId(this.me.pubkey, nonce), usual = this.defaults.relays.join();
    // Nur wie sich die Leute selbst nennen: Mein eigener Name für sie geht niemanden etwas an.
    const members = [this.me.pubkey, ...peers].map(pubkey => {
      const relays = this.#relaysOf(pubkey).slice(0, 3);
      return { pubkey, name: pubkey === this.me.pubkey ? this.me.name : this.theirName(pubkey), ...(relays.join() !== usual && { relays }) };
    });
    const group = { nonce, key: bytesToHex(randomBytes(32)), name: cleanName(name) || members.map(m => m.name).filter(Boolean).join(', ').slice(0, 60), members };
    if (size(group) > 35_000) throw new Error('The group is too big');
    await this.#change('groups', id, { ...group, creator: this.me.pubkey, status: 'open', accepted: true, created: nostr.now() });
    for (const p of peers) await this.#dispatch(p, { kind: GROUP, content: JSON.stringify(group) });
    return id;
  }
  async #onGroup({ pubkey: creator, content, created_at }) {
    const { nonce, key, name, members } = parse(content);
    if (!/^[0-9a-f]{32}$/.test(nonce) || !isHex64(key) || !Array.isArray(members) || members.length > MAX_MEMBERS) return;
    const id = channel.groupId(creator, nonce), all = members.filter(m => isHex64(m?.pubkey) && nostr.isPoint(m.pubkey)), keys = all.map(m => m.pubkey);
    if (this.rows.groups.has(id) || new Set(keys).size !== members.length || !keys.includes(creator) || !keys.includes(this.me.pubkey)) return;
    const clean = all.map(m => { const relays = cleanRelays(m.relays); return { pubkey: m.pubkey, name: cleanName(m.name), ...(relays.length && { relays }) }; });
    if (size(clean) > MAX_ROW) return;
    await this.#change('groups', id, { nonce, key, name: cleanName(name), members: clean, creator, status: 'open', created: created_at, ...(this.isContact(creator) && { accepted: true }) }, { ts: created_at });
  }
  async renameGroup(id, name) {
    const title = cleanName(name);
    if (!title) throw new Error('The group needs a name');
    const event = await this.#dispatch(id, { kind: TITLE, content: title, created_at: Math.max(nostr.now(), (this.#group(id)?.at.name ?? 0) + 1) });
    await this.#change('groups', id, { name: title }, { ts: event.created_at });
  }

  /** tag: nur Nachrichten dieses Threads */
  async markRead(id, tag) {
    const unread = this.#list(id).filter(m => m.unread && (!tag || inThread(m.tags, tag)));
    for (const m of unread) await this.#see(m);
    if (unread.length) { this.#emit('conversations'); this.#receiptSoon(id); }
  }
  async #see(msg) {
    msg.unread = false;
    if (!this.settings.receipts) msg.quiet = true; // gilt für immer, auch wenn die Bestätigung später wieder an ist
    if (msg.game) msg.seenMove = this.game(msg.id)?.moves.at(-1)?.id;
    await this.#save(msg);
  }
  /** Schreibt nur, was noch gilt: Während des Wartens kann die Nachricht hier gelöscht worden sein. */
  async #save(msg) { if (this.msgs.get(msg.id) === msg) await this.#store(msg); }
  /** Nur diese eine, etwa eine Partie, die gerade offen ist. */
  async markSeen(id) { const msg = this.message(id); if (msg?.unread) { await this.#see(msg); this.#emit('conversations'); this.#receiptSoon(msg.conv); } }
  /** now: nur, was gerade im Speicher ist */
  async messages(id, { now } = {}) { if (!now) await this.#load(id); return this.#list(id).filter(m => !m.gone); }
  /** Schläft hier noch etwas, das messages(id) erst laden müsste? */
  hasOlder(id) { return [...this.ways.values()].some(p => p.conv === id && !p.gone && p.n > 0); }
  /** null auch für eine alte, die gerade schläft; in einem offenen Gespräch (hold, messages) sind alle da */
  /** Wie message, holt aber auch eine ältere, die gerade nur im Store liegt */
  async recall(id) { await this.#msg(id); return this.message(id); }
  message(id) { const m = this.msgs.get(id); return m && !m.gone && !m.asleep ? m : null; }
  /** Die Bilder, die mit diesem zusammen verschickt wurden, soweit sie wach sind; sonst nur die Nachricht selbst */
  together(id) {
    const msg = this.message(id), list = msg?.album ? this.#list(msg.conv) : [];
    return msg?.album ? albumRun(list, list.lastIndexOf(msg), x => x.gone).filter(x => !x.deleted) : msg ? [msg] : [];
  }

  // --- Empfangen ---
  #receive(wrap) {
    if (this.seen.has(wrap?.id) || !nostr.hasValidId(wrap)) return;
    const route = this.routes.get(tagValue(wrap.tags, 'p'));
    if (!route) return true;
    this.seen.add(wrap.id);
    this.#queue = this.#queue.then(async () => {
      if (this.stopped) return;
      let K, event;
      try { ({ K, event } = route.invite ? channel.openHello(wrap, this.#sk, route.invite) : { event: channel.open(wrap, route.secret) }); } catch { /* Müll oder gefälscht */ }
      if (event) await (route.invite ? this.#onHello(K, event, route.invite) : this.#apply(event, { ...route, conv: this.#who(route.conv) }));
      await this.store.put('seen', { id: wrap.id, ts: wrap.created_at });
      await new Promise(r => setTimeout(r)); // Oberfläche zwischendurch zeichnen lassen
    }).catch(e => { this.seen.delete(wrap.id); console.error('Empfang', e); });
  }
  async #apply(event, route) {
    // Erst verarbeiten, dann als bekannt merken: Geht die App dazwischen aus, holt sie es über Funk noch einmal.
    if (await this.#take(event, route) !== false && event.pubkey !== this.me?.pubkey) await this.#remember(event, this.#who(route.conv), route.key && [route.key]);
  }
  /** false: gehört nicht hierher. event ist mit dem Konto des Absenders signiert. Hier zählt, ob er in diesem Kanal sprechen darf und ob es für diesen Kanal gedacht war. */
  async #take(signed, { conv, group, key }) {
    const event = this.#plain(signed);
    const { pubkey: from, kind, tags } = event, mine = from === this.me.pubkey;
    log('Post', () => `${cut(event.id)} empfangen von ${mine ? 'mir' : who(from)}, Art ${kind}, Alter ${nostr.now() - event.created_at} s${this.msgs.has(event.id) ? ', schon bekannt' : ''}`);
    if (group) {
      if (tagValue(tags, 'g') !== conv || !this.#group(conv)?.members.some(m => m.pubkey === from) || (this.contact(from)?.status === 'blocked' && kind !== INTRO)) return false;
    } else {
      const contact = this.contact(conv);
      if ((!mine && from !== conv) || this.#who(tagValue(tags, 'p')) !== (mine ? conv : this.me.pubkey) || (conv !== this.me.pubkey && ![...contact?.keys ?? [], ...(contact?._once ?? []).map(o => o.key)].some(k => k.id === key))) return false; // eben vergessene Geheimnisse stehen kurz noch in den Routen
      const used = !mine && contact?.keys?.find(k => k.id === key);
      if (used && !(contact.met && used.seen)) await this.#change('contacts', conv, { met: true }, { key: { ...used, seen: true } });
    }
    if (!mine && (kind === RECEIPT || HELD.includes(kind))) await this.#reached(conv, from, event.created_at);
    if (kind === TEXT || kind === FILE || (kind === FIND && conv !== this.me.pubkey) || (kind === CALL && conv !== this.me.pubkey) || (kind === GAME && !group && conv !== this.me.pubkey)) return void await this.#addMessage(event, conv, mine, null, key && [key]);
    if ([DELETE, REACTION, EDIT, MOVE, CALLED].includes(kind)) return this.#addOp(event, conv, key && [key]);
    if (kind === RECEIPT) return this.#onReceipt(event, conv, key && [key]);
    if (mine && conv === this.me.pubkey && kind === ASK) return this.sync?.onAsk(parse(event.content), event.created_at);
    if (mine && conv === this.me.pubkey && kind === GIVE) return this.sync?.onGive(parse(event.content), event.created_at);
    if (kind === TITLE && group) return void (cleanName(event.content) && await this.#change('groups', conv, { name: cleanName(event.content) }, { ts: Math.min(event.created_at, nostr.now() + 60) }));
    if (mine) return; // den Rest gleicht die Ablage ab
    if (kind === SWAP && !group) return this.#onSwap(event, conv);
    if (kind === AREA && !group) return this.#onArea(event, conv);
    if (kind === SEEN && !group) return this.#onSeen(event, conv);
    if (kind === LIKES && !group) return this.#onLikes(event, conv);
    if (kind === PIC && !group) return this.#onPic(event, conv);
    if (kind === SHOT && !group) return this.#onShots(event, conv);
    if (kind === INTRO) { await this.#onIntro(event, { conv, group }); if (!group) await this.#tellPics(conv); return; } // wer sich vorstellt, hat mich angenommen
    if (kind === GROUP && !group) return this.#onGroup(event);
    if (kind === OFFER && group) return this.#onOffer(event);
  }

  // --- Quittungen: „angekommen“ und „gelesen“, gebündelt. Dieselben sagen auch meinen anderen Geräten, was gelesen ist. ---
  // msg.got: { Konto: 1 angekommen | 2 gelesen } für eigene Nachrichten; msg.gotAt: { Konto: [wann angekommen, wann gelesen] }, 0 = unbekannt; msg.told: was ich (auf irgendeinem Gerät) schon quittiert habe.
  // msg.quiet: still gelesen, das erfährt die Gegenseite nie; msg.noted: „gelesen“ steht in meinen Notizen. seenMove/notedMove: dasselbe für den letzten Zug einer Partie.
  /** Anfragen, Fremde und große Gruppen erfahren nichts. */
  #small(conv) { const g = this.#group(conv); return g ? this.#joined(g) && g.members.length <= SMALL : this.isContact(conv); }
  #receiptSoon(conv) {
    if (conv === this.me.pubkey || this.#receipts.has(conv)) return;
    this.#receipts.add(conv);
    const since = Date.now(), flush = () => {
      // Erst nachladen: Vielleicht hat ein anderes Gerät längst quittiert.
      const live = [...this.relayMap.values()].filter(r => this.#live(r)), ready = live.filter(r => r.synced).length;
      if (!(ready || this.#nearTo(conv).length) || (ready < live.length && Date.now() - since < PATIENCE)) return this.#later(flush, 2000);
      this.#receipts.delete(conv);
      this.#queue = this.#queue.then(() => !this.stopped && this.#sendReceipts(conv)).catch(e => console.error('Quittung', e));
    };
    this.#later(flush, 600 + Math.random() * 1200);
  }
  /** Was noch zu quittieren ist: [angekommen, gelesen, still gelesen, in Anfragen gelesen, Partien mit gelesenem Zug] */
  #owed(conv) {
    const open = this.#small(conv), due = { here: [], read: [], quiet: [], noted: [], moves: [] };
    if (conv !== this.me.pubkey) for (const m of this.#list(conv)) for (const what of this.#dues(m, open)) due[what].push(m);
    return Object.values(due);
  }
  #dues(m, open) {
    const due = [], old = m.ts <= this.loginTs - DAY;
    if (m.gone || m.type === 'love' || m.conv === this.me?.pubkey) return due;
    if (m.seenMove && m.seenMove !== m.notedMove) due.push('moves');
    if (m.mine || (m.told ?? 0) > 1 || old || this.contact(m.from)?.status === 'blocked') return due;
    const still = m.quiet || !this.settings.receipts, loud = open && !still;
    if (!m.unread && loud) due.push('read'); else if (!m.unread && !m.noted) due.push(still ? 'quiet' : 'noted');
    if (open && !m.told && (m.unread || !loud)) due.push('here');
    return due;
  }
  async #sendReceipts(conv) {
    const [here, read, quiet, noted, moves] = this.#owed(conv), me = this.me.pubkey;
    // Abgeschaltet heißt: Die Gegenseite erfährt nur „angekommen“, „gelesen“ geht allein an meine eigenen Geräte.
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
  }
  async #onReceipt(r, conv, via) {
    const quiet = conv === this.me.pubkey;
    if (quiet) { conv = tagValue(r.tags, 'c'); via = undefined; if (!this.conversation(conv)) return; }
    const targets = uniq(tagValues(r.tags, 'e').filter(isHex64)).slice(0, 100), missing = targets.filter(t => !this.msgs.has(t) && !this.ops.has(t));
    const op = { id: r.id, conv, via, kind: RECEIPT, quiet, still: tagValue(r.tags, 'still') === '1', from: r.pubkey, ts: r.created_at, targets: missing, content: r.content === '2' ? '2' : '1' };
    let changed = false;
    for (const t of targets) {
      const move = quiet && this.ops.get(t), msg = await this.#msg(move?.kind === MOVE ? move.targets[0] : t);
      if (!msg || msg.gone || msg.conv !== conv) continue;
      if (move) { msg.seenMove = msg.notedMove = t; this.#turn(msg); } else if (!this.#receipt(msg, op)) continue;
      changed = true; await this.#save(msg); this.#emit('message', { message: msg, isNew: false });
    }
    if (missing.length && !this.ops.has(op.id)) { this.ops.set(op.id, op); this.#indexOp(op); await this.store.put('ops', op); }
    if (changed) this.#emit('conversations');
  }
  #receipt(msg, { from, content, quiet, still, ts }) {
    const level = Number(content);
    if (from === this.me.pubkey) {
      if (msg.mine || ((quiet ? msg.noted : (msg.told ?? 0) >= level) && !(level === 2 && msg.unread))) return false;
      if (still) msg.quiet = true;
      if (quiet) msg.noted = true; else msg.told = Math.max(msg.told ?? 0, level);
      if (level === 2) { msg.unread = false; if (msg.game) this.#turn(msg); } // die Einladung zu lesen heißt nicht, den neuesten Zug gesehen zu haben
      return true;
    }
    if (!msg.mine) return false;
    // Wann, sagt die Uhr der anderen Seite; nie vor dem Abschicken und nie in der Zukunft. Die früheste Angabe gilt.
    const noted = reachedAt(msg.gotAt?.[from], level === 1 ? [clampTs(ts, msg.ts), 0] : [0, clampTs(ts, msg.ts)]), fresh = String(noted) !== String(msg.gotAt?.[from]);
    if (fresh) msg.gotAt = { ...msg.gotAt, [from]: noted };
    if ((msg.got?.[from] ?? 0) >= level) return fresh;
    msg.got = { ...msg.got, [from]: level };
    if (!this.#group(msg.conv) && msg.status) msg.status = 'sent'; // angekommen ist angekommen
    return true;
  }

  // --- „Tippt gerade“: flüchtig, wird nirgends gespeichert ---
  /** Bei jedem Tastendruck aufrufen; on = false, wenn der Text wieder leer ist. draft = { text, style, tag } geht nur mit, wenn ich diese Person live mitlesen lasse. */
  typing(conv, on = true, draft = null) {
    const now = Date.now(), last = this.typed.get(conv) ?? 0, c = this.contact(conv);
    if (this.livesTo(conv)) return this.#sendDraft(conv, on ? draft : null);
    if (!this.settings.typing || conv === this.me.pubkey || !this.#small(conv) || (c && !c.met) || this.#group(conv)?.members.some(m => this.contact(m.pubkey)?.status === 'blocked') || (on ? now - last < TYPING_EVERY : now - last > TYPING_SHOWN)) return;
    this.typed.set(conv, on ? now : 0);
    this.#sendLive(conv, TYPING, on ? '1' : '0');
  }
  /** Darf diese Person mitlesen, während ich schreibe? Nur mit Erlaubnis, je Kontakt. */
  livesTo(conv) { return this.isContact(conv) && !!this.contact(conv).live && this.settings.typing; }
  async setLive(conv, on) {
    if (!on && this.livesTo(conv)) this.#sendDraft(conv, null);
    await this.#change('contacts', conv, { live: !!on });
  }
  /** Was die andere Seite gerade tippt: { text, style, tag } */
  draft(conv) { return [...(this.typers.get(conv)?.values() ?? [])].find(x => x.draft)?.draft ?? null; }
  /** Höchstens ein Entwurf je Takt, immer der neueste. Das Ende geht auf demselben Weg, damit nichts Altes danach kommt. */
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
  /** Flüchtiges nur kurz merken: Es kommt über mehrere Relays, aber nie später noch einmal. */
  #fresh(id) { if (this.#fleeting.has(id)) return false; if (this.#fleeting.size > 500) this.#fleeting.delete(this.#fleeting.values().next().value); this.#fleeting.add(id); return true; }
  /** radio: Steht eine Bluetooth-Verbindung, reicht sie. */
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
    // Live mittippen: nur von Kontakten und nur im Einzelchat
    const { n, text, style, tag } = parse(e.content), last = this.draftAt.get(from) ?? 0;
    if (group || !this.isContact(from) || !Number.isFinite(n) || (n <= last && last - n < 5000)) return; // kam verspätet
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

  // --- Anrufe (call.js): Die Einladung ist eine Nachricht, was aus ihr wurde ein bleibender Vermerk, alles dazwischen flüchtig ---
  /** Das Telefon dieses Geräts; rtc wird im Test ausgetauscht. */
  get phone() {
    return this.#phone ??= new Phone({
      rtc: config => new this.rtc(config), change: () => { this.#emit('call'); if (!this.#phone?.busy) this.#emit('conversations'); },
      servers: () => { const { stun, turn } = this.settings; return [iceUrl(stun, 'stun') && { urls: stun }, iceUrl(turn?.url, 'turn') && { urls: turn.url, username: turn.name ?? '', credential: turn.pass ?? '' }].filter(Boolean); },
      many: conv => !!this.#group(conv), room: id => { const message = this.message(id); if (message) this.#emit('message', { message, isNew: false }); this.#emit('call'); },
      send: (conv, to, x) => { if (this.me && this.#small(conv)) this.#sendLive(conv, SIGNAL, JSON.stringify(to !== conv && this.#group(conv) ? this.#only(to, x) : x)); },
      invite: async (conv, x) => (await this.#post(conv, { kind: CALL, content: JSON.stringify(x), tags: [] })).id,
      data: (id, x) => this.#billed(id, x),
      note: async (id, x) => { const msg = await this.#msg(id); if (msg && !msg.gone && !msg.deleted) await this.#sendOp(msg, CALLED, JSON.stringify(x), [['e', id]]); },
    });
  }
  rtc = globalThis.RTCPeerConnection;
  /** In der Gruppe lesen alle mit. Was an eine Person geht, ist deshalb noch einmal für sie verschlüsselt; für wen und zu welchem Anruf, steht mit unter der Signatur. */
  #only(to, { c, s, t, n, y, ...rest }) { return { c, s, t, n, y, to, z: nostr.encrypt44(JSON.stringify(rest), nostr.conversationKey(this.#sk, to)) }; }
  /** null: nicht für mich. Offen gelten nur Kommen und Gehen, alles andere muss für mich verschlüsselt sein. */
  #aside(from, { c, s, t, n, y, to, z, j, e, a, v }) {
    if (to === undefined) return ['in', 'bye'].includes(y) ? { c, s, n, y, j, e, a, v } : null;
    if (to !== this.me.pubkey || typeof z !== 'string') return null;
    try { return { ...parse(nostr.decrypt44(z, nostr.conversationKey(this.#sk, from))), c, s, t: String(t), n, y }; } catch { return null; }
  }
  /** Jemand wurde blockiert, entfernt oder ich bin gegangen: Dann endet auch, was gerade läuft. */
  #recheck() {
    const phone = this.#phone, now = new Set([...phone?.busy ? [phone.call.conv] : [], ...[...phone?.rooms.values() ?? []].map(r => r.conv)]);
    for (const conv of now) { const g = this.#group(conv); phone.recheck(conv, who => who === null ? this.#small(conv) : !g || (g.members.some(m => m.pubkey === who) && this.contact(who)?.status !== 'blocked')); }
  }
  /** Datenmenge eines Anrufs auf diesem Gerät, in Byte; kommt nur dazu. */
  async #billed(id, { up, down }) {
    const m = await this.#msg(id);
    if (!m?.call || m.gone || m.deleted) return;
    m.data = { up: Math.round((m.data?.up ?? 0) + up), down: Math.round((m.data?.down ?? 0) + down) };
    await this.#save(m); this.#emit('message', { message: m, isNew: false });
  }
  /** Kontakte, die mich angenommen haben und die gerade ein Weg erreicht, und Gruppen, in denen ich bin; nicht das Projekt, das liest nur Rückmeldungen. */
  canCall(conv) {
    const g = this.#group(conv);
    if (!this.rtc || conv === this.me.pubkey || [conv, this.me.pubkey].includes(PROJECT.pubkey)) return false;
    return g ? this.#small(conv) && g.members.some(m => m.pubkey !== this.me.pubkey && this.contact(m.pubkey)?.status !== 'blocked') : this.isContact(conv) && !!this.contact(conv).met && (!this.nearOnly(conv) || !!this.near?.has(conv));
  }
  async startCall(conv, media, video) {
    if (!this.canCall(conv)) { for (const t of Object.values(media)) t?.stop(); throw new Error('You can only call contacts who have accepted you.'); }
    try { await this.phone.start(conv, media, video); } catch (e) { for (const t of Object.values(media)) t?.stop(); throw e; }
  }
  /** Zu einem Gruppenanruf, der schon läuft */
  async joinCall(id, media, video) {
    const msg = this.message(id);
    try { if (!this.canCall(msg?.conv)) throw new Error('This call is no longer there.'); this.phone.join(id, msg.conv, media, video); } catch (e) { for (const t of Object.values(media)) t?.stop(); throw e; }
    await this.markSeen(id);
  }
  async acceptCall(media) { const { id } = this.phone.call ?? {}; if (this.phone.accept(media)) await this.markSeen(id); else for (const t of Object.values(media)) t?.stop(); }
  #rings(msg, s) { if (!msg.call.how && this.rtc && this.#small(msg.conv) && ![msg.conv, this.me.pubkey].includes(PROJECT.pubkey)) this.phone.invited({ id: msg.id, conv: msg.conv, from: msg.from, ts: msg.ts, video: msg.call.video, s }); }
  /** Was aus einem Anruf wurde. how: '' offen | on angenommen | end verbunden, secs lang | lost angenommen, nie verbunden | no | busy | none unbeantwortet | same im gleichzeitigen Anruf aufgegangen */
  #called(msg, ops) {
    const all = ops.map(o => ({ ...parse(o.content), from: o.from })), has = s => all.some(x => x.s === s), secs = Math.max(0, ...all.map(x => Number.isSafeInteger(x.secs) ? Math.min(x.secs, 7 * DAY) : 0)), ended = has('end');
    const met = has('on') || all.some(x => x.on === true);
    if (this.#group(msg.conv)) { // people: wer dabei war; no heißt hier, dass ich abgelehnt habe
      const joined = all.filter(x => x.s === 'on' || x.on === true), people = uniq([msg.from, ...joined.map(x => x.from)]);
      const how = has('same') ? 'same' : !people.includes(this.me.pubkey) && all.some(x => x.s === 'no' && x.from === this.me.pubkey) ? 'no' : joined.length && people.length > 1 ? joined.some(x => x.s === 'on') ? 'on' : secs ? 'end' : 'lost' : all.some(x => x.s === 'end' && x.from === msg.from) ? 'none' : '';
      return void (msg.call = { video: msg.call.video, how, secs, people: people.slice(0, 100) });
    }
    msg.call = { video: msg.call.video, how: has('same') ? 'same' : secs || (ended && met) ? secs ? 'end' : 'lost' : met ? 'on' : has('no') ? 'no' : has('busy') ? 'busy' : ended ? 'none' : '', secs };
  }

  // --- Live-Standort (find.js): Die Einladung ist eine Nachricht, die Orte sind flüchtig ---
  /** { on, watching, until, pace, me, people: [{ id, here, left, pace, lat, lon, acc, at, distance, bearing, heat }], watchers: [id] } */
  find(conv) { return this.#finder?.view(conv) ?? { on: false, watching: false, until: 0, pace: 0, me: null, people: [], watchers: [] }; }
  /** Gespräche, in denen ich gerade meinen Ort teile */
  finding() { return this.#finder?.active() ?? []; }
  /** Teilt meinen Ort für minutes mit allen im Gespräch, die auch teilen oder zusehen. Lädt ein, wenn hier noch keine Einladung läuft. */
  async startFind(conv, minutes) {
    if (!this.canFind(conv)) throw new Error('You can share your live location with contacts and in groups of up to 20 people');
    const now = nostr.now(), until = cleanUntil(now + Math.round(minutes * 60), now, now);
    this.#locator().start(conv, until, this.settings.livePace);
    if (!this.openFind(conv)) await this.#post(conv, { kind: FIND, content: JSON.stringify({ until }), tags: [] });
  }
  /** Zusehen, solange hier jemand eingeladen hat. Die anderen sehen, dass ich zusehe. */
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
  /** Die laufende Einladung oder undefined */
  openFind(conv) { return this.#list(conv).filter(m => m.type === 'find' && !m.deleted && !m.gone && m.until > nostr.now() + 60).sort((a, b) => b.until - a.until)[0]; }
  stopFind(conv) { this.#finder?.stop(conv); }
  /** Aufhören per Knopf: Teilt sonst niemand mehr, ist auch meine Einladung vorbei. */
  async endFind(conv) {
    const alone = !this.find(conv).people.some(p => p.here), open = this.openFind(conv);
    this.stopFind(conv);
    if (alone && open?.mine) await this.#sendOp(open, EDIT, JSON.stringify({ until: nostr.now() }), [['e', open.id]]);
  }
  /** Mein Ort { lat, lon, acc } oder null; gilt für alle Gespräche, in denen ich teile. */
  // --- Entfernung: Mein grober Ort (geo.js, region) geht nur an Kontakte, bei denen ich es eingeschaltet habe, und nur von diesem Gerät ---
  sharesArea(pubkey) { return this.isContact(pubkey) && !!this.contact(pubkey)._area; }
  async shareArea(pubkey, on) {
    if (!this.isContact(pubkey) || this.nearOnly(pubkey)) throw new Error('This only works once you’ve exchanged Nostr contacts');
    if (on === this.sharesArea(pubkey)) return;
    await this.#keep('contacts', { ...this.contact(pubkey), _area: on ? { at: 0 } : undefined });
    if (on) await this.#sendArea(pubkey); else await this.#postArea(pubkey, '');
  }
  /** Braucht die App gerade meinen groben Ort? */
  wantsArea() { return !!this.me && this.contacts().some(c => c._area || (this.settings.distance && this.#regionOf(c))); }
  /** Genauer Standort hinein, behalten wird nur das grobe Feld. */
  async setArea(fix) {
    if (!isPlace(fix) || !this.wantsArea()) return;
    this.area = { ...region(fix, this.area), at: nostr.now() }; await this.#setKv('area', this.area);
    for (const c of this.contacts()) if (c._area) await this.#sendArea(c.id);
    this.#emit('contacts');
  }
  async #sendArea(pubkey) {
    const row = this.contact(pubkey), { lat, lon, at } = this.area ?? {}, now = nostr.now();
    if (!row?._area || !at || (row._area.lat === lat && row._area.lon === lon && now - row._area.at < AREA_AGAIN)) return;
    await this.#keep('contacts', { ...row, _area: { lat, lon, at: now } });
    await this.#postArea(pubkey, JSON.stringify({ lat, lon }));
  }
  #postArea(conv, content) { return this.#postLatest(conv, AREA, content); }
  async #postLatest(conv, kind, content) {
    for (const [id, e] of this.outbox) if (e.conv === conv && !e.hello && e.event.kind === kind) await this.#drop(id); // überholt
    await this.#dispatch(conv, { kind, content, created_at: this.#introTime() });
  }
  async #onArea({ content, created_at }, conv) {
    const row = this.contact(conv), at = Math.min(created_at, nostr.now() + 60), x = parse(content);
    if (row?.status !== 'contact' || at <= (row._region?.at ?? 0)) return;
    await this.#keep('contacts', { ...row, _region: { at, ...(isPlace(x) && region(x)) } });
  }
  #regionOf(row) { return isPlace(row?._region) && row._region.at > nostr.now() - AREA_OLD ? row._region : null; }
  /** null: Die Person teilt nichts mit mir. distance null: Mein eigener Ort fehlt. at: Stand der Person */
  distanceTo(pubkey) {
    const theirs = this.isContact(pubkey) && this.#regionOf(this.contact(pubkey)), mine = this.area?.at > nostr.now() - DAY && this.wantsArea() ? this.area : null;
    return theirs ? { at: theirs.at, distance: mine ? distance(mine, theirs) : null } : null;
  }

  // --- Zuletzt gesehen: je Kontakt einschaltbar (lastSeen, für alle meine Geräte) und nur gegenseitig ---
  // Kind 1036: {} = eingeschaltet, { at } = da war ich zuletzt da, leer = vergiss es. Die Zeit geht erst raus, wenn auch die Gegenseite eingeschaltet hat.
  // _seen, nur hier: { stamp: Stand ihrer letzten Nachricht, on: Sie hat eingeschaltet, ts: Da war sie zuletzt da, told: was ich zuletzt geschickt habe, 0 = nur „eingeschaltet“ }
  sharesSeen(pubkey) { return this.isContact(pubkey) && !!this.contact(pubkey).lastSeen; }
  /** Die Person hat es für mich eingeschaltet. */
  offersSeen(pubkey) { return this.isContact(pubkey) && !!this.contact(pubkey)._seen?.on; }
  /** Wann die Person zuletzt da war, oder 0 */
  lastSeen(pubkey) { const ts = this.sharesSeen(pubkey) && this.offersSeen(pubkey) && this.contact(pubkey)._seen.ts; return ts > nostr.now() - SEEN_OLD ? ts : 0; }
  async shareSeen(pubkey, on) {
    if (!this.isContact(pubkey) || this.nearOnly(pubkey)) throw new Error('This only works once you’ve exchanged Nostr contacts');
    if (on === this.sharesSeen(pubkey)) return;
    await this.#change('contacts', pubkey, { lastSeen: on });
    if (on) { await this.#setKv('zuletzt', this.lastOpen = nostr.now()); return this.#sendSeen(pubkey, true); }
    const row = this.contact(pubkey); if (row._seen) await this.#keep('contacts', { ...row, _seen: { ...row._seen, ts: 0 } });
    await this.#postSeen(pubkey, '');
  }
  /** Beim Öffnen und beim Verlassen der App */
  async present() {
    const to = this.me ? this.contacts().filter(c => c.lastSeen) : [];
    if (!to.length) return;
    await this.#setKv('zuletzt', this.lastOpen = nostr.now());
    for (const { id } of to) await this.#sendSeen(id);
  }
  async #sendSeen(pubkey, must) {
    const row = this.contact(pubkey), { on, told } = row?._seen ?? {}, at = on ? this.lastOpen ?? 0 : 0;
    if (!this.sharesSeen(pubkey) || this.nearOnly(pubkey) || (!must && (on ? !at || Math.abs(at - (told ?? 0)) < SEEN_EVERY : told !== undefined))) return;
    await this.#keep('contacts', { ...row, _seen: { ...row._seen, told: at } });
    await this.#postSeen(pubkey, JSON.stringify(at ? { at } : {}));
  }
  #postSeen(conv, content) { return this.#postLatest(conv, SEEN, content); }
  async #onSeen({ content, created_at }, conv) {
    const row = this.contact(conv), old = row?._seen, stamp = Math.min(created_at, nostr.now() + 60), on = content !== '', { at } = parse(content);
    if (row?.status !== 'contact' || stamp <= (old?.stamp ?? 0)) return;
    await this.#keep('contacts', { ...row, _seen: { ...old, stamp, on, ts: on && row.lastSeen && Number.isSafeInteger(at) && at > 0 ? Math.min(at, nostr.now()) : 0 } });
    if (on && !old?.on) await this.#sendSeen(conv, true); // eben erst eingeschaltet, kennt meine Zeit noch nicht
  }
  setPlace(fix) { this.#finder?.place(fix); }

  // --- Spiele: Die Einladung ist eine Nachricht, jeder Zug eine Nachricht dazu ---
  async invitePlay(conv, game) {
    if (!Object.hasOwn(GAMES, game) || !this.isContact(conv)) throw new Error('You can play with your contacts');
    return this.#post(conv, { kind: GAME, content: JSON.stringify({ game }), tags: [] });
  }
  /** { id, game, engine, conv, players: [beginnt, hat eingeladen], me: 0|1, state, moves, last, turn: Bin ich dran?, over }; null, wenn es das Spiel hier nicht gibt. */
  game(id) {
    const msg = this.message(id), engine = Object.hasOwn(GAMES, msg?.game ?? '') ? GAMES[msg.game] : null;
    if (!engine || msg.deleted) return null;
    const ops = this.#opsFor(id).filter(o => o.kind === MOVE && o.conv === msg.conv);
    if (this.games.get(id)?.count !== ops.length) {
      const players = msg.mine ? [msg.conv, msg.from] : [this.me.pubkey, msg.from], me = players.indexOf(this.me.pubkey);
      const now = (engine.live ? gather : replay)(engine, id, players, ops.map(o => ({ id: o.id, from: o.from, prev: o.prev, move: o.content, ts: o.ts })));
      this.games.set(id, { count: ops.length, id, game: msg.game, engine, conv: msg.conv, players, me, ...now, turn: !now.state.over && now.state.turn === me, over: now.state.over });
    }
    return this.games.get(id);
  }
  /** Alle Partien mit Kontakten: erst die, in denen ich dran bin, dann die laufenden, dann die beendeten, jeweils die jüngste zuerst. */
  plays() {
    const rank = g => g.over ? 2 : g.turn ? 0 : 1, at = g => g.moves.at(-1)?.ts ?? this.message(g.id).ts;
    return [...this.msgs.values()].filter(x => x.game && this.isContact(x.conv)).map(x => this.game(x.id)).filter(Boolean).sort((a, b) => rank(a) - rank(b) || at(b) - at(a));
  }
  async playMove(id, move) {
    const g = this.game(id), msg = this.message(id);
    if (g && !this.isContact(g.conv)) throw new Error('Accept the request first, then you can play');
    if (!g || (g.over && !g.engine.live) || !((move === RESIGN && !g.engine.live) || g.engine.play(g.state, g.me, move))) throw new Error('You can’t make that move right now');
    await this.#dispatch(g.conv, { kind: MOVE, content: move, tags: [['e', id], ['prev', g.last]], created_at: Math.max(nostr.now(), Math.min(g.moves.at(-1)?.ts ?? msg.ts, nostr.now() + 60) + 1) }, (event, via) => this.#addOp(event, g.conv, via));
    return this.game(id);
  }
  // Echtzeit (match.js): flüchtig wie „tippt gerade“, nur das Ergebnis wird als Zug verschickt.
  /** Das Spielfeld dieser Partie oder null, wenn dort nichts mehr zu spielen ist. Danach match.look(true); beim Verlassen match.look(false). */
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
  /** Läuft gerade eine Partie in Echtzeit? */
  inMatch() { return !!this.#match?.playing; }
  /** Ist die andere Person gerade auf dem Spielfeld dieser Partie? */
  awaits(id) { return Date.now() - (this.#arena.get(id) ?? 0) < PRESENT; }
  /** Wer verloren hat, meldet das sofort. Wer gewonnen hat, nur, wenn die Meldung ausbleibt oder etwas anderes sagt. */
  #report(id, move, wait) {
    const run = () => { const g = this.game(id); if (g && !g.moves.some(x => x.player === g.me || x.move === move)) this.playMove(id, move).catch(e => console.warn('Ergebnis', e.message)); };
    wait ? this.#later(run, wait) : run();
  }
  #onArena(conv, mine, content) {
    if (content.length > 400) return;
    const x = parse(content), g = typeof x.g === 'string' && this.msgs.get(x.g)?.conv === conv ? this.game(x.g) : null;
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
  /** Ob eine Partie auf mich wartet, folgt allein aus ihrem letzten Zug, nicht daraus, wann er hier ankam. */
  #turn(msg) {
    const g = this.game(msg.id), last = g?.moves.at(-1);
    if (!last) return;
    if (g.over && this.#match?.id === g.id && !['fertig', 'zu'].includes(this.#match.phase)) this.#closeMatch(); // abgesagt oder aufgegeben
    msg.active = Math.min(last.ts, nostr.now() + 60);
    if (this.#opsFor(last.id).some(o => o.kind === RECEIPT && o.quiet)) msg.seenMove = msg.notedMove = last.id;
    msg.unread = msg.game && last.player !== g.me && !(g.engine.live && g.moves.some(x => x.player === g.me)) && last.id !== msg.seenMove && last.ts > this.loginTs - DAY;
  }
  /** Für Verdecktes in Spielen: nur meine eigenen Geräte können es lesen. */
  sealForMe(text) { return nostr.encrypt44(text, nostr.deriveKey(this.#sk, 'accanto/spiel')); }
  openForMe(sealed) { try { return nostr.decrypt44(sealed, nostr.deriveKey(this.#sk, 'accanto/spiel')); } catch { return null; } }

  async #addMessage(signed, conv, mine, status = null, via) {
    const r = this.#plain(signed);
    if (this.msgs.has(r.id)) return void await this.#addWay(r.id, via);
    const game = r.kind === GAME ? printable(parse(r.content).game).slice(0, 20) : undefined;
    if (game === '') return;
    const until = r.kind === FIND ? cleanUntil(Number(parse(r.content).until), r.created_at, nostr.now()) : undefined;
    const text = r.kind === TEXT ? r.content : '', file = r.kind === FILE ? parseFile(r) : null;
    const msg = {
      id: r.id, conv, from: r.pubkey, mine, ts: Math.min(r.created_at, nostr.now() + 60), kind: file ? 'file' : game ? 'game' : until ? 'find' : r.kind === CALL ? 'call' : 'text', type: file ? fileType(file.mime) : game ? 'game' : until ? 'find' : r.kind === CALL ? 'call' : 'text', game, until, ...(r.kind === CALL && { call: { video: parse(r.content).video === true } }),
      text: r.kind === FILE && !file ? r.content : text, file, style: styleFromTag(r.tags.find(t => t[0] === 'style')), tags: messageTags(r), replyTo: parseReply(r.tags), ...((r.kind === TEXT || file) && parseAbout(r.tags)),
      ...(file && fileType(file.mime) === 'image' && isAlbum(tagValue(r.tags, 'album')) && { album: tagValue(r.tags, 'album') }),
      ...((r.kind === TEXT || file) && r.tags.some(t => t[0] === 'silent') && { silent: true }), ...((r.kind === TEXT || file) && r.tags.some(t => t[0] === 'forwarded') && { forwarded: true }), ...(mine && conv === this.me.pubkey && r.tags.some(t => t[0] === 'diary') && { diary: true }),
      links: extractLinks(text), reactions: {}, editedAt: null, deleted: false, saved: null, status, via, unread: !mine && r.created_at > this.loginTs - DAY,
    };
    if (this.#recalled(msg)) return void await this.#bury(msg); // schon zurückgenommen, bevor sie ankam
    this.#insert(msg);
    await this.#save(msg);
    // Vorausgeeilte Quittungen sind jetzt eingerechnet.
    for (const o of this.#opsFor(msg.id)) if (o.kind === RECEIPT) {
      this.opTargets.get(msg.id).delete(o); o.targets = o.targets.filter(t => t !== msg.id);
      if (o.targets.length) await this.store.put('ops', o); else { this.ops.delete(o.id); await this.store.delete('ops', o.id); }
    }
    if (!mine) { this.#typer(conv, r.pubkey, false); this.#receiptSoon(conv); }
    if (msg.call && !mine) this.#rings(msg, parse(r.content).s);
    this.#emit('message', { message: msg, isNew: true }); this.#emit('conversations');
    return msg;
  }

  // Bearbeitungen, Löschungen und Reaktionen können vor dem Original eintreffen: erst speichern, dann falten.
  #indexOp(op) { for (const t of op.targets) { if (!this.opTargets.has(t)) this.opTargets.set(t, new Set()); this.opTargets.get(t).add(op); } }
  #opsFor(id) { return [...(this.opTargets.get(id) ?? [])]; }
  async #addOp(signed, conv, via) {
    const r = this.#plain(signed);
    if (this.ops.has(r.id)) return void await this.#addVia('ops', this.ops.get(r.id), via);
    const targets = tagValues(r.tags, 'e').filter(isHex64);
    if (!targets.length) return;
    const before = kind => this.#opsFor(targets.at(-1)).filter(o => o.kind === kind && o.from === r.pubkey && o.conv === conv);
    const recall = r.kind === DELETE && r.tags.some(t => t[0] === 'recall'); // zurückgenommen: auch der Hinweis verschwindet
    if (r.kind === DELETE) { if (targets.every(t => this.#opsFor(t).some(o => o.kind === DELETE && o.from === r.pubkey && (o.recall || !recall)))) return; } else if (r.kind === MOVE) { if (before(MOVE).length >= MAX_MOVES || r.content.length > 3000) return; } else {
      // Nur die jüngste Bearbeitung oder Reaktion je Person zählt; ältere gar nicht erst sammeln.
      const newer = (a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1), others = before(r.kind);
      if (others.some(o => newer(o, { id: r.id, ts: r.created_at }) > 0)) return;
      for (const o of others) { this.ops.delete(o.id); this.opTargets.get(targets.at(-1)).delete(o); await this.store.delete('ops', o.id); }
    }
    const op = { id: r.id, conv, via, kind: r.kind, from: r.pubkey, ts: r.created_at, targets: r.kind === DELETE ? targets : targets.slice(-1), content: r.kind === DELETE ? '' : r.kind === REACTION ? r.content.slice(0, 64) : r.content };
    if (r.kind === MOVE) op.prev = tagValue(r.tags, 'prev');
    if (recall) op.recall = true;
    if (r.kind === EDIT) Object.assign(op, { style: styleFromTag(r.tags.find(t => t[0] === 'style')), tags: messageTags(r) });
    await this.#keepOp(op);
    if (r.kind === MOVE) this.#typer(conv, r.pubkey, false);
    if (r.kind === CALLED) this.#phone?.noted(op.targets[0], r.pubkey, r.pubkey === this.me.pubkey, parse(op.content));
  }
  async #keepOp(op) {
    this.ops.set(op.id, op); this.#indexOp(op);
    await this.store.put('ops', op);
    // Gelöscht heißt gelöscht: auch die Texte früherer oder verspäteter Bearbeitungen verschwinden.
    for (const t of op.targets) {
      const own = this.#opsFor(t).filter(o => o.from === op.from);
      if (own.some(o => o.kind === DELETE)) for (const o of own) if (o.kind === EDIT && o.content) { Object.assign(o, { content: '', tags: [] }); await this.store.put('ops', o); }
    }
    const affected = new Set(op.targets.flatMap(t => this.msgs.has(t) ? [t] : this.ops.get(t)?.targets ?? []));
    for (const id of affected) {
      const msg = await this.#msg(id);
      if (!msg || msg.gone) continue;
      if (this.#recalled(msg)) { await this.#vanish(msg); continue; }
      this.#fold(msg);
      if (op.kind === MOVE) this.#turn(msg);
      await this.#save(msg);
      this.#emit('message', { message: msg, isNew: false });
    }
    if (affected.size) this.#emit('conversations');
  }
  #recalled(msg) { return this.#opsFor(msg.id).some(o => o.kind === DELETE && o.recall && o.from === msg.from && o.conv === msg.conv); }
  #fold(msg) {
    const ops = this.#opsFor(msg.id).filter(o => o.conv === msg.conv);
    if (ops.some(o => o.kind === DELETE && o.from === msg.from)) {
      Object.assign(msg, { deleted: true, text: '', file: null, game: undefined, call: undefined, type: 'text', links: [], reactions: {}, style: null, tags: msg.tags, editedAt: null, said: undefined, data: undefined, about: undefined });
      return;
    }
    const byTime = (a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1);
    const edit = ops.filter(o => o.kind === EDIT && o.from === msg.from && msg.kind === 'text').sort(byTime).at(-1);
    if (edit) Object.assign(msg, { text: edit.content, style: edit.style, tags: edit.tags, links: extractLinks(edit.content), editedAt: edit.ts });
    if (msg.type === 'find') { const end = ops.filter(o => o.kind === EDIT && o.from === msg.from).sort(byTime).at(-1), until = Number(parse(end?.content ?? '{}').until); if (until > 0) msg.until = Math.min(msg.until, until); }
    if (msg.call) this.#called(msg, ops.filter(o => o.kind === CALLED));
    for (const o of ops) if (o.kind === RECEIPT) this.#receipt(msg, o);
    msg.reactions = {};
    for (const o of ops.filter(o => o.kind === REACTION).sort(byTime)) {
      if (this.#opsFor(o.id).some(d => d.kind === DELETE && d.from === o.from)) continue;
      msg.reactions[o.from] = { '+': '👍', '': '👍', '-': '👎' }[o.content] ?? [...new Intl.Segmenter().segment(o.content)].slice(0, 2).map(s => s.segment).join('').slice(0, 24);
    }
  }

  // --- Senden ---
  /** Wer mich nur über Funk kennt, sieht meinen Wegwerfschlüssel statt des Kontos. */
  #sign(template, conv) { return nostr.signEvent(template, this.contact(conv)?._funk?.sk ?? this.#sk); }
  /** Signiert, bindet an das Gespräch und stellt zu. */
  async #dispatch(conv, { tags = [], ...template }, onsigned) {
    const target = this.#channel(conv);
    if (!target) throw new Error('Conversation not found');
    const event = this.#sign({ ...template, tags: [target.bind, ...tags] }, conv);
    if (utf8ToBytes(JSON.stringify(event)).length > 40_000) throw new Error(template.kind === GROUP ? 'The group is too big' : 'The message is too long');
    const via = this.contact(conv) ? target.legs.map(l => l.id) : undefined, entry = { id: event.id, conv, event, via };
    // Erst die Warteschlange, dann die Anzeige: Geht die App dazwischen aus, wird trotzdem gesendet und beim Start angezeigt.
    await this.#enqueue(entry, () => onsigned?.(event, via));
    return event;
  }
  async #enqueue(entry, shown) { this.#queued = Date.now(); log('Post', () => `${cut(entry.id)} an ${who(entry.conv)}, Art ${entry.hello ? 'Hallo' : entry.event.kind}, ${this.near?.has(entry.conv) ? 'über Bluetooth erreichbar' : 'nicht in der Nähe'}`); this.outbox.set(entry.id, entry); await this.store.put('outbox', entry); await shown?.(); if (!this.outbox.has(entry.id)) return; this.#nearShare(entry).catch(e => console.error('Funk', e)); this.#deliver(entry); }
  async #drop(id) { this.outbox.delete(id); for (const x of this.#handed) if (x.startsWith(id)) this.#handed.delete(x); await this.store.delete('outbox', id); }
  /**
   * Ein Umschlag je Weg für alle, an mindestens ein Relay jedes Empfängers. done merkt „Empfänger Weg“, damit Wiederholungen nichts doppelt ablegen.
   * Zugestellt heißt: über alle bewährten Wege, ohne bewährten über irgendeinen. Unbewährte laufen nebenher, bis sie klappen oder verfallen.
   */
  async #deliver(entry) {
    if (this.#delivering.has(entry.id) || this.nearOnly(entry.conv)) return; // wartet auf Funk, siehe #nearSend
    if (this.#stays(entry.conv)) { const msg = await this.#msg(entry.id); if (msg && !msg.gone) await this.#setStatus(msg, 'sent'); return; }
    const { hello } = entry, target = this.#channel(entry.conv);
    // Ein Hallo hat sich erledigt, wenn die Gegenseite das Geheimnis schon benutzt, und verfällt irgendwann.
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
          try { await Promise.any(urls.map(publish)); done.add(`${pubkey} ${leg.id}`); log('Post', () => `${cut(entry.id)} liegt auf einem Server für ${pubkey === this.me.pubkey ? 'mich' : who(pubkey)}`); } catch (e) { log('Post', () => `${cut(entry.id)} nimmt kein Server an`); console.warn('Zustellung', e.errors?.map(x => x.message).join('; ')); }
        }));
      }));
    } finally { this.#delivering.delete(entry.id); }
    if (this.stopped || !this.outbox.has(entry.id)) return;
    entry.done = [...done];
    const must = legs.filter(l => l.seen), arrived = p => this.msgs.get(entry.id)?.got?.[p] || (must.length ? must.every(l => has(p, l)) : legs.some(l => has(p, l)));
    const msg = await this.#msg(entry.id);
    if (msg && !msg.gone) {
      const online = [...this.relayMap.values()].some(r => r.connected);
      if (entry.via) await this.#addVia('messages', msg, legs.map(l => l.id)); // auch später dazugekommene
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
  // --- Nachsenden: Server heben Umschläge nur eine Weile auf. War die Gegenseite so lange nicht da, geht dasselbe kurz vorher noch einmal raus. ---
  /** Merkt sich Verschicktes, bis von allen etwas Neueres kam: Wer später schreibt oder quittiert, hat es vorher abgeholt. */
  async #hold({ id, conv, event, via, hello }, peers) {
    if (hello || !HELD.includes(event.kind) || event.created_at < nostr.now() - HELD_MAX) return void await this.#unhold(id);
    const got = this.msgs.get(id)?.got ?? {}, before = this.held.get(id)?.left, left = peers.filter(p => !got[p] && (!before || before.includes(p))), row = { id, conv, event, via, at: nostr.now(), left };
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
    for (const { id, conv, event, via, at, left } of [...this.held.values()]) if (at < before && !this.outbox.has(id)) {
      const target = this.#channel(conv);
      if (!target) { this.#unhold(id).catch(() => {}); continue; }
      log('Post', () => `${cut(id)} noch nicht abgeholt, noch einmal`);
      const others = [this.me.pubkey, ...target.peers.filter(p => !left.includes(p))], entry = { id, conv, event, via, done: target.legs.flatMap(l => others.map(p => `${p} ${l.id}`)) };
      this.#enqueue(entry).catch(e => console.warn('Nachsenden', e.message));
    }
  }

  // --- Geplante Nachrichten, siehe planned.js ---
  #plan = null;
  async #openPlan() {
    this.#plan = await new Planned({
      store: this.store, now: nostr.now, later: (fn, ms) => this.#later(fn, ms), me: () => this.me?.pubkey,
      exists: conv => conv === this.me?.pubkey || this.isContact(conv) || this.#joined(this.#group(conv)),
      send: ({ conv, clock, ...x }) => this.send(conv, { ...x, planned: true, diary: !!clock }),
      sent: async row => { await this.#load(row.conv); return this.#list(row.conv).some(m => m.mine && !m.gone && m.text === row.text && m.ts >= row.begun - 5); },
      remove: id => this.remove(id, { everyone: true, trace: false }), wrote: day => this.diary().some(x => x.day === day), changed: x => this.#emit('planned', x),
    }).load();
    this.#later(() => this.#plan?.run(), 300); // erst sollen die Relays da sein
  }
  /** [{ id, conv, at, text, silent, late, failed, … }], die nächste zuerst; ohne conv alle */
  planned(conv) { return this.#plan?.list(conv) ?? []; }
  /** Was von selbst rausgeht, auch die Erinnerung ans Tagebuch (mit clock) */
  dues() { return this.#plan?.next() ?? []; }
  /** fields: wie bei send, dazu at in Sekunden */
  plan(conv, fields) { return this.#plan.add(conv, fields); }
  /** changes: { at, text, silent } */
  replan(id, changes) { return this.#plan.change(id, changes); }
  unplan(id) { return this.#plan.drop(id); }
  sendPlanned(id) { return this.#plan.now(id); }
  /** '21:00' oder '': jeden Tag eine Erinnerung in den Notizen an mich, wenn noch nichts im Tagebuch steht */
  get diaryClock() { return this.#plan?.clock ?? ''; }
  remindDiary(clock, text) { return this.#plan.remind(clock, text); }

  // --- Abgleich der eigenen Geräte nach langer Pause, siehe sync.js ---
  async #openSync() {
    await this.#openPlan();
    const send = (kind, x) => this.#dispatch(this.me.pubkey, { kind, content: JSON.stringify(x), created_at: nostr.now() });
    const live = () => [...this.relayMap.values()].filter(r => this.#live(r));
    this.sync = await new Sync({
      store: this.store, now: nostr.now, later: (fn, ms) => this.#later(fn, ms), get: k => this.#kv(k), set: (k, v) => this.#setKv(k, v), on: () => !!this.me && this.devices && !this.stopped,
      ready: patient => { const all = live(), done = all.filter(r => r.synced && (!this.devices || this.#desk(r, this.#vault).loaded)); return done.length > 0 && (patient || done.length === all.length); },
      ask: x => send(ASK, x), give: x => send(GIVE, x),
      upload: async bytes => { const { data, key, nonce } = await blossom.encryptFile(bytes), { url, hash } = await blossom.upload(this.settings.blossom, data, this.#signFor); return { url, x: hash, key, nonce }; },
      download: file => { if (!blossom.safeUrl(file.url) || !isHex64(file.x)) throw new Error('unvollständig'); return blossom.download(file); },
      remove: ({ url, x }) => blossom.removeBlob(url, x, this.#signFor(x)).catch(() => {}),
      wants: ({ id, conv, type }) => type !== 'love' && !this.outbox.has(id) && (conv === this.me.pubkey || !!this.#group(conv) || (this.isContact(conv) && !this.nearOnly(conv))),
      take: (table, row) => this.#adopt(table, row), changed: (what, detail) => this.#emit('sync', { what, ...detail }),
    }, this.where).load();
    const beat = () => { this.sync?.meet(); this.#later(beat, 3600_000); }; // läuft die App tagelang durch, war sie nicht weg
    this.#later(beat, 3600_000);
  }
  /** Eine Zeile von einem anderen eigenen Gerät. true, wenn sie hier fehlte. */
  async #adopt(table, raw) {
    const row = backup.check(table, raw);
    if (!row || row.gone || (row.conv !== this.me.pubkey && !this.#group(row.conv) && (!this.isContact(row.conv) || this.nearOnly(row.conv)))) return false;
    if (table === 'ops') {
      if (this.ops.has(row.id)) return false;
      await this.#keepOp(row); return true;
    }
    const known = this.msgs.has(row.id) && await this.#msg(row.id);
    if (known) {
      if (known.gone) return false;
      const before = JSON.stringify([known.unread, known.got, known.gotAt, known.told, known.noted, known.quiet]);
      if (row.quiet) known.quiet = true; // drüben still gelesen: Sonst verriete es dieses Gerät
      if (!row.unread) known.unread = false;
      for (const [p, level] of Object.entries(row.got ?? {})) if ((known.got?.[p] ?? 0) < level) known.got = { ...known.got, [p]: level };
      for (const [p, at] of Object.entries(row.gotAt ?? {})) known.gotAt = { ...known.gotAt, [p]: reachedAt(known.gotAt?.[p], at) };
      known.told = Math.max(known.told ?? 0, row.told ?? 0) || undefined; known.noted ||= row.noted;
      if (JSON.stringify([known.unread, known.got, known.gotAt, known.told, known.noted, known.quiet]) !== before) { await this.#save(known); this.#emit('message', { message: known, isNew: false }); this.#emit('conversations'); }
      return false;
    }
    const { way, marks, ...msg } = row;
    msg.status = null; // nicht von diesem Gerät verschickt
    if (msg.ts > nostr.now() - 14 * DAY) { delete msg.moved; msg.saved = null; } // Neueres kommt auch hier in die Galerie, Älteres lädt erst beim Ansehen
    if (this.#recalled(msg)) { await this.#bury(msg); return false; }
    this.#insert(msg);
    await this.#save(msg);
    this.#emit('message', { message: msg, isNew: true, late: true }); this.#emit('conversations');
    return true;
  }
  #insert(msg) {
    this.msgs.set(msg.id, msg);
    const list = this.#list(msg.conv); let i = list.length;
    while (i && list[i - 1].ts > msg.ts) i--;
    list.splice(i, 0, msg);
    if (list.length > RECENT + SPARE) this.#restSoon(5000);
    this.#fold(msg); this.#turn(msg);
  }
  retry() { this.#uploadLate(); for (const entry of this.outbox.values()) this.#deliver(entry); }

  // Zeitstempel haben nur Sekunden und Uhren gehen verschieden: Neues steht trotzdem immer hinter dem, was man schon sieht.
  #nextTs(conv) { const last = this.#list(conv).at(-1); return Math.max(nostr.now(), last ? last.ts + 1 : 0); }
  /** about: Eintrag aus „Dafür brenne ich“, um den es geht: { title, topic } */
  async #post(conv, { kind, content, tags, replyTo, thread, about, silent, forwarded, planned }) {
    const all = [...tags, ...(silent ? [['silent', '1']] : []), ...(forwarded ? [['forwarded', '1']] : [])], [item] = about ? cleanLikes([about]) : [];
    if (item) all.push(['love', item.title, item.topic.id, item.topic.text]);
    if (replyTo) all.push(['e', replyTo, '', 'reply']);
    for (const t of uniq([...(kind === TEXT ? extractTags(content) : []), ...(thread ? [cleanTag(thread)] : [])])) all.push(['t', t]);
    let msg;
    await this.#dispatch(conv, { kind, content, tags: all, created_at: this.#nextTs(conv) }, async (event, via) => { msg = await this.#addMessage(event, conv, true, 'pending', via); });
    if (!planned) await this.markRead(conv, thread && cleanTag(thread)); // von selbst verschickt: Da hat niemand etwas gelesen
    return msg;
  }
  /** silent: kommt ohne Ton an; forwarded: weitergeleitet, von wem sagt niemand; planned: ging von selbst raus; diary: Erinnerung ans Tagebuch */
  send(convId, { text, style, replyTo, thread, about, silent, forwarded, planned, diary }) {
    if (this.livesTo(convId) && !planned) this.#sendDraft(convId, null); // der Entwurf ist jetzt eine Nachricht
    const tag = styleToTag(cleanStyle(style));
    return this.#post(convId, { kind: TEXT, content: text, tags: [...(tag ? [tag] : []), ...(diary ? [['diary', '1']] : [])], replyTo, thread, about, silent, forwarded, planned });
  }
  #signFor = hash => { const key = nostr.deriveKey(this.#sk, `blossom:${hash}`); return e => nostr.signEvent(e, key); };
  /** album: gemeinsames Merkmal zusammen verschickter Bilder (album.js); saved: Verweis, falls genau diese Datei schon in der Galerie liegt */
  async sendFile(convId, { bytes, mime, name, w, h, duration, waveform, replyTo, thread, about, silent, forwarded, album, saved: there }, onProgress) {
    if (!this.#channel(convId)) throw new Error('Conversation not found');
    const enc = await blossom.encryptFile(bytes);
    const hash = await blossom.sha256Hex(enc.data), servers = this.settings.blossom, image = /^image\//.test(mime) && { bytes, mime, key: enc.key, nonce: enc.nonce, saved: there }, url = await this.#putFile(convId, enc.data, hash, onProgress, image);
    const tags = [['file-type', mime || 'application/octet-stream'], ['encryption-algorithm', 'aes-gcm'], ['decryption-key', enc.key], ['decryption-nonce', enc.nonce], ['x', hash], ['ox', await blossom.sha256Hex(bytes)], ['size', String(bytes.length)]];
    // Kommt die Datei erst später auf einen Server, steht noch nicht fest, auf welchen.
    if (this.blobs.some(b => b.id === hash && (b.late || b.only || b.mine))) for (const s of servers.slice(1, 5)) tags.push(['fallback', `${s}/${hash}`]);
    if (name) tags.push(['name', name]);
    if (w && h) tags.push(['dim', `${w}x${h}`]);
    if (duration) tags.push(['duration', String(duration)]);
    if (waveform?.length) tags.push(['waveform', waveform.join(' ')]);
    if (isAlbum(album)) tags.push(['album', album]);
    const msg = await this.#post(convId, { kind: FILE, content: url, tags, replyTo, thread, about, silent, forwarded }), saved = there ?? this.blobs.find(b => b.id === hash)?.saved;
    if (saved) await this.setSaved(msg.id, saved);
    return msg;
  }

  /** Bearbeiten, Löschen und Reagieren gehen als eigene Nachricht an alle Mitglieder. */
  async #sendOp(msg, kind, content, tags) {
    const lastOp = Math.max(0, ...this.#opsFor(msg.id).filter(o => o.from === this.me.pubkey).map(o => o.ts));
    await this.#dispatch(msg.conv, { kind, content, tags, created_at: Math.max(nostr.now(), lastOp + 1) }, (event, via) => this.#addOp(event, msg.conv, via));
  }
  async edit(id, { text, style }) {
    await this.#msg(id); const msg = this.message(id);
    if (!msg?.mine || msg.kind !== 'text' || msg.deleted) throw new Error('This message can’t be edited');
    const inline = extractTags(msg.text), styleTag = styleToTag(cleanStyle(style));
    const tags = uniq([...extractTags(text), ...msg.tags.filter(t => !inline.includes(t))]); // Thread der Nachricht bleibt
    await this.#sendOp(msg, EDIT, text, [['e', id], ...(styleTag ? [styleTag] : []), ...tags.map(t => ['t', t])]);
  }
  async react(id, emoji) {
    await this.#msg(id); const msg = this.message(id);
    if (!msg || msg.deleted) return;
    if (emoji) return this.#sendOp(msg, REACTION, emoji, [['e', id], ['k', msg.kind === 'file' ? '15' : '14']]);
    const mine = this.#opsFor(id).filter(o => o.kind === REACTION && o.from === this.me.pubkey);
    if (mine.length) await this.#sendOp(msg, DELETE, '', [...mine.map(o => ['e', o.id]), ['k', '7']]);
  }
  /** everyone: bei allen; trace false: zurücknehmen, dann bleibt auch kein „Nachricht gelöscht“ stehen. */
  async remove(id, { everyone, trace = true }) {
    await this.#msg(id); const msg = this.message(id);
    if (!msg) return;
    if (everyone) {
      if (!msg.mine) throw new Error('You can only delete your own messages for everyone');
      const { file } = msg, waiting = this.outbox.get(id);
      // Auch die Kopie an die eigenen anderen Geräte zählt.
      const reached = !waiting || !!waiting.done?.length || !!msg.got || !!this.recent.get(id)?.sent;
      if (file?.x) this.#removeFile(file.x, [file.url, ...(file.fallback ?? [])]);
      await this.#cancel(id);
      if (reached || this.#delivering.has(id)) return this.#sendOp(msg, DELETE, '', [['e', id], ['k', file ? '15' : '14'], ...(trace ? [] : [['recall', '1']])]);
    } else {
      if (msg.mine && msg.file?.x && this.outbox.has(id) && !this.recent.get(id)?.sent) await this.#dropBlob(msg.file.x);
      await this.#cancel(id);
    }
    await this.#vanish(msg);
  }
  /** Der Grabstein verhindert, dass ein Relay sie zurückbringt. */
  async #bury({ id, conv, ts }) { const stone = { id, conv, ts, gone: true }; this.#sleep(stone); await this.#store(stone); }
  /** Von diesem Gerät verschwinden lassen, ohne Spur im Verlauf */
  async #vanish(msg) {
    this.byConv.set(msg.conv, this.#list(msg.conv).filter(m => m.id !== msg.id));
    await this.#bury(msg);
    this.#emit('message', { message: { ...msg, gone: true }, isNew: false }); this.#emit('conversations');
  }
  /** Wartende Zustellung abbrechen, samt noch wartenden Bearbeitungen und Reaktionen dazu. */
  async #cancel(id) {
    for (const [key, { event }] of this.outbox) if (key === id || ([EDIT, REACTION, MOVE, CALLED].includes(event.kind) && tagValues(event.tags, 'e').includes(id))) { await this.#drop(key); this.recent.delete(key); await this.store.delete('near', key); }
    for (const [key, { event }] of this.held) if (key === id || (event.kind !== DELETE && tagValues(event.tags, 'e').includes(id) && [EDIT, REACTION, MOVE].includes(event.kind))) await this.#unhold(key);
  }

  // --- In der Nähe: dieselben Umschläge, nur über Funk statt über Relays (near.js) ---
  // recent hält kurz, was ich selbst geschickt habe (event) und was ich schon kenne: Beim Wiedersehen gleichen beide ab, was dem anderen fehlt.
  // Die Relays bekommen alles trotzdem, sobald Netz da ist, damit auch die anderen Geräte der Gegenseite es sehen.
  /** Funkgerät der nativen Hülle; im Browser gibt es keins. */
  async useRadio(radio) { this.radio = radio; await this.#nearSwitch(); }
  async #nearSwitch() {
    const want = !!(this.radio && (this.settings.near || this.burning) && this.me && !this.stopped);
    if (!want) { this.near?.stop(); this.near = null; this.#emit('near'); this.#emit('conversations'); return; }
    if (this.near) return;
    const near = this.near = new Near({
      radio: this.radio, me: this.me.pubkey,
      contacts: () => [
        ...[...this.rows.contacts.values()].filter(c => ['contact', 'blocked'].includes(c.status) && c.keys?.length).map(c => ({ conv: c.id, keys: c.keys.map(k => hexToBytes(k.k)), ...(c._funk && { me: c._funk.me, them: c.id }), ...(c.status === 'blocked' && { send: false, still: true }) })),
        // Hat die andere Seite den Austausch der Konten noch nicht mitbekommen, erkennt sie mich nur am alten Geheimnis.
        ...[...this.rows.contacts.values()].filter(c => c.status === 'contact').flatMap(c => (c._once ?? []).map(o => ({ conv: c.id, keys: [hexToBytes(o.key.k)], me: o.me, them: o.id }))),
        { conv: 'selbst', keys: [nostr.deriveKey(this.#sk, 'accanto/selbst')], me: 'selbst', them: 'selbst', still: true }, // meine anderen Geräte
        ...(this.#fire?.rows() ?? []),
      ],
      onpeer: (conv, on, link) => { this.#emit('near', { conv }); this.#emit('conversations'); if (on) this.#nearOffer(link); else this.#nearLost(link); this.#later(() => this.#saw(conv, on).catch(e => console.error('Begegnung', e)), on ? 2000 : 0); }, // erst die Nachrichten, dann der Merkzettel
      onmessage: (conv, head, body, link) => (conv ? this.#onNear(conv, head, body, link) : this.#onPairing(head, link)).catch(e => console.warn('Funk', e.message)),
      onpair: () => this.#emit('nearby'), onaround: conv => { this.#emit('near', { conv }); this.#emit('conversations'); },
      calm: () => this.calm, wants: conv => this.#wants(conv),
      onagreed: (link, card, out) => this.#onAgreed(link, card, out).catch(e => console.warn('Funk', e.message)),
    });
    // Was noch auf ein Relay wartet, darf auch über Funk raus
    for (const { conv, event, hello, via } of [...this.outbox.values()]) if (!hello) await this.#remember(event, conv, via, true);
    if (this.near !== near) return;
    try { await near.start(); } catch (e) { if (this.near === near) this.near = null; this.#emit('near'); throw e; }
    this.#emit('near');
  }
  #reaches(conv, peer) { const g = this.#group(conv); return conv === peer || !!(g && this.#joined(g) && g.members.some(m => m.pubkey === peer)); }
  /** Verbindungen zu allen Geräten, die dieses Gespräch lesen dürfen: [{ link, conv: Kontakt, K }] */
  #nearTo(conv) { return this.near && conv !== this.me.pubkey ? this.near.peers().filter(l => this.#reaches(conv, l.conv)) : []; }
  #nearKey(conv, l) { const g = this.#group(conv); return g ? hexToBytes(g.key) : l.K; }
  async #remember(event, conv, via, own) {
    if (!this.near || conv === this.me.pubkey || this.recent.has(event.id)) return;
    const row = { id: event.id, conv, via, ts: nostr.now(), ...(own && { event }) };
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
  async #nearShare({ conv, event, hello, via }) {
    if (!this.near || hello || conv === this.me.pubkey) return;
    // Gelöschtes nicht weiter anbieten
    if (event.kind === DELETE) for (const id of tagValues(event.tags, 'e')) if (this.recent.get(id)?.event) { const { event: _, ...row } = this.recent.get(id); this.recent.set(id, row); await this.store.put('near', row); }
    await this.#remember(event, conv, via, true);
    for (const l of this.#nearTo(conv)) this.#nearSend(this.recent.get(event.id), l);
    if (event.kind !== RECEIPT || this.nearOnly(conv)) this.near?.rouse(peer => this.#reaches(conv, peer));
  }
  async #nearSend(row, l) {
    if (!row?.event || !this.near) return;
    // Schon vor dem Senden merken: Wird sie jetzt gelöscht, muss auch die andere Seite davon erfahren.
    if (!row.sent) { row.sent = true; await this.store.put('near', row); if (this.recent.get(row.id) !== row) return; }
    const there = await this.near?.sendTo(l.link, { t: 'w', e: channel.seal(row.event, this.#nearKey(row.conv, l)) });
    if (there) this.#handed.add(`${row.id} ${l.conv}`);
    if (!there || !this.nearOnly(row.conv) || !this.outbox.has(row.id)) return;
    await this.#drop(row.id);
    log('Post', `${cut(row.id)} über Bluetooth angekommen`); await this.#msg(row.id); const msg = this.message(row.id); if (msg) await this.#setStatus(msg, 'sent');
  }
  #nearOffer(link) {
    const l = this.near?.peers().find(x => x.link === link);
    if (!l) return;
    this.#nearHello(l.conv);
    const ids = [...this.recent.values()].filter(r => r.event && this.#reaches(r.conv, l.conv)).slice(-NEAR_MAX).map(r => hexToBytes(r.id.slice(0, PREFIX * 2)));
    if (ids.length) this.near.sendTo(link, { t: 'have' }, concatBytes(...ids));
    for (const c of [l.conv, ...[...this.rows.groups.keys()].filter(g => this.#reaches(g, l.conv))]) if (this.#owed(c).some(list => list.length)) this.#receiptSoon(c);
  }
  /** Mein Hallo auf eine Einladung, die über Funk kam, geht auch auf diesem Weg zurück. */
  #nearHello(conv) {
    for (const { event, hello, conv: c } of this.outbox.values()) if (hello && c === conv) for (const l of this.near?.peers().filter(l => l.conv === conv) ?? []) this.near.sendTo(l.link, { t: 'w', e: channel.sealHello(event, hexToBytes(hello.guest), { pubkey: conv, secret: hello.secret }) });
  }
  #nearLost(link) { this.#lanes.delete(`${link} post`); this.#lanes.delete(`${link} datei`); this.#getting.delete(link); this.#missed.delete(link); for (const [key, fn] of [...this.#fetches]) if (key.startsWith(`${link} `)) fn(null); }
  /** Bitten einer Gegenstelle nacheinander erledigen und nur begrenzt viele annehmen, sonst könnte sie die App lahmlegen. Dateien (kind) halten den Abgleich nicht auf. */
  #lane(link, kind, job) {
    const key = `${link} ${kind}`, lane = this.#lanes.get(key) ?? { busy: Promise.resolve(), waiting: 0, sent: new Map() };
    this.#lanes.set(key, lane);
    if (lane.waiting >= LANE) return false;
    lane.waiting++;
    lane.busy = lane.busy.then(() => this.#lanes.get(key) === lane && job(lane)).catch(e => console.warn('Funk', e.message)).finally(() => { lane.waiting--; });
    return true;
  }
  async #onNear(peer, head, body, link) {
    const prefixes = () => Array.from({ length: Math.min(NEAR_MAX, Math.floor(body.length / PREFIX)) }, (_, i) => bytesToHex(body.subarray(i * PREFIX, (i + 1) * PREFIX)));
    if (head.t === 'w') {
      if (head.e?.kind === LIVE) this.#receiveLive(head.e); else if (this.#receive(head.e)) this.#missed.add(link);
    } else if (head.t === 'again') this.#lane(link, 'post', () => this.#nearOffer(link));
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
        if (!r.event || times >= 3 || !want.has(r.id.slice(0, PREFIX * 2)) || !this.#reaches(r.conv, peer)) continue;
        lane.sent.set(r.id, times + 1);
        await this.#nearSend(r, l);
      }
    });
    else if (head.t === 'get' && isHex64(head.x)) {
      const none = () => this.near?.sendTo(link, { t: 'none', x: head.x });
      if (!this.#lane(link, 'datei', async () => {
        const shot = this.#myShots.find(s => s.x === head.x && s.url), data = await this.#blobData(head.x) ?? (shot && await blossom.fetchRaw(shot.url).catch(() => undefined)), n = data ? Math.ceil(data.length / PART) : 0;
        if (!n) { log('Datei', `${cut(head.x)} verlangt, hier nicht da`); return none(); }
        log('Datei', `${cut(head.x)} verlangt, sende ${n} Teile ab ${head.from ?? 0}`);
        const from = Number.isInteger(head.from) && head.from > 0 && head.from < n ? head.from : 0;
        for (let i = from; i < n; i++) if (!await this.near?.sendTo(link, { t: 'part', x: head.x, i, n }, data.subarray(i * PART, (i + 1) * PART))) return;
      })) none();
    } else if (head.t === 'part' || head.t === 'none') this.#fetches.get(`${link} ${head.x}`)?.(head, body);
  }

  // Dateien, die jemand in der Nähe noch holen oder die noch auf einen Server sollen. Bilder liegen dafür in der Galerie des Handys: Hier steht nur der Verweis,
  // verschlüsselt wird bei Bedarf neu. Tonaufnahmen und andere Dateien bleiben verschlüsselt ein paar Tage in der Datenbank.
  /** Galerie des Geräts, von der Oberfläche gesetzt: { save(bytes, mime) → Verweis oder null, read(Verweis) → Bytes oder null } */
  album = null;
  /** Verschlüsselte Fassung oder undefined, etwa wenn das Bild in der Galerie gelöscht oder geändert wurde */
  async #blobData(x) {
    const b = this.blobs.find(b => b.id === x);
    if (!b?.saved) return b && (await this.store.get('blobs', x))?.data;
    const bytes = await this.album?.read(b.saved).catch(() => null);
    if (!bytes) return;
    const { data } = await blossom.encryptFile(bytes, hexToBytes(b.key), hexToBytes(b.nonce));
    return await blossom.sha256Hex(data) === x ? data : undefined;
  }
  async #putFile(conv, data, hash, onProgress, image) {
    const { me } = this, servers = this.settings.blossom, mine = this.#stays(conv), only = this.nearOnly(conv), near = only || mine || (this.near && conv !== me.pubkey);
    let late = false, url;
    if (only || mine) url = `${servers[0]}/${hash}`; // liegt nur hier, bis die andere Seite sie über Funk holt oder ihr die Konten austauscht
    else try { ({ url } = await blossom.upload(servers, data, this.#signFor, onProgress)); } catch (e) {
      if (!near || !servers.length || [...this.relayMap.values()].some(r => r.connected)) throw e;
      late = true; url = `${servers[0]}/${hash}`; // Blossom-Adressen stehen durch den Inhalt schon fest
    }
    if (this.me !== me) throw new Error('Abgemeldet');
    if (near) {
      const saved = image && (image.saved ?? await this.album?.save(image.bytes, image.mime).catch(e => console.warn('Galerie', e.message)));
      if (!saved) await this.store.put('blobs', { id: hash, data });
      this.blobs.push({ id: hash, ts: nostr.now(), size: data.length, late, ...(only && { only }), ...(mine && { mine }), ...(saved && { saved, key: image.key, nonce: image.nonce }) });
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
      for (let b; b = next();) { // auch, was währenddessen dazukommt
        tried.add(b.id);
        const data = await this.#blobData(b.id);
        if (!data || !this.blobs.includes(b)) continue;
        try {
          const { url } = await blossom.upload(this.settings.blossom, data, this.#signFor);
          if (this.me !== me) return;
          if (!this.blobs.includes(b)) { this.#removeFile(b.id, [url]); continue; } // inzwischen für alle gelöscht
          b.late = false; await this.#setKv('blobs', this.blobs);
          if (b.shot) await this.#shotUp(b.id, url);
        } catch { /* beim nächsten Versuch */ }
      }
    } finally { this.uploading = false; }
  }
  async #nearFetch({ file, from }) {
    const { x } = file ?? {}, own = from === this.me.pubkey;
    const mine = own && await this.#blobData(x);
    if (mine) return blossom.unpack(file, mine);
    if (!x || own || !this.near?.has(from)) throw blossom.passing(new Error(NOT_NEAR));
    return this.#pending.get(x) ?? this.#pending.set(x, this.#nearLoad(file, from).finally(() => this.#pending.delete(x))).get(x);
  }
  /** Hat der Kontakt mehrere Geräte dabei, liegt die Datei vielleicht nur auf einem. */
  async #nearLoad(file, from) {
    let last = blossom.passing(new Error(NOT_NEAR));
    // Abgerissen, aber eine andere Verbindung steht schon (beide hatten gewählt): gleich dort weitermachen, denn neu verbinden wird sich niemand
    for (let round = 0; round < 4; round++) {
      let torn = false;
      for (const { link } of this.near?.peers().filter(l => l.conv === from) ?? []) try { return await blossom.unpack(file, await this.#nearGet(file.x, link)); } catch (e) { log('Datei', `${cut(file.x)} über Verbindung ${link}: ${e.message}`); if (!torn) last = e; torn ||= !!e.passing; }
      if (!torn || this.stopped) break;
      await new Promise(r => setTimeout(r, 150));
    }
    throw last;
  }
  /** Eine Datei nach der anderen: Die Frist beginnt erst, wenn sie dran ist. */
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
      const keep = () => { if (!parts.length || size > MAX_BLOB / 10) return; this.#halves.set(x, parts); if (this.#halves.size > 3) this.#halves.delete(this.#halves.keys().next().value); }; // nach einem Abriss dort weitermachen
      const end = (fn, value) => { clearTimeout(timer); this.#fetches.delete(key); fn(value); }, wait = () => { clearTimeout(timer); timer = setTimeout(() => { keep(); end(reject, blossom.passing(new Error(torn))); }, 30_000); timer.unref?.(); };
      this.#fetches.set(key, (head, body) => {
        if (!head) keep();
        if (!head || head.t === 'none') return end(reject, head ? new Error('The file isn’t available nearby anymore either') : blossom.passing(new Error(torn)));
        if (head.i === 0 && parts.length) { parts.length = 0; size = 0; }
        size += body.length;
        if (head.i !== parts.length || size > MAX_BLOB) return end(reject, new Error('The nearby transfer went wrong'));
        parts.push(body); wait();
        if (parts.length === head.n) end(resolve, concatBytes(...parts));
      });
      log('Datei', `${cut(x)} holen über Verbindung ${link}, ${parts.length} Teile sind schon da`);
      wait(); this.near.sendTo(link, { t: 'get', x, ...(parts.length && { from: parts.length }) });
    });
  }

  // --- Lagerfeuer (fire.js) ---
  /** { on, until, burn: Sekunden, people: [{ id, contact, name, heat, areas, languages, topics: [{ id, text, both }] offen gezeigte Kategorien, heart }] } */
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
    this.near.gather(this.#fire);
    this.#emit('fire');
  }
  feedFire() { this.#fire?.feed(); }
  async leaveFire() { const fire = this.#fire; this.#fire = null; this.burning = false; this.#matches.clear(); fire?.stop(); this.near?.gather(null); this.#emit('fire'); await this.#nearSwitch(); }
  giveHeart(id, on) { this.#fire?.heart(id, on); }
  /** Funke, den ich mir gerade ansehe, oder null */
  lookAtSpark(id) { this.#fire?.look(id); }
  hideSpark(id) { this.#fire?.hide(id); }

  // Neue Kontakte: Beide suchen, vergleichen den Code und bestätigen. Dann reist eine persönliche Einladung über die verschlüsselte Verbindung.
  searchNearby(on) { this.#agreed.clear(); this.near?.pair(on ? { name: this.me.name } : null); }
  nearby() { return this.near?.found() ?? []; }
  /** Zu viele Versuche in dieser Suche: vielleicht nur Gedränge, vielleicht probiert jemand Codes durch. */
  get crowded() { return !!this.near?.crowded; }
  confirmNearby(link) { return this.near?.confirm(link, this.#myCard(link)); }
  /** Mit dem Konto über diese Verbindung unterschrieben, sonst könnte sich jemand als ein anderer ausgeben. */
  #myCard(link) { return { pubkey: this.me.pubkey, name: this.me.name, s: this.near.prove(link, this.#sk) }; }
  /** Beide haben den Code bestätigt. Wer angewählt hat, lädt den anderen ein. */
  async #onAgreed(link, { pubkey, name, s }, out) {
    if (!isHex64(pubkey) || !nostr.isPoint(pubkey) || pubkey === this.me.pubkey || !this.near?.proven(link, pubkey, s)) return;
    this.#agreed.set(link, { pubkey, name: cleanName(name), out });
    if (!out) return;
    const id = this.asked(pubkey)?.id ?? await this.#invite({ for: pubkey });
    this.#rewire(); // die Antwort kann auch über ein Relay kommen, falls der Funk gleich abreißt
    this.near?.sendTo(link, { t: 'invite', code: this.inviteCode(id) });
  }
  async #onPairing(head, link) {
    if (head.t === 'karte') { // Lagerfeuer: Beide haben gewunken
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
    await this.#closeInvites(pubkey); // vielleicht hatte ich in einem früheren Anlauf eingeladen
    this.#emit('paired', { conv: pubkey });
  }

  // --- Bekanntschaften: Wer sich am Feuer gefunden hat, schreibt sich zuerst nur über Funk ---
  // Beide kennen voneinander nur den Wegwerfschlüssel jenes Feuers; er steht überall dort, wo sonst das Konto steht. Nichts davon geht an ein Relay oder an die eigenen anderen Geräte.
  // _funk: { me, sk, mine: Ich möchte die Konten austauschen, theirs, at, heard, code }. Wollen beide, lädt der kleinere Schlüssel den anderen ein (SWAP), und aus der Bekanntschaft
  // wird ein gewöhnlicher Kontakt (#settle). _once merkt sich dort die alten Schlüssel, denn Nachrichten von vorher tragen sie weiter.
  nearOnly(conv) { return !!this.contact(conv)?._funk; }
  /** Wegwerfschlüssel → Konto, wenn ich weiß, wem er gehört; alles andere bleibt. */
  #who(pubkey) {
    for (const c of this.rows.contacts.values()) if (alive(c) && (c._funk || c._once)) {
      if (c._funk?.me === pubkey || c._once?.some(o => o.me === pubkey)) return this.me.pubkey;
      if (c._once?.some(o => o.id === pubkey)) return c.id;
    }
    return pubkey;
  }
  #plain(event) { const pubkey = this.#who(event.pubkey); return pubkey === event.pubkey ? event : { ...event, pubkey }; }
  /** Wo ein Gespräch jetzt steht, falls aus der Bekanntschaft inzwischen ein Kontakt geworden ist */
  movedTo(conv) { const now = this.me && this.#who(conv); return now && now !== conv && now !== this.me.pubkey ? now : null; }
  async #befriend(link, spark, { name, topics }) {
    const conv = spark.p, old = this.rows.contacts.get(conv), first = !alive(old);
    if (old?.status === 'blocked') { this.#fire?.hide(spark.id); return this.near?.rest(link, true); }
    const theirs = new Set(cleanInterests(Array.isArray(topics) ? topics : [], 300).map(x => x.id)), [warm, cold] = [this.topics(), this.settings.doubts ?? []].map(list => list.filter(x => theirs.has(x.id)).map(x => x.text));
    // Ohne Pause bis zum Eintrag: Gleich danach zeigt die andere Seite, dass sie das neue Geheimnis hat.
    const saved = first && this.#keep('contacts', { ...rows.patch(old ?? rows.blank(conv), { status: 'contact', theirs: cleanName(name), relays: [], met: true, since: nostr.now(), ...this.#welcome(conv), spark: { at: nostr.now(), warm, cold } }, nostr.now(), { key: this.#key(nostr.deriveKey(spark.K, 'accanto/bekannt'), nostr.now(), { seen: true }) }), _funk: { me: spark.me, sk: spark.sk } });
    const found = this.#fire?.done(spark.id, conv);
    this.near?.refresh(); this.#rewire(); this.near?.renew(link, conv);
    await saved;
    if (!found) return;
    const on = !this.settings.near; // sonst wäre der neue Kontakt weg, sobald ich nicht mehr sichtbar bin
    if (on) await this.setSettings({ near: true });
    this.#emit('sparked', { conv, warm, cold, on });
    if (first) await this.#greet(conv);
  }
  /** Konten austauschen: Erst wenn beide das wollen, erfährt jemand etwas. Danach geht das Schreiben auch übers Internet. */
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
    if (content.length > 1) await this.#noteSwap(conv, { code: content.slice(0, 4000), theirs: true }); // ihre Einladung: Sie will, auch wenn das „1“ noch unterwegs ist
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
  /** Aus der Bekanntschaft from ist der Kontakt to geworden: Verlauf und Verbindung ziehen um. Darf man wiederholen, falls die App mittendrin ausging. */
  async #settle(from, to) {
    if (this.rows.contacts.get(from)?._funk) await this.#load(from, true);
    const old = this.rows.contacts.get(from), row = this.rows.contacts.get(to);
    if (!old?._funk || !alive(row)) return;
    // Alles im Speicher in einem Zug, damit dazwischen nichts beim alten Namen landet
    const { _funk: { me, sk }, keys: [key], name, spark } = old, moved = [];
    for (const [table, map] of [['messages', this.msgs], ['ops', this.ops], ['outbox', this.outbox], ['near', this.recent]]) for (const x of map.values()) if (x.conv === from) {
      x.conv = to; if (x.from === from) x.from = to;
      for (const f of ['got', 'reactions']) if (x[f]?.[from] !== undefined) { const { [from]: value, ...rest } = x[f]; x[f] = { ...rest, [to]: value }; }
      moved.push([table, x]);
    }
    this.byConv.set(to, [...this.#list(to), ...this.#list(from)].sort((a, b) => a.ts - b.ts)); this.byConv.delete(from);
    for (const [id, g] of this.games) if (g.conv === from) this.games.delete(id);
    this.rows.contacts.set(to, { ...row, _once: [...(row._once ?? []).filter(o => o.id !== from), { id: from, me, sk, key }] }); this.rows.contacts.delete(from); this.rows.likes.delete(from);
    this.near?.rename(from, to); this.#fire?.rename(from, to); await this.#plan?.rename(from, to);
    await this.store.put('contacts', this.rows.contacts.get(to)); await this.#movePics(from, to);
    for (const [table, x] of moved) if ({ messages: this.msgs, ops: this.ops, outbox: this.outbox, near: this.recent }[table].get(x.id) === x) await (table === 'messages' ? this.#store(x) : this.store.put(table, x));
    await this.store.delete('contacts', from); await this.store.delete('likes', from);
    await this.#change('contacts', to, { met: true, ...(old.muted && { muted: old.muted }), ...(old.since && { since: old.since }), ...(old.seen && { seen: old.seen }), ...(old.color && { color: old.color }), ...(old.live && { live: true }), ...Object.fromEntries(['show', 'askedPic', 'hasPic', 'wantsPic', 'hushPic', 'picTold'].filter(f => old[f]).map(f => [f, old[f]])), ...(spark && { spark }), ...(name && !row.name && { name }) });
    await this.#closeInvites(from);
    // Was bisher nur hier lag, darf jetzt auf einen Server, dann kommt es auch ohne Nähe an.
    const files = new Set(this.#list(to).map(m => m.file?.x)); if (this.blobs.some(b => b.only && files.has(b.id))) { for (const b of this.blobs) if (b.only && files.has(b.id)) { b.late = b.only; delete b.only; } await this.#setKv('blobs', this.blobs); }
    if (old.statusTold) await this.#change('contacts', to, { statusTold: { state: '', at: old.statusTold.at } }); // dort fehlte noch, wo die Statusbilder liegen
    this.near?.refresh(); this.#rewire(); this.retry(); await this.#tellShots(to);
    this.#emit('moved', { from, to }); this.#emit('contacts'); this.#emit('conversations');
  }

  // --- Dateien, Suche, Übersichten ---
  /** Ohne Netz zuerst über Funk, sonst nur, wenn der Server sie nicht hat. */
  async fetchFile(msg) {
    if (this.nearOnly(msg.conv) || this.blobs.some(b => b.mine && b.id === msg.file?.x)) return this.#nearFetch(msg);
    const ways = [() => blossom.download(msg.file), () => this.#nearFetch(msg)];
    if (![...this.relayMap.values()].some(r => r.connected)) ways.reverse();
    let last;
    for (const way of ways) try { return await way(); } catch (e) { if (!last || (e.message !== NOT_NEAR && !(last.passing && last.message !== NOT_NEAR))) last = e; } // ein Abriss in der Nähe sagt mehr als „nicht auf dem Server“
    throw msg.ts > nostr.now() - DAY ? blossom.passing(last) : last; // frisch verschickt: Vielleicht lädt die andere Seite sie gerade noch hoch
  }
  async setSaved(id, name) { const m = await this.#msg(id); if (m && !m.gone) { m.saved = name; delete m.moved; await this.#store(m); this.#emit('message', { message: m, isNew: false }); } }

  /** Was in einer Sprachnachricht gesagt wird. Bleibt auf diesem Gerät. Während des Erkennens kann sie gelöscht worden sein. */
  async setSaid(id, text) {
    const m = await this.#msg(id);
    if (m?.type !== 'audio' || m.gone || m.deleted) return;
    if (text) m.said = text.slice(0, MAX_SAID); else delete m.said;
    await this.#save(m); this.#emit('message', { message: m, isNew: false });
  }

  async #visible(conv) { await this.#load(conv); return (conv ? this.#list(conv) : [...this.byConv.values()].flat().filter(m => this.contact(m.from)?.status !== 'blocked')).filter(m => !m.gone && !m.deleted && m.type !== 'love'); }
  /** Hashtags zum Vorschlagen: erst die dieses Gesprächs, dann die aus anderen; viel benutzt zählt, verblasst aber mit den Tagen. */
  async usedTags(conv) {
    const rank = list => {
      const tags = new Map(), now = nostr.now();
      for (const m of list) if (!m.gone && !m.deleted) for (const tag of m.tags ?? []) { const e = tags.get(tag) ?? { n: 0, ts: 0 }; e.n++; e.ts = Math.max(e.ts, m.ts); tags.set(tag, e); }
      const weight = ({ n, ts }) => n / (1 + Math.max(0, now - ts) / DAY);
      return [...tags].sort((a, b) => weight(b[1]) - weight(a[1]) || (a[0] < b[0] ? -1 : 1)).map(([tag]) => tag);
    };
    return uniq([...rank(await this.#visible(conv)), ...rank([...this.byConv].flatMap(([id, list]) => id === conv || this.contact(id)?.status === 'blocked' ? [] : list))]).slice(0, 500);
  }
  /** Alle Hashtags aus allen Chats als Baum, siehe tagTree() */
  async allTags() { return tagTree((await this.#visible()).filter(m => m.tags.length && this.contact(m.conv)?.status !== 'blocked' && this.conversation(m.conv))); }
  /** Empfangene Bilder, die noch nicht in der Galerie liegen */
  async unsaved() { const found = await this.store.marked('bild'); this.#awake(found); this.#restSoon(); return found.map(({ id }) => this.message(id)).filter(Boolean); }
  /** from, to: Sekunden, siehe span.js. Mit einem Zeitraum geht es auch ohne Suchwort, dann kommt alles daraus; Kontakte haben keine Zeit und fehlen. */
  async search(query, { conv, limit = 200, from = -Infinity, to = Infinity } = {}) {
    const terms = words(query), always = from === -Infinity && to === Infinity, during = ts => ts >= from && ts < to;
    if (!terms.length && always) return { conversations: [], messages: [], todos: [], diary: [], health: [] };
    const hit = text => { const s = normalize(text); return terms.every(t => s.includes(t)); };
    const messages = (await this.#visible(conv)).filter(m => during(m.ts) && (terms.length || m.text || m.file) && hit(`${m.text} ${m.about?.title ?? ''} ${m.said ?? ''} ${m.file?.name ?? ''} ${m.tags.map(t => `#${t}`).join(' ')}`)).sort((a, b) => b.ts - a.ts).slice(0, limit);
    const conversations = conv || !always ? [] : this.conversations().filter(c => hit(`${c.name} ${c.peers.map(p => `${this.displayName(p)} ${this.theirName(p)}`).join(' ')}`));
    const mine = !conv || conv === this.me.pubkey, own = (list, at) => mine ? list.filter(x => during(at(x)) && hit(x.text)) : [];
    return { conversations, messages, todos: own(this.todos(), x => x.created), diary: own(this.diary(), x => jots.noonOf(x.day)), health: own(this.health().map(x => ({ ...x, text: [x.name, ...(x.steps ?? []).map(s => s.name), x.note].filter(Boolean).join(', ') })), x => x.at) };
  }
  async media({ conv, type, from = -Infinity, to = Infinity }) { return (await this.#visible(conv)).filter(m => m.ts >= from && m.ts < to).filter(m => type === 'link' ? m.links.length : m.type === type).sort((a, b) => b.ts - a.ts); }
}

// --- Auslesen fremder Nachrichten: nichts ungeprüft übernehmen ---
const messageTags = r => uniq([...(r.kind === TEXT ? extractTags(r.content) : []), ...tagValues(r.tags, 't').map(cleanTag).filter(isTag)]).slice(0, 20);
function parseAbout(tags) {
  const [, title, id, text] = tags.find(t => t[0] === 'love') ?? [], [item] = title ? cleanLikes([{ title, topic: { id, text } }]) : [];
  return item && { about: { title: item.title, topic: item.topic } };
}
function parseReply(tags) {
  const refs = tags.filter(t => t[0] === 'e' && isHex64(t[1]));
  return (refs.find(t => t[3] === 'reply') ?? refs.at(-1))?.[1] ?? null;
}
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
