// Do messages arrive while Accanto is closed? Shows only what is in the way, each with the way to change it (Android, Reach.java).
import { h, icon, iconBtn, sheet } from './dom.js';
import { t } from './lang.js';
import { guard, live } from './parts.js';

const HIDDEN = 'accanto-reach', ON = 'accanto-reach-on', GUIDE = 'accanto-reach-guide', STARTS = 'accanto-autostart';
/** They only let an app start by itself (after a restart of the phone, after being swept away) if the user allows it, and don't tell the app. https://dontkillmyapp.com */
const STRICT = /^(xiaomi|redmi|poco|oppo|realme|oneplus|vivo|iqoo|huawei|honor)$/;
const read = key => { try { return localStorage.getItem(key); } catch { return '1'; } };
const write = (key, value = '1') => { try { localStorage.setItem(key, value); } catch { /* full */ } };

/**
 * Being reachable in the background is on from the start, for everyone who already had Accanto too, once. After that only the user's choice counts.
 * What Android wants allowed for it is asked for right at the start, in one go: whoever sends off an invite and closes Accanto would otherwise never hear of the answer.
 */
export async function startReach(ctx, native, stopped) {
  const { m } = ctx, wanted = () => m.me && m.settings.background;
  if (!native.staysAwake) return;
  if (!read(ON)) { write(ON); await forAll(ctx, true); } else if (stopped) { await forAll(ctx, false); await native.background(false); }
  const run = async () => {
    if (!wanted() || !native.visible) return;
    await native.background(true); // does nothing if it is already running
    if (!read(GUIDE)) later();
  };
  let soon = 0;
  /** Once the screen has settled; not over a dialog, an invite or while someone is typing. Then it waits for the next opportunity. */
  const later = () => { clearTimeout(soon); soon = setTimeout(() => offer().catch(e => console.warn('Guide', e.message)), 900); };
  const offer = async () => {
    if (read(GUIDE) || !wanted() || !native.visible || location.hash.startsWith('#/add/') || document.querySelector('dialog[open]') || document.activeElement?.value) return;
    if ((await hurdles(ctx)).length && !document.querySelector('dialog[open]')) guide(ctx);
  };
  addEventListener('hashchange', () => { if (!read(GUIDE)) go(); });
  const go = () => run().catch(e => console.warn('Background', e.message));
  const heed = c => c.m?.addEventListener('change', ({ detail: { type } }) => { if (['account', 'contacts'].includes(type)) go(); });
  ctx.all.forEach(heed); document.addEventListener('profiles', ({ detail }) => { if (detail?.added) heed(detail.added); });
  native.on('visible', e => { if (e.on) go(); });
  if (wanted()) await native.background(true).catch(e => console.warn('Background', e.message));
  go();
}

/** Whoever shows what is in the way looks again afterwards: the dialog does not hide the app. */
async function permit(native) { const found = await native.allowNotify(); document.dispatchEvent(new Event('reach')); return found; }

/** Turning it on also asks whether Accanto may notify at all. */
/** One switch for the whole app, whichever profile is open */
export const forAll = (ctx, background) => Promise.all(ctx.all.filter(c => c.m).map(c => c.m.setSettings({ background })));
export async function setBackground(ctx, on) {
  const { platform: { native } } = ctx;
  if (on) await permit(native);
  await native.background(on); await forAll(ctx, on);
}

async function allow(native) {
  const { granted, blocked } = await permit(native);
  if ((granted || blocked) && !(await native.reach()).notes) await native.noteSettings(); // Android does not ask (any more), or only the channel is off
}

/** → [{ id, icon, label, hint, run, soft: only a recommendation }] */
async function hurdles({ m, platform: { native } }) {
  if (!native.staysAwake || !m.settings.notes) return [];
  const { notes, battery, saver, maker } = await native.reach(), all = [];
  if (!notes) all.push({ id: 'notes', icon: 'bell', label: t('Android doesn’t let Accanto notify you'), hint: t('Tap to allow notifications.'), run: () => allow(native) });
  if (m.settings.background && battery === 'limited') all.push({ id: 'limited', icon: 'warn', label: t('Android stops Accanto in the background'), hint: t('Tap and lift the limit on battery use.'), run: () => native.appSettings() });
  if (m.settings.background && battery === 'saving') all.push({ id: 'saving', icon: 'warn', label: t('Exempt Accanto from battery saving'), hint: saver ? t('Battery saver is on right now. Until you allow this, messages may arrive late.') : t('Otherwise Android cuts the connection once your phone has been lying around for a while.'), run: () => native.exempt() });
  if (m.settings.background && STRICT.test(maker) && !read(STARTS)) all.push({ id: 'start', icon: 'settings', soft: true, label: t('Allow autostart'), hint: t('Phones from this maker also stop apps on their own. Turn on “Autostart” or “Auto launch” for Accanto in the settings.'), run: () => { write(STARTS); return native.appSettings(); } });
  return all;
}

