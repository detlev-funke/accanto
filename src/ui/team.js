// A team: its groups, its people, inviting into it, its own file server, and saying goodbye.
import { INVITE_DAYS } from '../core/team.js';
import { inviteCard, qrOf } from './add.js';
import { avatar, confirmSheet, copyText, fmtDay, h, icon, iconBtn, sheet, toast } from './dom.js';
import { list, num, t } from './lang.js';
import { members } from './members.js';
import { guard, live, page, section, topBar } from './parts.js';

const HOW = 'https://github.com/detlev-funke/accanto/blob/main/server/README.md';

export function render(root, { id }, ctx) {
  const { m, go } = ctx;
  function draw() {
    const team = m.teams.one(id), conv = m.conversation(id);
    if (!team || !conv) return root.replaceChildren(topBar(ctx, t('Team')), page(h('div', { class: 'empty' }, h('p', {}, t('You’re not in this team.')))));
    const scroll = root.querySelector('.scroll')?.scrollTop ?? 0;
    const row = g => { const c = m.conversation(g), name = c?.name ?? t('A group you’re not in'); return h('div', { class: 'member' }, h(c ? 'a' : 'div', { class: 'row', ...(c && { href: `#/chat/${g}` }) }, c ? avatar(g, name, { group: true, small: true }) : h('span', { class: 'avatar sm plain' }, icon('lock')), h('span', { class: 'grow ellipsis' }, g === id ? t('Everyone in the team') : name), c && h('span', { class: 'muted small' }, num(c.peers.length + 1)))); };
    root.replaceChildren(topBar(ctx, team.name), page(
      section(t('Groups'), h('div', { class: 'rows' }, row(id), team.groups.map(row), team.admin && h('button', { class: 'row', onclick: () => groupSheet(ctx, team, conv, go) }, icon('plus'), h('span', { class: 'grow' }, t('New group in the team'))))),
      team.admin && section(t('Bring people in'), h('p', { class: 'muted small' }, t('One link leads into the team and all the groups you choose. It works for one person and expires.')),
        h('div', { class: 'rows' }, h('button', { class: 'row', onclick: () => inviteSheet(ctx, team, draw) }, icon('qr'), h('span', { class: 'grow' }, t('Invite into the team'))),
          m.teamInvites(id).map(i => h('div', { class: 'member' }, h('button', { class: 'row', onclick: () => showInvite(ctx, team, i) }, icon('link'), h('span', { class: 'grow' }, h('span', { class: 'block ellipsis' }, i.label || t('Unnamed')), h('span', { class: 'block muted small' }, t('open until {date}', { date: fmtDay(i.team.until) })))),
            iconBtn('close', t('Withdraw'), guard(async () => { if (await confirmSheet({ title: t('Withdraw this invite?'), ok: t('Withdraw'), danger: true })) await m.revokeInvite(i.id); })))))),
      members(ctx, conv, draw, team.admin && (p => dismissSheet(ctx, team, p, draw))),
      files(ctx, team, draw)));
    root.querySelector('.scroll').scrollTop = scroll;
  }
  draw(); const busy = () => document.querySelector('dialog[open]') || root.contains(document.activeElement) && document.activeElement.matches('input, select');
  return live(ctx, ['conversations', 'contacts', 'groups', 'invites', 'team'], () => { if (!busy()) draw(); }, 200);
}

export function newTeam({ m, go }) {
  const name = h('input', { class: 'input', required: true, maxLength: 60, autocomplete: 'off', placeholder: t('For example, the name of your company') });
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { const id = await m.createTeam(name.value); s.close(); go(`team/${id}`); }) },
    h('p', { class: 'muted' }, t('A team bundles its groups. New people come in with one link, everyone can write to everyone, and when someone leaves you take them out of everything at once.')),
    h('label', { class: 'field' }, h('span', {}, t('Name of the team')), name), h('button', { class: 'btn primary wide' }, t('Create team'))), { title: t('New team') });
}

/** People from the team to tick off, all of them to begin with */
function groupSheet({ m }, team, conv, go) {
  const name = h('input', { class: 'input', required: true, maxLength: 60, autocomplete: 'off' }), boxes = conv.peers.filter(p => m.isContact(p)).map(p => [p, h('input', { type: 'checkbox', checked: true })]);
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { const id = await m.addTeamGroup(team.id, boxes.filter(([, b]) => b.checked).map(([p]) => p), name.value); s.close(); go(`chat/${id}`); }) },
    h('label', { class: 'field' }, h('span', {}, t('Group name')), name),
    h('div', { class: 'rows' }, boxes.map(([p, box]) => h('label', { class: 'row pick' }, avatar(p, m.displayName(p)), h('span', { class: 'grow ellipsis' }, m.displayName(p)), box, h('span', { class: 'tick' }, icon('check'))))),
    h('button', { class: 'btn primary wide' }, t('Create group'))), { title: t('New group in the team') });
}

