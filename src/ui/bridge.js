// Connections to other programs: awork, Jira, calendars, Personio. The work is done by a bridge, a member that runs on a server of one's own, see core/bridge.js and server/README.md.
import { avatar, h, icon, sheet, toast } from './dom.js';
import { list, t } from './lang.js';
import { guard, live, page, section, settingToggle, topBar } from './parts.js';

const HOW = 'https://github.com/detlev-funke/accanto/blob/main/server/README.md', HELP = 'https://support.google.com/calendar/answer/37648';
const label = s => s === 'calendar' ? t('Calendar|Service') : s === 'awork' ? s : s[0].toUpperCase() + s.slice(1); // names are the same everywhere
const names = card => list(card.services.map(label)), out = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
const boards = card => card?.services.some(s => s === 'awork' || s === 'jira');

/** Settings → Connections */
export const bridgesNow = ({ m }) => m.bridges().length ? list(m.bridges().map(id => names(m.bridge(id)))) : t('Nothing connected yet');
export const bridgesShown = ({ m }) => m.uses('bridges') || m.bridges().length > 0;
export function bridgesPage(ctx) {
  const { m } = ctx, rows = h('div', { class: 'rows' }), box = h('div', { class: 'stack' }), toggle = settingToggle(m);
  const draw = () => {
    const all = m.bridges(); rows.replaceChildren(...all.map(id => h('a', { class: 'row', href: `#/bridge/${id}` }, avatar(id, m.displayName(id)), h('span', { class: 'grow' }, m.displayName(id), h('span', { class: 'block muted small' }, names(m.bridge(id)))), icon('next'))),
      h('a', { class: 'row', href: '#/add' }, icon('plus'), h('span', { class: 'grow' }, t('Connect with a bridge'), h('span', { class: 'block muted small' }, t('Open the link whoever runs it gave you.')))));
    box.replaceChildren(h('p', { class: 'muted small' }, t('A bridge is a small program on your own server. It joins your groups like a person and keeps tasks in step with awork or Jira. It also knows from your calendar and from Personio when you’re busy.')), rows,
      ...m.bridges().some(id => m.contact(id).bridge) ? [h('div', { class: 'rows' }, follow(toggle))] : [], h('p', { class: 'muted small' }, t('Nobody in your team runs one yet?'), ' ', out(HOW, t('This is how to set it up')))); // only useful with a calendar behind it
  };
  draw(); return { body: [box], off: live(ctx, ['contacts', 'settings'], draw) };
}
const follow = toggle => toggle('plan', t('Status follows my calendar'), t('In a meeting, away or on vacation, for as long as it lasts. A status you set yourself counts more.'));

/** One bridge: what it needs to know about me */
export function render(root, { id }, ctx) {
  const { m } = ctx, toggle = settingToggle(m); let tried = '';
  function draw() {
    const card = m.bridge(id); if (!card) return root.replaceChildren(topBar(ctx, t('Connection')), page(h('div', { class: 'empty' }, h('p', {}, t('This bridge doesn’t exist.')))));
    const save = async (x, done) => { await m.linkMe(id, x); toast(done); }, has = s => card.services.includes(s);
    const mail = h('input', { class: 'input', type: 'email', autocomplete: 'email', maxLength: 200, value: card.taken && tried || card.mail, placeholder: 'name@example.org' }), feed = h('input', { class: 'input', type: 'url', autocomplete: 'off', maxLength: 2000, placeholder: 'https://calendar.google.com/…/basic.ics' });
    root.replaceChildren(topBar(ctx, m.displayName(id)), page(
      h('p', { class: 'muted' }, t('Connected to {services}', { services: names(card) })),
      card.trouble.length > 0 && h('p', { class: 'danger small' }, t('No answer from {services} right now. Whoever runs the bridge can look into it.', { services: list(card.trouble.map(label)) })),
      section(t('Your address at work'), h('p', { class: 'muted small' }, t('This is how the bridge finds you in the other programs: which tasks are yours, and when you’re away.')),
        h('form', { class: 'inline', onsubmit: guard(() => { tried = mail.value; mail.blur(); return save({ mail: mail.value }, t('Sent to the bridge')); }) }, mail, h('button', { class: 'btn' }, t('Save'))), card.taken && h('p', { class: 'danger small' }, t('Someone else has already given this address. Ask whoever runs the bridge.'))),
      has('calendar') && section(t('Your calendar'), card.feed ? h('div', { class: 'rows' }, h('div', { class: 'row' }, icon('check'), h('span', { class: 'grow' }, t('Calendar connected'), card.trouble.includes('calendar') && h('span', { class: 'block danger small' }, t('The address doesn’t work any more.')))),
        h('button', { type: 'button', class: 'row danger', onclick: guard(() => save({ feed: '' }, t('Calendar disconnected'))) }, icon('trash'), h('span', { class: 'grow' }, t('Disconnect'))))
        : h('form', { class: 'stack', onsubmit: guard(async () => { if (!feed.value.trim()) return feed.focus(); await save({ feed: feed.value.trim() }, t('Sent to the bridge')); }) },
          h('ol', { class: 'steps' }, h('li', {}, h('span', {}, t('Open Google Calendar on a computer and go to the settings of your calendar.'))), h('li', {}, h('span', {}, t('Copy the “Secret address in iCal format” from there.'), ' ', out(HELP, t('Help from Google')))), h('li', {}, h('span', {}, t('Paste it here. Outlook, Nextcloud and others have such an address too.')))),
          h('div', { class: 'inline' }, feed, h('button', { class: 'btn' }, t('Connect'))), h('p', { class: 'muted small' }, t('Keep this address to yourself, like a password: it opens your whole calendar. It only goes to the bridge. That one reads from when to when you’re busy, your contacts only see your status.')))),
      (has('calendar') || has('personio')) && m.uses('presence') && section(t('Status'), h('div', { class: 'rows' }, follow(toggle)), has('personio') && h('p', { class: 'muted small' }, t('From Personio, the bridge passes on only when you’re away and whether it’s a vacation. If you’re ill, it just says “Away”.'))),
      boards(card) && section(t('Shared tasks'), h('p', { class: 'muted small' }, t('Add {name} to a group. An admin then picks the project in the group’s info.', { name: m.displayName(id) }))),
      h('div', { class: 'rows' }, h('a', { class: 'row', href: `#/contact/${id}` }, icon('user'), h('span', { class: 'grow' }, t('View contact')), icon('next')))));
  }
  draw(); return live(ctx, ['contacts', 'settings'], () => { if (![...root.querySelectorAll('input[type="email"], input[type="url"]')].some(x => x === document.activeElement)) draw(); });
}

