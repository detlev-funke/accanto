// Members of a group in the chat info: who is in it, and for admins adding, removing and handing over rights.
import { PASTS } from '../core/crew.js';
import { avatar, confirmSheet, h, icon, iconBtn, menuSheet, pastText, sheet, toast } from './dom.js';
import { picker } from './group.js';
import { t } from './lang.js';
import { guard, section } from './parts.js';
import { faced } from './state.js';

const pastSelect = value => { const s = h('select', { class: 'input' }, PASTS.map(d => h('option', { value: d }, pastText(d)))); s.value = value; return s; };

/** dismiss(account): in a team, taking someone out is more than leaving this one group */
export function members(ctx, conv, draw, dismiss) {
  const { m } = ctx, { id } = conv, crew = m.crewOf(id), me = m.me.pubkey;
  const sub = p => [crew.admins.includes(p) && t('Admin'), m.role(p)].filter(Boolean).join(' · ');
  const title = (p, label) => h('span', { class: 'grow' }, h('span', { class: 'block ellipsis' }, label), sub(p) && h('span', { class: 'block muted small ellipsis' }, sub(p)));
  const act = fn => guard(async () => { await fn(); draw(); });
  function menu(p) {
    const name = m.displayName(p), admin = crew.admins.includes(p);
    menuSheet([
      admin ? { icon: 'user', label: t('Take away admin rights'), run: act(() => m.setAdmin(id, p, false)) } : { icon: 'user', label: t('Make admin'), run: act(async () => { if (await confirmSheet({ title: t('Make {name} an admin?', { name }), text: t('Admins can add and remove people and make others admins.'), ok: t('Make admin') })) await m.setAdmin(id, p, true); }) },
      dismiss ? { icon: 'close', label: t('Remove from the team'), danger: true, run: () => dismiss(p) } : { icon: 'close', label: t('Remove from group'), danger: true, run: act(async () => {
        if (!await confirmSheet({ title: t('Remove {name}?', { name }), text: t('The group gets a new key, so {name} can’t read anything new from then on. What has already arrived stays on their device.', { name }), ok: t('Remove'), danger: true })) return;
        await m.removeMember(id, p); toast(t('{name} is no longer in the group', { name }));
      }) }], { title: name });
  }
  const range = pastSelect(crew.past); range.setAttribute('aria-label', t('New members get')); range.addEventListener('change', act(() => m.setPast(id, Number(range.value))));
  return section(t('Members'), h('div', { class: 'rows' },
    crew.admin && h('button', { type: 'button', class: 'row', onclick: () => addSheet(ctx, conv, crew, draw) }, icon('plus'), h('span', { class: 'grow' }, t('Add people'))),
    !conv.out && h('div', { class: 'row' }, avatar(me, m.displayName(me), { small: true }), title(me, m.displayName(me)), h('span', { class: 'muted small' }, t('You'))),
    conv.peers.map(p => h('div', { class: 'member' }, h('a', { class: 'row', href: `#/contact/${p}` }, faced(avatar(p, m.displayName(p), { small: true }), m, p), title(p, m.displayName(p))),
      !m.contact(p) && (m.asked(p) ? h('span', { class: 'muted small asked' }, t('Requested')) : h('button', { class: 'btn small', onclick: guard(async () => { await m.askMember(p); draw(); toast(t('{name} will get your request', { name: m.displayName(p) })); }) }, t('Add|Contact'))),
      crew.over(p) && iconBtn('more', t('Change {name}', { name: m.displayName(p) }), () => menu(p)))),
    crew.admin && h('label', { class: 'field crew-past' }, h('span', {}, t('New members get')), range)));
}

function addSheet(ctx, conv, crew, draw) {
  const { m } = ctx, contacts = m.contacts().filter(c => !m.nearOnly(c.id) && !conv.peers.includes(c.id)), chosen = new Set(), range = pastSelect(crew.past);
  if (!contacts.length) return toast(t('All your contacts are already in this group.'));
  const add = h('button', { class: 'btn primary wide', disabled: true }, t('Add')), update = () => { add.disabled = !chosen.size; };
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => {
    add.disabled = true;
    try { const { history } = await m.addMembers(conv.id, [...chosen], Number(range.value)); s.close(); draw(); if (!history) toast(t('They’re in the group, but the earlier messages couldn’t be handed over.'), 6000); } finally { update(); }
  }) }, picker(m, contacts, chosen, update), h('label', { class: 'field' }, h('span', {}, t('New members get')), range, h('span', { class: 'muted small' }, t('Your device hands over the messages it has. Everyone in the group sees what is set here.'))), add), { title: t('Add people') });
}
