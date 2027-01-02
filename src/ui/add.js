// Inviting (show code, share link, withdraw) and accepting invites (scan, paste, via the link).
import { decodeInvite } from '../core/channel.js';
import { avatar, confirmSheet, copyText, fmtDay, h, icon, sheet, toast } from './dom.js';
import { appButton, offerApp } from './in-app.js';
import { t } from './lang.js';
import { guard, live, page, plural, section, topBar } from './parts.js';
import { PRESET, profileChoice, profileTabs } from './profiles.js';

const cardPath = (code, name, team) => `add/${code}?n=${encodeURIComponent(name || '')}${team ? `&t=${encodeURIComponent(team)}` : ''}`;
/** Link of an invite into a team */
export const inviteCard = ({ m, platform }, id, team) => `${platform.home}#/${cardPath(m.inviteCode(id), m.me.name, team)}`;
export const qrOf = (platform, url) => { const code = platform.qrSvg(url); code.setAttribute('aria-label', t('QR code')); return code; };
const inviteLink = ({ m, platform }, id) => `${platform.home}#/${cardPath(m.inviteCode(id), m.me.name)}`;

export function render(root, { code }, ctx) {
  if (!code) return overview(root, ctx);
  // An invite from outside says nothing about the profile: with several, ask first. The tabs then show the answer and can still change it.
  let off = null;
  const details = () => { root.replaceChildren(); confirm(root, ctx); const tabs = profileTabs(ctx, { stay: true }); root.firstElementChild.after(tabs.el); off = tabs.off; };
  if (chosen === code || ctx.all.filter(c => c.m?.me).length < 2 || !whichProfile(root, ctx, code, details)) details();
  return () => { off?.(); setTimeout(() => { if (!location.hash.includes(code)) chosen = scanned = ''; }); }; // opened again later, it asks again
}

let chosen = ''; // the invite a profile has been picked for
let scanned = ''; // the invite just read with the camera: we are standing in front of each other
const face = (m, invite) => scanned === invite.code ? m.metInPerson(invite.pubkey) : undefined;
function whichProfile(root, ctx, code, details) {
  let invite; try { invite = decodeInvite(location.hash); } catch { return false; } // confirm says what is wrong with it
  if (invite.team || ctx.all.some(c => c.m?.me?.pubkey === invite.pubkey)) return false; // a team brings a profile of its own
  const name = invite.name.trim().slice(0, 60), path = location.hash.replace(/^#\/?/, '');
  const hint = ({ m }) => m.isContact(invite.pubkey) ? t('You already know {name}', { name: m.displayName(invite.pubkey) }) : m.me.name;
  const pick = ({ profile }) => { chosen = code; if (profile.id === ctx.profile.id) details(); else ctx.show(profile.id, path); };
  root.append(topBar(ctx, t('Invite')), page(h('div', { class: 'stack person' }, avatar(invite.pubkey, name || '?'), h('h2', {}, name ? t('Accept {name}’s invite?', { name }) : t('Accept this invite?')),
    h('p', { class: 'muted' }, t('Which profile is this contact for?')), profileChoice(ctx, hint, pick), appButton(ctx))));
  offerApp(ctx); return true;
}

function overview(root, ctx) {
  const { m, platform, go } = ctx;
  const check = text => { const invite = decodeInvite(text); chosen = invite.code; go(cardPath(invite.code, invite.name, invite.team)); };
  const scan = h('button', { class: 'btn primary wide', hidden: true, onclick: () => scanSheet(platform, text => { const { code } = decodeInvite(text); scanned = code; check(text); }) }, icon('qr'), t('Scan code'));
  platform.canScan().then(ok => { scan.hidden = !ok; });
  const link = h('input', { class: 'input', required: true, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'https://…', 'aria-label': t('Invite link') });
  const mine = h('div'), others = h('div');
  let shown = null;

  async function draw() {
    if (!m.invites().length) await m.newInvite('');
    const list = m.invites(), current = list.find(i => i.id === shown) ?? list[0], url = inviteLink(ctx, current.id), code = qrOf(platform, url);
    shown = current.id;
    mine.replaceChildren(section(current.label ? t('Invite “{name}”', { name: current.label }) : t('My invite'),
      h('div', { class: 'my-code' }, h('div', { class: 'qr' }, code),
        h('div', { class: 'stack' }, h('strong', { class: 'code-name' }, m.me.name || t('Me')), h('p', { class: 'muted small' }, t('Let someone scan the code, or send them the link. Only people who have it can write to you, and you approve each one.')),
          h('div', { class: 'actions' },
            platform.share && h('button', { class: 'btn', onclick: () => platform.share(m.me.name ? t('Message me on Accanto – {name}: {link}', { name: m.me.name, link: url }) : t('Message me on Accanto: {link}', { link: url })).catch(e => { if (e.name !== 'AbortError') toast(t('Couldn’t share that')); }) }, icon('share'), t('Share')),
            h('button', { class: 'btn', onclick: () => copyText(url, t('Link copied')) }, icon('copy'), t('Copy link')))))));
    others.replaceChildren(section(t('Open invites'), h('p', { class: 'muted small' }, t('Withdraw an invite if its link ends up in the wrong hands. People already connected stay connected.')),
      h('div', { class: 'rows' }, list.map(i => h('div', { class: 'member' },
        h('button', { class: 'row', 'aria-pressed': String(i.id === shown), onclick: () => { shown = i.id; draw(); root.querySelector('.scroll').scrollTo({ top: 0, behavior: 'smooth' }); } }, icon('qr'),
          h('span', { class: 'grow' }, h('span', { class: 'block ellipsis' }, i.label || t('Unnamed')), h('span', { class: 'block muted small' }, `${fmtDay(i.created)} · ${i.joined ? plural(i.joined, 'person', 'people') : t('no one yet')}`))),
        h('button', { class: 'btn small', onclick: guard(async () => {
          if (await confirmSheet({ title: t('Withdraw this invite?'), text: t('No one will be able to reach you through this link anymore. People already connected stay connected.'), ok: t('Withdraw'), danger: true })) await m.revokeInvite(i.id);
        }) }, t('Withdraw')))),
      h('button', { class: 'row', onclick: () => labelSheet(async label => { shown = await m.newInvite(label); await draw(); root.querySelector('.scroll').scrollTo({ top: 0 }); }) }, icon('plus'), h('span', { class: 'grow' }, t('New invite'))))));
  }

  root.append(topBar(ctx, t('Invite and add')), page(mine,
    platform.native && ctx.radio && section(t('Standing side by side?'), h('p', { class: 'muted small' }, t('Find each other over Bluetooth, even without internet. Both of you need to open this search.')), h('button', { class: 'btn primary wide', onclick: () => nearbySheet(ctx) }, icon('near'), t('Search nearby'))),
    section(t('Got an invite?'), h('div', { class: 'stack' }, scan,
      h('form', { class: 'inline', onsubmit: guard(() => check(link.value)) }, link, h('button', { class: 'btn' }, t('Next'))))),
    others));
  draw().catch(e => toast(t(e.message)));
  return live(ctx, ['invites', 'contacts'], () => draw().catch(e => toast(t(e.message))));
}

function labelSheet(create) {
  const field = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', placeholder: t('For example, Book club') });
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { await create(field.value); s.close(); }) },
    h('p', { class: 'muted' }, t('With a separate link for each occasion, you can withdraw them one by one later. Only you see the name.')),
    h('label', { class: 'field' }, h('span', {}, t('What’s it for?')), field), h('button', { class: 'btn primary wide' }, t('Create invite'))), { title: t('New invite') });
}

