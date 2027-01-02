// Friends help with a lost secret key (core/rescue.js): choosing them, keeping a part for someone, passing it on, and the new device that is waiting for the parts.
import { LEAST, MOST, readCode, suggest } from '../core/rescue.js';
import { qrOf, scanSheet } from './add.js';
import { avatar, confirmSheet, copyText, h, icon, sheet, toast } from './dom.js';
import { picker } from './group.js';
import { list, t } from './lang.js';
import { planTime } from './lines.js';
import { guard, live, page, topBar } from './parts.js';
import { profileName } from './profiles.js';

const face = (m, id) => avatar(id, m.displayName(id), { small: true }), enough = (k, n) => t('{k} of {n} are enough', { k, n });
const line = (text, hint) => h('span', { class: 'grow' }, text, hint && h('span', { class: 'block muted small' }, hint));
const LEFT = () => t('Someone’s part is missing. You can ask someone else.');

// --- My key ---
/** The one row next to my secret key */
export function rescueRow({ m }) {
  const now = m.rescue.state();
  return h('a', { class: 'row', href: '#/rescue' }, icon('users'), line(t('Friends help if you lose it'), now && (now.missing ? LEFT() : enough(now.k, now.all))), icon('next'));
}

export function render(root, _params, ctx) {
  const body = h('div', { class: 'stack' }); let choosing = false;
  const draw = () => { if (!ctx.m.me || choosing) return; const now = ctx.m.rescue.state(); if (now) body.replaceChildren(...overview(ctx, now, () => { choosing = true; body.replaceChildren(...choose(ctx, done)); })); else { choosing = true; body.replaceChildren(...choose(ctx, done)); } };
  const done = () => { choosing = false; draw(); root.querySelector('.scroll').scrollTo({ top: 0 }); };
  root.append(topBar(ctx, t('Help from friends')), page(body)); draw();
  return live(ctx, ['contacts', 'settings'], draw);
}

function choose({ m }, done) {
  const able = m.rescue.candidates(), { plan } = m.rescue, chosen = new Set(plan?.people.filter(id => able.includes(id))); let k = plan?.k ?? 0, n = plan?.people.length ?? 0;
  const many = h('select', { class: 'input', onchange: () => { k = Number(many.value); } }), ask = h('button', { class: 'btn primary wide' }, t('Ask them'));
  const fits = () => chosen.size >= LEAST && chosen.size <= MOST, field = h('label', { class: 'field' }, h('span', {}, t('How many together are enough?')), many), hint = t('Pick {min} to {max} people you can always reach.', { min: LEAST, max: MOST });
  const update = () => {
    if (chosen.size !== n || !k) { n = chosen.size; k = suggest(n); } // the suggestion belongs to the number of people
    ask.disabled = field.hidden = !fits(); if (fits()) { many.replaceChildren(...Array.from({ length: n - 2 }, (_, i) => h('option', { value: i + 2 }, t('{n} of {max}', { n: i + 2, max: n })))); many.value = k; }
  };
  const people = picker(m, m.contacts().filter(c => able.includes(c.id)), chosen, update); update();
  return [h('p', {}, t('If you lose your phone, people you trust can give you your key back. Each of them keeps one part. A single part reveals nothing; only several together make the key.')),
    h('form', { class: 'stack', onsubmit: guard(async () => { await m.rescue.choose([...chosen], k); done(); }) }, h('p', { class: 'muted small' }, hint), people, field, ask)];
}

const STATE = { asked: () => t('Hasn’t answered yet'), yes: () => t('The part is on its way'), has: () => t('Keeps a part'), no: () => t('Isn’t taking part'), quiet: () => t('Not heard from in a while') };
function overview({ m }, now, change) {
  return [h('p', {}, now.ready ? t('You’re covered. Any {k} of these people can give you your key back together.', { k: now.k }) : t('Once {k} people keep their part, you’re covered.', { k: now.k })),
    now.missing && h('p', { class: 'muted' }, LEFT()),
    h('div', { class: 'rows' }, now.people.map(({ id, state }) => h('a', { class: 'row', href: `#/contact/${id}` }, face(m, id), line(m.displayName(id), STATE[state]()))),
      h('button', { class: 'row', onclick: change }, icon('edit'), line(t('Choose other people'))),
      h('button', { class: 'row danger', onclick: guard(async () => { if (await confirmSheet({ title: t('Do without their help'), text: t('Their apps will delete the parts.'), ok: t('Turn off'), danger: true })) await m.rescue.end(); }) }, icon('trash'), line(t('Do without their help'))))].filter(Boolean);
}

