// Eine Nachricht als Blase. Bekommt eine „view“ vom Chat-Bildschirm:
// { ctx, m, tag, group, query, plain: Set, observe(el, fn), onSight(el, fn), openTag, jump, actions, viewImage, mediaNode(msg, build) }
import { extractTags, isEmojiOnly } from '../core/text.js';
import { fmtDay, fmtTime, h, hueVar, icon, iconBtn, toast } from './dom.js';
import { audioNode, fileNode, imageNode } from './bubble-media.js';
import { callCard } from './call.js';
import { findCard } from './find.js';
import { gameCard } from './game.js';
import { t, tk } from './lang.js';
import { interestName } from './names.js';
import { richText } from './richtext.js';
import { saidNode } from './said.js';
import { glowOnSight } from './glow.js';
import { lightThrough } from './light.js';
import { applyStyle, isCryptic, isGlowing } from './style.js';
import { dressLetters } from './letters.js';
import { moodName, moodTip, moodWord } from './mood.js';

const TYPE = { image: ['image', tk('Bild')], audio: ['mic', tk('Sprachnachricht')], file: ['file', tk('Datei')], game: ['game', tk('Spiel')], find: ['find', tk('Live-Standort')], call: ['phone', tk('Anruf')] };
/** Kurzfassung für Zitat und Antwortleiste. */
export function summary(msg) {
  if (!msg) return h('span', {}, t('Nachricht nicht verfügbar'));
  if (msg.deleted) return h('span', {}, t('Nachricht gelöscht'));
  const [sign, label] = TYPE[msg.type] ?? [];
  return h('span', {}, sign && icon(sign), sign ? msg.type === 'file' && msg.file.name || t(label) : msg.text.slice(0, 300));
}

/** Wird die Nachricht gerade ohne Stil gezeigt? Einzeln umschaltbar, gegenüber der allgemeinen Einstellung. */
export const isPlain = (view, msg) => view.m.settings.plainStyles !== view.plain.has(msg.id);

export function bubble(msg, view, { first, last }) {
  const { m } = view, name = m.displayName(msg.from);
  const jumbo = msg.type === 'text' && !msg.deleted && !msg.replyTo && !msg.about && isEmojiOnly(msg.text);
  const inline = msg.type === 'text' ? extractTags(msg.text) : [];
  const threads = msg.deleted ? [] : msg.tags.filter(tag => tag !== view.tag && !inline.includes(tag) && !msg.tags.some(x => x.startsWith(`${tag}/`)));
  const styled = msg.style && !msg.deleted && !jumbo, plain = isPlain(view, msg);
  const cards = msg.deleted ? [] : linkCards(msg.links);
  const reactions = reactionRow(msg, view);
  const body = msg.deleted ? h('p', { class: 'msg-gone' }, icon('trash'), t('Nachricht gelöscht')) : content(msg, view, plain);

  const box = h('div', { class: `bubble ${msg.mine ? 'own' : 'other'} type-${msg.type} ${jumbo ? 'jumbo' : ''}` },
    view.group && !msg.mine && first && h('button', { type: 'button', class: 'msg-name', vars: hueVar(msg.from), onclick: () => view.ctx.go(`contact/${msg.from}`) }, name),
    threadChips(threads, view),
    msg.replyTo && !msg.deleted && quote(m.message(msg.replyTo), msg, view),
    msg.about && loveNote(msg, view),
    body, cards, meta(msg, view, styled, plain));
  // Uhrzeit sitzt in der letzten Textzeile, wenn der Text die Blase abschließt.
  if (msg.type === 'text' && !msg.deleted && !cards.length && !jumbo && !msg.diary && !(styled && msg.style.id === 'herzlich')) box.classList.add('tail');
  if (msg.silent && !msg.deleted) box.classList.add('hushed'); // das Zeichen neben der Uhrzeit braucht Platz
  if (msg.type === 'text' && !msg.deleted && !plain) moodTip(box, msg.style);
  if (styled && !plain) { applyStyle(box, msg.style); if (msg.type === 'text') dressLetters(box.querySelector('.msg-text'), msg.style); }
  const ring = styled && !plain && msg.style.paper === 'ring';
  if (ring) box.append(h('span', { class: 'rim', 'aria-hidden': 'true' })); // Goldrand, siehe glow.css
  const light = ring ? lightThrough(box) : null;
  if (styled && !plain && isGlowing(msg.style)) glowOnSight(box, msg.id, view.onSight, light);

  return h('div', { class: `msg ${msg.mine ? 'own' : 'other'} ${first ? 'first' : ''} ${last ? 'last' : ''}`, 'data-id': msg.id, role: 'article', 'aria-label': `${msg.mine ? t('Du') : name}, ${msg.deleted || !moodName(msg.style) ? '' : `${moodName(msg.style)}, `}${fmtDay(msg.ts)} ${fmtTime(msg.ts)}` },
    h('span', { class: 'swipe-hint' }, icon('reply')),
    h('div', { class: 'msg-line' }, box, iconBtn('more', t('Mehr zu dieser Nachricht'), () => view.actions(msg), { class: 'icon-btn msg-more' })),
    reactions);
}

