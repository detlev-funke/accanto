// Benachrichtigungen der nativen Hülle: Nachrichten, Zuwinken, Kontakttausch, neue Leute in der Nähe. Nur, wenn niemand hinsieht.
import { cut, log } from '../core/trace.js';
import { callText, h, icon, menuSheet, preview, toast } from './dom.js';
import { date, list, t } from './lang.js';
import { areaNames } from './fire.js';
import { interestName } from './names.js';
import { guard } from './parts.js';

const NEARBY = 'feuer', RINGING = 'anruf', LOOK = 5000, AGAIN = 10 * 60; // höchstens alle zehn Minuten; wer nur kurz aufblitzt, zählt nicht
const HOUR = 3600, FOREVER = 9_999_999_999;

export function startNotices(ctx, native, up) {
  const { m } = ctx, looking = () => native.visible && !document.hidden, name = id => m.displayName(id);
  /** Ohne Text steht nur da, von wem etwas kam. */
  const tell = (conv, title, text, plain, still, silent) => {
    if (!m.settings.notes || m.isMuted(conv)) return;
    native.notify(conv, title, m.settings.noteText ? text : plain, `chat/${conv}`, still, silent).catch(() => {});
  };
  // Gelöscht oder zurückgenommen: Der Text soll auch nicht mehr in der Benachrichtigung stehen.
  const shownText = new Map(); // Gespräch → Nachricht, deren Text dort steht
  const takeBack = ({ id, conv: at, mine }, conv) => {
    if (mine || looking()) return;
    if (!conv?.unread) { shownText.delete(at); native.clear(at).catch(() => {}); } else if (shownText.get(at) === id) { shownText.delete(at); tell(at, conv.name, t('Neue Nachricht'), t('Neue Nachricht'), true); }
  };
  m.addEventListener('change', async ({ detail: { type, message: msg, isNew, late } }) => {
    if (type !== 'message' || late || msg.type === 'call') return; // late: von einem eigenen Gerät nachgereicht
    await up; // vorher ist nicht klar, ob jemand hinsieht
    const conv = m.conversation(msg.conv);
    if (msg.gone || msg.deleted) return takeBack(msg, conv);
    if (!msg.unread || looking() || !(isNew || msg.game) || !conv?.accepted) return;
    log('Meldung', () => `für ${cut(msg.id)}${conv.muted ? ', stumm' : ''}`);
    const n = m.together(msg.id).length; // mehrere Bilder auf einmal: eine Meldung, die mitzählt, statt für jedes zu klingeln
    shownText.set(msg.conv, msg.id); tell(msg.conv, conv.name, `${conv.group ? `${name(msg.from)}: ` : ''}${preview(msg, m, n)}`, t('Neue Nachricht'), n > 1, msg.silent);
  });
  // Anrufe: Es klingelt, solange die Einladung gilt; danach bleibt höchstens „Verpasster Anruf“ stehen.
  let rings = '', told = new Set();
  const room = conv => m.conversation(conv)?.name ?? name(conv);
  const missed = msg => {
    if (!msg?.unread || msg.gone || told.has(msg.id) || looking()) return;
    const { title, missed } = callText(msg, m);
    if (!missed) return;
    told.add(msg.id); tell(msg.conv, room(msg.conv), title, title);
  };
  const ring = async () => {
    const v = m.me && m.phone.view(), id = v?.state === 'ring' && !m.isMuted(v.conv) && m.settings.notes ? v.id : '';
    await up;
    if (id && id !== rings && !looking()) { rings = id; log('Meldung', () => `Anruf ${cut(id)}`); native.ring(RINGING, room(v.conv), `${v.group ? `${name(v.from)}: ` : ''}${v.video ? t('Videoanruf') : t('Sprachanruf')}`, `chat/${v.conv}`).catch(() => {}); }
    else if (rings && (!id || looking())) { rings = ''; native.clear(RINGING).catch(() => {}); }
  };
  native.on('visible', ring);
  m.addEventListener('change', async ({ detail: { type, message: msg, isNew, late } }) => {
    if (type === 'call') { ring(); const v = m.phone.view(); if (v?.why === 'missed') { await up; missed(m.message(v.id)); } }
    if (type === 'message' && !late && msg.type === 'call' && (msg.call?.how || (isNew && Date.now() / 1000 - msg.ts > 50))) { await up; missed(msg); }
  });
  m.addEventListener('change', ({ detail: e }) => {
    if (e.type === 'sparked' && !looking()) { const text = t('{name} hat dir auch zugewunken.', { name: name(e.conv) }); tell(e.conv, t('Ihr habt euch gefunden'), text, text); }
    if (e.type === 'swap' && !looking()) { const text = t('{name} möchte die Nostr-Kontakte austauschen. Dann schreibt ihr euch auch übers Internet.', { name: name(e.conv) }); tell(e.conv, name(e.conv), text, text); }
  });
  // Neue Leute in der Nähe: gibt es nur, solange man selbst sichtbar ist
  const known = new Set(); let shown = false, last = 0, candidates = new Set();
  const clear = () => { if (shown) { shown = false; native.clear(NEARBY).catch(() => {}); } };
  native.on('visible', e => { if (e.on) clear(); });
  setInterval(() => {
    const { on, people } = m.fire(), here = people.filter(p => !p.contact);
    if (!on) { known.clear(); return clear(); }
    if (looking()) { for (const p of here) known.add(p.id); candidates = new Set(); return; }
    if (shown && !here.length) clear(); // alle wieder weg
    const fresh = here.filter(p => !known.has(p.id) && candidates.has(p.id)); // zweimal nacheinander gesehen
    candidates = new Set(here.map(p => p.id));
    if (!fresh.length || !m.settings.notes || !m.settings.noteNew || Date.now() / 1000 - last < AGAIN) return;
    for (const p of here) known.add(p.id);
    last = Date.now() / 1000; shown = true;
    const topics = [...new Set(fresh.flatMap(p => [...p.topics.filter(x => x.both).map(interestName), ...p.areas.map(a => areaNames([a]))]))].slice(0, 3);
    log('Meldung', `neu in der Nähe: ${fresh.length}`);
    native.notify(NEARBY, t('Jemand Neues ist in der Nähe'), m.settings.noteText && topics.length ? t('Das verbindet euch: {topics}', { topics: list(topics) }) : t('Schau nach und wink, wenn du magst.'), '').catch(() => {});
  }, LOOK);
}

