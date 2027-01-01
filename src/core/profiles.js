// Several profiles in one app: each is an Accanto of its own with its own key, contacts, servers and database. This is only the list of them, which stays on the device.
// The first one lives in the database there has always been, so nothing changes for anyone who only has one.
import { bytesToHex, randomBytes } from './bytes.js';

export const FIRST = 'accanto', KINDS = ['private', 'work'], MOST = 8;
const LIST = 'profiles', clean = name => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
const valid = p => p && typeof p.id === 'string' && (p.id === FIRST || /^[0-9a-f]{8}$/.test(p.id));
const tidy = p => ({ id: p.id, name: clean(p.name), kind: KINDS.includes(p.kind) ? p.kind : 'private' });

/** Name of the database */
export const databaseOf = ({ id }) => id === FIRST ? FIRST : `${FIRST}-${id}`;
/** Tags and addresses that leave the page have to say which profile they belong to; the first one keeps the plain ones. */
export const tagOf = ({ id }, tag) => id === FIRST ? tag : `${id}-${tag}`;
export const pathOf = ({ id }, path) => id === FIRST ? path : `p/${id}/${path}`;
/** → { id, path }; id is null when the address names no profile */
export function readPath(path) { const [, id = null, rest = path] = path.match(/^p\/(\w+)(?:\/(.*))?$/s) ?? []; return { id, path: id ? rest === path ? '' : rest : path }; }

/** An address from outside (link, notification, another window). Names in invites may contain everything encodeURIComponent leaves alone. */
export const isPath = path => typeof path === 'string' && path.length < 4000 && /^[\w/?=&%.~!'()*-]*$/.test(path);

export class Profiles {
  list = [{ id: FIRST, name: '', kind: 'private' }];
  /** store: a small store of its own, only kv is used */
  constructor(store) { this.store = store; }
  async load() { const v = (await this.store.get('kv', LIST))?.v; if (Array.isArray(v) && v.some(valid)) this.list = v.filter(valid).filter((p, i, all) => all.findIndex(q => q.id === p.id) === i).map(tidy); return this; }
  async #save(list) { await this.store.put('kv', { k: LIST, v: list }); await this.store.settled?.(); this.list = list; }
  async add({ name = '', kind = 'private' } = {}) {
    if (this.list.length >= MOST) throw new Error('That’s as many profiles as fit here.');
    const p = tidy({ id: this.list.some(q => q.id === FIRST) ? bytesToHex(randomBytes(4)) : FIRST, name, kind }); await this.#save([...this.list, p]); return p;
  }
  async change(id, patch) { await this.#save(this.list.map(p => p.id === id ? tidy({ ...p, ...patch, id }) : p)); return this.list.find(p => p.id === id); }
  /** Someone without any profile starts over with the first one. */
  async remove(id) { const rest = this.list.filter(p => p.id !== id); await this.#save(rest.length ? rest : [{ id: FIRST, name: '', kind: 'private' }]); }
}

/** What the phone has to listen for while all pages are asleep. Profiles on the same servers share the connections, all others get their own. → { groups: [{ relays, filters, slow }], minutes, near } or null */
export function together(watches) {
  if (!watches.length || watches.some(w => !w)) return null;
  const groups = new Map();
  for (const w of watches) {
    const at = [...w.relays].sort().join(' '), g = groups.get(at) ?? groups.set(at, { relays: w.relays, filters: [], slow: null }).get(at);
    g.filters.push(...w.filters);
    if (w.slow) { const add = JSON.parse(w.slow), old = g.slow && JSON.parse(g.slow); g.slow = JSON.stringify(old ? { ...old, authors: [...old.authors, ...add.authors] } : add); }
  }
  return { groups: [...groups.values()], minutes: Math.min(...watches.map(w => w.minutes)), near: watches.some(w => w.near) };
}
