// Anrufe: Klingelbildschirm, Gespräch, Leiste zum Zurückkehren, Zeile im Verlauf. Was gerade gilt, sagt m.phone (core/call.js), hier wird es nur gezeigt.
import { cameras, openCamera, openMedia, play } from '../platform/media.js';
import { fmtMs, infoStrip } from './call-info.js';
import { avatar, callText, fmtDuration, h, icon, iconBtn, menuSheet, toast } from './dom.js';
import { t, tk } from './lang.js';
import { guard } from './parts.js';

let ui = null; // { show, busy } nach startCalls

/** Anruf beginnen. Läuft mit dieser Person schon etwas, dahin zurück. */
const call = (ctx, id, video) => guard(async () => {
  if (ctx.m.phone.busy) return ui.show();
  if (ctx.m.phone.inside(ctx.m.phone.running(id)).length > 4) throw new Error(tk('Der Anruf ist voll.'));
  const { problem, ...media } = await openMedia(video), open = ctx.m.phone.running(id), now = ctx.m.phone.view(); // währenddessen kann einer begonnen haben
  if (now?.state === 'ring' && now.conv === id) await ctx.m.acceptCall(media); else if (open) await ctx.m.joinCall(open, media, video); else await ctx.m.startCall(id, media, video);
  if (problem) toast(t(problem), 5000);
});
export const askCall = (ctx, id) => ctx.m.phone.busy ? ui.show() : ctx.m.phone.running(id) ? menuSheet([
  { icon: 'video', label: t('Mit Video'), run: call(ctx, id, true) }, { icon: 'phone', label: t('Nur Ton'), run: call(ctx, id, false) },
], { title: t('Beim Anruf dazukommen') }) : menuSheet([
  { icon: 'video', label: t('Videoanruf'), run: call(ctx, id, true) }, { icon: 'phone', label: t('Sprachanruf'), run: call(ctx, id, false) },
], { title: t('{name} anrufen', { name: called(ctx.m, id) }) });
const called = (m, id) => m.groupCreator(id) ? m.conversation(id).name : m.displayName(id);
/** Knöpfe auf der Kontaktseite */
export const callButtons = (ctx, id) => ctx.m.canCall(id) && h('div', { class: 'actions' },
  h('button', { class: 'btn', onclick: call(ctx, id, false) }, icon('phone'), t('Anrufen')), h('button', { class: 'btn', onclick: call(ctx, id, true) }, icon('video'), t('Videoanruf')));

/** Der Anruf im Verlauf; Antippen ruft zurück. */
export function callCard(msg, { m, ctx }) {
  const { title, note, missed, live } = callText(msg, m);
  return h('button', { type: 'button', class: `game-card call-card ${missed ? 'missed' : ''} ${live ? 'live' : ''}`, disabled: !m.canCall(msg.conv), onclick: () => askCall(ctx, msg.conv) },
    h('span', { class: 'game-sign' }, icon(msg.call?.video ? 'video' : 'phone')), h('span', { class: 'grow' }, h('b', {}, title), note && h('span', { class: 'block small' }, note)));
}

/** Warum es vorbei ist, in einem Satz; leer, wenn man es ohnehin weiß. */
const farewell = (why, name) => ({
  no: t('{name} kann gerade nicht.', { name }), busy: t('{name} telefoniert gerade.', { name }), none: t('{name} geht nicht ran.', { name }), other: t('Auf einem anderen Gerät beantwortet.'),
  path: t('Keine Verbindung möglich. Damit es klappt, muss mindestens eine Person im WLAN sein.'), lost: t('Die Verbindung ist abgerissen.'), end: t('Anruf beendet'), full: t('Der Anruf ist voll.'), alone: t('Niemand ist dazugekommen.'),
}[why] ?? '');

