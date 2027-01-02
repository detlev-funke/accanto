// A message as a bubble. Gets a “view” from the chat screen:
// { ctx, m, tag, play, group, query, plain: Set, observe(el, fn), onSight(el, fn), openTag, jump, actions, viewImage, mediaNode(msg, build) }
import { plainText } from '../core/markdown.js';
import { tagsIn } from '../core/messenger.js';
import { isEmojiOnly } from '../core/text.js';
import { formatted } from './formatted.js';
import { fmtDay, fmtTime, h, hueVar, icon, iconBtn, toast } from './dom.js';
import { audioNode, fileNode, imageNode } from './bubble-media.js';
import { callCard } from './call.js';
import { isThere } from './files.js';
import { findCard } from './find.js';
import { gameCard, titled } from './game.js';
import { t, tk } from './lang.js';
import { interestName } from './names.js';
import { guard } from './parts.js';
import { richText } from './richtext.js';
import { saidNode } from './said.js';
import { glowOnSight } from './glow.js';
import { lightThrough } from './light.js';
import { applyStyle, isCryptic, isGlowing } from './style.js';
import { dressLetters } from './letters.js';
import { expenseCard } from './expenses.js';
import { expenseLine, meetupLine, pollLine, taskLine } from './lines.js';
import { meetupCard } from './meetups.js';
import { pollCard, pollText } from './poll.js';
import { translation } from './translate.js';
import { taskCard } from './tasks.js';
import { moodName, moodTip, moodWord } from './mood.js';

const TYPE = { image: ['image', tk('Photo')], audio: ['mic', tk('Voice message')], file: ['file', tk('File')], game: ['game', tk('Game')], find: ['find', tk('Live location')], call: ['phone', tk('Call')], poll: ['poll', tk('Poll')], task: ['tasks', tk('Task')], meetup: ['meetup', tk('Meetup')], expense: ['expense', tk('Expense')] };
/** Short version for quote and reply bar. */
export function summary(msg) {
  if (!msg) return h('span', {}, t('Message not available'));
  if (msg.deleted) return h('span', {}, t('Message deleted'));
  const [sign, label] = TYPE[msg.type] ?? [];
  return h('span', {}, sign && icon(sign), sign ? msg.type === 'poll' ? pollLine(msg) : msg.type === 'task' ? taskLine(msg) : msg.type === 'meetup' ? meetupLine(msg) : msg.type === 'expense' ? expenseLine(msg) : msg.type === 'file' && msg.file.name || t(label) : (msg.md ? plainText(msg.text) : msg.text).slice(0, 300));
}

export const forwardedNote = () => h('p', { class: 'msg-forwarded' }, icon('forward'), t('Forwarded'));
/** What goes on the list as a to-do: the text, for a voice message the recognised text, otherwise the name. */
export function todoText(msg, m) {
  if (msg.type === 'poll') return pollText(msg, m); if (msg.type === 'meetup') return meetupLine(msg, m); if (msg.type === 'expense') return expenseLine(msg, m);
  return (['text', 'task'].includes(msg.type) ? msg.md ? plainText(msg.text) : msg.text : msg.said || (msg.type === 'file' && msg.file.name) || (msg.type === 'game' && m.game(msg.id) && t(m.game(msg.id).engine.title))) || t(TYPE[msg.type][1]);
}
export const signOf = msg => TYPE[msg.type]?.[0];

/** Is the message currently shown without style? Can be toggled individually, relative to the general setting. */
export const isPlain = (view, msg) => view.m.settings.plainStyles !== view.plain.has(msg.id);

