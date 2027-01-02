// Calls: ringing screen, conversation, bar for returning, row in the history. m.phone (core/call.js) says what currently applies, here it is only shown.
import { cameras, canShare, openCamera, openMedia, openScreen, play, setLines } from '../platform/media.js';
import { fmtMs, infoStrip } from './call-info.js';
import { screenTile } from './call-screen.js';
import { tuneSheet } from './call-tune.js';
import { avatar, callText, fmtDuration, h, icon, iconBtn, menuSheet, toast } from './dom.js';
import { t, tk } from './lang.js';
import { unseen } from './lock.js';
import { guard } from './parts.js';
import { callBuzz } from './vibration.js';

/** Lines for the camera. In a group nobody gets the full picture, taking it would only make the phone hot. */
const lines = (m, conv) => Math.min(m.settings.callLines, m.groupCreator(conv) ? 1080 : Infinity);
const screens = new Map(); // profile → { show } after startCalls; at most one of them has a call
const ongoing = () => [...screens].find(([m]) => m.phone.busy)?.[1];

/** Start a call. If something is already going on with this person, go back to it. */
const call = (ctx, id, video) => guard(async () => {
  if (ongoing()) return ongoing().show();
  if (ctx.m.phone.inside(ctx.m.phone.running(id)).length > 4) throw new Error(tk('The call is full.'));
  const { problem, ...media } = await openMedia(video, lines(ctx.m, id)), open = ctx.m.phone.running(id), now = ctx.m.phone.view(); // one may have started in the meantime
  if (now?.state === 'ring' && now.conv === id) await ctx.m.acceptCall(media); else if (open) await ctx.m.joinCall(open, media, video); else await ctx.m.startCall(id, media, video);
  if (problem) toast(t(problem), 5000);
});
export const askCall = (ctx, id) => ongoing() ? ongoing().show() : ctx.m.phone.running(id) ? menuSheet([
  { icon: 'video', label: t('With video'), run: call(ctx, id, true) }, { icon: 'phone', label: t('Sound only'), run: call(ctx, id, false) },
], { title: t('Join the call') }) : menuSheet([
  { icon: 'video', label: t('Video call'), run: call(ctx, id, true) }, { icon: 'phone', label: t('Voice call'), run: call(ctx, id, false) },
], { title: t('Call {name}', { name: called(ctx.m, id) }) });
const called = (m, id) => m.groupCreator(id) ? m.conversation(id).name : m.displayName(id);
/** Buttons on the contact page */
export const callButtons = (ctx, id) => ctx.m.canCall(id) && [iconBtn('phone', t('Call|Verb'), call(ctx, id, false)), iconBtn('video', t('Video call'), call(ctx, id, true))];

/** The call in the history; tapping calls back. */
export function callCard(msg, { m, ctx }) {
  const { title, note, missed, live } = callText(msg, m);
  return h('button', { type: 'button', class: `game-card call-card ${missed ? 'missed' : ''} ${live ? 'live' : ''}`, disabled: !m.canCall(msg.conv), onclick: () => askCall(ctx, msg.conv) },
    h('span', { class: 'game-sign' }, icon(msg.call?.video ? 'video' : 'phone')), h('span', { class: 'grow' }, h('b', {}, title), note && h('span', { class: 'block small' }, note)));
}

/** Why it is over, in one sentence; empty if that is obvious anyway. */
const farewell = (why, name) => ({
  no: t('{name} can’t talk right now.', { name }), busy: t('{name} is on another call.', { name }), none: t('{name} isn’t answering.', { name }), other: t('Answered on another device.'),
  path: t('No connection possible. For it to work, at least one person has to be on Wi-Fi.'), lost: t('The connection was lost.'), end: t('Call ended'), full: t('The call is full.'), alone: t('Nobody joined.'),
}[why] ?? '');