export const threadChips = (tags, view) => tags.length > 0 && h('div', { class: 'msg-threads' }, tags.map(tag => h('button', { type: 'button', class: 'msg-thread', 'aria-label': t('Thread {tag} öffnen', { tag }), onclick: () => view.openTag(tag) }, `#${tag}`)));

function content(msg, view, plain) {
  if (msg.type === 'text') return h('div', { class: 'msg-text' }, plain && moodWord(msg.style), richText(msg.text, { query: view.query, onTag: view.openTag }), msg.diary && h('button', { type: 'button', class: 'btn primary to-diary', onclick: () => view.ctx.go('diary/neu') }, icon('diary'), t('Ins Tagebuch schreiben')));
  if (msg.type === 'game') return gameCard(msg, view);
  if (msg.type === 'find') return findCard(msg, view);
  if (msg.type === 'call') return callCard(msg, view);
  const media = view.mediaNode(msg, () => ({ image: imageNode, audio: audioNode, file: fileNode })[msg.type](msg, view));
  return msg.type === 'audio' ? [media, saidNode(msg, view)] : media;
}

/** Bezug auf einen Eintrag aus „Dafür brenne ich“. Antippen führt zur Liste, aus der er stammt. */
export const loveNote = ({ about, mine, conv }, view) => h('button', { type: 'button', class: 'love-note', onclick: () => view.ctx.go(mine && !view.group ? `contact/${conv}` : 'favorites') }, icon('star'), h('span', { class: 'grow' }, h('b', {}, about.title), h('span', { class: 'block small' }, interestName(about.topic))));
export function quote(original, msg, view) {
  const known = original && !original.deleted;
  return h('button', { type: 'button', class: 'quote', disabled: !original, vars: original ? hueVar(original.from) : {}, 'aria-label': original ? t('Zur beantworteten Nachricht') : null, onclick: () => view.jump(msg.replyTo) },
    known && h('b', {}, original.mine ? t('Du') : view.m.displayName(original.from)), summary(original));
}

// Nur die Adresse zeigen: Eine Vorschau zu laden, würde der Seite deine IP verraten.
function linkCards(links) {
  return links.slice(0, 3).map(href => {
    const url = new URL(href), path = `${url.pathname}${url.search}`.replace(/\/$/, '');
    return h('a', { class: 'link-card', href, target: '_blank', rel: 'noopener noreferrer' }, icon('link'),
      h('span', { class: 'grow' }, h('b', {}, url.hostname.replace(/^www\./, '')), path && h('span', { class: 'ellipsis' }, path)));
  });
}

export function meta(msg, view, styled, plain) {
  const el = h('div', { class: 'meta' },
    // Nicht jeder liest Sütterlin oder Tengwar: der Weg zur Klarschrift steht direkt an der Nachricht.
    styled && isCryptic(msg.style) && h('button', { type: 'button', class: 'meta-btn', onclick: () => view.togglePlain(msg) }, plain ? t('Im Stil zeigen') : t('Klar lesen')),
    msg.silent && !msg.deleted && icon('mute', t('Lautlos')),
    msg.editedAt && !msg.deleted && h('span', {}, t('bearbeitet')),
    h('time', {}, fmtTime(msg.ts)));
  if (msg.mine && !msg.deleted) {
    if (msg.status === 'failed') el.append(h('button', { type: 'button', class: 'meta-btn failed', onclick: () => { view.m.retry(); toast(t('Wird noch einmal gesendet')); } }, icon('warn'), t('Erneut senden')));
    else el.append(tick(msg, view));
  }
  return el;
}

/** Wer hat die Nachricht? In Gruppen zählt, was für alle gilt. */
export function reached(msg, m) {
  const { peers = [] } = m.conversation(msg.conv) ?? {}, level = p => Math.min(msg.got?.[p] ?? 0, m.settings.receipts ? 2 : 1);
  return { peers, level, all: peers.length && msg.conv !== m.me.pubkey ? Math.min(...peers.map(level)) : 0 };
}
function tick(msg, { m }) {
  if (msg.status === 'pending') return icon('clock', t('Wird gesendet'));
  const { all } = reached(msg, m), el = all ? icon('checks', all > 1 ? t('Gelesen') : t('Angekommen')) : icon('check', t('Gesendet'));
  if (all > 1) el.classList.add('read');
  return el;
}

function reactionRow(msg, view) {
  const byEmoji = new Map(), me = view.m.me.pubkey;
  for (const [who, emoji] of Object.entries(msg.reactions)) byEmoji.set(emoji, [...(byEmoji.get(emoji) ?? []), who]);
  if (!byEmoji.size) return null;
  return h('div', { class: 'reactions' }, [...byEmoji].map(([emoji, who]) => {
    const mine = who.includes(me), names = who.map(p => p === me ? t('Du') : view.m.displayName(p)).join(', ');
    return h('button', { type: 'button', class: 'reaction', 'aria-pressed': String(mine), 'aria-label': t('{emoji} von {names}', { emoji, names }), title: names, onclick: () => view.m.react(msg.id, mine ? null : emoji).catch(e => toast(t(e.message))) },
      emoji, who.length > 1 && h('span', {}, who.length));
  }));
}