// --- Stummschalten: gilt auf allen eigenen Geräten, die andere Seite merkt nichts ---
const until = ts => ts >= FOREVER ? t('Stumm') : t('Stumm bis {time}', { time: date(ts, ts - Date.now() / 1000 < 20 * HOUR ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) });
export function muteRow({ m }, id, done) {
  const now = m.mutedUntil(id), set = seconds => guard(async () => { await m.mute(id, seconds && (seconds === FOREVER ? FOREVER : Math.floor(Date.now() / 1000) + seconds)); done?.(); toast(seconds ? until(m.mutedUntil(id)) : t('Nicht mehr stumm')); });
  return h('button', { class: 'row', onclick: now ? set(0) : () => menuSheet([[HOUR, t('1 Stunde')], [8 * HOUR, t('8 Stunden')], [7 * 24 * HOUR, t('1 Woche')], [FOREVER, t('Bis ich es wieder ändere')]].map(([s, label]) => ({ icon: 'mute', label, run: set(s) })), { title: t('Stummschalten') }) },
    icon(now ? 'bell' : 'mute'), h('span', { class: 'grow' }, now ? t('Nicht mehr stummschalten') : t('Stummschalten'), h('span', { class: 'block muted small' }, now ? until(now) : t('Nachrichten kommen an, melden sich aber nicht.'))));
}
