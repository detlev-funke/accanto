// The app lock: what is locked, when it locks again, and the PIN. It only keeps people from looking: everything must still arrive while locked, so the data cannot be encrypted a second time.
// It belongs to this device and lives next to the list of profiles (profiles.js): in no profile's database, no backup and no sync.
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from './bytes.js';

const KEY = 'lock', ROUNDS = 600_000, ID = /^\w{1,80}$/;
export const AFTER = [0, 60, 300, 3600], MIN_PIN = 4, MAX_PIN = 12;
/** What can be locked besides chats */
export const DIARY = 'diary', HEALTH = 'health', KEYS = 'keys';
const FREE = 5, WAIT = [30, 60, 300, 900, 3600]; // this many wrong tries cost nothing, every further one costs time
const same = (a, b) => { let x = a.length ^ b.length; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return !x; };
const ids = x => Array.isArray(x) ? [...new Set(x.filter(id => typeof id === 'string' && ID.test(id)))] : [];
const count = x => Number.isSafeInteger(x) && x > 0 ? x : 0;
export const isPin = pin => new RegExp(`^\\d{${MIN_PIN},${MAX_PIN}}$`).test(pin);

/** What is stored, or nothing but defaults. device: the phone's own lock opens it. whole: the app, otherwise only what is listed. after: seconds in the background until it locks again. */
export function cleanLock(x) {
  const pin = x?.pin && /^[0-9a-f]{32}$/.test(x.pin.salt) && /^[0-9a-f]{64}$/.test(x.pin.hash) && count(x.pin.rounds) ? { salt: x.pin.salt, rounds: x.pin.rounds, hash: x.pin.hash } : null, device = x?.device === true;
  return {
    on: x?.on === true && (device || !!pin), whole: x?.whole !== false, device, pin, after: AFTER.includes(x?.after) ? x.after : 0, profiles: ids(x?.profiles),
    rooms: Object.fromEntries(Object.entries(x?.rooms && typeof x.rooms === 'object' ? x.rooms : {}).filter(([id]) => ID.test(id)).map(([id, list]) => [id, ids(list)]).filter(([, list]) => list.length)),
    tries: count(x?.tries), until: count(x?.until),
  };
}
async function derive(pin, salt, rounds) {
  const base = await crypto.subtle.importKey('raw', utf8ToBytes(pin), 'PBKDF2', false, ['deriveBits']);
  return bytesToHex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: hexToBytes(salt), iterations: rounds }, base, 256)));
}
/** Someone who left at this moment (ms, null: unknown) has been away too long. A clock that was turned back counts as too long. */
export const stale = (left, after, now = Date.now()) => !after || !left || now < left || now - left >= after * 1000;

/** What a screen shows: a conversation, DIARY, HEALTH, KEYS or null. convOf: conversation of a game or a poll */
export function roomOf(path, convOf = () => undefined) {
  const [, kind, id] = path.match(/^(chat|info|months|pins|tasks|find|expenses|game|poll|meetup|expense|diary|health)(?:\/(\w+))?(?:\/|$)/) ?? path.match(/^(media)\/\w+\/(\w+)$/) ?? [];
  if (kind === DIARY || kind === HEALTH) return kind;
  if (path === 'settings/keys' || /^rescue(\/|$)/.test(path)) return KEYS;
  return !id ? null : ['game', 'poll', 'meetup', 'expense'].includes(kind) ? convOf(id) ?? null : id;
}

