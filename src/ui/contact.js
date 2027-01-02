// A contact: rename, write, block, remove. Also for people I only know from a group.
import { callButtons } from './call.js';
import { bridgesNow } from './bridge.js';
import { areaRows, farText, placeText } from './area.js';
import { seenRow, seenText } from './last-seen.js';
import { mark, restText } from './state.js';
import { worldMap } from './world.js';
import { confirmSheet, fmtDay, fmtTime, h, icon, iconBtn, toast } from './dom.js';
import { bigAvatar, faceForRow, faceRows } from './faces.js';
import { loves } from './favorites.js';
import { pickGame } from './game.js';
import { t, tn } from './lang.js';
import { shotsRow } from './shots.js';
import { guard, live, page, topBar } from './parts.js';
import { keepRow } from './rescue.js';

/** When you met, also in person if that is known, and when you were last within Bluetooth range */
function metLines(m, id) {
  const { since, inPerson, at, n } = m.meetings(id), fire = !!m.contact(id)?.spark, face = !fire && inPerson > 0, here = m.near?.around(id);
  return [
    since > 0 && !(face && fmtDay(since) === fmtDay(inPerson)) && (fire ? t('Met at the campfire: {day}', { day: fmtDay(since) }) : t('Met: {day}', { day: fmtDay(since) })),
    face && t('Met in person: {day}', { day: fmtDay(inPerson) }),
    n > 0 && [here ? t('Near you right now') : t('Last near you: {when}', { when: `${fmtDay(at)}, ${fmtTime(at)}` }), n > 1 && ` · ${tn(n, '{n} encounter', '{n} encounters')}`],
  ].filter(Boolean);
}

export function render(root, { pubkey }, ctx) {
  const { m, go } = ctx;
  const state = {};
  const draw = () => {
    const to = !m.contact(pubkey) && m.movedTo(pubkey);
    if (to) return go(`contact/${to}`, { replace: true });
    if (!/^[0-9a-f]{64}$/.test(pubkey) || pubkey === m.me.pubkey || !(m.contact(pubkey) || m.theirName(pubkey))) return root.replaceChildren(topBar(ctx, t('Contact')), page(h('div', { class: 'empty' }, h('p', {}, t('This contact doesn’t exist.')))));
    const contact = m.contact(pubkey), status = contact?.status, name = m.displayName(pubkey), profile = m.theirName(pubkey);
    const field = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', value: contact?.name ?? '', placeholder: profile || t('Name'), 'aria-label': t('Your name for them') });
    const save = h('button', { class: 'btn', disabled: true }, t('Save'));
    field.addEventListener('input', () => { save.disabled = field.value.trim() === (contact?.name ?? ''); });
    root.replaceChildren(topBar(ctx, t('Contact')), page(
      h('div', { class: 'person' }, bigAvatar(ctx, pubkey, name), h('h2', {}, name), m.role(pubkey) && h('p', {}, m.role(pubkey)), restText(m, pubkey) && h('p', { class: 'state-line' }, m.state(pubkey)?.s && mark(m.state(pubkey).s), restText(m, pubkey)),
        profile && profile !== name && h('p', { class: 'muted small' }, t('Goes by “{name}”', { name: profile })),
        status === 'blocked' ? h('p', { class: 'danger small' }, t('Blocked – their messages won’t reach you')) : !status && h('p', { class: 'muted small' }, t('Not in your contacts')),
        status === 'contact' && metLines(m, pubkey).map(line => h('p', { class: 'muted small' }, line)),
        seenText(m, pubkey) && h('p', { class: 'muted small' }, seenText(m, pubkey)),
        [placeText(m, pubkey), farText(m, pubkey)].some(Boolean) && h('p', { class: 'muted small' }, [placeText(m, pubkey), farText(m, pubkey)].filter(Boolean).join(' · ')), worldMap(m.placeOf(pubkey), m.settings.places),
        status === 'contact' && m.nearOnly(pubkey) && h('p', { class: 'muted small' }, t('Bluetooth only, on this device only. You can exchange Nostr contacts in the chat.'))),
      m.bridge(pubkey) && h('div', { class: 'rows' }, h('a', { class: 'row', href: `#/bridge/${pubkey}` }, icon('link'), h('span', { class: 'grow' }, t('Set up the connection'), h('span', { class: 'block muted small' }, bridgesNow({ m }))), icon('next'))),
      !m.bridge(pubkey) && (status === 'contact' || status === 'request') && h('div', { class: 'quick' },
        iconBtn('send', t('Write a message'), () => go(`chat/${pubkey}`), { class: 'icon-btn first' }), callButtons(ctx, pubkey),
        m.uses('play') && status === 'contact' && iconBtn('game', t('Play together'), () => pickGame(m, pubkey, () => go(`chat/${pubkey}`)))),
      m.uses('status') && status === 'contact' && shotsRow(ctx, pubkey),
      m.uses('interests') && !m.bridge(pubkey) && loves(ctx, pubkey, name, { state }),
      status === 'contact' && h('form', { class: 'field', onsubmit: guard(async () => { await m.renameContact(pubkey, field.value); draw(); toast(t('Name saved')); }) },
        h('span', {}, t('Your name for them')), h('div', { class: 'inline' }, field, save)),
      h('div', { class: 'rows' },
        status === 'contact' && [faceForRow(ctx, pubkey, name), faceRows(ctx, pubkey, name)],
        status === 'contact' && !m.nearOnly(pubkey) && [seenRow(ctx, pubkey, name), areaRows(ctx, pubkey, name), keepRow(ctx, pubkey, name)],
        !status && (h('button', { class: 'row', onclick: guard(async () => { await m.askMember(pubkey); draw(); toast(t('{name} will get your request', { name })); }) }, icon('plus'), h('span', { class: 'grow' }, m.asked(pubkey) ? [t('Ask again'), h('span', { class: 'block muted small' }, t('Your request is on its way'))] : t('Send contact request')))),
        status === 'blocked'
          ? h('button', { class: 'row', onclick: guard(() => m.unblock(pubkey)) }, icon('check'), h('span', { class: 'grow' }, t('Unblock'), h('span', { class: 'block muted small' }, t('Messages sent in the meantime may show up too'))))
          : h('button', { class: 'row danger', onclick: guard(async () => {
            if (await confirmSheet({ title: t('Block {name}?', { name }), text: t('New messages from this person won’t reach you anymore, not even in groups you share. They won’t be told.'), ok: t('Block'), danger: true })) { await m.block(pubkey); go('', { replace: true }); }
          }) }, icon('block'), h('span', { class: 'grow' }, t('Block'))),
        status === 'contact' && h('button', { class: 'row danger', onclick: guard(async () => {
          if (await confirmSheet({ title: t('Remove {name}?', { name }), text: t('The connection and chat history will be deleted on all your devices. They can’t reach you anymore and won’t be told. You’ll need a new invite to reconnect.'), ok: t('Remove'), danger: true })) { await m.removeContact(pubkey); go('', { replace: true }); }
        }) }, icon('trash'), h('span', { class: 'grow' }, t('Remove contact'))))));
  };
  draw();
  const typing = () => root.querySelector('form .btn')?.disabled === false;
  const off = live(ctx, ['contacts', 'groups', 'invites', 'pics', 'state', 'seen'], () => { if (!typing()) draw(); });
  const towns = () => { if (!typing()) draw(); }; document.addEventListener('towns', towns); // names of towns load on first use
  return () => { off(); document.removeEventListener('towns', towns); };
}