const card = (ctx, team, invite) => inviteCard(ctx, invite.id, team.name);
function showInvite(ctx, team, invite) {
  const url = card(ctx, team, invite), { platform } = ctx;
  sheet(h('div', { class: 'stack' }, h('div', { class: 'qr' }, qrOf(platform, url)),
    h('p', { class: 'muted small' }, t('Send this link only to the person it’s meant for. As soon as they accept and one of your devices is online, they’re in, without any further question.')),
    h('div', { class: 'actions' }, platform.share && h('button', { class: 'btn', onclick: () => platform.share(t('Join the team “{team}” on Accanto: {link}', { team: team.name, link: url })).catch(e => { if (e.name !== 'AbortError') toast(t('Couldn’t share that')); }) }, icon('share'), t('Share')),
      h('button', { class: 'btn', onclick: () => copyText(url, t('Link copied')) }, icon('copy'), t('Copy link')))), { title: invite.label || t('Invite into the team') });
}
function inviteSheet(ctx, team, draw) {
  const { m } = ctx, mine = team.groups.filter(g => m.crewOf(g)?.admin), boxes = mine.map(g => [g, h('input', { type: 'checkbox', checked: true })]), who = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', placeholder: t('Name') });
  const days = h('select', { class: 'input' }, INVITE_DAYS.map(d => h('option', { value: d }, { 1: t('1 day'), 7: t('1 week'), 30: t('1 month') }[d]))); days.value = 7;
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => {
    const id = await m.teams.invite(team.id, { groups: boxes.filter(([, b]) => b.checked).map(([g]) => g), days: Number(days.value), label: who.value });
    s.close(); draw(); showInvite(ctx, team, m.teamInvites(team.id).find(i => i.id === id));
  }) },
  h('label', { class: 'field' }, h('span', {}, t('Who is it for? (only you see this)')), who),
  boxes.length > 0 && h('div', { class: 'field' }, h('span', {}, t('Groups to join')), h('div', { class: 'rows' }, boxes.map(([g, box]) => h('label', { class: 'row pick' }, h('span', { class: 'grow ellipsis' }, m.conversation(g).name), box, h('span', { class: 'tick' }, icon('check')))))),
  h('label', { class: 'field' }, h('span', {}, t('Valid for')), days), h('button', { class: 'btn primary wide' }, t('Create invite'))), { title: t('Invite into the team') });
}

function dismissSheet({ m }, team, p, draw) {
  const name = m.displayName(p), wipe = h('input', { type: 'checkbox', role: 'switch', checked: true });
  const s = sheet(h('div', { class: 'stack' },
    h('p', { class: 'muted' }, t('{name} leaves all groups of the team. They get new keys, and the team’s own file server takes nothing more from {name}.', { name })),
    h('div', { class: 'rows' }, h('label', { class: 'row toggle' }, icon('trash'), h('span', { class: 'grow' }, t('Delete the work profile too'), h('span', { class: 'block muted small' }, t('Works if the profile was made for this team, as soon as the device is online. The team chat then says that it’s done.'))), wipe)),
    h('button', { class: 'btn danger wide', onclick: guard(async () => {
      const left = await m.dismiss(team.id, p, wipe.checked); s.close(); draw();
      if (left.length) await confirmSheet({ title: t('Not out of every group yet'), text: t('You’re not an admin in these groups, someone else has to remove {name} there: {groups}', { name, groups: list(left) }), ok: t('OK') }); else toast(t('{name} is no longer in the team', { name }));
    }) }, t('Remove from the team')), h('button', { class: 'btn wide', onclick: () => s.close() }, t('Cancel'))), { title: t('Remove {name} from the team?', { name }) });
}

function files({ m }, team, draw) {
  const field = h('input', { class: 'input', required: true, placeholder: 'https://…', 'aria-label': t('Address of the file server'), autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', inputmode: 'url' });
  const command = `TEAM=${m.me.pubkey} node server/dateien.mjs`;
  return section(t('File server of the team'), h('p', { class: 'muted small' }, team.blossom.length ? t('Everyone in the team stores photos and files here, encrypted. The server can’t read them.') : t('Photos and files currently go to the file servers from each person’s settings, encrypted.')),
    h('div', { class: 'rows' }, team.blossom.map(url => h('div', { class: 'row server' }, icon('file'), h('span', { class: 'grow address' }, url.replace(/^https:\/\//, '')), team.admin && iconBtn('close', t('Remove {name}', { name: url }), guard(async () => { await m.setTeamServers(team.id, team.blossom.filter(x => x !== url)); draw(); }))))),
    team.admin && h('form', { class: 'inline', onsubmit: guard(async () => { await m.setTeamServers(team.id, [...team.blossom, field.value]); field.value = ''; field.blur(); draw(); }) }, field, h('button', { class: 'btn' }, t('Add'))),
    team.admin && h('details', { class: 'topic' }, h('summary', {}, h('span', { class: 'grow' }, t('Run your own')), icon('down')),
      h('p', { class: 'muted small' }, t('Accanto comes with a small file server. Started like this, it only accepts files from this team, and nothing more from people who have left.')),
      h('div', { class: 'inline' }, h('code', { class: 'mono command' }, command), iconBtn('copy', t('Copy'), () => copyText(command))), h('a', { href: HOW, target: '_blank', rel: 'noopener noreferrer' }, t('How to set it up'))));
}