/** Someone is asking my friends for my key: stays on the start screen until I have said whether it was me. */
export function triesRow(ctx) {
  const { m } = ctx, title = () => t('Someone wants to get your key back. Is that you?'), text = h('span', { class: 'grow' }), el = h('button', { class: 'notice action', hidden: true, onclick: () => open() }, icon('key'), text, icon('down'));
  const draw = () => { const some = !!m.rescue.tries().length; if (el.hidden !== !some) { el.hidden = !some; text.textContent = some ? title() : ''; } };
  const open = () => {
    const told = m.rescue.tries().map(({ id, due, given }) => { const name = m.displayName(id); return h('div', { class: 'row' }, face(m, id), line(name, given ? t('Has passed on the part') : due ? t('The part goes out: {when}', { when: planTime(due) }) : t('Was asked for the part'))); });
    const s = sheet(h('div', { class: 'stack' }, h('div', { class: 'rows' }, told),
      h('button', { class: 'btn primary wide', onclick: guard(async () => { await m.rescue.itsMe(); s.close(); }) }, t('Yes, that’s me')),
      h('button', { class: 'btn danger wide', onclick: guard(async () => {
        const { enough } = await m.rescue.stop(); s.close();
        sheet(h('p', {}, enough ? t('Too many parts had already been passed on, so your key may be in someone else’s hands. Tell your contacts and start over with a new key.') : t('Stopped. Everyone gets a new part, and the old ones no longer fit.')), { title: t('Help from friends') });
      }) }, t('No, stop it'))), { title: title() });
  };
  draw(); return { el, draw };
}

// --- A friend’s key ---
/** In the chat: would I keep a part? */
export function createAskStrip({ m }, id) {
  const el = h('div', { class: 'face-strip asked long', hidden: true });
  const draw = () => {
    const on = !!m.rescue.asked(id) && !!m.conversation(id)?.accepted; if (el.hidden === !on) return;
    const button = (label, yes) => h('button', { type: 'button', class: `btn ${yes ? 'primary' : 'plain'}`, onclick: guard(() => m.rescue.answer(id, yes)) }, label);
    el.hidden = !on; el.replaceChildren(...on ? [h('p', { role: 'status' }, askText(m, id), h('span', { class: 'block muted small' }, t('Your app does this quietly by itself, and you can stop anytime.'))), h('div', {}, button(t('Rather not'), false), button(t('Gladly'), true))] : []);
  };
  draw(); return { el, draw };
}
export const askText = (m, id) => t('Would you keep a part of {name}’s key, in case it ever gets lost?', { name: m.displayName(id) });
/** On the contact page */
export const keepRow = ({ m }, id, name) => m.rescue.keeps(id) && h('a', { class: 'row', href: `#/rescue/for/${id}` }, icon('key'), line(t('You’re keeping a part of {name}’s key', { name })), icon('next'));