/** going: the message above comes from the same game, its sign is already there */
export function bubble(msg, view, { first, last, going }) {
  const { m } = view, name = m.author(msg);
  const jumbo = msg.type === 'text' && !msg.deleted && !msg.replyTo && !msg.about && isEmojiOnly(msg.text);
  const inline = tagsIn(msg);
  const threads = msg.deleted ? [] : msg.tags.filter(tag => tag !== view.tag && !inline.includes(tag) && !msg.tags.some(x => x.startsWith(`${tag}/`)));
  const styled = msg.style && !msg.deleted && !jumbo, plain = isPlain(view, msg);
  const cards = msg.deleted ? [] : linkCards(msg.links);
  const reactions = reactionRow(msg, view);
  const told = translation(view.ctx, msg, view);
  const body = msg.deleted ? h('p', { class: 'msg-gone' }, icon('trash'), t('Message deleted')) : content(msg, view, plain);

  const box = h('div', { class: `bubble ${msg.mine ? 'own' : 'other'} ${isThere(msg) ? `type-${msg.type}` : ''} ${jumbo ? 'jumbo' : ''} ${m.calls(msg) && !msg.deleted ? 'called' : ''}` },
    view.group && !msg.mine && first && h('button', { type: 'button', class: 'msg-name', vars: hueVar(msg.from), disabled: !!msg.who, onclick: () => view.ctx.go(`contact/${msg.from}`) }, name),
    msg.pin === 'decision' && h('span', { class: 'decision-note' }, icon('flag'), t('Decision')),
    msg.urgent && !msg.deleted && h('span', { class: 'urgent-note' }, icon('warn'), t('Urgent')),
    threadChips(threads, view, !msg.deleted && !going && msg.play),
    msg.forwarded && !msg.deleted && forwardedNote(),
    msg.replyTo && !msg.deleted && quote(m.message(msg.replyTo), msg, view),
    msg.about && loveNote(msg, view),
    body, told, cards, m.canRefuse(msg) && refuseButton(msg, view), meta(msg, view, styled, plain));
  // The time sits in the last line of text when the text ends the bubble; data-time keeps the room for it free (chat.css).
  if (msg.type === 'text' && !msg.deleted && !msg.md && !cards.length && !m.canRefuse(msg) && !jumbo && !msg.diary && !told?.matches('.told') && !(styled && msg.style.id === 'herzlich')) { box.classList.add('tail'); box.querySelector('.msg-text').dataset.time = fmtTime(msg.ts); }
  if (msg.silent && !msg.deleted) box.classList.add('hushed'); // the mark next to the time needs space
  if (msg.air === 2 && !msg.deleted) box.classList.add('passed'); // this one too
  if (msg.type === 'text' && !msg.deleted && !plain) moodTip(box, msg.style, { tap: false });
  if (styled && !plain) { applyStyle(box, msg.style); if (msg.type === 'text') dressLetters(box.querySelector('.msg-text'), msg.style); }
  const ring = styled && !plain && msg.style.paper === 'ring';
  if (ring) box.append(h('span', { class: 'rim', 'aria-hidden': 'true' })); // gold border, see glow.css
  const light = ring ? lightThrough(box) : null;
  if (styled && !plain && isGlowing(msg.style)) glowOnSight(box, msg.id, view.onSight, light);

  return h('div', { class: `msg ${msg.mine ? 'own' : 'other'} ${first ? 'first' : ''} ${last ? 'last' : ''}`, 'data-id': msg.id, role: 'article', 'aria-label': `${msg.mine ? t('You') : name}, ${msg.deleted || !moodName(msg.style) ? '' : `${moodName(msg.style)}, `}${fmtDay(msg.ts)} ${fmtTime(msg.ts)}` },
    h('span', { class: 'swipe-hint' }, icon('reply')),
    h('div', { class: 'msg-line' }, box, view.around(msg), iconBtn('more', t('More about this message'), () => view.actions(msg), { class: 'icon-btn msg-more' })),
    reactions);
}

const refuseButton = (msg, { m }) => h('button', { type: 'button', class: 'btn small refuse', onclick: guard(() => m.refuse(msg.id, t('Can’t right now'))) }, t('Can’t right now'));
/** play: written during this game; tapping leads there */
export function threadChips(tags, view, play) {
  const it = play && view.m.game(play), g = it && it.id !== view.play && it;
  return (tags.length > 0 || g) && h('div', { class: 'msg-threads' }, g && h('button', { type: 'button', class: 'msg-thread msg-play', 'aria-label': titled(view.m, g), onclick: () => view.ctx.go(`game/${g.id}`) }, icon('game'), t(g.engine.title)), tags.map(tag => h('button', { type: 'button', class: 'msg-thread', 'aria-label': t('Open thread {tag}', { tag }), onclick: () => view.openTag(tag) }, `#${tag}`)));
}

function content(msg, view, plain) {
  if (msg.type === 'text') return h('div', { class: 'msg-text' }, plain && moodWord(msg.style), (msg.md ? formatted : richText)(msg.text, { query: view.query, onTag: view.openTag, people: msg.at }), msg.diary && h('button', { type: 'button', class: 'btn primary to-diary', onclick: () => view.ctx.go('diary/neu') }, icon('diary'), t('Write in the diary')));
  if (msg.type === 'game') return gameCard(msg, view);
  if (msg.type === 'find') return findCard(msg, view);
  if (msg.type === 'call') return callCard(msg, view);
  if (msg.type === 'poll') return pollCard(msg, view);
  if (msg.type === 'task') return taskCard(msg, view);
  if (msg.type === 'meetup') return meetupCard(msg, view);
  if (msg.type === 'expense') return expenseCard(msg, view);
  if (!isThere(msg)) return h('p', { class: 'msg-gone' }, icon(signOf(msg)), h('span', {}, msg.file.name || t(TYPE[msg.type][1]), h('span', { class: 'block small' }, t('Not on this device'))));
  const media = view.mediaNode(msg, () => ({ image: imageNode, audio: audioNode, file: fileNode })[msg.type](msg, view));
  return msg.type === 'audio' ? [media, saidNode(msg, view)] : media;
}

