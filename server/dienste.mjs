// The programs a bridge talks to. awork and Jira look the same from outside:
// projects() → [{ id, name, url }], create(project, task) → { id, key, url, seen }, change(project, id, fields), changed(project, since) → { tasks: [{ id, key, url, created, task }], until }, person(mail) → id or ''.
// A task has { title, note, due, done, who: id of a person there or '', cut: the text was longer }. Personio and the calendars only answer when someone is busy.
import { lookup } from 'node:dns';
import { request } from 'node:https';
import { isIP } from 'node:net';
import { busyFrom, moment } from './kalender.mjs';
import { NOTE_MAX, TITLE_MAX } from '../src/core/task.js';

const WAIT = 20_000, PAGES = 20, MARGIN = 120, ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const short = (s, n) => String(s ?? '').replace(/\r/g, '').trim().slice(0, n), secs = x => Math.floor(Date.parse(x) / 1000) || 0;
/** Something went wrong over there. denied: the key is no longer accepted; gone: it does not exist (any more). */
export class ServiceError extends Error { constructor(name, status, detail) { super(`${name}: ${status}${detail ? ` ${detail}` : ''}`); this.status = status; this.denied = [401, 403].includes(status); this.gone = [404, 410].includes(status); } }

/** Calls with JSON, one after the other, so that nobody overruns a limit. head() → headers */
function caller(name, base, head) {
  let turn = Promise.resolve();
  const once = async (method, path, body, again = 2) => {
    const res = await fetch(base + path, { method, headers: { accept: 'application/json', ...(body !== undefined && { 'content-type': 'application/json' }), ...await head() }, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(WAIT) });
    if (res.status === 429 && again) { await res.body?.cancel(); await new Promise(r => setTimeout(r, Math.min(60, +(res.headers.get('retry-after') ?? res.headers.get('ratelimit-reset')) || 5) * 1000)); return once(method, path, body, again - 1); }
    const text = await res.text(); if (!res.ok) throw new ServiceError(name, res.status, text.slice(0, 200).replace(/\s+/g, ' '));
    return text ? JSON.parse(text) : null;
  };
  return (method, path, body) => { const next = turn.then(() => once(method, path, body)); turn = next.catch(() => {}); return next; };
}
const day = iso => { const ts = secs(iso); if (!ts) return ''; const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(ts * 1000).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`; };
const SIGNS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };
/** awork writes descriptions as HTML; what arrives here is only ever shown as text */
export const plain = html => /<[a-z]/i.test(html ?? '') ? html.replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, '\n').replace(/<li[^>]*>/gi, '• ').replace(/<[^>]*>/g, '').replace(/&(#x?[\da-f]+|\w+);/gi, (all, x) => { if (x[0] !== '#') return SIGNS[x.toLowerCase()] ?? all; const n = x[1].toLowerCase() === 'x' ? parseInt(x.slice(2), 16) : +x.slice(1); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }).replace(/\n{3,}/g, '\n\n').trim() : html ?? '';
const html = text => text.split('\n').map(l => `<p>${l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`).join('');

export function awork({ key, api = 'https://api.awork.com/api/v1', web = 'https://app.awork.com' }) {
  const call = caller('awork', api, () => ({ authorization: `Bearer ${key}` })), page = (path, q) => pages(async n => call('GET', `${path}?${new URLSearchParams({ ...q, page: n, pageSize: 200 })}`), 200);
  const read = x => ({ id: x.id, key: x.taskIdentifier || 'awork', url: `${web}/tasks/${x.id}/details`, created: secs(x.createdOn), seen: secs(x.updatedOn), task: { title: short(x.name, TITLE_MAX), note: short(plain(x.description), NOTE_MAX), cut: plain(x.description).length > NOTE_MAX, due: day(x.dueOn), done: x.taskStatus?.type === 'done', who: x.assignees?.[0]?.id ?? '' } });
  const status = async (project, done) => { const all = (await call('GET', `/projects/${project}/taskstatuses`)).sort((a, b) => a.order - b.order), pick = (done ? ['done'] : ['todo', 'progress']).map(type => all.find(s => s.type === type)).find(Boolean); if (!pick) throw new ServiceError('awork', 409, 'no fitting status in this project'); return pick.id; };
  let people = null, at = 0;
  return {
    projects: async () => (await page('/projects', { filterby: 'isArchived eq false', orderby: 'name asc' })).map(p => ({ id: p.id, name: short(p.name, 120), url: `${web}/projects/${p.id}/details` })),
    async person(mail) {
      if (!people || Date.now() - at > 3600e3) { people = new Map((await page('/users', {})).flatMap(u => (u.userContactInfos ?? []).filter(c => c.type === 'email' && c.value).map(c => [c.value.toLowerCase(), u.id]))); at = Date.now(); }
      return people.get(mail) ?? '';
    },
    async create(project, { title, note, due, who, done }) {
      const kinds = await call('GET', `/projects/${project}/typeofwork`), kind = kinds.find(k => !k.isArchived);
      const x = await call('POST', '/tasks?skipCreatorAsWatcher=true', { name: title, baseType: 'projecttask', entityId: project, taskStatusId: await status(project, done), ...(kind && { typeOfWorkId: kind.id }), ...(note && { description: html(note) }), ...(due && { dueOn: `${due}T12:00:00Z` }) });
      if (who) await call('POST', `/tasks/${x.id}/setassignees`, [who]);
      return read(x);
    },
    async change(project, id, x) {
      if (['title', 'note', 'due'].some(k => k in x)) { // what is left out would be emptied
        const now = await call('GET', `/tasks/${id}`), keep = Object.fromEntries(['name', 'description', 'isPrio', 'startOn', 'dueOn', 'laneOrder', 'plannedDuration', 'primaryTaskListId', 'deriveDatesFromSubtasks'].filter(k => now[k] !== undefined).map(k => [k, now[k]]));
        await call('PUT', `/tasks/${id}`, { ...keep, ...('title' in x && { name: x.title }), ...('note' in x && { description: x.note ? html(x.note) : null }), ...('due' in x && { dueOn: x.due ? `${x.due}T12:00:00Z` : null }) });
      }
      if ('who' in x) await call('POST', `/tasks/${id}/setassignees`, x.who ? [x.who] : []);
      if ('done' in x) await call('POST', '/tasks/changestatuses', [{ taskId: id, statusId: await status(project, x.done) }]);
    },
    async changed(project, since) {
      const now = Math.floor(Date.now() / 1000), list = await page(`/projects/${project}/projecttasks`, since ? { filterby: `updatedOn ge datetime'${new Date((since - MARGIN) * 1000).toISOString().slice(0, 19)}'` } : {});
      return { tasks: list.map(read), until: now };
    },
  };
}
async function pages(get, size) { const all = []; for (let n = 1; n <= PAGES; n++) { const part = await get(n); all.push(...part); if (part.length < size) break; } return all; }

export function jira({ site, mail, token, api = site }) {
  const home = site.replace(/\/+$/, ''), call = caller('Jira', `${api.replace(/\/+$/, '')}/rest/api/2`, () => ({ authorization: `Basic ${Buffer.from(`${mail}:${token}`).toString('base64')}` })), FIELDS = ['summary', 'description', 'duedate', 'status', 'assignee', 'created', 'updated'];
  const read = ({ id, key, fields: f }) => ({ id, key, url: `${home}/browse/${key}`, created: secs(f.created), seen: secs(f.updated), task: { title: short(f.summary, TITLE_MAX), note: short(f.description, NOTE_MAX), cut: (f.description ?? '').length > NOTE_MAX, due: f.duedate ?? '', done: f.status?.statusCategory?.key === 'done', who: f.assignee?.accountId ?? '' } });
  const move = async (id, done) => { // through the workflow, as a person would
    const { transitions } = await call('GET', `/issue/${id}/transitions`), to = (done ? ['done'] : ['new', 'indeterminate']).map(k => transitions.find(t => t.to?.statusCategory?.key === k)).find(Boolean);
    if (!to) throw new ServiceError('Jira', 409, `no step leads from here to ${done ? 'done' : 'open'}`); await call('POST', `/issue/${id}/transitions`, { transition: { id: to.id } });
  };
  const people = new Map();
  return {
    projects: async () => { const all = []; for (let at = 0; at < 1000;) { const x = await call('GET', `/project/search?startAt=${at}&maxResults=50&orderBy=name`); all.push(...x.values); at += x.values.length; if (x.isLast || !x.values.length) break; } return all.map(p => ({ id: p.key, name: short(p.name, 120), url: `${home}/browse/${p.key}` })); },
    async person(who) { if (!people.has(who)) people.set(who, (await call('GET', `/user/search?${new URLSearchParams({ query: who })}`)).filter(u => u.accountType === 'atlassian' && u.active !== false && (!u.emailAddress || u.emailAddress.toLowerCase() === who))); const found = people.get(who); return found.length === 1 ? found[0].accountId : ''; },
    async create(project, { title, note, due, who, done }) {
      const meta = await call('GET', `/issue/createmeta/${project}/issuetypes`), kinds = (meta.issueTypes ?? meta.values ?? []).filter(k => !k.subtask), kind = kinds.find(k => /^(task|aufgabe)$/i.test(k.name)) ?? kinds.find(k => k.hierarchyLevel === undefined || k.hierarchyLevel === 0) ?? kinds[0]; if (!kind) throw new ServiceError('Jira', 409, 'no issue type in this project');
      const { id } = await call('POST', '/issue', { fields: { project: { key: project }, issuetype: { id: kind.id }, summary: title, ...(note && { description: note }), ...(due && { duedate: due }), ...(who && { assignee: { accountId: who } }) } });
      if (done) await move(id, true);
      return read(await call('GET', `/issue/${id}?fields=${FIELDS}`));
    },
    async change(project, id, x) {
      const fields = { ...('title' in x && { summary: x.title }), ...('note' in x && { description: x.note || null }), ...('due' in x && { duedate: x.due || null }), ...('who' in x && { assignee: x.who ? { accountId: x.who } : null }) };
      if (Object.keys(fields).length) await call('PUT', `/issue/${id}`, { fields });
      if ('done' in x) await move(id, x.done);
    },
    async changed(project, since) {
      const now = Math.floor(Date.now() / 1000), all = []; let next;
      const jql = `project = "${project}"${since ? ` AND updated >= "-${Math.ceil((now - since + MARGIN) / 60)}m"` : ' AND statusCategory != Done'} ORDER BY created ASC`;
      for (let n = 0; n < PAGES; n++) { const x = await call('POST', '/search/jql', { jql, fields: FIELDS, maxResults: 100, ...(next && { nextPageToken: next }) }); all.push(...x.issues); next = x.nextPageToken; if (!next) break; }
      return { tasks: all.map(read), until: now };
    },
  };
}

/** Only from when to when someone is away, and whether it is a vacation. What else Personio knows, a sick note for example, is never passed on. */
export function personio({ id, secret, api = 'https://api.personio.de' }) {
  let pass = '', ends = 0; const people = new Map(); let kinds = null;
  const token = async () => {
    if (Date.now() < ends) return pass;
    const res = await fetch(`${api}/v2/auth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }), redirect: 'error', signal: AbortSignal.timeout(WAIT) });
    if (!res.ok) { await res.body?.cancel(); throw new ServiceError('Personio', res.status, 'no access token'); }
    const x = await res.json(); pass = x.access_token; ends = Date.now() + Math.max(30, (x.expires_in ?? 300) - 60) * 1000; return pass;
  };
  const call = caller('Personio', api, async () => ({ authorization: `Bearer ${await token()}` }));
  const wall = (x, zone, end) => { // without a time it means whole or half days
    const [, d, h] = String(x.date_time).match(/^(\d{4}-\d\d-\d\d)(?:T(\d\d:\d\d))?/) ?? []; if (!d) return 0;
    const clock = x.type === 'SECOND_HALF' ? end ? '24:00' : '12:00' : x.type === 'FIRST_HALF' ? end ? '12:00' : '00:00' : h && !(end && h === '00:00') ? h : end ? '24:00' : '00:00', [hh, mm] = clock.split(':'); return local(d, +hh * 60 + +mm, zone);
  };
  return {
    async person(mail) { if (!people.get(mail)) people.set(mail, (await call('GET', `/v2/persons?${new URLSearchParams({ email: mail, limit: 1 })}`))._data?.find(p => p.email?.toLowerCase() === mail)?.id ?? ''); return people.get(mail); },
    async busy(person, from, to) {
      kinds ??= new Map( /* working from elsewhere is not an absence */ (await call('GET', '/v2/absence-types?limit=100'))._data.map(k => [k.id, /offsite/i.test(k.category ?? '') ? '' : /vacation|annual|holiday|urlaub/i.test(`${k.category} ${k.name}`) ? 'vacation' : 'away']));
      const q = new URLSearchParams({ 'person.id': person, 'ends_at.date_time.gte': stamp(from - 86400), 'starts_from.date_time.lte': stamp(to), limit: 100 });
      return (await call('GET', `/v2/absence-periods?${q}`))._data.filter(a => a.person?.id === person && ['APPROVED', 'DELETION_PENDING'].includes(a.approval?.status) && kinds.get(a.absence_type?.id) !== '').map(a => { const zone = a.timezone_id || ZONE; return [wall(a.starts_from, zone), a.ends_at ? wall(a.ends_at, zone, true) : to, kinds.get(a.absence_type?.id) ?? 'away']; }).filter(([a, b]) => a && b > from && a < to);
    },
  };
}
const stamp = ts => new Date(ts * 1000).toISOString().slice(0, 19);
/** Minutes into a day on the clocks of a zone → seconds */
const local = (d, minutes, zone) => moment(Date.parse(`${d}T00:00:00Z`) / 1000 + minutes * 60, zone);

