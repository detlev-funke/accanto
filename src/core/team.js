// Teams: a group that everyone in the team belongs to, plus a list signed by its admins with it: which groups belong to the team, and where its files go.
// The list travels in the steps of that group (crew.js). Whoever comes in through a team invite is led into the groups chosen for them, and everyone in the team can write to everyone else.
// An own file server can be told who belongs to the team: the admins' devices give it the key that follows from the current group key (server/dateien.mjs). Whoever is gone does not have the next one.
import { safeUrl } from './blossom.js';
import { hexToBytes, isHex64, toBase64, utf8ToBytes } from './bytes.js';
import { conversationKey, deriveKey, getPublicKey, now, signEvent } from './nostr.js';

export const MAX_GROUPS = 40, INVITE_DAYS = [1, 7, 30];
const SERVERS = 5, DAY = 86400, uniq = list => [...new Set(list)], AGAIN = 5 * 60_000;
export const cleanTeam = x => x && typeof x === 'object' && Array.isArray(x.groups) && Array.isArray(x.blossom)
  ? { groups: uniq(x.groups.filter(isHex64)).slice(0, MAX_GROUPS), blossom: uniq(x.blossom.filter(u => typeof u === 'string' && u.length <= 200).flatMap(u => safeUrl(u)?.replace(/\/$/, '') ?? [])).slice(0, SERVERS) } : null;
/** What changed between two lists, so that two changes at the same moment both survive: { add, drop: groups, blossom: only if it changed } */
export function teamDiff(old, next) {
  const a = old ?? { groups: [], blossom: [] }, b = next ?? a, d = { add: b.groups.filter(g => !a.groups.includes(g)), drop: a.groups.filter(g => !b.groups.includes(g)), ...(a.blossom.join() !== b.blossom.join() && { blossom: b.blossom }) };
  return d.add.length || d.drop.length || d.blossom ? d : null;
}
export const teamWith = (team, { add = [], drop = [], blossom }) => cleanTeam({ groups: [...(team?.groups ?? []).filter(g => !drop.includes(g)), ...add], blossom: blossom ?? team?.blossom ?? [] });
/** Two people in the same team have a channel without anyone having to invite anyone: both can work out its secret, nobody else can. */
export const pairKey = (sk, pubkey, team) => deriveKey(conversationKey(sk, pubkey), `accanto/team:${team}`);
export const fileKey = key => deriveKey(hexToBytes(key), 'accanto/dateien');
export const cleanTeamInvite = x => x && isHex64(x.id) && Array.isArray(x.groups) && Number.isInteger(x.until) ? { id: x.id, groups: x.groups.filter(isHex64).slice(0, MAX_GROUPS), until: x.until } : undefined;

export class Teams {
  #busy = new Set(); #telling = new Set();
  /** host: { me(), sk(), rows(): groups that are still there, row(id), keep(id, fields), later(fn, ms), crew, contact(id): row or undefined, whatever its status, meet(account, member, key, team), invite(fields), revoke(id), add(group, account), name(id), emit(type, detail) } */
  constructor(host) { this.host = host; }
  /** [{ id, name, admin, groups: [ids], blossom }] of the teams I am in */
  all() { return this.host.rows().filter(g => g.team && !g.out).map(g => ({ id: g.id, name: g.name, admin: this.host.crew.admins(g.id).includes(this.host.me()), groups: g.team.groups, blossom: g.team.blossom })); }
  one(id) { return this.all().find(t => t.id === id); }
  /** The team a group belongs to */
  of(group) { return this.all().find(t => t.id === group || t.groups.includes(group)); }
  change(id, patch) { return this.host.crew.change(id, { team: patch }); }
  /** The file servers of the first team that has its own; then nothing goes to public ones. */
  files() { const t = this.all().find(x => x.blossom.length); return t && { urls: t.blossom, key: this.host.row(t.id).key }; }
  /** Goes along with an upload: whoever signs this belongs to the team right now. */
  pass(hash) { const f = this.files(); return f ? [['team', JSON.stringify(signEvent({ kind: 24242, content: 'Team', tags: [['t', 'team'], ['x', hash], ['expiration', String(now() + 600)]], created_at: now() }, fileKey(f.key)))]] : []; }

  // --- In ---
  invite(id, { groups = [], days = 7, label = '' }) {
    if (!this.one(id)?.admin) throw new Error('Only admins can do that');
    return this.host.invite({ label, team: { id, groups: groups.filter(g => this.one(id).groups.includes(g)), until: now() + days * DAY } });
  }
  valid(invite) { return !!invite?.team && invite.team.until > now() && !!this.one(invite.team.id)?.admin; }
  /** Someone came through a team invite: into the team and the chosen groups. The link counts once. */
  async welcome(who, invite) {
    const { id, groups } = invite.team, missing = [];
    await this.host.revoke(invite.id);
    for (const g of [id, ...groups]) await this.host.add(g, who).catch(e => { missing.push(g); console.warn('Team', e.message); });
    this.host.emit('team', { id, joined: who, missing });
  }
  /** The list or the members changed: get to know everyone, and tell the file server. */
  async look(id) {
    const row = this.host.row(id); if (!row?.team || row.out || this.#busy.has(id)) return;
    this.#busy.add(id);
    try {
      for (const m of row.members) if (m.pubkey !== this.host.me()) { const c = this.host.contact(m.pubkey); if (!c || (c.status === 'request' && !c.invite)) await this.host.meet(m.pubkey, m, pairKey(this.host.sk(), m.pubkey, id), id); }
    } finally { this.#busy.delete(id); }
    this.tell(id);
  }
  /** Give the file servers the key that counts from now on. Ordinary servers do not know this and are left alone. */
  tell(id) {
    const row = this.host.row(id), admins = this.host.crew.admins(id), rank = admins.indexOf(this.host.me()), mark = row && `${row.step?.id ?? row.id} ${row.team?.blossom.join(' ')}`;
    if (!row?.team?.blossom.length || row.out || rank < 0 || row._told === mark || this.#telling.has(id)) return;
    this.#telling.add(id);
    this.host.later(async () => {
      let ok = true; const g = this.host.row(id);
      for (const url of g?.team?.blossom ?? []) try {
        const e = signEvent({ kind: 24243, content: JSON.stringify({ team: id, key: getPublicKey(fileKey(g.key)), admins: this.host.crew.admins(id) }), tags: [['server', new URL(url).host]], created_at: now() }, this.host.sk());
        const res = await fetch(`${url}/team`, { method: 'PUT', headers: { authorization: `Nostr ${toBase64(utf8ToBytes(JSON.stringify(e)))}` }, credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (res.status >= 500) ok = false;
      } catch { ok = false; }
      this.#telling.delete(id); if (!this.host.row(id)) return;
      if (ok) await this.host.keep(id, { _told: mark }); else return void this.host.later(() => this.tell(id), AGAIN);
      this.tell(id); // changed again in the meantime
    }, rank * 3000);
  }
}
