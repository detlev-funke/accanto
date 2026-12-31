// Chat info: name, members, overviews, threads, delete.
import { tagTree } from '../core/text.js';
import { avatar, confirmSheet, h, icon, toast } from './dom.js';
import { bigAvatar, faceForRow } from './faces.js';
import { loves } from './favorites.js';
import { faced } from './state.js';
import { pickGame } from './game.js';
import { num, t } from './lang.js';
import { muteRow } from './notices.js';
import { colorRow } from './tint.js';
import { tagChips } from './tags.js';
import { guard, live, page, plural, section, topBar } from './parts.js';
import { resetSearch } from './search.js';

export function render(root, { id }, ctx) {
  const { m, go } = ctx;
  const state = {};
  let token = 0;
  async function draw() {
    const mine = ++token, conv = m.conversation(id);
    if (!conv && m.movedTo(id)) return ctx.go(`info/${m.movedTo(id)}`, { replace: true });
    if (!conv) return root.replaceChildren(topBar(ctx, t('Info')), page(h('div', { class: 'empty' }, h('p', {}, t('This conversation no longer exists.')))));
    const [messages, ...counts] = await Promise.all([m.messages(id), ...['image', 'link', 'file', 'audio'].map(type => m.media({ conv: id, type }))]);
    if (mine !== token) return;
    const [images, links, files, audio] = [counts[0].length, counts[1].reduce((n, x) => n + x.links.length, 0), counts[2].length, counts[3].length];
    const threads = tagTree(messages.filter(x => !x.deleted)).sort((a, b) => b.ts - a.ts); // most recently used first
    const notes = conv.peers[0] === m.me.pubkey;
    const link = (href, name, label, count) => h('a', { class: 'row', href }, icon(name), h('span', { class: 'grow ellipsis' }, label), h('span', { class: 'muted' }, num(count)));

    root.replaceChildren(topBar(ctx, t('Info')), page(
      h('div', { class: 'person' }, bigAvatar(ctx, id, conv.name, { group: conv.group }), h('h2', {}, conv.name), conv.group && h('p', { class: 'muted small' }, plural(conv.peers.length + 1, 'member', 'members'))),
      conv.group && rename(conv),
      m.uses('interests') && !conv.group && !notes && loves(ctx, id, conv.name, { state, few: 5 }),
      h('div', { class: 'rows' },
        !conv.group && !notes && h('a', { class: 'row', href: `#/contact/${id}` }, icon('user'), h('span', { class: 'grow' }, t('View contact'), m.role(id) && h('span', { class: 'block muted small ellipsis' }, m.role(id)))),
        m.uses('play') && m.isContact(id) && h('button', { class: 'row', onclick: () => pickGame(m, id, () => go(`chat/${id}`)) }, icon('game'), h('span', { class: 'grow' }, t('Play together'))),
        !notes && conv.accepted && muteRow(ctx, id, draw),
        conv.group && conv.accepted && faceForRow(ctx, id, conv.name), (conv.group ? conv.accepted : m.isContact(id)) && colorRow(ctx, id, draw),
        h('button', { class: 'row', onclick: () => { resetSearch({ conv: id }); go('search'); } }, icon('search'), h('span', { class: 'grow' }, t('Search this chat'))),
        m.uses('months') && h('a', { class: 'row', href: `#/months/${id}` }, icon('calendar'), h('span', { class: 'grow' }, t('History by month'))),
        link(`#/media/image/${id}`, 'image', t('Photos'), images), link(`#/media/link/${id}`, 'link', t('Links'), links),
        link(`#/media/file/${id}`, 'file', t('Files'), files), link(`#/media/audio/${id}`, 'mic', t('Audio'), audio)),
      threads.length > 0 && section(t('Threads'), h('div', { class: 'tags' }, tagChips(threads, tag => go(`chat/${id}/t/${encodeURIComponent(tag)}`)))),
      conv.group && section(t('Members'), h('div', { class: 'rows' },
        h('div', { class: 'row' }, avatar(m.me.pubkey, m.displayName(m.me.pubkey), { small: true }), h('span', { class: 'grow ellipsis' }, m.displayName(m.me.pubkey)), h('span', { class: 'muted small' }, t('You'))),
        conv.peers.map(p => h('div', { class: 'member' }, h('a', { class: 'row', href: `#/contact/${p}` }, faced(avatar(p, m.displayName(p), { small: true }), m, p), h('span', { class: 'grow' }, h('span', { class: 'block ellipsis' }, m.displayName(p)), m.role(p) && h('span', { class: 'block muted small ellipsis' }, m.role(p)))),
          !m.contact(p) && (m.asked(p) ? h('span', { class: 'muted small asked' }, t('Requested')) : h('button', { class: 'btn small', onclick: guard(async () => { await m.askMember(p); draw(); toast(t('{name} will get your request', { name: m.displayName(p) })); }) }, t('Add|Contact'))))))),
      h('div', { class: 'rows' }, h('button', { class: 'row danger', onclick: guard(async () => {
        if (!await confirmSheet(conv.group ? { title: t('Leave this group?'), text: t('The history disappears from all your devices and you won’t get anything from the group anymore. The only way back is a new group.'), ok: t('Leave'), danger: true }
          : { title: t('Delete this chat for you?'), text: t('The history only disappears from this device. Nothing changes for anyone else.'), ok: t('Delete'), danger: true })) return;
        await m.deleteConversation(id); go('', { replace: true });
      }) }, icon('trash'), h('span', { class: 'grow' }, conv.group ? t('Leave group') : t('Delete chat for me'))))));
  }
  function rename(conv) {
    const field = h('input', { class: 'input', maxLength: 60, required: true, autocomplete: 'off', value: conv.name, 'aria-label': t('Group name') });
    const save = h('button', { class: 'btn', disabled: true }, t('Save'));
    field.addEventListener('input', () => { save.disabled = !field.value.trim() || field.value.trim() === conv.name; });
    return h('form', { class: 'field', onsubmit: guard(async () => { await m.renameGroup(id, field.value); draw(); toast(t('Name saved')); }) },
      h('span', {}, t('Group name')), h('div', { class: 'inline' }, field, save));
  }
  draw();
  const typing = () => root.querySelector('form .btn')?.disabled === false;
  return live(ctx, ['conversations', 'contacts', 'pics', 'state', 'seen'], () => { if (!typing() && !root.querySelector(':popover-open')) draw(); }, 200);
}