/** Both search, compare the code and confirm. */
async function nearbySheet(ctx) {
  const { m, platform: { native: { radio } } } = ctx, was = m.settings.near;
  try { if (!await radio.permit()) return toast(t('Accanto needs Bluetooth for this. Please turn it on and allow access.')); if (!was) await m.setSettings({ near: true }); } catch (e) { return toast(t(e.message)); }
  let paired = false;
  const list = h('div', { class: 'stack' });
  const draw = () => {
    const found = m.nearby();
    list.replaceChildren(...found.map(p => h('div', { class: 'near-card' }, h('strong', {}, p.name || t('Unnamed')), h('span', { class: 'near-code' }, `${p.code.slice(0, 3)} ${p.code.slice(3)}`),
      p.mine ? h('p', { class: 'muted small' }, p.theirs ? t('Connecting you…') : t('Waiting for the other phone to confirm…'))
        : h('button', { class: 'btn primary wide', onclick: guard(() => m.confirmNearby(p.link)) }, t('The codes match')))),
    ...(m.crowded ? [h('p', { class: 'danger small', role: 'alert' }, t('A lot of devices are trying to connect here. Someone may be interfering on purpose. Close the search and try again somewhere else.'))]
      : found.length ? [] : [h('p', { class: 'muted searching', role: 'status' }, t('Searching…'))]));
  };
  const change = ({ detail: { type, conv } }) => { if (type === 'nearby') draw(); if (type === 'paired') { paired = true; s.close(); ctx.go(`chat/${conv}`, { replace: true }); toast(was ? t('{name} is now your contact', { name: m.displayName(conv) }) : t('{name} is now your contact. Chatting over Bluetooth is now on.', { name: m.displayName(conv) })); } };
  const s = sheet(h('div', { class: 'stack' }, h('p', { class: 'muted' }, t('Read out the code on both phones. Only if it’s the same are you connected directly to each other.')), list),
    { title: t('Nearby'), onclose: () => { m.removeEventListener('change', change); m.searchNearby(false); if (!was && !paired) m.setSettings({ near: false }).catch(() => {}); } });
  m.addEventListener('change', change); m.searchNearby(true); draw();
}