/** What I keep for this person: pass it on, or stop keeping it */
export function renderFor(root, { id }, ctx) {
  const { m, platform } = ctx, name = m.displayName(id), body = h('div', { class: 'stack' }); let mode = null;
  const check = text => { const { code } = readCode(text); started = { id, code, help: null }; ctx.go(`rescue/${code}`); };
  const link = h('input', { class: 'input', required: true, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'https://…', 'aria-label': t('Link') });
  const scan = h('button', { class: 'btn primary wide', hidden: true, onclick: () => scanSheet(platform, check) }, icon('qr'), t('Scan code')); platform.canScan().then(ok => { scan.hidden = !ok; });
  const draw = () => {
    const now = !m.me ? 'gone' : m.rescue.promised(id) ? 'waits' : m.rescue.keeps(id) ? 'keeps' : 'gone'; if (now === mode) return; mode = now;
    if (now === 'gone') return ctx.back();
    body.replaceChildren(...now === 'waits' ? waiting(m, m.rescue.promised(id)) : [
      h('p', {}, t('Has {name} lost the key? The new device shows a code. Scan it, or paste the link here.', { name })), scan,
      h('form', { class: 'inline', onsubmit: guard(() => check(link.value)) }, link, h('button', { class: 'btn' }, t('Next'))),
      h('div', { class: 'rows' }, h('button', { class: 'row danger', onclick: guard(async () => { if (await confirmSheet({ title: t('Stop keeping it'), text: t('{name} will see that and can ask someone else.', { name }), ok: t('Stop keeping it'), danger: true })) await m.rescue.answer(id, false); }) }, icon('trash'), line(t('Stop keeping it'))))]);
  };
  root.append(topBar(ctx, t('Help with a key')), page(body)); draw();
  return live(ctx, ['contacts', 'rescue'], draw);
}
const waiting = (m, { id, due, for: who }) => [h('p', { role: 'status' }, t('The part goes to {name} by itself: {when}', { name: m.displayName(who), when: planTime(due) })), h('button', { class: 'btn wide', onclick: guard(() => m.rescue.cancel(id)) }, t('Take back'))];

let started = null; // { code, id: whose key, help }: survives a look at another screen, and a change of profile
/** The link of a new device: whose is it, are we really talking, and only then the part goes out. */
export function renderHelp(root, { code }, ctx) {
  const { m } = ctx, body = h('div', { class: 'stack person' }), show = (...x) => body.replaceChildren(...x.filter(Boolean)); let sig = '';
  root.append(topBar(ctx, t('Help with a key')), page(body));
  const fail = e => show(h('p', { role: 'alert' }, t(e.message)));
  try { readCode(code); } catch (e) { return void fail(e); }
  const begin = async id => { started = { code, id, help: null }; show(h('p', { class: 'muted searching', role: 'status' }, t('Connecting you…'))); try { started.help = await m.rescue.help(id, code); draw(); } catch (e) { started = null; fail(e); } };
  const ask = () => {
    const some = ctx.all.filter(c => c.m?.me).flatMap(c => c.m.rescue.owners().map(id => ({ c, id })));
    show(h('h2', {}, some.length ? t('Who are you helping?') : t('You’re not keeping a part of anyone’s key here.')), some.length > 0 && h('div', { class: 'rows' }, some.map(({ c, id }) => h('button', { class: 'row', onclick: () => {
      if (c.profile.id === ctx.profile.id) return begin(id);
      started = { code, id, help: null }; ctx.show(c.profile.id, `rescue/${code}`);
    } }, face(c.m, id), line(c.m.displayName(id), ctx.all.length > 1 && profileName(c.profile)), icon('next')))));
  };
  const draw = () => {
    const now = m.rescue.helping(started?.help); if (!now || sig === `${now.state} ${now.word}`) return; sig = `${now.state} ${now.word}`;
    const name = m.displayName(now.for), halted = m.rescue.halted(now.for), give = together => guard(() => m.rescue.give(now.id, together)), say = text => show(avatar(now.for, name), h('p', { role: 'status' }, text));
    if (now.state === 'ready') return show(h('h2', {}, t('Are you really talking to {name} right now?', { name })), h('p', {}, t('Someone could be pretending. So meet or call each other, a text message isn’t enough. The new device has to show this word:')), h('strong', { class: 'near-code' }, now.word),
      h('button', { class: 'btn primary wide', onclick: give(true) }, t('It matches, we’re together')), !halted && h('button', { class: 'btn wide', onclick: give(false) }, t('It matches, we’re on the phone')),
      h('button', { class: 'btn plain wide', onclick: guard(async () => { await m.rescue.cancel(now.id); started = null; ctx.back(); }) }, t('Cancel')),
      h('p', { class: 'muted small' }, halted ? t('{name} stopped a request like this a few days ago. For now it only works when you’re together.', { name }) : t('On the phone, the part goes out after one day. Until then, {name} can still stop it on the old device.', { name })));
    if (now.state === 'waits') return show(avatar(now.for, name), ...waiting(m, now));
    if (now.state === 'given') return say(t('Done. {name} has your part now.', { name }));
    if (now.state === 'done') return say(t('{name} already has the key back.', { name }));
    if (now.state === 'stopped') return say(t('Stopped. Nothing was passed on.'));
  };
  if (started?.code !== code) ask(); else if (m.rescue.helping(started.help)) draw(); else if (!started.help && m.rescue.keeps(started.id)) begin(started.id); else ask();
  const change = ({ detail: { type } }) => { if (type === 'rescue') draw(); }; m.addEventListener('change', change);
  return () => m.removeEventListener('change', change);
}

