// Messenger-Logik: Konto, Kontakte, Gespräche, Nachrichten, Zustellung. Kein DOM.
// Alle Nachrichten liegen im Arbeitsspeicher (nur Text und Links, nie Dateien); der Store hält sie dauerhaft.
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { bytesToHex, isHex64, utf8ToBytes } from './bytes.js';
import * as blossom from './blossom.js';
import * as nostr from './nostr.js';
import { normalizeRelayUrl, Relay } from './relay.js';
import { cleanStyle, styleFromTag, styleToTag } from './styles.js';
import { cleanTag, extractLinks, extractTags, isTag, normalize, words } from './text.js';

const TEXT = 14, FILE = 15, DELETE = 5, REACTION = 7, EDIT = 1010, WRAP = 1059, PROFILE = 0, INBOX = 10050;
export const DEFAULTS = {
  // Diese Relays nehmen Gift Wraps an und diese Server verschlüsselte Dateien (viele große Server lehnen sie ab).
  relays: ['wss://nos.lol', 'wss://relay.primal.net', 'wss://nostr.mom'],
  blossom: ['https://blossom.ditto.pub', 'https://nostr.download', 'https://blossom.data.haus'],
  lookup: ['wss://purplepag.es'], // nur Profile und Posteingangslisten
  plainStyles: false, emoticons: true, imageQuality: 'hd', styleTweaks: {},
};
const DAY = 86400, WRAP_WINDOW = 3 * DAY, PROFILE_TTL = DAY, LOOKUP_PATIENCE = 3600, MAX_MEMBERS = 100, MAX_HELD = 500;