export function scanSheet(platform, found) {
  const abort = new AbortController(), video = h('video', { class: 'scanner', 'aria-label': t('Camera view') }), hint = h('p', { class: 'muted small' }, t('Point the camera at the code.'));
  const s = sheet(h('div', { class: 'stack' }, video, hint), { title: t('Scan code'), onclose: () => abort.abort() });
  (async () => {
    while (!abort.signal.aborted) {
      try { const text = await platform.scan(video, abort.signal); found(text); s.close(); return; } catch (e) {
        if (abort.signal.aborted) return;
        hint.textContent = t(e.message);
        if (e.cause) return; // camera not available; otherwise it was just some unrelated code
        await new Promise(r => setTimeout(r, 1500));
      }
    }
  })();
}

/** The name in the link is not confirmed: show it first, then accept. */
function confirm(root, ctx) {
  const { m, go } = ctx;
  const say = (title, text, ...actions) => root.append(topBar(ctx, t('Invite')), page(h('div', { class: 'empty' }, h('h2', {}, title), h('p', {}, text), actions)));
  let invite;
  try { invite = decodeInvite(location.hash); } catch (e) { return void say(t('This invite doesn’t work'), t(e.message), h('a', { class: 'btn', href: '#/add' }, t('Add another way'))); }
  const { pubkey } = invite, name = invite.name.trim().slice(0, 60), status = m.contact(pubkey)?.status;
  if (pubkey === m.me.pubkey) return void say(t('That’s your own invite'), t('Send the link to someone else. Whoever opens it can write to you.'), h('a', { class: 'btn', href: '#/add' }, t('Show my invite')));
  if (invite.team) return void joinTeam(root, ctx, invite, name || t('Someone'));
  const field = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', value: m.contact(pubkey)?.name ?? '', placeholder: name || t('Name') });
  root.append(topBar(ctx, t('Invite')), page(h('form', { class: 'stack person', onsubmit: guard(async () => { await m.join(invite, field.value); await face(m, invite); go(`chat/${pubkey}`, { replace: true }); }) },
    avatar(pubkey, name || '?'), h('h2', {}, status === 'contact' ? t('You already know {name}', { name: m.displayName(pubkey) }) : name ? t('Accept {name}’s invite?', { name }) : t('Accept this invite?')),
    status === 'blocked' && h('p', { class: 'danger small' }, t('You’ve blocked this person. Accepting will unblock them.')),
    status === 'contact' && h('p', { class: 'muted small' }, t('You can already write to each other. If they removed you or started over, this invite reconnects you.')),
    h('label', { class: 'field' }, h('span', {}, t('Your name for them (optional)')), field),
    h('button', { class: 'btn primary wide' }, status === 'contact' ? t('Reconnect') : t('Accept and write')),
    status === 'contact' && h('button', { type: 'button', class: 'btn wide', onclick: guard(async () => { await face(m, invite); go(`chat/${pubkey}`, { replace: true }); }) }, t('Just open the chat')),
    appButton(ctx),
    h('p', { class: 'muted small' }, t('They’ll see your name. Only accept invites you got directly from the person.')))));
  offerApp(ctx);
}

/** Into a team: best with a profile of its own, which goes again when the person does. */
function joinTeam(root, ctx, invite, name) {
  const { m } = ctx, team = invite.team.trim().slice(0, 60), fresh = !m.contacts().length && !m.conversations().length;
  const enter = async (to, own) => {
    if (own) await to.m.setHome(invite.pubkey);
    await to.m.join({ ...invite, name: invite.name }, ''); await face(to.m, invite); toast(t('As soon as {name} is online, your groups arrive by themselves.', { name }), 6000);
    ctx.show(to.profile.id, `chat/${invite.pubkey}`);
  };
  const own = guard(async () => {
    if (fresh) { await ctx.changeProfile({ kind: 'work', name: ctx.profile.name || team.slice(0, 24) }); await m.setSettings({ modules: PRESET.work }); return enter(ctx, true); }
    const to = await ctx.addProfile({ kind: 'work', name: team.slice(0, 24) }); await to.m.createAccount(m.me.name); await to.m.setSettings({ modules: PRESET.work }); await enter(to, true);
  });
  root.append(topBar(ctx, t('Invite')), page(h('div', { class: 'stack person' }, h('span', { class: 'avatar big plain' }, icon('work')), h('h2', {}, t('Join the team “{team}”?', { team })), h('p', { class: 'muted' }, t('{name} is inviting you.', { name })),
    h('button', { class: 'btn primary wide', onclick: own }, fresh ? t('Join') : t('Join with a new work profile')),
    h('p', { class: 'muted small' }, fresh ? t('This profile then belongs to the team: whoever runs it can have the profile deleted when you leave.') : t('It has its own key, contacts and settings, next to the ones you have. It belongs to the team: whoever runs it can have the profile deleted when you leave. Your other profiles aren’t touched.')),
    !fresh && h('button', { class: 'btn wide', onclick: guard(() => enter(ctx, false)) }, t('Join with this profile')),
    appButton(ctx), h('p', { class: 'muted small' }, t('Everyone in the team sees your name and when you’re online, and can write to you. Only accept invites you got directly from the person.')))));
  offerApp(ctx);
}