/** Rows in the info of a group: where its tasks go */
export function groupRows(ctx, conv) {
  const { m } = ctx, admin = m.crew.admins(conv).includes(m.me.pubkey);
  return m.bridgesIn(conv).filter(b => b.project || boards(m.bridge(b.id))).map(({ id, project }) => {
    const can = admin && boards(m.bridge(id)), text = h('span', { class: 'grow' }, project ? t('Tasks in step with “{project}”', { project: project.name }) : t('Keep tasks in step'), h('span', { class: 'block muted small' }, project ? t('Through {name}', { name: m.displayName(id) }) : t('With a project in awork or Jira')));
    return can ? h('button', { class: 'row', onclick: () => choose(ctx, conv, id, project) }, icon('link'), text, icon('next')) : h('div', { class: 'row' }, icon('link'), text);
  });
}
function choose({ m }, conv, id, now) {
  const { projects } = m.bridge(id); let pick = now?.id ?? '';
  const search = h('input', { class: 'input', type: 'search', placeholder: t('Search projects'), 'aria-label': t('Search projects'), oninput: () => { const q = search.value.trim().toLowerCase(); for (const r of rows.children) r.hidden = !!q && !r.textContent.toLowerCase().includes(q); } });
  const rows = h('div', { class: 'rows', role: 'radiogroup', 'aria-label': t('Project') }, [{ id: '', name: t('Not connected|Project') }, ...projects].map(p => h('label', { class: 'row' }, h('span', { class: 'grow' }, p.name, p.id && h('span', { class: 'block muted small' }, label(p.id.split(':')[0]))), h('input', { type: 'radio', name: 'project', checked: p.id === pick, onchange: () => { pick = p.id; draw(); } }))));
  const open = h('input', { type: 'checkbox', role: 'switch' }), bring = h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Bring in what’s still open'), h('span', { class: 'block muted small' }, t('Otherwise only what’s added from now on.'))), open), note = h('p', { class: 'muted small' }, t('Everyone in this group then sees new tasks from that project, and what you share here as a task shows up there. Deleting never carries over.'));
  const draw = () => { bring.hidden = note.hidden = !pick || pick === (now?.id ?? ''); }; draw();
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { if (pick !== (now?.id ?? '')) { await m.linkGroup(conv, id, pick, open.checked); toast(t('Sent to the bridge')); } s.close(); }) }, projects.length > 8 && search, rows, projects.length === 0 && h('p', { class: 'muted small' }, t('The bridge doesn’t see any projects.')), h('div', { class: 'rows' }, bring), note, h('button', { class: 'btn primary wide' }, t('Done'))), { title: t('Keep tasks in step') });
}

/** At the start of the chat with a bridge, in place of games and interests */
export const bridgeCard = (m, id) => h('section', { class: 'chat-start' }, h('h3', {}, t('This is a bridge')), h('p', { class: 'muted small' }, t('There’s nobody here to write with. It connects your groups to {services}.', { services: names(m.bridge(id)) })), h('div', { class: 'actions' }, h('a', { class: 'btn primary', href: `#/bridge/${id}` }, t('Set up'))));