/** Reference to an entry from “What I love”. Tapping leads to the list it comes from. */
export const loveNote = ({ about, mine, conv }, view) => h('button', { type: 'button', class: 'love-note', onclick: () => view.ctx.go(mine && !view.group ? `contact/${conv}` : 'favorites') }, icon('star'), h('span', { class: 'grow' }, h('b', {}, about.title), h('span', { class: 'block small' }, interestName(about.topic))));
export function quote(original, msg, view) {
  const known = original && !original.deleted;
  return h('button', { type: 'button', class: 'quote', disabled: !original, vars: original ? hueVar(original.from) : {}, 'aria-label': original ? t('Go to the original message') : null, onclick: () => view.jump(msg.replyTo) },
    known && h('b', {}, original.mine ? t('You') : view.m.author(original)), summary(original));
}

// Show only the address: loading a preview would reveal your IP to the site.
function linkCards(links) {
  return links.slice(0, 3).map(href => {
    const url = new URL(href), path = `${url.pathname}${url.search}`.replace(/\/$/, '');
    return h('a', { class: 'link-card', href, target: '_blank', rel: 'noopener noreferrer' }, icon('link'),
      h('span', { class: 'grow' }, h('b', {}, url.hostname.replace(/^www\./, '')), path && h('span', { class: 'ellipsis' }, path)));
  });
}

export function meta(msg, view, styled, plain) {
  const el = h('div', { class: 'meta' },
    // Not everyone reads Sütterlin or Tengwar: the way to plain text is right at the message.
    styled && isCryptic(msg.style) && h('button', { type: 'button', class: 'meta-btn', onclick: () => view.togglePlain(msg) }, plain ? t('Show style') : t('Read plainly')),
    msg.silent && !msg.deleted && icon('mute', t('Silent')), msg.air === 2 && !msg.deleted && icon('near', t('Passed on over Bluetooth')),
    msg.editedAt && !msg.deleted && h('span', {}, t('edited')),
    h('time', {}, fmtTime(msg.ts)));
  if (msg.mine && !msg.deleted && !msg.took) {
    if (msg.status === 'failed') el.append(h('button', { type: 'button', class: 'meta-btn failed', onclick: () => { view.m.retry(); toast(t('Sending again')); } }, icon('warn'), t('Send again')));
    else el.append(tick(msg, view.m));
  }
  return el;
}

/** Who has the message? In groups, what counts is what holds for everyone. */
export function reached(msg, m) {
  const { peers = [] } = m.conversation(msg.conv) ?? {}, level = p => Math.min(m.readUpTo(msg, p) ? 2 : msg.got?.[p] ?? 0, m.settings.receipts ? 2 : 1);
  return { peers, level, all: peers.length && msg.conv !== m.me.pubkey ? Math.min(...peers.map(level)) : 0 };
}
/** Sending, sent, delivered or read */
export function tick(msg, m, { all } = reached(msg, m)) {
  if (msg.status === 'pending') return msg.porters ? icon('near', t('On its way with phones nearby')) : icon('clock', t('Sending'));
  const el = all ? icon('checks', all > 1 ? t('Read') : t('Delivered')) : icon('check', t('Sent'));
  if (all > 1) el.classList.add('read');
  return el;
}

function reactionRow(msg, view) {
  const byEmoji = new Map(), me = view.m.me.pubkey;
  for (const [who, emoji] of Object.entries(msg.reactions)) byEmoji.set(emoji, [...(byEmoji.get(emoji) ?? []), who]);
  if (!byEmoji.size) return null;
  return h('div', { class: 'reactions' }, [...byEmoji].map(([emoji, who]) => {
    const mine = who.includes(me), names = who.map(p => p === me ? t('You') : view.m.displayName(p)).join(', ');
    return h('button', { type: 'button', class: 'reaction', 'aria-pressed': String(mine), 'aria-label': t('{emoji} from {names}', { emoji, names }), title: names, onclick: () => view.m.react(msg.id, mine ? null : emoji).catch(e => toast(t(e.message))) },
      emoji, who.length > 1 && h('span', {}, who.length));
  }));
}