export function startCalls(ctx) {
  const { m, platform: { native } } = ctx, name = id => called(m, id), phone = () => m.phone;
  let el = null, was = '', quit = false, tone = null, sound = '', facing = 'user', lock = null, clock = 0, beat = 0, paused = false, talking = false, info = null, ears = 0, there = null, lens = null;
  const bar = h('div', { id: 'call-bar', hidden: true }), tiles = new Map();
  document.body.prepend(bar);

  // --- Bild und Ton ---
  /** Hängt eine Spur an ein Element, ohne unnötig neu anzusetzen. */
  const attach = (node, track) => {
    if (node.track === track) return;
    node.track = track; node.srcObject = track ? new MediaStream([track]) : null;
    if (track) node.play?.().catch(() => {});
  };
  function tile(id, own = false) {
    const video = h('video', { autoplay: true, playsInline: true, muted: true, 'aria-hidden': 'true' }), audio = h('audio', { autoplay: true }), sign = h('span', { class: 'call-quiet', hidden: true }, icon('micOff', t('Mikrofon ist aus')));
    video.addEventListener('resize', () => video.classList.toggle('whole', (video.videoWidth > video.videoHeight) !== (video.clientWidth > video.clientHeight)));
    const text = h('span', { class: 'ellipsis' }, own ? t('Du') : name(id)), how = h('span', { class: 'call-how' }), box = h('div', { class: 'call-tile' }, video, !own && audio, avatar(id, own ? m.me.name : name(id)), h('p', { class: 'call-tag' }, text, how), sign);
    return { box, video, own, update(p, note = '') { how.textContent = own || !p ? '' : p.up ? note : p.failed ? t('Keine Verbindung') : t('Wird verbunden …'); const see = !!(p?.v && p.was && p.tracks.video); box.classList.toggle('seen', see); box.classList.toggle('away', !!p?.was && !p.up); attach(video, see ? p.tracks.video : null); if (!own) attach(audio, p?.tracks.audio ?? null); sign.hidden = !p?.was || p.a; } };
  }

  // --- Der Bildschirm ---
  function build() {
    const front = h('header', { class: 'call-head' }), stage = h('div', { class: 'call-stage' }), me = h('video', { class: 'call-me', autoplay: true, playsInline: true, muted: true, 'aria-label': t('Dein Bild') });
    const title = h('h1', { class: 'ellipsis', id: 'call-name', tabIndex: -1, autofocus: true }), line = h('p', { class: 'call-line' }), say = h('p', { class: 'visually-hidden', role: 'status' }), keys = h('div', { class: 'call-keys', role: 'group', 'aria-label': t('Anruf') });
    const small = iconBtn('down', t('Anruf verkleinern'), () => el.close()), more = iconBtn('info', t('Verbindungsdaten'), () => inform(!info), { 'aria-pressed': 'false' });
    el = h('dialog', { class: 'call', 'aria-labelledby': 'call-name' }, stage, front, me, say, keys);
    front.append(small, h('div', { class: 'grow' }, title, line), more);
    el.addEventListener('close', () => draw());
    document.body.append(el);
    Object.assign(el, { stage, front, me, more, titleEl: title, line, say, keys, sig: '' });
  }
  /** Latenz und Datenraten ein- und ausblenden */
  function inform(on) {
    const { meter } = phone().view() ?? {};
    if (on && meter) { info = infoStrip({ meter, people: () => phone().view()?.people ?? [], stage: { screen: el, head: el.front, keys: el.keys, me: el.me, tile: () => el.stage.firstElementChild } }); el.insertBefore(info.el, el.say); } else if (info) { info.end(); info = null; }
    el.more.setAttribute('aria-pressed', String(!!info)); el.classList.toggle('informed', !!info); draw();
  }
  const key = (sign, label, run, { on, kind = '', text } = {}) => h('button', { type: 'button', class: `call-key ${kind}`, 'data-key': sign, 'aria-label': label, title: label, ...(on !== undefined && { 'aria-pressed': String(on) }), onclick: run }, h('span', { class: 'call-round' }, icon(sign)), text && h('span', { class: 'call-word' }, text));
  const accept = video => guard(async () => {
    if (phone().view()?.state !== 'ring') return;
    const { problem, ...media } = await openMedia(video);
    await m.acceptCall(media);
    if (problem) toast(t(problem), 5000);
  });
  const hangup = () => { quit = true; phone().hangup(); };
  const camera = guard(async () => { if (phone().view().media.video) return phone().use('video', null); facing = 'user'; phone().use('video', await openCamera(facing)); });
  /** Handys geben oft nur eine Kamera auf einmal her: erst die alte aus, dann die neue an. */
  const flip = guard(async () => { const next = facing === 'user' ? 'environment' : 'user'; phone().use('video', null); try { phone().use('video', await openCamera(next)); facing = next; } catch (e) { phone().use('video', await openCamera(facing)); throw e; } });
  let many = 0; const count = () => cameras().then(n => { if (n !== many) { many = n; draw(); } });

  const status = v => {
    const p = v.people.find(x => x.up) ?? v.people[0];
    if (v.state === 'link' && v.since) return t('Verbindung wird wiederhergestellt …');
    return v.state === 'ring' ? `${v.group ? `${name(v.from)} · ` : ''}${v.video ? t('Videoanruf') : t('Sprachanruf')}` : v.state === 'call' ? v.there ? t('Es klingelt …') : t('Wird angerufen …') : v.state === 'link' ? t('Wird verbunden …') : p && !p.up ? t('Verbindung wird wiederhergestellt …') : '';
  };
  const time = v => v.since ? fmtDuration(Math.floor((Date.now() - v.since) / 1000)) : '';

  function keysOf(v) {
    if (v.state === 'ring') return [key('hangup', t('Ablehnen'), hangup, { kind: 'no', text: t('Ablehnen') }), ...(v.video ? [true, false] : [false, true]).map((video, i) => key(video ? 'video' : 'phone', video ? t('Mit Video annehmen') : t('Nur mit Ton annehmen'), accept(video), { kind: i ? '' : 'yes', text: video ? t('Mit Video') : t('Nur Ton') }))];
    return [key(v.a ? 'mic' : 'micOff', t('Mikrofon'), () => phone().mute(phone().view().a), { on: v.a }), key(v.v ? 'video' : 'videoOff', t('Kamera'), camera, { on: v.v }),
      v.v && many > 1 && key('flip', t('Kamera wechseln'), flip), key('hangup', t('Auflegen'), hangup, { kind: 'no' })].filter(Boolean);
  }
  function draw() {
    const v = phone().view();
    if (!v || v.state === 'over') return end(v);
    if (!was) { was = v.conv; quit = paused = false; facing = 'user'; if (!el) build(); if (!el.open) el.showModal(); document.querySelectorAll('dialog[open]:not(.call)').forEach(d => d.close()); }
    const crowd = v.people.length > 1, line = status(v), people = v.people.length ? [...v.people.map(p => p.id), ...(crowd ? [m.me.pubkey] : [])] : [v.conv], me = { v: v.v, a: v.a, was: true, up: true, tracks: v.media };
    for (const [id, x] of tiles) if (!people.includes(id)) { x.box.remove(); tiles.delete(id); }
    for (const id of people) { if (!tiles.has(id)) { tiles.set(id, tile(id, id === m.me.pubkey)); el.stage.append(tiles.get(id).box); } tiles.get(id).update(id === m.me.pubkey ? me : v.people.find(p => p.id === id), info && crowd ? fmtMs(v.meter?.people.get(id)?.rtt ?? null) : ''); }
    if (crowd) el.stage.append(tiles.get(m.me.pubkey).box === el.stage.lastChild ? '' : tiles.get(m.me.pubkey).box); el.stage.dataset.count = people.length; el.classList.toggle('crowd', crowd); el.classList.toggle('named', v.group && v.people.length > 0); listen(crowd && el.open);
    el.classList.toggle('seeing', [...tiles.values()].some(x => x.box.classList.contains('seen'))); el.dataset.state = v.state;
    el.titleEl.textContent = v.state === 'ring' ? t('{name} ruft an', { name: name(v.conv) }) : name(v.conv);
    el.line.textContent = line || time(v); el.line.classList.toggle('counting', !line);
    const news = v.group && there ? [...v.people.filter(p => p.was && !there.has(p.id)).map(p => t('{name} ist dabei', { name: name(p.id) })), ...[...there].filter(id => !v.people.some(p => p.id === id)).map(id => t('{name} ist gegangen', { name: name(id) }))].join(' ') : '';
    if (v.group) there = new Set(v.people.filter(p => p.was).map(p => p.id));
    const said = news || line || (v.group && el.say.dataset.news ? el.say.textContent : t('Verbunden')); el.say.dataset.news = v.group && !line ? '1' : ''; if (el.say.textContent !== said) el.say.textContent = said;
    for (const x of Object.values(v.media)) if (x && !x.onended) x.onended = () => phone().ended(x);
    if (lens !== (v.media.video ?? null)) { lens = v.media.video ?? null; if (lens) count(); } // erst mit Zugriff nennt das Gerät alle Kameras
    attach(el.me, v.media.video ?? null); el.me.hidden = !v.media.video || crowd; tiles.get(m.me.pubkey)?.video.classList.toggle('mirror', facing === 'user'); el.me.classList.toggle('mirror', facing === 'user');
    const sig = `${v.state === 'ring'} ${v.a} ${v.v} ${many}`;
    if (sig !== el.sig) { const picked = el.sig.startsWith('true') && !sig.startsWith('true'); el.sig = sig; // nach dem Annehmen steht dort „Auflegen“, wo eben noch „Annehmen“ war
      const held = el.keys.contains(document.activeElement) && [...el.keys.children].indexOf(document.activeElement); el.keys.replaceChildren(...keysOf(v)); if (held !== false) (el.keys.children[picked ? 0 : held] ?? el.keys.lastChild).focus(); }
    el.more.classList.toggle('unready', !v.meter); info?.draw();
    // Leiste, solange der Bildschirm zu ist
    if (el.open !== bar.hidden) { bar.hidden = el.open; document.documentElement.classList.toggle('calling', !el.open); }
    if (!el.open) {
      if (!bar.firstChild) bar.append(h('button', { type: 'button', class: 'call-back', onclick: show }, icon('phone'), h('span', { class: 'grow ellipsis' }), h('span', { class: 'call-time' })), iconBtn('hangup', t('Auflegen'), hangup));
      const [, text, secs] = bar.firstChild.children; text.textContent = v.state === 'ring' ? t('{name} ruft an', { name: name(v.conv) }) : t('Zurück zum Anruf mit {name}', { name: name(v.conv) }); secs.textContent = time(v);
    }
    ring(v); keepOn(v.state !== 'ring'); clock ||= setInterval(draw, 1000);
  }
  function end(v) {
    ring(null); keepOn(false); clearInterval(clock); clock = 0;
    if (!was) return;
    info?.end(); was = ''; info = there = lens = null; listen(false);
    for (const { box } of tiles.values()) for (const x of box.querySelectorAll('video, audio')) attach(x, null);
    tiles.clear(); attach(el.me, null); const old = el; el = null; old.close(); old.remove();
    bar.hidden = true; bar.replaceChildren(); document.documentElement.classList.remove('calling');
    const text = v && !(quit && v.why === 'end') && !(quit && v.why === 'no') && farewell(v.group && v.why === 'none' ? 'alone' : v.why, name(v.conv));
    if (text) toast(text, v.why === 'path' ? 7000 : 3200);
    phone().clear();
  }
  /** Wer gerade spricht, bekommt einen Rahmen; er bleibt über kurze Pausen stehen. */
  function listen(on) {
    if (on === !!ears) return;
    clearInterval(ears); ears = on && setInterval(() => { const now = Date.now(); for (const [id, level] of phone().levels()) { const x = tiles.get(id); if (!x) continue; if (level > .02) x.loud = now; x.box.classList.toggle('talks', now - (x.loud ?? 0) < 700); } }, 200);
  }
  function show() { if (el && !el.open) { el.showModal(); draw(); } }
  ui = { show };

  // --- Klingeln, Bildschirm anlassen ---
  /** Unsichtbar klingelt in der Hülle deren Meldung (notices.js). Stummgeschaltete zeigen sich nur. */
  function ring(v) {
    const want = v?.state === 'call' && v.there ? 'wait' : v?.state === 'ring' && !m.isMuted(v.conv) && !(native && !native.visible) ? 'ring' : '';
    if (want === sound) { if (want === 'ring' && beat++ % 3 === 0) navigator.vibrate?.([400, 250, 400]); return; }
    tone?.(); tone = null; if (sound === 'ring') navigator.vibrate?.(0); sound = want; beat = 0;
    if (want) Promise.resolve(want === 'ring' && native?.quiet().catch(() => false)).then(quiet => { if (!quiet && sound === want && !tone) tone = play(want); });
  }
  function keepOn(on) {
    if (native && on !== talking) { talking = on; native.calling(on).catch(() => {}); }
    if (on === !!lock) return;
    if (on) { const mine = lock = { free() {} }; const hold = () => navigator.wakeLock?.request('screen').then(w => { if (lock === mine) mine.free = () => w.release(); else w.release(); }, () => {}); hold(); mine.again = () => { if (!document.hidden) hold(); }; document.addEventListener('visibilitychange', mine.again); } else { document.removeEventListener('visibilitychange', lock.again); lock.free(); lock = null; }
  }

  m.addEventListener('change', ({ detail: { type } }) => { if (type === 'call' || (type === 'contacts' && was)) draw(); });
  native?.on('visible', ({ on }) => {
    if (!was) return;
    draw();
    // Unsichtbar bekommt eine App unter Android kein Kamerabild. Lieber sauber aus und beim Zurückkommen wieder an
    const v = phone().view();
    if (!native.staysAwake || !v || !['call', 'link', 'on'].includes(v.state)) return;
    if (!on && v.media.video) { paused = true; phone().use('video', null); } else if (on && paused) { paused = false; if (!v.media.video) openCamera(facing).then(track => phone().use('video', track), e => toast(t(e.message))); }
  });
  addEventListener('hashchange', () => { if (el?.open && phone().view()?.state !== 'ring') el.close(); });
  addEventListener('online', () => phone().refresh()); addEventListener('pagehide', () => phone().close());
  navigator.mediaDevices?.addEventListener?.('devicechange', () => was && count());
}
