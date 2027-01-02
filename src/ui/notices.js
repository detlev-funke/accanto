// Notifications of the native shell: messages, waves, contact exchange, new people nearby. Only when nobody is looking.
import { cut, log } from '../core/trace.js';
import { callText, menuSheet, preview, toast } from './dom.js';
import { date, list, t } from './lang.js';
import { areaNames } from './fire.js';
import { interestName } from './names.js';
import { covered, secret } from './lock.js';
import { guard } from './parts.js';
import { meetupLine, taskLine } from './lines.js';
import { askText } from './rescue.js';

const NEARBY = 'feuer', RINGING = 'anruf', LOOK = 5000, RELEASE = 20_000, AGAIN = 10 * 60; // every ten minutes at most; anyone who only flashes up briefly does not count
const HOUR = 3600, FOREVER = 9_999_999_999;

export function startNotices(ctx, native, up) {
  const { m } = ctx, { tag, link, label } = ctx.outside, looking = () => native.visible && !document.hidden, name = id => m.displayName(id);
  /** Without text it only says who something came from. game: nothing but invites and moves is waiting in this chat, which gets a symbol of its own. */
  const held = new Map(); // came in during quiet times: conversation → the last notification, shown afterwards if it is still unread
  const tell = (conv, title, text, plain, still, silent, path = `chat/${conv}`, game = false, kind = m.isContact(conv) ? 'messages' : 'others', urgent = null, called = false, lasting = false) => {
    if (!m.settings.notes || (m.isMuted(conv) && !called)) return;
    if (m.hushed() && !urgent) return void held.set(conv, [conv, title, text, plain, still, silent, path, game, kind, null, called, lasting]);
    native.notify(tag(conv), label(title), m.settings.noteText && !secret(ctx, conv) ? text : plain, link(path), still, silent, game, kind, urgent && { label: t('Can’t right now'), key: link(urgent) }).catch(() => {});
  };
  const release = () => {
    if (!held.size || m.hushed()) return;
    const all = [...held.values()]; held.clear(); if (looking()) return;
    all.filter(([conv, , , , , , , , , , , lasting]) => lasting || m.conversation(conv)?.unread).forEach((x, i) => { if (i) x[4] = true; tell(...x); }); // sounds only once
  };
  setInterval(release, RELEASE).unref?.(); m.addEventListener('change', ({ detail: { type } }) => { if (type === 'state' || type === 'settings') release(); });
  // Deleted or taken back: the text should no longer be in the notification either.
  const rung = new Map(); // game → the move already reported
  const shownText = new Map(); // Conversation → message whose text is shown there
  const takeBack = ({ id, conv: at, mine }, conv) => {
    if (mine || looking()) return;
    if (!conv?.unread) held.delete(at); else if (held.has(at)) held.get(at)[2] = held.get(at)[3];
    if (!conv?.unread) { shownText.delete(at); native.clear(tag(at)).catch(() => {}); } else if (shownText.get(at) === id) { shownText.delete(at); tell(at, conv.name, t('New message'), t('New message'), true, false, undefined, conv.onlyGames, conv.onlyGames ? 'games' : undefined); }
  };
  // Read here or on another of the user's own devices: nothing is waiting there any more.
  m.addEventListener('change', async ({ detail: { type, conv } }) => {
    if (type !== 'read') return;
    await up;
    if (!m.conversation(conv)?.unread) { shownText.delete(conv); native.clear(tag(conv)).catch(() => {}); }
  });
  m.addEventListener('change', async ({ detail: { type, message: msg, isNew, late } }) => {
    if (type !== 'message' || late || msg.type === 'call') return; // late: passed on later by one of the user's own devices
    await up; // before that it is unclear whether anyone is looking
    const conv = m.conversation(msg.conv);
    if (msg.gone || msg.deleted) return takeBack(msg, conv);
    if (!msg.unread || looking() || !(isNew || msg.game) || !conv?.accepted) return;
    log('Notice', () => `for ${cut(msg.id)}${conv.muted ? ', muted' : ''}`);
    const game = msg.type === 'game' ? msg.id : msg.play, g = game && m.game(game);
    if (g && msg.type === 'game' && g.id !== msg.id) return; // both wanted another round at once: the other invite counts
    const moved = g && msg.type === 'game' && !isNew && g.moves.length, last = moved && g.news?.id; // what is added to the same move later is no news
    if (moved && !last) return;
    if (last) { if (rung.get(g.id) === last) return; rung.set(g.id, last); }
    const n = m.together(msg.id).length; // several images at once: one notification that keeps count instead of ringing for each
    // A move, an invite or something written in a game leads right into it
    const urgent = msg.through && m.hushed(), text = m.calls(msg) ? t('{name} mentioned you: {text}', { name: name(msg.from), text: preview(msg, m) }) : `${conv.group ? `${name(msg.from)}: ` : ''}${preview(msg, m, n)}`;
    if (!urgent && held.has(msg.conv) && m.message(shownText.get(msg.conv))?.ts > msg.ts) return; // overtaken on the way: after the quiet time the newest one counts
    shownText.set(msg.conv, msg.id); tell(msg.conv, conv.name, urgent ? t('Urgent: {text}', { text }) : text, urgent ? t('Urgent message') : t('New message'), n > 1, msg.silent, g ? `game/${g.id}` : undefined, conv.onlyGames, msg.type === 'game' ? 'games' : undefined, urgent ? msg.id : null, m.calls(msg, true)); // whoever is meant by name hears it even in a muted group
  });
  m.addEventListener('change', async ({ detail: { type, message: msg } }) => {
    if (type !== 'assigned') return; await up; if (looking()) return;
    const text = taskLine(msg, m); tell(msg.conv, m.conversation(msg.conv)?.name ?? name(msg.conv), text, t('New task'), false, false, `chat/${msg.conv}/m/${msg.id}`);
  });
  // A meetup has been settled, moved or called off. Nothing counts as unread because of it, so after quiet times it is still told.
  m.addEventListener('change', async ({ detail: { type, message: msg } }) => {
    if (type !== 'rescheduled') return; await up; if (looking()) return;
    tell(msg.conv, m.conversation(msg.conv)?.name ?? name(msg.conv), meetupLine(msg, m), t('Meetup'), false, false, `meetup/${msg.id}`, false, undefined, null, false, true);
  });
  // Calls: it rings as long as the invite is valid; after that at most “Missed call” remains.
  let rings = '', told = new Set();
  const room = conv => m.conversation(conv)?.name ?? name(conv);
  const missed = msg => {
    if (!msg?.unread || msg.gone || told.has(msg.id) || looking()) return;
    const { title, missed } = callText(msg, m);
    if (!missed) return;
    told.add(msg.id); tell(msg.conv, room(msg.conv), title, title);
  };
  const ring = async () => {
    const v = m.me && m.phone.view(), id = v?.state === 'ring' && !m.isMuted(v.conv) && m.settings.notes && !m.hushed() ? v.id : '';
    await up;
    const here = looking() || native.visible && covered(); // locked, but the page is there to ring itself
    if (id && id !== rings && !here) { rings = id; log('Notice', () => `Call ${cut(id)}`); native.ring(RINGING, label(room(v.conv)), `${v.group ? `${name(v.from)}: ` : ''}${v.video ? t('Video call') : t('Voice call')}`, link(`chat/${v.conv}`)).catch(() => {}); }
    else if (rings && (!id || here)) { rings = ''; native.clear(RINGING).catch(() => {}); }
  };
  native.on('visible', ring);
  m.addEventListener('change', async ({ detail: { type, message: msg, isNew, late } }) => {
    if (type === 'call') { ring(); const v = m.phone.view(); if (v?.why === 'missed') { await up; missed(m.message(v.id)); } }
    if (type === 'message' && !late && msg.type === 'call' && (msg.call?.how || (isNew && Date.now() / 1000 - msg.ts > 50))) { await up; missed(msg); }
  });
  m.addEventListener('change', ({ detail: e }) => {
    if (e.type === 'sparked' && !looking()) { const text = t('{name} waved to you too.', { name: name(e.conv) }); tell(e.conv, t('You found each other'), text, text, false, false, undefined, false, 'others'); }
    if (e.type === 'swap' && !looking()) { const text = t('{name} would like to exchange Nostr contacts. Then you can also message each other over the internet.', { name: name(e.conv) }); tell(e.conv, name(e.conv), text, text, false, false, undefined, false, 'others'); }
    if (e.type === 'rescue' && e.what === 'ask' && !looking()) { const text = askText(m, e.conv); tell(e.conv, name(e.conv), text, text, false, false, undefined, false, 'others'); }
    if (e.type === 'rescue' && e.what === 'try' && e.isNew && !looking()) { const text = t('Someone wants to get your key back. Is that you?'); tell(e.conv, 'Accanto', text, text, false, false, '', false, 'others', null, true, true); } // even if this friend is muted
  });
  // New people nearby: only exists while you are visible yourself
  const known = new Set(); let shown = false, last = 0, candidates = new Set();
  const clear = () => { if (shown) { shown = false; native.clear(NEARBY).catch(() => {}); } };
  native.on('visible', e => { if (e.on) clear(); });
  setInterval(() => {
    const { on, people } = m.fire(), here = people.filter(p => !p.contact);
    if (!on) { known.clear(); return clear(); }
    if (looking()) { for (const p of here) known.add(p.id); candidates = new Set(); return; }
    if (shown && !here.length) clear(); // all gone again
    const fresh = here.filter(p => !known.has(p.id) && candidates.has(p.id)); // seen twice in a row
    candidates = new Set(here.map(p => p.id));
    if (!fresh.length || !m.settings.notes || m.hushed() || !m.settings.noteNew || Date.now() / 1000 - last < AGAIN) return;
    for (const p of here) known.add(p.id);
    last = Date.now() / 1000; shown = true;
    const topics = [...new Set(fresh.flatMap(p => [...p.topics.filter(x => x.both).map(interestName), ...p.areas.map(a => areaNames([a]))]))].slice(0, 3);
    log('Notice', `new nearby: ${fresh.length}`);
    native.notify(NEARBY, t('Someone new is nearby'), m.settings.noteText && topics.length ? t('You have this in common: {topics}', { topics: list(topics) }) : t('Take a look and wave if you like.'), '', false, false, false, 'nearby').catch(() => {});
  }, LOOK);
}

// --- Muting: applies on all of the user's own devices, the other side does not notice ---
const until = ts => ts >= FOREVER ? t('Muted') : t('Muted until {time}', { time: date(ts, ts - Date.now() / 1000 < 20 * HOUR ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) });
export function muteItem({ m }, id, done) {
  const now = m.mutedUntil(id), set = seconds => guard(async () => { await m.mute(id, seconds && (seconds === FOREVER ? FOREVER : Math.floor(Date.now() / 1000) + seconds)); done?.(); toast(seconds ? until(m.mutedUntil(id)) : t('No longer muted')); });
  return { icon: now ? 'bell' : 'mute', label: now ? t('Unmute') : t('Mute'), hint: now ? until(now) : t('Messages arrive but don’t notify you.'), run: now ? set(0) : () => menuSheet([[HOUR, t('1 hour')], [8 * HOUR, t('8 hours')], [7 * 24 * HOUR, t('1 week')], [FOREVER, t('Until I change it back')]].map(([s, label]) => ({ icon: 'mute', label, run: set(s) })), { title: t('Mute') }) };
}