/** Someone was asked: a word about it, wherever I am */
export function startRescue({ m }) {
  m.addEventListener('change', ({ detail: { type, what, conv } }) => { if (type === 'rescue' && what === 'ask' && !document.hidden && !location.hash.startsWith(`#/chat/${conv}`)) toast(askText(m, conv), 5000); });
}

// --- The new device ---
/** after(): logged in */
export async function seekSheet({ m, platform }, after) {
  const seeker = await m.seek(), url = `${platform.home}#/rescue/${seeker.code}`, now = h('div', { class: 'stack' });
  const state = p => p.state === 'given' ? t('The part is here') : p.state === 'soon' ? t('The part goes out: {when}', { when: planTime(p.due) }) : p.state === 'stopped' ? t('Stopped. Nothing was passed on.') : t('Do you both see this word?');
  const enter = h('button', { class: 'btn primary wide', onclick: guard(async () => { enter.disabled = true; enter.textContent = t('Looking for your data…'); try { await m.recovered(); await after(); } finally { enter.disabled = false; enter.textContent = t('Sign in'); } }) }, t('Sign in'));
  const draw = () => {
    const { people, n, k, found, odd } = seeker.view(), names = people.filter(p => p.state === 'given').map(p => p.name).filter(Boolean);
    how.hidden = found; now.replaceChildren(...[
      found ? h('p', { role: 'status' }, t('Your key is back, with the help of {names}.', { names: list(names) })) : k > 0 && h('p', { role: 'status' }, h('strong', {}, t('{n} of {k} parts are here', { n: Math.min(n, k), k })), odd && h('span', { class: 'block' }, t('One of them doesn’t fit. Ask one more person.'))),
      found ? enter : people.length > 0 && h('div', { class: 'rows' }, people.map(p => h('div', { class: 'row' }, line(h('strong', { class: 'word' }, p.word), [p.name, state(p)].filter(Boolean).join(' · '))))),
    ].filter(Boolean));
  };
  const how = h('div', { class: 'stack' }, h('p', { class: 'muted' }, t('Show this code to the friends who keep a part of your key, or send them the link. Then meet or call each of them.')), h('div', { class: 'qr' }, qrOf(platform, url)),
    h('div', { class: 'actions' }, platform.share && h('button', { class: 'btn', onclick: () => platform.share(t('Can you help me get my Accanto key back? {link}', { link: url })).catch(e => { if (e.name !== 'AbortError') toast(t('Couldn’t share that')); }) }, icon('share'), t('Share')),
      h('button', { class: 'btn', onclick: () => copyText(url, t('Link copied')) }, icon('copy'), t('Copy link'))),
    h('p', { class: 'muted small' }, t('This can take a while. You can close Accanto and come back here later.')));
  const change = ({ detail: { type } }) => { if (type === 'seeker') draw(); }; m.addEventListener('change', change); draw();
  sheet(h('div', { class: 'stack' }, now, how), { title: t('Help from friends'), onclose: () => m.removeEventListener('change', change) });
}