// --- Calendars: people name the address themselves, so nothing inside our own network may be asked ---
const INSIDE = [/^0\./, /^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^(22[4-9]|2[3-5]\d)\./, /^::1?$/, /^f[cd]/i, /^fe[89ab]/i, /^ff/i, /^64:ff9b:/i];
export const inside = ip => { const v4 = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1] ?? ip; return /^::ffff:/i.test(v4) || INSIDE.some(r => r.test(v4)); };
const outside = (host, options, done) => lookup(host, { ...options, all: true }, (e, all) => { const ok = e ? [] : all.filter(a => !inside(a.address)); if (e || !ok.length) return done(e ?? new Error('This address is inside the own network')); if (options.all) done(null, ok); else done(null, ok[0].address, ok[0].family); });
const FEED_MAX = 20e6;
export function load(url, hops = 3) {
  const u = new URL(url), host = u.hostname.replace(/^\[|\]$/g, ''); if (u.protocol !== 'https:' || (isIP(host) && inside(host))) return Promise.reject(new Error('This address is not allowed'));
  return new Promise((resolve, reject) => {
    const req = request(u, { lookup: outside, headers: { accept: 'text/calendar', 'user-agent': 'calendar-reader' }, timeout: WAIT }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops) { res.resume(); return resolve(load(new URL(res.headers.location, u).href, hops - 1)); }
      if (res.statusCode !== 200) { res.resume(); return reject(new ServiceError('Calendar', res.statusCode)); }
      const parts = []; let size = 0; res.on('data', d => { if ((size += d.length) > FEED_MAX) req.destroy(new Error('This calendar is too large')); else parts.push(d); }); res.on('end', () => resolve(Buffer.concat(parts).toString('utf8'))); res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Timed out'))); req.on('error', reject); req.end();
  });
}
export const calendar = ({ get = load } = {}) => ({ busy: async (url, from, to, mail) => busyFrom(await get(url), from, to, { zone: ZONE, mail }) });
