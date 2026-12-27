// Ein Kontakt: umbenennen, schreiben, blockieren, entfernen. Auch für Leute, die ich nur aus einer Gruppe kenne.
import { callButtons } from './call.js';
import { areaRows, farText } from './area.js';
import { avatar, confirmSheet, fmtDay, fmtTime, h, icon, toast } from './dom.js';
import { favoriteList } from './favorites.js';
import { pickGame } from './game.js';
import { t, tn } from './lang.js';
import { interestName } from './names.js';
import { liveRow } from './drafts.js';
import { muteRow } from './notices.js';
import { colorRow } from './tint.js';
import { guard, live, page, topBar } from './parts.js';

/** Kennengelernt, und wann ihr zuletzt in Bluetooth-Reichweite wart */
function metLines(m, id) {
  const { since, at, n } = m.meetings(id), here = m.near?.has(id);
  return [
    since > 0 && (m.contact(id)?.spark ? t('Kennengelernt am Lagerfeuer: {day}', { day: fmtDay(since) }) : t('Kennengelernt: {day}', { day: fmtDay(since) })),
    n > 0 && [here ? t('Gerade in deiner Nähe') : t('Zuletzt in deiner Nähe: {when}', { when: `${fmtDay(at)}, ${fmtTime(at)}` }), n > 1 && ` · ${tn(n, '{n} Begegnung', '{n} Begegnungen')}`],
  ].filter(Boolean);
}

export function render(root, { pubkey }, ctx) {
  const { m, go } = ctx;
  let only = null;
  /** Wofür die Person brennt; die gewählte Kategorie bleibt beim Neuzeichnen stehen. */
  const loves = name => {
    const items = m.theirFavorites(pubkey);
    if (!items.length) return null;
    const mine = new Set(m.topics().map(x => x.id)), both = m.topics(items).filter(x => mine.has(x.id)), list = favoriteList(m, () => items);
    list.only = only; list.draw(); list.el.addEventListener('click', () => { only = list.only; });
    return h('section', { class: 'stack' }, h('h2', {}, t('Dafür brennt {name}', { name })), both.length > 0 && h('p', { class: 'muted' }, t('Das mögt ihr beide: {topics}.', { topics: both.map(interestName).join(', ') })), list.el);
  };
  const draw = () => {
    const to = !m.contact(pubkey) && m.movedTo(pubkey);
    if (to) return go(`contact/${to}`, { replace: true });
    if (!/^[0-9a-f]{64}$/.test(pubkey) || pubkey === m.me.pubkey || !(m.contact(pubkey) || m.theirName(pubkey))) return root.replaceChildren(topBar(ctx, t('Kontakt')), page(h('div', { class: 'empty' }, h('p', {}, t('Diesen Kontakt gibt es nicht.')))));
    const contact = m.contact(pubkey), status = contact?.status, name = m.displayName(pubkey), profile = m.theirName(pubkey);
    const field = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', value: contact?.name ?? '', placeholder: profile || t('Name'), 'aria-label': t('Name bei dir') });
    const save = h('button', { class: 'btn', disabled: true }, t('Speichern'));
    field.addEventListener('input', () => { save.disabled = field.value.trim() === (contact?.name ?? ''); });
    root.replaceChildren(topBar(ctx, t('Kontakt')), page(
      h('div', { class: 'person' }, avatar(pubkey, name), h('h2', {}, name),
        profile && profile !== name && h('p', { class: 'muted small' }, t('Nennt sich „{name}“', { name: profile })),
        status === 'blocked' ? h('p', { class: 'danger small' }, t('Blockiert – Nachrichten kommen nicht an')) : !status && h('p', { class: 'muted small' }, t('Nicht in deinen Kontakten')),
        status === 'contact' && metLines(m, pubkey).map(line => h('p', { class: 'muted small' }, line)),
        farText(m, pubkey) && h('p', { class: 'muted small' }, farText(m, pubkey)),
        status === 'contact' && m.nearOnly(pubkey) && h('p', { class: 'muted small' }, t('Nur über Bluetooth, nur auf diesem Gerät. Im Chat könnt ihr die Nostr-Kontakte austauschen.'))),
      (status === 'contact' || status === 'request') && h('button', { class: 'btn primary wide', onclick: () => go(`chat/${pubkey}`) }, icon('send'), t('Nachricht schreiben')),
      callButtons(ctx, pubkey),
      status === 'contact' && h('button', { class: 'btn wide', onclick: () => pickGame(m, pubkey, () => go(`chat/${pubkey}`)) }, icon('game'), t('Zusammen spielen')),
      status === 'contact' && h('form', { class: 'field', onsubmit: guard(async () => { await m.renameContact(pubkey, field.value); draw(); toast(t('Name gespeichert')); }) },
        h('span', {}, t('Name bei dir')), h('div', { class: 'inline' }, field, save)),
      loves(name),
      h('div', { class: 'rows' },
        status === 'contact' && muteRow(ctx, pubkey, draw),
        status === 'contact' && liveRow(ctx, pubkey, name),
        status === 'contact' && colorRow(ctx, pubkey, draw),
        status === 'contact' && !m.nearOnly(pubkey) && areaRows(ctx, pubkey, name),
        !status && (h('button', { class: 'row', onclick: guard(async () => { await m.askMember(pubkey); draw(); toast(t('{name} bekommt deine Anfrage', { name })); }) }, icon('plus'), h('span', { class: 'grow' }, m.asked(pubkey) ? [t('Noch einmal anfragen'), h('span', { class: 'block muted small' }, t('Deine Anfrage ist unterwegs'))] : t('Als Kontakt anfragen')))),
        status === 'blocked'
          ? h('button', { class: 'row', onclick: guard(() => m.unblock(pubkey)) }, icon('check'), h('span', { class: 'grow' }, t('Nicht mehr blockieren'), h('span', { class: 'block muted small' }, t('Auch Nachrichten aus der Zwischenzeit können dann erscheinen'))))
          : h('button', { class: 'row danger', onclick: guard(async () => {
            if (await confirmSheet({ title: t('{name} blockieren?', { name }), text: t('Neue Nachrichten von dieser Person kommen nicht mehr an, auch nicht in gemeinsamen Gruppen. Sie erfährt davon nichts.'), ok: t('Blockieren'), danger: true })) { await m.block(pubkey); go('', { replace: true }); }
          }) }, icon('block'), h('span', { class: 'grow' }, t('Blockieren'))),
        status === 'contact' && h('button', { class: 'row danger', onclick: guard(async () => {
          if (await confirmSheet({ title: t('{name} entfernen?', { name }), text: t('Die Verbindung und der Verlauf werden auf allen deinen Geräten gelöscht. Die Person erreicht dich nicht mehr und erfährt nichts davon. Wieder verbinden könnt ihr euch nur mit einer Einladung.'), ok: t('Entfernen'), danger: true })) { await m.removeContact(pubkey); go('', { replace: true }); }
        }) }, icon('trash'), h('span', { class: 'grow' }, t('Kontakt entfernen'))))));
  };
  draw();
  const typing = () => root.querySelector('form .btn')?.disabled === false;
  return live(ctx, ['contacts', 'groups', 'invites'], () => { if (!typing()) draw(); });
}