export function startCalls(ctx) {
  const { m, platform: { native, desk } } = ctx, name = id => called(m, id), phone = () => m.phone;
  let el = null, was = '', quit = false, tone = null, sound = '', facing = 'user', lock = null, clock = 0, beat = 0, paused = false, talking = false, info = null, ears = 0, there = null, lens = null, tuning = null, folded = false, asked = '', picked = null;
  const bar = h('div', { id: 'call-bar', hidden: true }), tiles = new Map(), shared = new Map(); // person → tile, person → tile for their screen
  document.body.prepend(bar);

  // --- Picture and sound ---
  /** Attaches a track to an element without restarting it needlessly. */
  const attach = (node, track) => {
    if (node.track === track) return;
    node.track = track; node.srcObject = track ? new MediaStream([track]) : null;
    if (track) node.play?.().catch(() => {});
  };
  function tile(id, own = false) {
    const video = h('video', { autoplay: true, playsInline: true, muted: true, 'aria-hidden': 'true' }), audio = h('audio', { autoplay: true }), sign = h('span', { class: 'call-quiet', hidden: true }, icon('micOff', t('Microphone is off')));
    video.addEventListener('resize', () => video.classList.toggle('whole', (video.videoWidth > video.videoHeight) !== (video.clientWidth > video.clientHeight)));
    const text = h('span', { class: 'ellipsis' }, own ? t('You') : name(id)), how = h('span', { class: 'call-how' }), box = h('div', { class: 'call-tile' }, video, !own && audio, avatar(id, own ? m.me.name : name(id)), h('p', { class: 'call-tag' }, text, how), sign);
    return { box, video, own, update(p, note = '') { how.textContent = own || !p ? '' : p.up ? note : p.failed ? t('No connection') : t('Connecting…'); const see = !!(p?.v && p.was && p.tracks.video); box.classList.toggle('seen', see); box.classList.toggle('away', !!p?.was && !p.up); attach(video, see ? p.tracks.video : null); if (!own) attach(audio, p?.tracks.audio ?? null); sign.hidden = !p?.was || p.a; } };
  }

  // --- The screen ---
  function build() {
    const front = h('header', { class: 'call-head' }), stage = h('div', { class: 'call-stage' }), me = h('video', { class: 'call-me', autoplay: true, playsInline: true, muted: true, 'aria-label': t('Your video') });
    const title = h('h1', { class: 'ellipsis', id: 'call-name', tabIndex: -1, autofocus: true }), line = h('p', { class: 'call-line' }), say = h('p', { class: 'visually-hidden', role: 'status' }), keys = h('div', { class: 'call-keys', role: 'group', 'aria-label': t('Call') });
    const small = iconBtn('down', t('Minimize call'), () => el.close()), more = iconBtn('info', t('Connection details'), () => inform(!info), { 'aria-pressed': 'false' }), tune = iconBtn('sliders', t('Video quality'), adjust);
    el = h('dialog', { class: 'call', 'aria-labelledby': 'call-name' }, stage, front, me, say, keys);
    front.append(small, h('div', { class: 'grow' }, title, line), tune, more);
    el.addEventListener('close', () => draw());
    document.body.append(el);
    Object.assign(el, { stage, front, me, more, tune, titleEl: title, line, say, keys, sig: '' });
  }
  /** Show and hide latency and data rates */
  function inform(on) {
    const { meter } = phone().view() ?? {};
    if (on && meter) { info = infoStrip({ meter, people: () => phone().view()?.people ?? [], stage: { screen: el, head: el.front, keys: el.keys, me: el.me, tile: () => el.stage.firstElementChild } }); el.insertBefore(info.el, el.say); } else if (info) { info.end(); info = null; }
    el.more.setAttribute('aria-pressed', String(!!info)); draw();
  }
  function adjust() {
    tuning = tuneSheet(m, { onclose: () => { tuning = null; }, change: async () => { const { video } = phone().view()?.media ?? {}; if (video) await setLines(video, facing, lines(m, was)); phone().refit(); } });
    draw();
  }
  const key = (sign, label, run, { on, kind = '', text } = {}) => h('button', { type: 'button', class: `call-key ${kind}`, 'data-key': sign, 'aria-label': label, title: label, ...(on !== undefined && { 'aria-pressed': String(on) }), onclick: run }, h('span', { class: 'call-round' }, icon(sign)), text && h('span', { class: 'call-word' }, text));
  const accept = video => guard(async () => {
    if (phone().view()?.state !== 'ring') return;
    const { problem, ...media } = await openMedia(video, lines(m, phone().view().conv));
    await m.acceptCall(media);
    if (problem) toast(t(problem), 5000);
  });
  const hangup = () => { quit = true; phone().hangup(); };
  /** Share my screen, or stop. The camera stays as it is. */
  const share = guard(async () => {
    if (phone().view().scr) return phone().use('screen', null);
    const track = await openScreen();
    if (track) phone().use('screen', track);
  });
  const camera = guard(async () => { if (phone().view().media.video) return phone().use('video', null); facing = 'user'; phone().use('video', await openCamera(facing, lines(m, was))); });
  /** Phones often provide only one camera at a time: first turn the old one off, then the new one on. */
  const flip = guard(async () => { const next = facing === 'user' ? 'environment' : 'user'; phone().use('video', null); try { phone().use('video', await openCamera(next, lines(m, was))); facing = next; } catch (e) { phone().use('video', await openCamera(facing, lines(m, was))); throw e; } });
  let many = 0; const count = () => cameras().then(n => { if (n !== many) { many = n; draw(); } });

  const status = v => {
    const p = v.people.find(x => x.up) ?? v.people[0];
    if (v.state === 'link' && v.since) return t('Reconnecting…');
    return v.state === 'ring' ? `${v.group ? `${name(v.from)} · ` : ''}${v.video ? t('Video call') : t('Voice call')}` : v.state === 'call' ? v.there ? t('Ringing…') : t('Calling…') : v.state === 'link' ? t('Connecting…') : p && !p.up ? t('Reconnecting…') : '';
  };
  const time = v => v.since ? fmtDuration(Math.floor((Date.now() - v.since) / 1000)) : '';

  function keysOf(v) {
    if (v.state === 'ring') return [key('hangup', t('Decline'), hangup, { kind: 'no', text: t('Decline') }), ...(v.video ? [true, false] : [false, true]).map((video, i) => key(video ? 'video' : 'phone', video ? t('Answer with video') : t('Answer with sound only'), accept(video), { kind: i ? '' : 'yes', text: video ? t('With video') : t('Sound only') }))];
    return [key(v.a ? 'mic' : 'micOff', t('Microphone'), () => phone().mute(phone().view().a), { on: v.a }), key(v.v ? 'video' : 'videoOff', t('Camera'), camera, { on: v.v }),
      canShare() && !native && key('screen', v.scr ? t('Stop sharing') : t('Share screen'), share, { kind: v.scr ? 'lit' : '' }), v.v && many > 1 && key('flip', t('Switch camera'), flip), key('hangup', t('Hang up'), hangup, { kind: 'no' })].filter(Boolean);
  }
  function draw() {
    const v = phone().view();
    if (!v || v.state === 'over') return end(v);
    if (!was) { was = v.conv; quit = paused = false; picked = null; facing = 'user'; if (!el) build(); if (!el.open) el.showModal(); document.querySelectorAll('dialog[open]:not(.call, .lock)').forEach(d => d.close()); }
    const boards = v.people.filter(p => p.scr && p.was && p.tracks.screen), crowd = v.people.length > 1 || boards.length > 0, line = status(v), people = v.people.length ? [...v.people.map(p => p.id), ...(crowd ? [m.me.pubkey] : [])] : [v.conv], me = { v: v.v, a: v.a, was: true, up: true, tracks: v.media };
    for (const [id, x] of tiles) if (!people.includes(id)) { x.box.remove(); tiles.delete(id); }
    for (const id of people) { if (!tiles.has(id)) { tiles.set(id, tile(id, id === m.me.pubkey)); el.stage.append(tiles.get(id).box); } tiles.get(id).update(id === m.me.pubkey ? me : v.people.find(p => p.id === id), info && crowd ? fmtMs(v.meter?.people.get(id)?.rtt ?? null) : ''); }
    for (const [id, x] of shared) if (!boards.some(p => p.id === id)) { x.main(false); attach(x.video, null); x.box.remove(); shared.delete(id); }
    for (const p of boards) { if (!shared.has(p.id)) { shared.set(p.id, screenTile(name(p.id), () => { picked = p.id; draw(); })); picked = p.id; } const x = shared.get(p.id); attach(x.video, p.tracks.screen); x.box.classList.add('seen'); x.box.classList.toggle('away', !p.up); }
    const board = shared.has(picked) ? picked : [...shared.keys()][0] ?? null;
    for (const [id, x] of shared) { x.main(id === board); if (id === board ? el.stage.firstChild !== x.box : !x.box.parentNode) el.stage[id === board ? 'prepend' : 'append'](x.box); }
    el.classList.toggle('staged', !!board); el.stage.style.setProperty('--n', String(people.length + shared.size - 1));
    if (crowd) el.stage.append(tiles.get(m.me.pubkey).box === el.stage.lastChild ? '' : tiles.get(m.me.pubkey).box); el.stage.dataset.count = people.length; el.classList.toggle('crowd', crowd); el.classList.toggle('named', crowd || (v.group && v.people.length > 0)); listen(crowd && el.open);
    el.classList.toggle('seeing', [...tiles.values()].some(x => x.box.classList.contains('seen'))); el.dataset.state = v.state;
    el.titleEl.textContent = v.state === 'ring' ? t('{name} is calling', { name: name(v.conv) }) : name(v.conv);
    el.line.textContent = line || (v.scr ? `${t('You’re sharing your screen')} · ${time(v)}` : time(v)); el.line.classList.toggle('counting', !line);
    const news = v.group && there ? [...v.people.filter(p => p.was && !there.has(p.id)).map(p => t('{name} joined', { name: name(p.id) })), ...[...there].filter(id => !v.people.some(p => p.id === id)).map(id => t('{name} left', { name: name(id) }))].join(' ') : '';
    if (v.group) there = new Set(v.people.filter(p => p.was).map(p => p.id));
    const said = news || line || (v.group && el.say.dataset.news ? el.say.textContent : v.scr ? t('You’re sharing your screen') : board ? t('{name} is sharing their screen', { name: name(board) }) : t('Connected')); el.say.dataset.news = v.group && !line ? '1' : ''; if (el.say.textContent !== said) el.say.textContent = said;
    for (const x of Object.values(v.media)) if (x && !x.onended) x.onended = () => phone().ended(x);
    if (lens !== (v.media.video ?? null)) { lens = v.media.video ?? null; if (lens) count(); } // the device only lists all cameras once access is granted
    attach(el.me, v.media.video ?? null); el.me.hidden = !v.media.video || crowd; for (const x of [tiles.get(m.me.pubkey)?.video, el.me]) x?.classList.toggle('mirror', facing === 'user');
    const sig = `${v.state === 'ring'} ${v.a} ${v.v} ${!!v.scr} ${many}`;
    if (sig !== el.sig) { const picked = el.sig.startsWith('true') && !sig.startsWith('true'); el.sig = sig; // after accepting, “Hang up” is where “Accept” was a moment ago
      const held = el.keys.contains(document.activeElement) && [...el.keys.children].indexOf(document.activeElement); el.keys.replaceChildren(...keysOf(v)); if (held !== false) (el.keys.children[picked ? 0 : held] ?? el.keys.lastChild).focus(); }
    el.more.classList.toggle('unready', !v.meter); info?.draw(); el.tune.hidden = !v.v || v.state === 'ring'; if (el.tune.hidden) tuning?.close(); else tuning?.draw(v);
    // Bar while the screen is closed
    if (el.open !== bar.hidden) { bar.hidden = el.open; document.documentElement.classList.toggle('calling', !el.open); }
    if (!el.open) {
      if (!bar.firstChild) bar.append(h('button', { type: 'button', class: 'call-back', onclick: show }, icon('phone'), h('span', { class: 'grow ellipsis' }), h('span', { class: 'call-time' })), iconBtn('hangup', t('Hang up'), hangup));
      const [, text, secs] = bar.firstChild.children; text.textContent = v.state === 'ring' ? t('{name} is calling', { name: name(v.conv) }) : v.scr ? t('You’re sharing your screen') : t('Back to the call with {name}', { name: name(v.conv) }); secs.textContent = time(v);
    }
    float(v); ring(v); keepOn(v.state !== 'ring'); clock ||= setInterval(draw, 1000);
  }
  function end(v) {
    ring(null); keepOn(false); float(null); clearInterval(clock); clock = 0;
    if (!was) return;
    info?.end(); tuning?.close(); was = ''; info = there = lens = null; listen(false);
    for (const { box } of tiles.values()) for (const x of box.querySelectorAll('video, audio')) attach(x, null);
    tiles.clear(); shared.clear(); attach(el.me, null); const old = el; el = null; old.close(); old.remove();
    bar.hidden = true; bar.replaceChildren(); document.documentElement.classList.remove('calling');
    const text = v && !(quit && v.why === 'end') && !(quit && v.why === 'no') && farewell(v.group && v.why === 'none' ? 'alone' : v.why, name(v.conv));
    if (text) toast(text, v.why === 'path' ? 7000 : 3200);
    phone().clear();
  }
  /** Android: whoever leaves the app during a video call keeps seeing it in a small window, and the camera stays on. */
  function float(v) {
    if (!native?.smallCall) return;
    const film = v && ['call', 'link', 'on'].includes(v.state) && (v.v || paused || [...tiles.values()].some(x => x.box.classList.contains('seen'))), { videoWidth: w = 0, videoHeight: high = 0 } = film && (shared.size || v.people.length === 1) ? ([...shared.values()].find(x => x.box.classList.contains('main')) ?? tiles.get(v.people[0].id))?.video ?? {} : {};
    const want = film ? { on: true, w: Math.round(100 * (w && high ? w / high : .75)), h: 100, muted: !v.a, mic: t('Microphone'), end: t('Hang up') } : { on: false }, now = JSON.stringify(want);
    if (now !== (asked || '{"on":false}')) { asked = now; native.smallCall(want).catch(e => console.warn('Small window', e.message)); }
  }
  /** Whoever is speaking gets a frame; it stays through short pauses. */
  function listen(on) {
    if (on === !!ears) return;
    clearInterval(ears); ears = on && setInterval(() => { const now = Date.now(); for (const [id, level] of phone().levels()) { const x = tiles.get(id); if (!x) continue; if (level > .02) x.loud = now; x.box.classList.toggle('talks', now - (x.loud ?? 0) < 700); } }, 200);
  }
  function show() { if (el && !el.open) { el.showModal(); draw(); } }
  screens.set(m, { show });

  // --- Ringing, keeping the screen on ---
  /** When not visible in the native shell, its notification rings (notices.js). Muted ones only show up. */
  let buzz = null;
  function ring(v) {
    const want = v?.state === 'call' && v.there ? 'wait' : v?.state === 'ring' && !m.isMuted(v.conv) && !m.hushed() && !(native && !native.visible) ? 'ring' : '';
    if (want === sound) { if (want === 'ring' && buzz && beat++ % 3 === 0) navigator.vibrate?.(buzz); return; }
    tone?.(); tone = null; if (sound === 'ring') navigator.vibrate?.(0); sound = want; beat = 0; buzz = null;
    if (want === 'ring') callBuzz(native).then(b => { buzz = b; }, e => console.warn('Vibration', e.message));
    if (want) Promise.resolve(want === 'ring' && native?.quiet().catch(() => false)).then(quiet => { if (!quiet && sound === want && !tone) tone = play(want); });
  }
  function keepOn(on) {
    if (native && on !== talking) { talking = on; native.calling(on).catch(() => {}); }
    if (on === !!lock) return;
    if (on) { const mine = lock = { free() {} }; const hold = () => navigator.wakeLock?.request('screen').then(w => { if (lock === mine) mine.free = () => w.release(); else w.release(); }, () => {}); hold(); mine.again = () => { if (!unseen()) hold(); }; document.addEventListener('visibilitychange', mine.again); } else { document.removeEventListener('visibilitychange', lock.again); lock.free(); lock = null; }
  }

  m.addEventListener('change', ({ detail: { type } }) => { if (type === 'call' || (type === 'contacts' && was)) draw(); });
  let open = native?.visible, small = native?.small;
  const seen = () => {
    if (!was) return;
    draw();
    // On Android an app that is not visible gets no camera picture. Better to turn it off cleanly and on again when coming back. The small window counts as visible
    const v = phone().view(), on = open || small;
    if (!native.staysAwake || !v || !['call', 'link', 'on'].includes(v.state)) return;
    if (!on && v.media.video) { paused = true; phone().use('video', null); } else if (on && paused) { paused = false; if (!v.media.video) openCamera(facing, lines(m, was)).then(track => phone().use('video', track), e => toast(t(e.message))); }
  };
  native?.on('visible', e => { open = e.on; seen(); });
  native?.on('small', e => {
    small = e.on;
    if (was && small) { tuning?.close(); folded = !el.open; show(); }
    el?.classList.toggle('small', small);
    if (was && !small && folded) { folded = false; el.close(); }
    seen();
  });
  (native ?? desk)?.on('press', ({ key: name }) => { const v = phone().view(); if (!was || !v) return; if (name === 'end') hangup(); else phone().mute(v.a); });
  addEventListener('hashchange', () => { tuning?.close(); if (el?.open && phone().view()?.state !== 'ring') el.close(); });
  addEventListener('online', () => phone().refresh()); addEventListener('pagehide', () => phone().close());
  navigator.mediaDevices?.addEventListener?.('devicechange', () => was && count());
}