const does = (x, draw) => guard(async () => { await x.run(); await draw(); });
const line = (x, draw) => h('button', { class: 'row', onclick: does(x, draw) }, icon(x.icon), h('span', { class: 'grow' }, x.label, h('span', { class: 'block muted small' }, x.hint)), icon('next'));
/** One after the other, with one button */
function guide(ctx) {
  const box = h('div', { class: 'stack' }); let off = () => {};
  const { close } = sheet(box, { title: t('So that messages reach you'), onclose: () => { off(); write(GUIDE); document.dispatchEvent(new Event('reach')); } });
  const draw = async () => {
    const all = await hurdles(ctx), [next] = all;
    box.replaceChildren(h('p', { class: 'muted' }, next ? t('Android holds new apps back in the background. Allow the following, then messages and calls arrive even when Accanto is closed.') : t('All set: messages arrive even when Accanto is closed.')),
      next ? h('div', { class: 'rows' }, all.map(x => line(x, draw))) : '',
      next ? h('button', { class: 'btn primary wide', onclick: does(next, draw) }, t('Allow')) : h('button', { class: 'btn primary wide', onclick: close }, t('Done')));
  };
  const look = () => { if (!document.hidden) draw().catch(e => console.warn('Guide', e.message)); };
  document.addEventListener('visibilitychange', look); document.addEventListener('reach', look); off = () => { document.removeEventListener('visibilitychange', look); document.removeEventListener('reach', look); };
  look();
}

/** One line for the overview of the settings; empty when nothing is in the way */
export async function reachState(ctx) {
  const { m, platform: { native } } = ctx;
  if (!native?.staysAwake || !m.settings.notes) return '';
  return (await hurdles(ctx)).some(x => !x.soft) ? t('On, but something is holding them back') : '';
}

/** For the notifications page: { el, off } */
export function reachPart(ctx) {
  const { m, platform: { native } } = ctx, el = h('div', { class: 'stack' }); let turn = 0;
  if (!native?.staysAwake) return { el, off() {} };
  const draw = async () => {
    const mine = ++turn, all = await hurdles(ctx);
    if (mine !== turn) return; // something newer is already on its way
    el.replaceChildren(all.length ? h('div', { class: 'rows' }, all.map(x => line(x, draw)))
      : m.settings.notes && m.settings.background ? h('p', { class: 'muted small', role: 'status' }, t('All set: messages arrive even when Accanto is closed.')) : '');
  };
  const look = () => { if (!document.hidden) draw().catch(e => console.warn('Reach', e.message)); }; // back from Android's settings
  look(); document.addEventListener('visibilitychange', look); document.addEventListener('reach', look);
  const off = live(ctx, ['settings'], look);
  return { el, off() { turn++; off(); document.removeEventListener('visibilitychange', look); document.removeEventListener('reach', look); } };
}

/** A row on the start page if something is in the way; dismissed, it only returns for something else. Not before there is someone who could write. */
export function reachRow(ctx) {
  const { m, platform: { native } } = ctx, name = h('span', { class: 'grow' }); let why = '', turn = 0;
  const el = h('div', { class: 'notice news-row', hidden: true }, h('a', { href: '#/settings/notes' }, icon('bell'), name), iconBtn('close', t('Close'), () => { write(HIDDEN, why); el.hidden = true; }));
  const draw = async () => {
    const mine = ++turn, first = m.me && m.contacts().length ? (await hurdles(ctx)).find(x => !x.soft) : null;
    if (mine !== turn) return;
    why = first?.id ?? ''; el.hidden = !first || read(HIDDEN) === why; if (first) name.textContent = first.label;
  };
  const look = () => { if (native.visible) draw().catch(e => console.warn('Reach', e.message)); };
  look(); document.addEventListener('visibilitychange', look); document.addEventListener('reach', look);
  const off = live(ctx, ['settings', 'contacts'], look);
  return { el, off() { turn++; off(); document.removeEventListener('visibilitychange', look); document.removeEventListener('reach', look); } };
}
