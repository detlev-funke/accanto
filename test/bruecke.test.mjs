import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as channel from '../src/core/channel.js';
import { startServer } from '../dev/server.mjs';
import { startBridge } from '../server/bruecke.mjs';
import { inside, load, plain } from '../server/dienste.mjs';
import { connect, inject, pause, secretOf, until, user } from './helpers.mjs';
import * as nostr from '../src/core/nostr.js';

const later = [], now = () => new Date().toISOString(), iso = ts => new Date(ts * 1000).toISOString().slice(0, 19), secs = () => Math.floor(Date.now() / 1000);
after(async () => { for (const f of later.reverse()) await f(); });
/** A small web server: handle({ method, path, q, body, auth }) → answer or [status, answer] */
async function web(handle) {
  const calls = [], s = createServer(async (req, res) => { let raw = ''; for await (const d of req) raw += d; const u = new URL(req.url, 'http://x'), form = /urlencoded/.test(req.headers['content-type'] ?? ''), call = { method: req.method, path: u.pathname, q: Object.fromEntries(u.searchParams), body: raw && (form ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw)), auth: req.headers.authorization }; calls.push(call); const out = handle(call) ?? [404, {}], [status, x] = Array.isArray(out) && Number.isInteger(out[0]) ? out : [200, out]; res.writeHead(status, { 'content-type': 'application/json' }); res.end(x === '' ? '' : JSON.stringify(x)); });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); later.push(() => new Promise(r => { s.closeAllConnections(); s.close(r); })); return { url: `http://127.0.0.1:${s.address().port}`, calls };
}
/** Jira as far as the bridge needs it, by the documentation of the REST API */
async function fakeJira() {
  const issues = new Map(); let n = 0; const states = { new: { id: '1', name: 'Open', statusCategory: { key: 'new' } }, done: { id: '3', name: 'Done', statusCategory: { key: 'done' } } };
  const put = fields => { const id = String(1000 + ++n), x = { id, key: `ABC-${n}`, fields: { summary: '', description: null, duedate: null, status: states.new, assignee: null, created: now(), updated: now(), ...fields } }; issues.set(id, x); return x; };
  const s = await web(({ method, path, q, body, auth }) => {
    if (auth !== `Basic ${Buffer.from('bot@example.org:geheim').toString('base64')}`) return [401, {}];
    const p = path.replace('/rest/api/2', ''), id = p.match(/^\/issue\/(\d+)/)?.[1], x = issues.get(id);
    if (p === '/project/search') return { values: [{ key: 'ABC', name: 'Shop' }], isLast: true };
    if (p === '/user/search') return q.query === 'ben@example.org' ? [{ accountId: 'acc-ben', accountType: 'atlassian', active: true }] : [];
    if (p === '/issue/createmeta/ABC/issuetypes') return { issueTypes: [{ id: '9', name: 'Epic' }, { id: '10', name: 'Task' }, { id: '11', name: 'Sub', subtask: true }] };
    if (p === '/search/jql') { assert.match(body.jql, /^project = "ABC"/); return { issues: [...issues.values()].filter(i => !/!= Done/.test(body.jql) || i.fields.status !== states.done) }; }
    if (p === '/issue' && method === 'POST') { assert.equal(body.fields.issuetype.id, '10'); const { assignee, summary, description, duedate } = body.fields, made = put({ summary, description, duedate, assignee: assignee ?? null }); return [201, { id: made.id, key: made.key }]; }
    if (!x) return [404, {}];
    if (p.endsWith('/transitions')) { if (method === 'GET') return { transitions: Object.values(states).map(to => ({ id: to.id, to })) }; x.fields.status = Object.values(states).find(t => t.id === body.transition.id); x.fields.updated = now(); return [204, '']; }
    if (method === 'PUT') { Object.assign(x.fields, body.fields, { updated: now() }); return [204, '']; }
    return x;
  });
  return { ...s, issues, put, states };
}
async function fakePersonio(periods) {
  return web(({ path, q, body, auth }) => {
    if (path === '/v2/auth/token') return body.client_id === 'id' && body.client_secret === 'pw' && body.grant_type === 'client_credentials' ? { access_token: 'tok', expires_in: 3600 } : [401, {}];
    if (auth !== 'Bearer tok') return [401, {}];
    if (path === '/v2/persons') return { _data: q.email === 'ben@example.org' ? [{ id: '7', email: 'ben@example.org' }] : [] };
    if (path === '/v2/absence-types') return { _data: [{ id: 'u', name: 'Urlaub', category: null }, { id: 'k', name: 'Krank', category: 'SICK_LEAVE' }, { id: 'h', name: 'Home office', category: 'offsite_work' }] };
    if (path === '/v2/absence-periods') return { _data: q['person.id'] === '7' ? periods() : [] };
  });
}
const folder = async () => { const f = await mkdtemp(join(tmpdir(), 'bruecke-')); later.push(() => rm(f, { recursive: true, force: true })); return f; };
async function setup(services, more = {}) {
  const s = await startServer({ port: 0 }); later.push(() => s.close()); const lines = [], dir = await folder(), config = { name: 'Brücke', relays: [s.relay], ...services };
  const open = () => startBridge({ config, folder: dir, say: l => lines.push(l), beat: 9999, busyBeat: 9999, ...more }), bridge = await open(); later.push(() => bridge.stop());
  const [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]), id = bridge.m.me.pubkey; await connect(a, b);
  for (const m of [a, b]) { await m.join(channel.decodeInvite(new URL(bridge.link).hash.match(/^#\/add\/([^?]+)\?n=Br/)[1])); await until(() => m.bridge(id), 'card'); }
  return { s, a, b, bridge, id, lines, dir, open, config };
}
const only = (m, conv) => m.tasks(conv).map(x => x.task);

test('Shared tasks and Jira stay in step in both directions', async () => {
  const jira = await fakeJira(), { a, b, bridge, id, dir, lines, open } = await setup({ jira: { site: 'https://shop.atlassian.net', api: jira.url, mail: 'bot@example.org', token: 'geheim' } });
  assert.deepEqual(a.bridge(id).projects, [{ id: 'jira:ABC', name: 'Shop', url: 'https://shop.atlassian.net/browse/ABC' }]);
  await b.linkMe(id, { mail: 'Ben@example.org' }); await until(() => b.bridge(id).mail === 'ben@example.org', 'known');
  await a.linkMe(id, { mail: 'ben@example.org' }); await until(() => a.bridge(id).taken, 'someone else already has this address'); assert.equal(a.bridge(id).mail, '');
  jira.put({ summary: 'From before', created: new Date(Date.now() - 60e3).toISOString() });
  const conv = await a.createGroup([b.me.pubkey, id], 'Shop'); await until(() => b.conversation(conv), 'group'); await b.acceptConversation(conv);
  await until(() => a.bridgesIn(conv).length && b.bridgesIn(conv).length, 'the machine shows itself'); assert.ok(!a.voters(conv).includes(id) && a.voters(conv).length === 2);
  await assert.rejects(b.linkGroup(conv, id, 'jira:ABC'), /Only admins/);
  await a.linkGroup(conv, id, 'jira:ABC'); await until(() => b.bridgesIn(conv)[0]?.project?.name === 'Shop', 'linked');
  // from here to there
  await a.addSharedTask(conv, { title: 'Fix the basket', due: '2027-02-03', who: b.me.pubkey, note: 'Two\nlines' });
  await until(() => only(b, conv)[0]?.link === 'ABC-2 https://shop.atlassian.net/browse/ABC-2', 'key'); await bridge.done();
  const issue = [...jira.issues.values()].find(i => i.fields.summary === 'Fix the basket'); assert.ok(issue, lines.join('\n')); assert.deepEqual([issue.fields.duedate, issue.fields.assignee.accountId, issue.fields.description], ['2027-02-03', 'acc-ben', 'Two\nlines']);
  const [first] = a.tasks(conv); await a.changeTask(first.id, { done: true }); await until(() => issue.fields.status === jira.states.done, 'done there'); await a.changeTask(first.id, { done: false, due: '' }); await until(() => issue.fields.status === jira.states.new && issue.fields.duedate === null, 'open again');
  // from there to here
  Object.assign(issue.fields, { summary: 'Fix the basket now', updated: now(), assignee: null }); const fresh = jira.put({ summary: 'New over there', assignee: { accountId: 'acc-ben' }, duedate: '2027-03-01' }); await pause(20);
  let mine = 0; b.addEventListener('change', e => { if (e.detail.type === 'assigned') mine++; });
  await bridge.round(); await until(() => only(b, conv).length === 2 && only(b, conv).some(t => t.title === 'Fix the basket now' && t.who === ''), 'arrived'); await until(() => only(b, conv).find(t => t.title === 'New over there').who === b.me.pubkey, 'for me');
  assert.equal(mine, 1); assert.ok((await b.messages(conv)).find(x => x.text === 'New over there').silent); assert.ok(!only(b, conv).some(t => t.title === 'From before'));
  await bridge.round(); await bridge.round(); assert.equal(only(a, conv).length, 2); assert.equal(jira.issues.size, 3); // nothing twice
  // after a restart, with a change in between
  await bridge.stop(); const before = await stat(join(dir, 'stand.json')); assert.equal(before.mode & 0o077, 0); assert.equal((await stat(join(dir, 'profil.jsonl'))).mode & 0o077, 0);
  await a.send(conv, { text: 'Streng geheim' }); await a.changeTask(first.id, { title: 'Changed while it was off' });
  const again = await open(); later.push(() => again.stop()); await until(() => issue.fields.summary === 'Changed while it was off', 'made up for', 8000); assert.equal(again.link, bridge.link);
  await until(() => again.m.byConv.get(conv)?.some(x => x.text === 'Streng geheim'), 'came in'); await again.stop(); assert.ok(!(await readFile(join(dir, 'profil.jsonl'), 'utf8')).includes('Streng geheim')); // chats are not kept
  assert.ok(fresh);
});

test('Bringing in open tasks, a project of one’s own only for admins, and a refused key', async () => {
  const jira = await fakeJira(); const created = new Date(Date.now() - 60e3).toISOString(); jira.put({ summary: 'Still open', created }); jira.put({ summary: 'Long done', status: jira.states.done, created });
  const { a, b, bridge, id } = await setup({ jira: { site: 'https://shop.atlassian.net', api: jira.url, mail: 'bot@example.org', token: 'geheim' } }), conv = await a.createGroup([b.me.pubkey, id], 'Shop'); await until(() => a.bridgesIn(conv).length, 'machine');
  await a.linkGroup(conv, id, 'jira:ABC', true); await until(() => only(a, conv).length, 'brought in'); await bridge.done(); assert.deepEqual(only(a, conv).map(t => t.title), ['Still open']);
  // b writes to the bridge past the app
  await until(() => b.bridge(id), 'card'); await inject({ relay: a.settings.relays[0] }, b, secretOf(b, id), { kind: 1050, content: JSON.stringify({ group: conv, project: '' }), tags: [['p', id]], created_at: nostr.now() }); await pause(300); await bridge.done();
  assert.equal(bridge.state.groups[conv].project, 'jira:ABC');
  await a.linkGroup(conv, id, ''); await until(() => !a.bridgesIn(conv)[0].project, 'separated'); await a.addSharedTask(conv, { title: 'Only here' }); await pause(200); await bridge.done(); assert.equal(jira.issues.size, 2);
  bridge.m.stop();
});

test('awork: the calls match the documentation', async () => {
  const tasks = new Map(), P = '11111111-1111-1111-1111-111111111111'; let n = 0;
  const statuses = [{ id: 's-done', type: 'done', order: 3 }, { id: 's-todo', type: 'todo', order: 1 }, { id: 's-run', type: 'progress', order: 2 }];
  const api = await web(({ method, path, q, body, auth }) => {
    if (auth !== 'Bearer schluessel') return [401, {}]; const id = path.match(/^\/tasks\/([\w-]+)/)?.[1], x = tasks.get(id);
    if (path === '/projects') return q.page === '1' ? [{ id: P, name: 'Website' }] : [];
    if (path === '/users') return [{ id: 'u-ben', userContactInfos: [{ type: 'email', value: 'Ben@example.org' }, { type: 'phone', value: null }] }];
    if (path === `/projects/${P}/taskstatuses`) return statuses; if (path === `/projects/${P}/typeofwork`) return [{ id: 'old', isArchived: true }, { id: 'w1' }];
    if (path === `/projects/${P}/projecttasks`) { if (q.filterby) assert.match(q.filterby, /^updatedOn ge datetime'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d'$/); return [...tasks.values()]; }
    if (path === '/tasks' && method === 'POST') { assert.deepEqual([body.baseType, body.entityId, body.typeOfWorkId, body.taskStatusId], ['projecttask', P, 'w1', 's-todo']); const t = { ...body, id: `t${++n}`, taskIdentifier: `WEB-${n}`, isPrio: true, plannedDuration: 3600, createdOn: now(), updatedOn: now(), taskStatus: statuses[1], assignees: [] }; tasks.set(t.id, t); return t; }
    if (path === '/tasks/changestatuses') { for (const c of body) Object.assign(tasks.get(c.taskId), { taskStatus: statuses.find(s => s.id === c.statusId), updatedOn: now() }); return [204, '']; }
    if (!x) return [404, {}];
    if (path.endsWith('/setassignees')) { x.assignees = body.map(u => ({ id: u })); x.updatedOn = now(); return [204, '']; }
    if (method === 'PUT') { for (const k of ['name', 'description', 'isPrio', 'startOn', 'dueOn', 'plannedDuration']) x[k] = body[k] ?? null; x.updatedOn = now(); } // whatever is missing is emptied
    return x;
  });
  const { a, b, bridge, id, lines } = await setup({ awork: { key: 'schluessel', api: api.url } });
  await b.linkMe(id, { mail: 'ben@example.org' }); const conv = await a.createGroup([b.me.pubkey, id], 'Web'); await until(() => a.bridgesIn(conv).length, 'machine'); await until(() => b.bridge(id).mail, 'mail');
  await a.linkGroup(conv, id, `awork:${P}`); await until(() => a.bridgesIn(conv)[0].project, 'linked');
  await a.addSharedTask(conv, { title: 'Logo <b>', note: 'a < b\nc', who: b.me.pubkey, due: '2027-05-06' }); await until(() => tasks.size && only(a, conv)[0].link, `there ${lines}`); await bridge.done();
  const t = tasks.get('t1'); assert.deepEqual([t.name, t.description, t.dueOn, t.assignees[0].id], ['Logo <b>', '<p>a &lt; b</p><p>c</p>', '2027-05-06T12:00:00Z', 'u-ben']); assert.equal(only(a, conv)[0].link, 'WEB-1 https://app.awork.com/tasks/t1/details');
  await bridge.round(); assert.equal(only(a, conv)[0].note, 'a < b\nc'); assert.equal(only(a, conv)[0].due, '2027-05-06');
  await a.changeTask(a.tasks(conv)[0].id, { title: 'Logo', done: true }); await until(() => t.name === 'Logo' && t.taskStatus.type === 'done', 'changed'); assert.equal(t.plannedDuration, 3600); assert.equal(t.isPrio, true); assert.equal(t.description, '<p>a &lt; b</p><p>c</p>');
  Object.assign(t, { description: '<p>New &amp; <strong>bold</strong></p><ul><li>one</li></ul>', updatedOn: now() }); await bridge.round(); await until(() => only(b, conv)[0].note === 'New & bold\n• one', 'text without markup');
  tasks.delete('t1'); await a.changeTask(a.tasks(conv)[0].id, { title: 'Gone there' }); await until(() => !only(a, conv)[0].link, 'no longer linked'); await bridge.done(); assert.equal(tasks.size, 0); assert.equal(plain('a < b & c'), 'a < b & c');
});

test('The status follows calendar and Personio, and only that much is said', async () => {
  const t = secs(); let holiday = false, feed = `BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:1\nSUMMARY:Geheimes Treffen\nDTSTART:${iso(t - 600).replace(/[-:]/g, '')}Z\nDTEND:${iso(t + 3000).replace(/[-:]/g, '')}Z\nEND:VEVENT\nEND:VCALENDAR`;
  const per = await fakePersonio(() => [{ person: { id: '7' }, absence_type: { id: 'h' }, starts_from: { date_time: iso(t - 9000) }, ends_at: { date_time: iso(t + 9000) }, timezone_id: 'UTC', approval: { status: 'APPROVED' } }, ...(holiday ? [{ person: { id: '7' }, absence_type: { id: 'u' }, starts_from: { date_time: iso(t - 86400).slice(0, 10) }, ends_at: { date_time: iso(t + 86400).slice(0, 10) }, timezone_id: 'UTC', approval: { status: 'APPROVED' } }] : [])]);
  const asked = [], { a, b, bridge, id } = await setup({ personio: { id: 'id', secret: 'pw', api: per.url }, calendar: { get: async url => { asked.push(url); if (/kaputt/.test(url)) throw new Error('404'); return feed; } } }), ben = b.me.pubkey;
  await until(() => a.isContact(ben), 'contact'); await assert.rejects(b.linkMe(id, { feed: 'http://example.org' }), /https/);
  await b.linkMe(id, { mail: 'ben@example.org', feed: 'https://example.org/a.ics' }); await until(() => a.state(ben)?.s === 'meeting', 'in a meeting'); assert.ok(Math.abs(a.state(ben).until - t - 3000) < 5); assert.ok(b.state().auto && !a.state(ben).auto && b.hushed());
  assert.ok(!JSON.stringify([...a.rows.contacts.values(), ...b.rows.contacts.values()]).includes('Geheimes')); assert.ok(asked.every(u => u === 'https://example.org/a.ics'));
  await b.setState(null); await until(() => !a.state(ben), 'taken back'); await bridge.cards(); await pause(200); assert.equal(b.state(), null); // it stays that way for this meeting
  holiday = true; await bridge.cards(); await until(() => a.state(ben)?.s === 'vacation', 'vacation');
  await b.setState({ s: 'free' }); feed = feed.replace('Treffen', 'Anderes'); await bridge.cards(); await pause(200); assert.equal(b.state().s, 'free'); // my own word counts more
  await b.setState(null); await b.setSettings({ plan: false }); holiday = false; await bridge.cards(); await pause(200); assert.equal(b.state(), null);
  await b.linkMe(id, { feed: 'https://example.org/kaputt.ics' }); await until(() => b.bridge(id).trouble.includes('calendar'), 'trouble is shown'); await b.linkMe(id, { feed: '' }); await until(() => !b.bridge(id).feed && !b.bridge(id).trouble.length, 'removed');
  // a contact who only pretends to be a bridge cannot touch the status
  await b.setSettings({ plan: true }); await inject({ relay: b.settings.relays[0] }, a, secretOf(a, ben), { kind: 1050, content: JSON.stringify({ services: ['calendar'], busy: [[t - 10, t + 9999, 'vacation']] }), tags: [['p', ben]], created_at: nostr.now() }); await until(() => b.bridge(a.me.pubkey), 'came in'); await pause(100); assert.equal(b.state(), null);
});

test('Calendars inside the own network are not asked', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '100.64.0.1', '0.0.0.0']) assert.ok(inside(ip), ip);
  for (const ip of ['142.250.1.1', '172.32.0.1', '2a00:1450::1']) assert.ok(!inside(ip), ip);
  for (const url of ['https://127.0.0.1/x', 'https://[::1]/x', 'https://localhost/x', 'http://example.org/x']) await assert.rejects(load(url));
});