const uniq = a => [...new Set(a)];
const tagValues = (tags, name) => tags.filter(t => t[0] === name && t[1]).map(t => t[1]);
const tagValue = (tags, name) => tags.find(t => t[0] === name)?.[1];
const printable = s => typeof s === 'string' ? s.replace(/[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu, '').trim() : '';
const cleanName = s => printable(s).slice(0, 60);
// Lange Dateinamen vorn kürzen, damit die Endung erhalten bleibt.
const cleanFileName = s => printable(s).replace(/[/\\]/g, '_').slice(-120);
const num = (s, max) => { const n = Number(s); return n > 0 && n <= max ? n : null; };
const isCode = s => typeof s === 'string' && /^[0-9a-f]{16}$/.test(s);
/** Beleg, dass der Absender den Code kennt; an ihn gebunden, damit andere Gruppenmitglieder ihn nicht weiterverwenden können. */
const inviteProof = (code, sender) => bytesToHex(sha256(utf8ToBytes(`${code}:${sender}`))).slice(0, 16);

export class Messenger extends EventTarget {
  #sk = null; #queue = Promise.resolve(); #delivering = new Set(); #foreign = new Map(); #profileJobs = new Map(); #timers = new Set(); #retryDelay = 5000; #announceAgain = false;

  constructor({ store, defaults = {} }) {
    super();
    this.store = store;
    this.defaults = { ...DEFAULTS, ...defaults };
    this.#reset();
  }
  #reset() {
    this.settings = { ...this.defaults };
    this.msgs = new Map(); this.byConv = new Map(); this.ops = new Map(); this.opTargets = new Map();
    this.convs = new Map(); this.contactMap = new Map(); this.profiles = new Map(); this.outbox = new Map(); this.seen = new Set();
    this.relayMap = new Map(); this.held = new Map(); this.me = null;
  }
  #emit(type, detail = {}) { this.dispatchEvent(new CustomEvent('change', { detail: { type, ...detail } })); }

  // --- Start und Konto ---
  async start() {
    const load = async (table, key, map) => { for (const row of await this.store.getAll(table)) map.set(row[key], row); };
    await Promise.all([load('messages', 'id', this.msgs), load('ops', 'id', this.ops), load('convs', 'id', this.convs), load('contacts', 'pubkey', this.contactMap), load('profiles', 'pubkey', this.profiles), load('outbox', 'id', this.outbox)]);
    for (const m of this.msgs.values()) this.#list(m.conv).push(m);
    for (const list of this.byConv.values()) list.sort((a, b) => a.ts - b.ts);
    for (const op of this.ops.values()) this.#indexOp(op);
    const oldest = nostr.now() - 10 * DAY;
    for (const row of await this.store.getAll('seen')) row.ts < oldest ? await this.store.delete('seen', row.id) : this.seen.add(row.id);
    Object.assign(this.settings, (await this.#kv('settings')) ?? {});
    const account = await this.#kv('account');
    if (account) { this.#setAccount(account); await this.#dropUninvited(); this.#connect(); }
    return this;
  }
  async #kv(k) { return (await this.store.get('kv', k))?.v; }
  #setKv(k, v) { return this.store.put('kv', { k, v }); }
  #setAccount({ sk, name, since, fresh = false }) {
    this.#sk = sk; this.loginTs = since; this.fresh = fresh;
    const pubkey = nostr.getPublicKey(sk);
    this.me = { pubkey, npub: nostr.npubEncode(pubkey), nsec: nostr.nsecEncode(sk), name, code: bytesToHex(nostr.deriveKey(sk, 'einladung')).slice(0, 16) };
  }
  #saveAccount() { return this.#setKv('account', { sk: this.#sk, name: this.me.name, since: this.loginTs, fresh: this.fresh }); }

  async createAccount(name) {
    this.#setAccount({ sk: nostr.generateKey(), name: cleanName(name), since: nostr.now() });
    this.fresh = true; // neues Konto: Es kann noch kein Profil geben, das man überschreiben würde
    await this.#saveAccount(); await this.#todo({ profile: true, inbox: true });
    this.#connect(); this.#emit('account');
  }
  /** Bestehenden Schlüssel übernehmen: Name und Posteingangs-Relays kommen aus dem Netz, falls vorhanden. */
  async importAccount(nsec) {
    const sk = nostr.decodeSecret(nsec), pubkey = nostr.getPublicKey(sk);
    this.#setAccount({ sk, name: '', since: nostr.now() });
    let profile;
    try { profile = await this.#fetchProfile(pubkey); } catch { /* offline: später */ }
    this.me.name = profile?.name || '';
    if (profile?.relays?.length) await this.#storeSettings({ relays: profile.relays });
    await this.#saveAccount(); if (!profile?.relays?.length) await this.#todo({ inbox: 'prüfen' });
    this.#connect(); this.#emit('account');
  }
  async logout() { this.stop(); await this.store.clear(); this.#sk = null; this.#reset(); this.#emit('account'); }
  stop() {
    for (const r of [...this.relayMap.values(), ...this.#foreign.values()]) r.close();
    this.#foreign.clear();
    for (const t of this.#timers) clearTimeout(t);
    this.#timers.clear(); this.stopped = true;
  }
  #later(fn, ms) { const t = setTimeout(() => { this.#timers.delete(t); fn(); }, ms); this.#timers.add(t); t.unref?.(); }

  async setName(name) {
    this.me.name = cleanName(name);
    await this.#saveAccount(); await this.#todo({ profile: true });
    this.#emit('account'); this.#announce();
  }
  async #storeSettings(patch) { Object.assign(this.settings, patch); const { lookup, ...own } = this.settings; await this.#setKv('settings', own); this.#emit('settings'); }
  async setSettings(patch) {
    const next = { ...patch };
    if (patch.relays) { next.relays = uniq(patch.relays.map(normalizeRelayUrl)); if (!next.relays.length) throw new Error('Mindestens ein Relay wird gebraucht'); }
    if (patch.blossom) next.blossom = uniq(patch.blossom.map(s => {
      const url = blossom.safeUrl(/^https?:/.test(s.trim()) ? s.trim() : `https://${s.trim()}`);
      if (!url) throw new Error('Datei-Server müssen mit https:// beginnen');
      return url.replace(/\/$/, '');
    }));
    await this.#storeSettings(next);
    if (patch.relays && this.me) { await this.#todo({ inbox: true }); this.#connect(); this.#announce(); }
  }

  // --- Relays ---
  relays() { return this.settings.relays.map(url => ({ url, connected: !!this.relayMap.get(url)?.connected })); }
  #connect() {
    this.stopped = false;
    for (const [url, relay] of this.relayMap) if (!this.settings.relays.includes(url)) { relay.close(); this.relayMap.delete(url); }
    for (const url of this.settings.relays) {
      if (this.relayMap.has(url)) continue;
      const relay = new Relay(url, { persistent: true, signAuth: (u, c) => this.#signAuth(u, c, this.#sk), onstate: r => { this.#emit('relays'); if (r.connected) this.#onRelayOpen(r); } });
      this.relayMap.set(url, relay);
      relay.connect().catch(() => {});
    }
  }
  #signAuth(url, challenge, sk) { return nostr.signEvent({ kind: 22242, tags: [['relay', url], ['challenge', challenge]] }, sk); }

  #onRelayOpen(relay) { relay.resubscribe = 5000; this.#sync(relay); this.#announce(); this.#retryDelay = 5000; this.retry(); }

  /** Neues live empfangen und Verpasstes seitenweise nachladen. */
  async #sync(relay) {
    relay.stopSync?.();
    const key = `sync:${relay.url}`, started = nostr.now(), last = await this.#kv(key);
    const since = last ? last - WRAP_WINDOW : undefined; // Gift Wraps sind bis zu 2 Tage rückdatiert
    const base = { kinds: [WRAP], '#p': [this.me.pubkey] };
    let oldest = Infinity;
    relay.stopSync = relay.subscribe(since ? { ...base, since } : base, {
      onevent: e => { oldest = Math.min(oldest, e.created_at); this.#receive(e); },
      // Das Relay hat das Abo beendet, obwohl die Verbindung steht: mit wachsender Pause neu anmelden.
      onclosed: () => {
        this.#later(() => relay.connected && this.relayMap.get(relay.url) === relay && this.#sync(relay), relay.resubscribe);
        relay.resubscribe = Math.min(relay.resubscribe * 2, 300_000);
      },
      oneose: async () => {
        if (relay.synced === relay.ws) return;
        relay.synced = relay.ws;
        try {
          const ids = new Set();
          while (oldest < Infinity && !this.stopped) {
            const page = (await relay.query({ ...base, ...(since && { since }), until: oldest, limit: 500 }, 15_000, e => this.#receive(e))).filter(e => !ids.has(e.id));
            if (!page.length) break;
            for (const e of page) ids.add(e.id);
            const next = Math.min(...page.map(e => e.created_at));
            oldest = next < oldest ? next : oldest - 1;
          }
          await this.#queue;
          if (!this.stopped) await this.#setKv(key, started);
        } catch { relay.synced = null; /* nächster Verbindungsaufbau holt es nach */ }
      },
    });
  }
  /** Nach dem Aufwachen des Geräts oder „online“. */
  async wake() { if (this.me) { await Promise.all([...this.relayMap.values()].map(r => r.check())); this.retry(); } }

  async #todo(patch) { this.#announceAgain = true; await this.#setKv('announce', { ...(await this.#kv('announce')), ...patch }); }
  /** Profil und Posteingangsliste veröffentlichen, sobald es geht. Ändert sich währenddessen etwas, gleich noch einmal. */
  async #announce() {
    if (this.announcing) return;
    this.announcing = true;
    try {
      do {
        this.#announceAgain = false;
        const todo = { ...(await this.#kv('announce')) };
        if (!todo.profile && !todo.inbox) return;
        await this.#publishSelf(todo);
        if (!this.#announceAgain) await this.#setKv('announce', todo);
      } while (this.#announceAgain && !this.stopped);
    } catch (e) { console.warn('Profil noch nicht veröffentlicht:', e.message); } finally { this.announcing = false; }
  }
  async #publishSelf(todo) {
    const publish = async template => {
      const event = nostr.signEvent({ ...template, created_at: this.lastSelf = Math.max(nostr.now(), (this.lastSelf ?? 0) + 1, template.created_at ?? 0) }, this.#sk);
      return (await Promise.all(uniq([...this.settings.relays, ...this.defaults.lookup]).map(url => this.#relay(url).publish(event)))).some(r => r.ok);
    };
    // Bei übernommenen Konten nie etwas überschreiben, das wir nur gerade nicht abrufen konnten.
    const known = this.fresh ? {} : await this.#fetchProfile(this.me.pubkey);
    const sure = this.fresh || known.complete;
    if (todo.inbox === 'prüfen' && known.relays?.length) { await this.#storeSettings({ relays: known.relays }); this.#connect(); todo.inbox = false; }
    if (todo.inbox && (sure || todo.inbox !== 'prüfen') && await publish({ kind: INBOX, tags: this.settings.relays.map(r => ['relay', r]) })) todo.inbox = false;
    // Felder anderer Apps (Bild, Beschreibung …) bleiben erhalten.
    if (todo.profile && (sure || known.raw) && await publish({ kind: PROFILE, content: JSON.stringify({ ...known.raw, name: this.me.name, display_name: this.me.name }), created_at: (known.createdAt ?? 0) + 1 })) {
      todo.profile = false;
      if (this.fresh) { this.fresh = false; await this.#saveAccount(); }
    }
  }

  /** Eigene Relays bleiben verbunden; fremde nur kurz und mit Wegwerfschlüssel, falls sie eine Anmeldung verlangen. */
  #relay(url) {
    const own = this.relayMap.get(url);
    if (own) return own;
    let r = this.#foreign.get(url);
    if (!r) {
      const once = nostr.generateKey();
      this.#foreign.set(url, r = new Relay(url, { signAuth: (u, c) => this.#signAuth(u, c, once) }));
      const reap = () => { if (Date.now() - r.lastUsed > 30_000) { r.close(); this.#foreign.delete(url); } else this.#later(reap, 30_000); };
      this.#later(reap, 30_000);
    }
    return r;
  }

  // --- Profile ---
  #fetchProfile(pubkey) {
    if (!this.#profileJobs.has(pubkey)) this.#profileJobs.set(pubkey, this.#loadProfile(pubkey).finally(() => this.#profileJobs.delete(pubkey)));
    return this.#profileJobs.get(pubkey);
  }
  async #loadProfile(pubkey) {
    const urls = uniq([...this.defaults.lookup, ...this.settings.relays]);
    const answers = await Promise.allSettled(urls.map(url => this.#relay(url).query({ kinds: [PROFILE, INBOX], authors: [pubkey] }, 5000)));
    if (answers.every(a => a.status === 'rejected')) throw new Error('Kein Relay erreichbar');
    const newest = {};
    for (const e of answers.flatMap(a => a.value ?? [])) if (e.pubkey === pubkey && (!newest[e.kind] || e.created_at > newest[e.kind].created_at) && nostr.verifyEvent(e)) newest[e.kind] = e;
    const old = this.profiles.get(pubkey), complete = answers.every(a => a.status === 'fulfilled');
    // Nur wenn alle geantwortet haben, wissen wir, dass es etwas nicht gibt.
    const profile = { ...old, pubkey, complete, fetched: complete ? nostr.now() : old?.fetched ?? 0 };
    if (newest[PROFILE]) try {
      const raw = JSON.parse(newest[PROFILE].content);
      if (raw && typeof raw === 'object') Object.assign(profile, { raw, name: cleanName(raw.display_name) || cleanName(raw.name), createdAt: newest[PROFILE].created_at });
    } catch { /* kaputtes Profil */ }
    if (newest[INBOX]) profile.relays = uniq(tagValues(newest[INBOX].tags, 'relay').flatMap(u => { try { return [normalizeRelayUrl(u)]; } catch { return []; } })).slice(0, 6);
    this.profiles.set(pubkey, profile);
    await this.store.put('profiles', profile);
    if (profile.name !== old?.name) this.#emit('profile', { pubkey });
    return profile;
  }
  #freshProfile(pubkey) {
    const p = this.profiles.get(pubkey);
    return p && nostr.now() - p.fetched < PROFILE_TTL ? Promise.resolve(p) : this.#fetchProfile(pubkey).catch(() => p);
  }
  /** Posteingangs-Relays; wirft, solange unklar ist, ob es eine Liste gibt – sonst ginge die Nachricht ins Leere. */
  async #inboxOf(pubkey, since) {
    if (pubkey === this.me.pubkey) return this.settings.relays;
    const job = this.#freshProfile(pubkey), known = this.profiles.get(pubkey);
    if (known?.relays?.length) return known.relays; // Aktualisierung läuft im Hintergrund
    const p = await job;
    if (p?.relays?.length) return p.relays;
    if (p?.fetched || nostr.now() - since > LOOKUP_PATIENCE) return this.settings.relays;
    throw new Error('Posteingang des Empfängers gerade nicht abrufbar');
  }
  displayName(pubkey) {
    if (pubkey === this.me?.pubkey) return this.me.name || 'Ich';
    return this.contactMap.get(pubkey)?.name || this.profiles.get(pubkey)?.name || `${nostr.npubEncode(pubkey).slice(0, 12)}…`;
  }

  // --- Kontakte ---
  contacts() { return [...this.contactMap.values()].filter(c => c.status === 'contact').sort((a, b) => this.displayName(a.pubkey).localeCompare(this.displayName(b.pubkey), 'de')); }
  blocked() { return [...this.contactMap.values()].filter(c => c.status === 'blocked'); }
  contact(pubkey) { return this.contactMap.get(pubkey); }
  isContact(pubkey) { return this.contactMap.get(pubkey)?.status === 'contact'; }
  async #putContact(pubkey, patch) {
    const c = { pubkey, name: '', ...this.contactMap.get(pubkey), ...patch };
    this.contactMap.set(pubkey, c); await this.store.put('contacts', c);
    this.#emit('contacts'); this.#emit('conversations'); this.#release();
  }
  /** code: Einladungscode aus dem Link oder QR-Code dieser Person */
  async addContact(input, name, code) {
    const pubkey = nostr.decodePubkey(input);
    if (pubkey === this.me.pubkey) throw new Error('Das ist dein eigener Schlüssel');
    await this.#putContact(pubkey, { status: 'contact', ...(cleanName(name) && { name: cleanName(name) }), ...(isCode(code) && { code }) });
    this.#freshProfile(pubkey);
    return pubkey;
  }
  renameContact(pubkey, name) { return this.#putContact(pubkey, { name: cleanName(name) }); }
  async removeContact(pubkey) { this.contactMap.delete(pubkey); await this.store.delete('contacts', pubkey); this.#emit('contacts'); this.#emit('conversations'); }
  block(pubkey) { return this.#putContact(pubkey, { status: 'blocked' }); }
  unblock(pubkey) { return this.contact(pubkey)?.name ? this.#putContact(pubkey, { status: 'contact' }) : this.removeContact(pubkey); }

  // --- Gespräche ---
  #convId(peers) { return peers.length === 1 ? peers[0] : bytesToHex(sha256(utf8ToBytes([...peers, this.me.pubkey].sort().join()))); }
  /** Teilnehmer ohne mich; ein Gespräch mit mir selbst sind Notizen. */
  #peers(pubkeys) { const others = uniq(pubkeys).filter(p => p !== this.me.pubkey).sort(); return others.length ? others : [this.me.pubkey]; }
  #list(conv) { if (!this.byConv.has(conv)) this.byConv.set(conv, []); return this.byConv.get(conv); }
  async #putConv(conv) { this.convs.set(conv.id, conv); await this.store.put('convs', conv); this.#emit('conversations'); this.#release(); }
  #describe({ id, peers, subject, accepted, invited }) {
    const list = this.#list(id).filter(m => !m.gone), group = peers.length > 1;
    const name = subject || (peers[0] === this.me.pubkey ? 'Notizen an mich' : peers.map(p => this.displayName(p)).join(', '));
    const known = accepted || peers[0] === this.me.pubkey || list.some(m => m.mine || (group && this.isContact(m.from))) || (!group && this.isContact(peers[0]));
    return { id, peers, group, name, last: list.at(-1) ?? null, ts: list.at(-1)?.ts ?? 0, unread: list.filter(m => m.unread && !m.deleted).length, accepted: !!known, invited: !!invited };
  }
  conversation(id) {
    const conv = this.convs.get(id) ?? (isHex64(id) && (this.contactMap.has(id) || id === this.me.pubkey) ? { id, peers: [id] } : null);
    return conv && this.#describe(conv);
  }
  conversations() {
    const direct = this.contacts().filter(c => !this.convs.has(c.pubkey)).map(c => ({ id: c.pubkey, peers: [c.pubkey] }));
    return [...this.convs.values(), ...direct].map(c => this.#describe(c))
      .filter(c => (c.last || c.group || this.isContact(c.id)) && !(!c.group && this.contact(c.id)?.status === 'blocked'))
      .sort((a, b) => b.ts - a.ts || a.name.localeCompare(b.name, 'de'));
  }
  async openConversation(pubkeys, name) {
    const peers = this.#peers(pubkeys), id = this.#convId(peers);
    if (peers.length >= MAX_MEMBERS) throw new Error(`Höchstens ${MAX_MEMBERS} Mitglieder`);
    if (!this.convs.has(id)) await this.#putConv({ id, peers, accepted: true });
    if (peers.length > 1 && cleanName(name)) await this.renameGroup(id, name);
    return id;
  }
  /** Der neue Name geht mit der nächsten Nachricht an alle (NIP-17 „subject“). */
  renameGroup(id, name) { return this.#putConv({ ...this.convs.get(id), subject: cleanName(name), subjectTs: nostr.now() }); }
  acceptConversation(id) { return this.#putConv({ ...this.convs.get(id), accepted: true }); }
  async deleteConversation(id) {
    for (const m of [...this.#list(id)]) await this.remove(m.id, { everyone: false });
    this.convs.delete(id); await this.store.delete('convs', id); this.#emit('conversations');
  }
  /** tag: nur Nachrichten dieses Threads */
  async markRead(id, tag) {
    const unread = this.#list(id).filter(m => m.unread && (!tag || m.tags.includes(tag)));
    for (const m of unread) { m.unread = false; await this.store.put('messages', m); }
    if (unread.length) this.#emit('conversations');
  }
  async messages(id) { return this.#list(id).filter(m => !m.gone); }
  message(id) { const m = this.msgs.get(id); return m && !m.gone ? m : null; }

  // --- Empfangen ---
  #receive(wrap) {
    if (this.seen.has(wrap?.id) || !nostr.hasValidId(wrap)) return;
    this.seen.add(wrap.id);
    this.#queue = this.#queue.then(async () => {
      if (this.stopped) return;
      let rumor;
      try { rumor = nostr.unwrapRumor(wrap, this.#sk); } catch { /* nicht für uns oder gefälscht */ }
      if (rumor && !this.#welcome(rumor)) return void this.#hold(wrap, rumor);
      if (rumor) await this.#apply(rumor);
      await this.store.put('seen', { id: wrap.id, ts: wrap.created_at });
      await new Promise(r => setTimeout(r)); // Oberfläche zwischendurch zeichnen lassen
    }).catch(e => { this.seen.delete(wrap.id); console.error('Empfang', e); });
  }

  // Wer weder Kontakt ist noch meinen Einladungscode mitschickt, kommt nicht durch: nicht gespeichert, nicht angezeigt.
  // Weil Relays in beliebiger Reihenfolge liefern (etwa auf einem neuen Gerät), warten solche Umschläge kurz im Arbeitsspeicher,
  // falls gleich noch der Beleg kommt, dass wir uns kennen. Mit dem Schließen der App sind sie weg.
  #welcome(r) {
    const peers = this.#peers(this.#members(r)), conv = this.convs.get(this.#convId(peers));
    if (r.pubkey === this.me.pubkey || this.contact(r.pubkey)) return true; // Blockierte sortiert #apply aus
    if (this.#invited(r)) return true;
    if (conv && (conv.invited || this.#describe(conv).accepted)) return true;
    return ![TEXT, FILE].includes(r.kind) && tagValues(r.tags, 'e').some(id => this.convs.get(this.msgs.get(id)?.conv)?.peers.includes(r.pubkey));
  }
  /** Die erste veröffentlichte Fassung schickte den Code selbst mit. */
  #invited(r) { return tagValues(r.tags, 'invite').some(t => t === inviteProof(this.me.code, r.pubkey) || t === this.me.code); }
  #hold(wrap, rumor) {
    this.held.set(wrap.id, { wrap, rumor });
    if (this.held.size > MAX_HELD) this.held.delete(this.held.keys().next().value);
  }
  /** Nach neuem Kontakt oder Gespräch: Was dazu gewartet hat, darf jetzt hinein. */
  #release() {
    if (!this.held.size) return;
    this.#queue = this.#queue.then(async () => {
      for (const [id, { wrap, rumor }] of this.held) {
        if (this.stopped || !this.#welcome(rumor)) continue;
        this.held.delete(id); await this.#apply(rumor);
        await this.store.put('seen', { id, ts: wrap.created_at });
      }
    }).catch(e => console.error('Empfang', e));
  }
  /** Räumt Gespräche weg, die frühere Fassungen von Uneingeladenen gespeichert haben. */
  async #dropUninvited() {
    for (const c of [...this.convs.values()]) if (!c.invited && !this.#describe(c).accepted && !(c.peers.length === 1 && this.contact(c.id))) await this.deleteConversation(c.id);
  }

  #members(r) { return uniq([r.pubkey, ...tagValues(r.tags, 'p').filter(isHex64)]); }
  async #apply(rumor) {
    const members = this.#members(rumor), mine = rumor.pubkey === this.me.pubkey;
    if (members.length > MAX_MEMBERS || (!mine && !members.includes(this.me.pubkey)) || this.contact(rumor.pubkey)?.status === 'blocked') return;
    if (rumor.kind === TEXT || rumor.kind === FILE) return this.#addMessage(rumor, this.#peers(members), mine);
    if ([DELETE, REACTION, EDIT].includes(rumor.kind)) return this.#addOp(rumor);
  }

  async #addMessage(r, peers, mine, status = null) {
    if (this.msgs.has(r.id)) return;
    const conv = this.#convId(peers), text = r.kind === FILE ? '' : r.content;
    const file = r.kind === FILE ? parseFile(r) : null;
    const msg = {
      id: r.id, conv, from: r.pubkey, mine, ts: Math.min(r.created_at, nostr.now() + 60), kind: file ? 'file' : 'text', type: file ? fileType(file.mime) : 'text',
      text: r.kind === FILE && !file ? r.content : text, file, style: styleFromTag(r.tags.find(t => t[0] === 'style')), tags: messageTags(r), replyTo: parseReply(r.tags),
      links: extractLinks(text), reactions: {}, editedAt: null, deleted: false, saved: null, status, unread: !mine && r.created_at > this.loginTs - DAY,
    };
    this.msgs.set(msg.id, msg);
    const list = this.#list(conv); let i = list.length;
    while (i && list[i - 1].ts > msg.ts) i--;
    list.splice(i, 0, msg);
    this.#fold(msg, peers);
    await this.store.put('messages', msg);

    const old = this.convs.get(conv), subject = peers.length > 1 && cleanName(tagValue(r.tags, 'subject'));
    const invited = !mine && this.#invited(r);
    const next = { ...(old ?? { id: conv, peers }), ...(invited && { invited }) };
    if (subject && r.created_at > (next.subjectTs ?? 0)) await this.#putConv({ ...next, subject, subjectTs: r.created_at });
    else if (!old || (invited && !old.invited)) await this.#putConv(next);
    if (!mine) this.#freshProfile(r.pubkey);
    this.#emit('message', { message: msg, isNew: true }); this.#emit('conversations'); this.#release();
    return msg;
  }

  // Bearbeitungen, Löschungen und Reaktionen können vor dem Original eintreffen: erst speichern, dann falten.
  #indexOp(op) { for (const t of op.targets) { if (!this.opTargets.has(t)) this.opTargets.set(t, new Set()); this.opTargets.get(t).add(op); } }
  #opsFor(id) { return [...(this.opTargets.get(id) ?? [])]; }
  async #addOp(r) {
    if (this.ops.has(r.id)) return;
    const targets = tagValues(r.tags, 'e').filter(isHex64);
    if (!targets.length) return;
    const op = { id: r.id, kind: r.kind, from: r.pubkey, ts: r.created_at, targets: r.kind === DELETE ? targets : targets.slice(-1), content: r.kind === DELETE ? '' : r.content };
    if (r.kind === EDIT) Object.assign(op, { style: styleFromTag(r.tags.find(t => t[0] === 'style')), tags: messageTags(r) });
    this.ops.set(op.id, op); this.#indexOp(op);
    await this.store.put('ops', op);
    // Gelöscht heißt gelöscht: auch die Texte früherer oder verspäteter Bearbeitungen verschwinden.
    for (const t of op.targets) {
      const own = this.#opsFor(t).filter(o => o.from === op.from);
      if (own.some(o => o.kind === DELETE)) for (const o of own) if (o.kind === EDIT && o.content) { Object.assign(o, { content: '', tags: [] }); await this.store.put('ops', o); }
    }
    const affected = new Set(op.targets.flatMap(t => this.msgs.has(t) ? [t] : this.ops.get(t)?.targets ?? []));
    for (const id of affected) {
      const msg = this.msgs.get(id);
      if (!msg || msg.gone) continue;
      this.#fold(msg);
      await this.store.put('messages', msg);
      this.#emit('message', { message: msg, isNew: false });
    }
    if (affected.size) this.#emit('conversations');
  }
  #fold(msg, peers = this.convs.get(msg.conv)?.peers ?? [msg.from]) {
    const ops = this.#opsFor(msg.id), members = [this.me.pubkey, ...peers];
    if (ops.some(o => o.kind === DELETE && o.from === msg.from)) {
      Object.assign(msg, { deleted: true, text: '', file: null, type: 'text', links: [], reactions: {}, style: null, tags: msg.tags, editedAt: null });
      return;
    }
    const byTime = (a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1);
    const edit = ops.filter(o => o.kind === EDIT && o.from === msg.from && msg.kind === 'text').sort(byTime).at(-1);
    if (edit) Object.assign(msg, { text: edit.content, style: edit.style, tags: edit.tags, links: extractLinks(edit.content), editedAt: edit.ts });
    msg.reactions = {};
    for (const o of ops.filter(o => o.kind === REACTION && members.includes(o.from)).sort(byTime)) {
      if (this.#opsFor(o.id).some(d => d.kind === DELETE && d.from === o.from)) continue;
      msg.reactions[o.from] = { '+': '👍', '': '👍', '-': '👎' }[o.content] ?? [...new Intl.Segmenter().segment(o.content)].slice(0, 2).map(s => s.segment).join('').slice(0, 24);
    }
  }

  // --- Senden ---
  async #dispatch(rumor, peers) {
    if (utf8ToBytes(JSON.stringify(rumor)).length > 40_000) throw new Error('Die Nachricht ist zu lang');
    const entry = { id: rumor.id, rumor, remaining: uniq([...peers, this.me.pubkey]) };
    this.outbox.set(entry.id, entry); await this.store.put('outbox', entry);
    this.#deliver(entry);
  }
  async #deliver(entry) {
    if (this.#delivering.has(entry.id)) return;
    this.#delivering.add(entry.id);
    try {
      await Promise.all([...entry.remaining].map(async pubkey => {
        let urls;
        try { urls = await this.#inboxOf(pubkey, entry.rumor.created_at); } catch (e) { console.warn('Zustellung', e.message); return; }
        const wrap = nostr.wrapRumor(entry.rumor, this.#sk, pubkey);
        if (pubkey === this.me.pubkey) this.seen.add(wrap.id);
        const jobs = urls.map(url => this.#relay(url).publish(wrap).then(r => { if (!r.ok) throw new Error(`${url}: ${r.reason}`); }));
        try { await Promise.any(jobs); } catch (e) { console.warn('Zustellung', e.errors?.map(x => x.message).join('; ')); return; }
        entry.remaining = entry.remaining.filter(p => p !== pubkey);
        if (this.outbox.has(entry.id)) await this.store.put('outbox', entry);
      }));
    } finally { this.#delivering.delete(entry.id); }
    if (this.stopped || !this.outbox.has(entry.id)) return;
    const note = tagValues(entry.rumor.tags, 'p').every(p => p === this.me.pubkey);
    const open = entry.remaining.some(p => note || p !== this.me.pubkey), msg = this.msgs.get(entry.id);
    if (msg && !msg.gone) {
      const online = [...this.relayMap.values()].some(r => r.connected);
      await this.#setStatus(msg, open ? (online ? 'failed' : 'pending') : 'sent');
    }
    if (!entry.remaining.length) { this.outbox.delete(entry.id); await this.store.delete('outbox', entry.id); } else if (!this.retryPlanned) {
      this.retryPlanned = true;
      this.#later(() => { this.retryPlanned = false; this.retry(); }, this.#retryDelay);
      this.#retryDelay = Math.min(this.#retryDelay * 2, 300_000);
    }
  }
  async #setStatus(msg, status) {
    if (msg.status === status) return;
    msg.status = status; await this.store.put('messages', msg);
    this.#emit('message', { message: msg, isNew: false });
  }
  retry() { for (const entry of this.outbox.values()) this.#deliver(entry); }

  // Zeitstempel haben nur Sekunden und Uhren gehen verschieden: Neues steht trotzdem immer hinter dem, was man schon sieht.
  #nextTs(conv) { const last = this.#list(conv).at(-1); return Math.max(nostr.now(), last ? last.ts + 1 : 0); }
  #convOrThrow(id) {
    const conv = this.convs.get(id) ?? (this.conversation(id) && { id, peers: [id] });
    if (!conv) throw new Error('Gespräch nicht gefunden');
    return conv;
  }
  async #post(convId, { kind, content, tags, replyTo, thread }) {
    const conv = this.#convOrThrow(convId);
    const all = [...conv.peers.map(p => ['p', p]), ...tags];
    if (replyTo) all.push(['e', replyTo, '', 'reply']);
    for (const t of uniq([...(kind === TEXT ? extractTags(content) : []), ...(thread ? [cleanTag(thread)] : [])])) all.push(['t', t]);
    for (const p of conv.peers) { // bis zur ersten Antwort: So erkennt mich der andere als eingeladen
      const code = this.contact(p)?.code;
      if (code && !this.#list(convId).some(m => m.from === p)) all.push(['invite', inviteProof(code, this.me.pubkey)]);
    }
    if (conv.peers.length > 1 && conv.subject) all.push(['subject', conv.subject]);
    const rumor = nostr.createRumor({ kind, content, tags: all, created_at: this.#nextTs(convId) }, this.me.pubkey);
    if (utf8ToBytes(JSON.stringify(rumor)).length > 40_000) throw new Error('Die Nachricht ist zu lang');
    const msg = await this.#addMessage(rumor, conv.peers, true, 'pending');
    await this.markRead(convId, thread && cleanTag(thread));
    await this.#dispatch(rumor, conv.peers);
    return msg;
  }
  send(convId, { text, style, replyTo, thread }) {
    const tag = styleToTag(cleanStyle(style));
    return this.#post(convId, { kind: TEXT, content: text, tags: tag ? [tag] : [], replyTo, thread });
  }
  #signFor = hash => { const key = nostr.deriveKey(this.#sk, `blossom:${hash}`); return e => nostr.signEvent(e, key); };
  async sendFile(convId, { bytes, mime, name, w, h, duration, waveform, replyTo, thread }, onProgress) {
    this.#convOrThrow(convId);
    const enc = await blossom.encryptFile(bytes);
    const { url, hash } = await blossom.upload(this.settings.blossom, enc.data, this.#signFor, onProgress);
    const tags = [['file-type', mime || 'application/octet-stream'], ['encryption-algorithm', 'aes-gcm'], ['decryption-key', enc.key], ['decryption-nonce', enc.nonce], ['x', hash], ['ox', await blossom.sha256Hex(bytes)], ['size', String(bytes.length)]];
    if (name) tags.push(['name', name]);
    if (w && h) tags.push(['dim', `${w}x${h}`]);
    if (duration) tags.push(['duration', String(duration)]);
    if (waveform?.length) tags.push(['waveform', waveform.join(' ')]);
    return this.#post(convId, { kind: FILE, content: url, tags, replyTo, thread });
  }

  /** Bearbeiten, Löschen und Reagieren gehen als eigene Nachricht an alle Mitglieder. */
  async #sendOp(msg, kind, content, tags) {
    const { peers } = this.#convOrThrow(msg.conv);
    const lastOp = Math.max(0, ...this.#opsFor(msg.id).filter(o => o.from === this.me.pubkey).map(o => o.ts));
    const rumor = nostr.createRumor({ kind, content, tags: [...peers.map(p => ['p', p]), ...tags], created_at: Math.max(nostr.now(), lastOp + 1) }, this.me.pubkey);
    await this.#addOp(rumor);
    await this.#dispatch(rumor, peers);
  }
  async edit(id, { text, style }) {
    const msg = this.message(id);
    if (!msg?.mine || msg.kind !== 'text' || msg.deleted) throw new Error('Diese Nachricht lässt sich nicht bearbeiten');
    const inline = extractTags(msg.text), styleTag = styleToTag(cleanStyle(style));
    const tags = uniq([...extractTags(text), ...msg.tags.filter(t => !inline.includes(t))]); // Thread der Nachricht bleibt
    await this.#sendOp(msg, EDIT, text, [['e', id], ...(styleTag ? [styleTag] : []), ...tags.map(t => ['t', t])]);
  }
  async react(id, emoji) {
    const msg = this.message(id);
    if (!msg || msg.deleted) return;
    if (emoji) return this.#sendOp(msg, REACTION, emoji, [['e', id], ['k', msg.kind === 'file' ? '15' : '14']]);
    const mine = this.#opsFor(id).filter(o => o.kind === REACTION && o.from === this.me.pubkey);
    if (mine.length) await this.#sendOp(msg, DELETE, '', [...mine.map(o => ['e', o.id]), ['k', '7']]);
  }
  async remove(id, { everyone }) {
    const msg = this.message(id);
    if (!msg) return;
    if (everyone) {
      if (!msg.mine) throw new Error('Nur eigene Nachrichten lassen sich für alle löschen');
      const { file } = msg, waiting = this.outbox.get(id);
      // Auch die Kopie an die eigenen anderen Geräte zählt.
      const reached = !waiting || [...this.#convOrThrow(msg.conv).peers, this.me.pubkey].some(p => !waiting.remaining.includes(p));
      if (file?.x) blossom.removeBlob(file.url, file.x, this.#signFor(file.x)).catch(() => {});
      await this.#cancel(id);
      if (reached || this.#delivering.has(id)) return this.#sendOp(msg, DELETE, '', [['e', id], ['k', file ? '15' : '14']]);
    } else await this.#cancel(id);
    // Nur hier entfernen; der Grabstein verhindert, dass ein Relay sie zurückbringt.
    const stone = { id, conv: msg.conv, ts: msg.ts, gone: true };
    this.msgs.set(id, stone);
    const list = this.#list(msg.conv); list.splice(list.indexOf(msg), 1);
    await this.store.put('messages', stone);
    this.#emit('message', { message: { ...msg, gone: true }, isNew: false }); this.#emit('conversations');
  }
  /** Wartende Zustellung abbrechen, samt noch wartenden Bearbeitungen und Reaktionen dazu. */
  async #cancel(id) {
    for (const [key, { rumor }] of this.outbox) if (key === id || ([EDIT, REACTION].includes(rumor.kind) && tagValues(rumor.tags, 'e').includes(id))) { this.outbox.delete(key); await this.store.delete('outbox', key); }
  }

  // --- Dateien, Suche, Übersichten ---
  fetchFile(msg) { return blossom.download(msg.file); }
  async setSaved(id, name) { const m = this.msgs.get(id); if (m && !m.gone) { m.saved = name; await this.store.put('messages', m); this.#emit('message', { message: m, isNew: false }); } }

  #visible(conv) { return (conv ? this.#list(conv) : [...this.msgs.values()].filter(m => this.contact(m.from)?.status !== 'blocked')).filter(m => !m.gone && !m.deleted); }
  async search(query, { conv, limit = 200 } = {}) {
    const terms = words(query);
    if (!terms.length) return { conversations: [], messages: [] };
    const hit = text => { const s = normalize(text); return terms.every(t => s.includes(t)); };
    const messages = this.#visible(conv).filter(m => hit(`${m.text} ${m.file?.name ?? ''} ${m.tags.map(t => `#${t}`).join(' ')}`)).sort((a, b) => b.ts - a.ts).slice(0, limit);
    const conversations = conv ? [] : this.conversations().filter(c => hit(`${c.name} ${c.peers.map(p => `${this.displayName(p)} ${this.profiles.get(p)?.name ?? ''}`).join(' ')}`));
    return { conversations, messages };
  }
  async media({ conv, type }) { return this.#visible(conv).filter(m => type === 'link' ? m.links.length : m.type === type).sort((a, b) => b.ts - a.ts); }
}

// --- Auslesen fremder Nachrichten: nichts ungeprüft übernehmen ---
const messageTags = r => uniq([...(r.kind === FILE ? [] : extractTags(r.content)), ...tagValues(r.tags, 't').map(cleanTag).filter(isTag)]).slice(0, 20);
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
    duration: num(get('duration'), 86400), waveform: (get('waveform') ?? '').split(' ').map(Number).filter(n => n >= 0 && n <= 100).slice(0, 100),
  };
}