export class Lock {
  state = cleanLock(null);
  open = true;
  /** store: the one of profiles.js. rounds: only tests need fewer */
  constructor(store, { now = () => Date.now(), rounds = ROUNDS } = {}) { this.store = store; this.now = now; this.rounds = rounds; }
  async load() { this.state = cleanLock((await this.store.get('kv', KEY))?.v); this.open = !this.state.on; return this; }
  async #save(patch) { this.state = cleanLock({ ...this.state, ...patch }); await this.store.put('kv', { k: KEY, v: this.state }); await this.store.settled?.(); } // at once in memory, so that two changes in a row do not undo each other
  get on() { return this.state.on; }
  get wait() { return Math.max(0, Math.min(this.state.until - this.now(), this.#pause() * 1000)); } // ms until the next try; turning the clock does not make it longer
  #pause() { const { tries } = this.state; return tries < FREE ? 0 : WAIT[Math.min(tries - FREE, WAIT.length - 1)]; }

  // --- What is locked ---
  /** The whole profile, because the app is or because it was chosen */
  shuts(profile) { const { on, whole, profiles } = this.state; return on && (whole || profiles.includes(profile)); }
  /** Someone chose to hide this one: what is in it belongs in no notification, whether it is open right now or not */
  secret(profile, room) { const { on, whole, profiles, rooms } = this.state; return on && !whole && (profiles.includes(profile) || !!rooms[profile]?.includes(room)); }
  #any(profile) { return this.shuts(profile) || !!(this.state.on && this.state.rooms[profile]?.length); }
  /** Not to be shown right now. The secret key opens everything, so it is locked as soon as anything in the profile is. */
  hides(profile, room) { return !this.open && (this.shuts(profile) || !!room && (room === KEYS ? this.#any(profile) : this.secret(profile, room))); }
  /** Something in this profile is being left out of overviews */
  gaps(profile) { return !this.open && !this.shuts(profile) && this.#any(profile); }
  /** Whose secret key may take the place of a forgotten PIN: [id, …] out of these profiles */
  keepers(profiles) { return profiles.filter(id => this.#any(id)); }

  // --- Settings ---
  set({ whole, device, after }) { return this.#save({ ...(whole !== undefined && { whole }), ...(device !== undefined && { device }), ...(after !== undefined && { after }) }); }
  async turn(on) { await this.#save({ on, tries: 0, until: 0, ...(!on && { device: false, pin: null }) }); this.open = true; }
  async setPin(pin) {
    if (!isPin(pin)) throw new Error('A PIN has 4 to 12 digits.');
    const salt = bytesToHex(randomBytes(16)); await this.#save({ pin: { salt, rounds: this.rounds, hash: await derive(pin, salt, this.rounds) }, tries: 0, until: 0 });
  }
  chooseProfile(id, on) { const rest = this.state.profiles.filter(x => x !== id); return this.#save({ profiles: on ? [...rest, id] : rest }); }
  choose(profile, room, on) { const { rooms } = this.state, rest = (rooms[profile] ?? []).filter(x => x !== room); return this.#save({ rooms: { ...rooms, [profile]: on ? [...rest, room] : rest } }); }
  chosen(profile, room) { return !!this.state.rooms[profile]?.includes(room); }

  // --- Opening and closing ---
  close() { if (this.on) this.open = false; }
  /** → whether it was the right one. Counted before checking, so that reloading in between does not give another try. */
  async tryPin(pin) {
    const { pin: saved, tries } = this.state; if (!saved || this.wait) return false;
    await this.#save({ tries: tries + 1 }); if (this.#pause()) await this.#save({ until: this.now() + this.#pause() * 1000 });
    if (!isPin(pin) || !same(await derive(pin, saved.salt, saved.rounds), saved.hash)) return false;
    await this.unlock(); return true;
  }
  async unlock() { if (this.state.tries || this.state.until) await this.#save({ tries: 0, until: 0 }); this.open = true; }

  // --- What is gone ---
  /** The conversation continues under another key */
  async move(profile, from, to) { if (this.chosen(profile, from)) await this.#save({ rooms: { ...this.state.rooms, [profile]: this.state.rooms[profile].map(x => x === from ? to : x) } }); }
  /** exists(id): whether there still is such a conversation */
  async tidy(profile, exists) {
    const all = this.state.rooms[profile] ?? [], left = all.filter(x => x === DIARY || x === HEALTH || exists(x));
    if (left.length < all.length) await this.#save({ rooms: { ...this.state.rooms, [profile]: left } });
  }
  /** last: nobody is left whom the lock could protect */
  async drop(profile, last = false) {
    if (last) { await this.store.delete('kv', KEY); this.state = cleanLock(null); this.open = true; return; }
    const { [profile]: _, ...rooms } = this.state.rooms; if (_ || this.state.profiles.includes(profile)) await this.#save({ rooms, profiles: this.state.profiles.filter(x => x !== profile) });
  }
}
