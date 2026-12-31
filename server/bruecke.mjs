// Bridge for Accanto without dependencies: a member of your groups that keeps shared tasks in step with awork or Jira, and tells each person's own devices when they are busy (Google and other calendars, Personio).
// Start: node server/bruecke.mjs bruecke.json. It prints the link through which people connect with it. See server/README.md.
import { chmod, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanFeed, cleanMail, SERVICES } from '../src/core/bridge.js';
import { Messenger } from '../src/core/messenger.js';
import { FileStore } from './ablage.mjs';
import * as services from './dienste.mjs';

const HOME = 'https://detlev-funke.github.io/accanto/', AHEAD = 14 * 86400, FIELDS = ['title', 'note', 'due', 'done', 'who'], now = () => Math.floor(Date.now() / 1000);

/**
 * config: { name, relays, awork, jira, personio, calendar: true, people: { mail: account } }; folder: for everything it has to remember
 * beat, busyBeat: seconds between two looks at tasks and at calendars; make: the services, replaced in tests; say(line): what the operator sees
 */
export async function startBridge({ config, folder, beat = 60, busyBeat = 600, make = services, say = () => {} }) {
  const names = SERVICES.filter(s => config[s]), over = Object.fromEntries(names.map(s => [s, make[s](config[s] === true ? {} : config[s])])); if (!names.length) throw new Error('No service in the configuration');
  const store = await FileStore.open(join(folder, 'profil.jsonl')), file = join(folder, 'stand.json');
  const state = { groups: {}, tasks: {}, people: {}, invite: '', ...await readFile(file, 'utf8').then(JSON.parse, e => { if (e.code === 'ENOENT') return {}; throw e; }) };
  let turn = Promise.resolve(), projects = [], stopped = false; const trouble = new Set(), told = new Map(), timers = new Set();
  const save = async () => { await writeFile(`${file}.new`, JSON.stringify(state), { mode: 0o600 }); await rename(`${file}.new`, file); };
  /** Everything one after the other: two things at once would create a task twice */
  const queue = (what, fn) => { const next = turn.then(() => stopped ? undefined : fn()); turn = next.catch(e => { if (!stopped) say(`${what}: ${e.message}`); }); return turn; };
  /** Ask a service, and remember whether it answers */
  const ask = async (name, fn) => { try { const x = await fn(over[name]); trouble.delete(name); return x; } catch (e) { if (!e.gone && e.status !== 409) trouble.add(name); throw e; } };

  const m = await new Messenger({ store, defaults: { ...(config.relays && { relays: config.relays }), receipts: false, typing: false, online: false } }).start();
  if (!m.me) { await m.createAccount(config.name || 'Accanto-Brücke'); await m.setSettings({ receipts: false, typing: false, online: false }); } else if (config.name && m.me.name !== config.name) await m.setName(config.name);
  if (!state.invite || !m.invites().some(i => i.id === state.invite)) { state.invite = await m.newInvite('Brücke'); await save(); }

  // --- Who is who ---
  const mails = Object.fromEntries(Object.entries(config.people ?? {}).map(([mail, who]) => [cleanMail(mail), who]));
  const mailOf = who => state.people[who]?.mail ?? '';
  /** An address belongs to whoever named it first, or to whom the configuration says */
  const mine = (mail, who) => mails[mail] ? mails[mail] === who : !Object.keys(mails).length && !Object.entries(state.people).some(([id, p]) => id !== who && p.mail === mail && m.isContact(id));
  const there = async (service, who) => { const mail = who && mailOf(who); return mail ? ask(service, s => s.person(mail)) : ''; };
  const here = async (service, id) => { if (id) for (const [who, { mail }] of Object.entries(state.people)) if (mail && m.isContact(who) && await ask(service, s => s.person(mail)) === id) return who; return ''; };

  // --- Cards: what a person may choose from, and their own busy times ---
  async function busyOf(who) {
    const { mail, feed } = state.people[who] ?? {}, from = now(), to = from + AHEAD, out = [];
    if (feed && over.calendar) out.push(...await ask('calendar', s => s.busy(feed, from, to, mail)).catch(e => { state.people[who].bad = true; say(`Calendar: ${e.message}`); return []; }));
    if (mail && over.personio) out.push(...await ask('personio', async s => { const id = await s.person(mail); return id ? s.busy(id, from, to) : []; }).catch(e => { say(`Personio: ${e.message}`); return []; }));
    return out;
  }
  async function card(who, { again, taken } = {}) {
    if (!m.isContact(who)) return;
    const p = state.people[who] ?? {}; delete p.bad; const busy = await busyOf(who), bad = [...new Set([...trouble].filter(s => s !== 'calendar').concat(p.bad ? ['calendar'] : []))]; delete p.bad;
    const x = { services: names, projects, mail: p.mail ?? '', feed: !!p.feed, ...(taken && { taken: true }), trouble: bad, busy }, text = JSON.stringify(x);
    if (again || told.get(who) !== text) { told.set(who, text); await m.tellLink(who, x); }
  }
  async function look() {
    const all = []; for (const s of ['awork', 'jira']) if (over[s]) all.push(...(await ask(s, x => x.projects()).catch(e => { say(`${s}: ${e.message}`); return projects.filter(p => p.id.startsWith(`${s}:`)).map(p => ({ ...p, id: p.id.slice(s.length + 1) })); })).map(p => ({ ...p, id: `${s}:${p.id}` })));
    projects = all.slice(0, 500).map(({ id, name, url }) => ({ id, name, url }));
  }

  // --- Tasks. was: the state both sides agreed on last, so that a difference shows who changed something. ---
  const split = id => { const [service, ...rest] = id.split(':'); return [service, rest.join(':')]; }, same = (a, b) => FIELDS.every(k => (a[k] ?? '') === (b[k] ?? ''));
  const pick = t => Object.fromEntries(FIELDS.map(k => [k, t[k] ?? (k === 'done' ? false : '')]));
  /** Something changed in Accanto */
  async function push(id) {
    const msg = await m.recall(id), link = state.tasks[id]; if (!msg?.task) return;
    if (msg.deleted || msg.gone) { if (link) { delete state.tasks[id]; await save(); } return; } // over there it stays: deleting is up to a person
    const project = state.groups[msg.conv]?.project; if (!project || link?.gone || (link && link.project !== project)) return; // deleted over there: here it lives on by itself
    const [service, at] = split(project), t = pick(m.taskOf(msg)); if (!over[service]) return;
    if (!link) {
      if (msg.ts < state.groups[msg.conv].since || msg.from === m.me.pubkey) return;
      const to = await there(service, t.who), made = await ask(service, s => s.create(at, { ...t, who: to }));
      state.tasks[id] = { project, id: made.id, was: { ...t, who: to ? t.who : '' }, conv: msg.conv }; await save(); // first remember, then tell: otherwise the next look brings it in again
      return m.changeTask(id, { link: `${made.key} ${made.url}` });
    }
    if (same(t, link.was)) return;
    const diff = Object.fromEntries(FIELDS.filter(k => t[k] !== link.was[k]).map(k => [k, t[k]])); if (link.cut) delete diff.note;
    if ('who' in diff) { const to = await there(service, diff.who); if (diff.who && !to) { delete diff.who; t.who = link.was.who; } else diff.who = to; } // not known over there: nothing is agreed on
    if (Object.keys(diff).length) try { await ask(service, s => s.change(at, link.id, diff)); } catch (e) { if (e.gone) { Object.assign(link, { gone: true, was: t }); await save(); return void await m.changeTask(id, { link: '' }); } if (e.status === 409 || e.status === 400) { link.was = t; await save(); } throw e; }
    link.was = t; await save();
  }
  /** Something changed over there */
  async function pull(conv) {
    const g = state.groups[conv]; if (!g?.project || !m.conversation(conv)?.accepted) return;
    const [service, at] = split(g.project); if (!over[service]) return;
    const known = new Map(Object.entries(state.tasks).filter(([, x]) => x.conv === conv && x.project === g.project).map(([id, x]) => [x.id, id])), { tasks, until } = await ask(service, s => s.changed(at, g.seen ?? g.since));
    const opening = g.open ? (await ask(service, s => s.changed(at, 0))).tasks.filter(x => !x.task.done) : [];
    for (const x of [...opening, ...tasks]) {
      const id = known.get(x.id), who = await here(service, x.task.who), t = pick({ ...x.task, who }); if (!t.title) continue;
      if (id) {
        const link = state.tasks[id], msg = await m.recall(id); if (!msg?.task || msg.deleted) continue;
        const local = pick(m.taskOf(msg)), diff = Object.fromEntries(FIELDS.filter(k => t[k] !== link.was[k] && t[k] !== local[k]).map(k => [k, t[k]]));
        link.was = { ...link.was, ...Object.fromEntries(FIELDS.filter(k => t[k] !== link.was[k]).map(k => [k, t[k]])) }; link.cut = x.task.cut || undefined; await save();
        if (Object.keys(diff).length) await m.changeTask(id, diff);
      } else if (opening.includes(x) || x.created >= g.since) {
        const made = await m.addSharedTask(conv, { ...t, who: '', link: `${x.key.replace(/\s+/g, '-').slice(0, 40)} ${x.url}` }, { silent: true }), id = made.id ?? made;
        state.tasks[id] = { project: g.project, id: x.id, was: t, conv, ...(x.task.cut && { cut: true }) }; known.set(x.id, id); await save();
        const rest = { ...(t.done && { done: true }), ...(t.who && { who: t.who }) }; if (Object.keys(rest).length) await m.changeTask(id, rest); // whoever it is for hears about it, the others do not
      }
    }
    g.seen = until; delete g.open; await save();
  }

  // --- What people tell the bridge ---
  async function onLink(from, x) {
    if (!m.isContact(from)) return;
    if ('group' in x) {
      const conv = String(x.group), c = m.conversation(conv); if (!c?.group || !c.accepted || !m.crew.admins(conv).includes(from)) return;
      const project = projects.find(p => p.id === x.project); if (x.project && !project) return void await card(from, { again: true });
      state.groups[conv] = { project: project?.id ?? '', since: now(), ...(x.open === true && { open: true }) }; for (const [id, t] of Object.entries(state.tasks)) if (t.conv === conv && t.project !== project?.id) delete state.tasks[id];
      await save(); await m.tellLink(conv, { project: project ?? null }); if (project) await pull(conv); return;
    }
    const p = state.people[from] ??= {}; let taken = false;
    if ('mail' in x) { const mail = cleanMail(x.mail); if (!mail) p.mail = ''; else if (mine(mail, from)) p.mail = mail; else taken = true; }
    if ('feed' in x) p.feed = over.calendar ? cleanFeed(x.feed) : '';
    await save(); await card(from, { again: true, taken });
    if (p.mail) for (const conv of Object.keys(state.groups)) if (m.conversation(conv)?.accepted) await claim(conv, from); // now their tasks can be matched
  }
  /** Someone has just said who they are: tasks over there may already be theirs */
  async function claim(conv, who) {
    const g = state.groups[conv]; if (!g?.project) return; const [service, at] = split(g.project), id = over[service] && await there(service, who); if (!id) return;
    const { tasks } = await ask(service, s => s.changed(at, 0)); for (const [mid, t] of Object.entries(state.tasks)) if (t.conv === conv && tasks.find(x => x.id === t.id)?.task.who === id && !t.was.who) { t.was.who = who; await save(); await m.changeTask(mid, { who }); }
  }
  const crews = new Map();
  async function welcome() {
    for (const c of m.conversations()) {
      if (!c.accepted && (c.group || m.contact(c.id)?.status === 'request')) await m.acceptConversation(c.id);
      if (c.group && !c.out) { const crew = [...m.voters(c.id)].sort().join(); if (crews.has(c.id) ? crews.get(c.id) !== crew : !state.groups[c.id]) { state.groups[c.id] ??= { project: '', since: now() }; await save(); await m.tellLink(c.id, { project: projects.find(p => p.id === state.groups[c.id].project) ?? null }); } crews.set(c.id, crew); }
    }
    for (const id of Object.keys(state.people)) if (!m.isContact(id)) { delete state.people[id]; told.delete(id); await save(); }
    for (const c of m.contacts()) if (!told.has(c.id)) await card(c.id);
  }
  m.addEventListener('change', ({ detail: d }) => {
    if (d.type === 'link') queue('Settings', () => onLink(d.conv, d.x));
    if (d.type === 'message' && d.message.task) queue('Task', () => push(d.message.id));
    if (['conversations', 'contacts'].includes(d.type) && !timers.has('welcome')) { timers.add('welcome'); setTimeout(() => { timers.delete('welcome'); queue('Welcome', welcome); }, 200).unref?.(); }
  });
  const rounds = [[beat, async () => { for (const conv of Object.keys(state.groups)) await pull(conv).catch(e => say(`Tasks: ${e.message}`)); }], [busyBeat, async () => { await look(); for (const c of m.contacts()) await card(c.id); }]]
    .map(([s, fn]) => { let waiting = false; return setInterval(() => { if (!waiting) { waiting = true; queue('Round', fn).then(() => { waiting = false; }); } }, s * 1000); });
  await queue('Start', async () => { await look(); await welcome(); });
  const missed = () => { for (const t of m.tasks()) queue('Task', () => push(t.id)); }; missed(); // changed while the bridge was off
  return { m, state, link: `${config.home ?? HOME}#/add/${m.inviteCode(state.invite)}?n=${encodeURIComponent(m.me.name)}`, trouble, done: () => turn, round: () => queue('Round', async () => { for (const conv of Object.keys(state.groups)) await pull(conv); }), cards: () => queue('Round', async () => { await look(); for (const c of m.contacts()) await card(c.id); }),
    async stop() { stopped = true; rounds.forEach(clearInterval); await turn; m.stop(); await store.settled(); } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = resolve(process.argv[2] ?? 'bruecke.json'), config = JSON.parse(await readFile(path, 'utf8')); await chmod(path, 0o600).catch(() => {}); // passwords are in there
  if ((await stat(path)).mode & 0o077 && process.platform !== 'win32') console.warn(`Others on this computer can read ${path}.`);
  const bridge = await startBridge({ config, folder: resolve(dirname(path), config.data ?? 'bruecke'), say: line => console.log(new Date().toISOString(), line) });
  console.log(`Ready: ${SERVICES.filter(s => config[s]).join(', ')}\nLink for connecting with the bridge:\n${bridge.link}`);
  for (const sign of ['SIGINT', 'SIGTERM']) process.on(sign, () => bridge.stop().then(() => process.exit(0)));
}
