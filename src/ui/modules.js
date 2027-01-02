// Settings page: which parts of Accanto this profile shows.
import { h, icon, toast } from './dom.js';
import { num, t } from './lang.js';
import { live, section } from './parts.js';
import { sign } from './fire.js';
import { translator } from './translate.js';

const all = ({ platform, radio, profile, m }) => [
  [t('Meet and play'), [
    platform.native && radio && ['meet', () => sign('flame'), t('New people nearby'), t('Become visible over Bluetooth, wave, sit by the campfire.')],
    profile.kind === 'work' ? ['interests', 'star', t('Expertise'), t('What you know well, and what your contacts know well.')] : ['interests', 'star', t('Interests'), t('What you love, and what your contacts love.')],
    ['play', 'game', t('Games'), t('Chess, Pong and more, right in the chat.')]]],
  [t('Express yourself'), [
    ['style', 'style', t('Fonts and moods'), t('Give a message its own handwriting and mood.')],
    ['presence', 'clock', t('Status'), t('Tell your contacts what you’re up to: up for anything, in a meeting, on vacation.')],
    ['status', 'image', t('Status pictures'), t('Pictures your contacts can see for a while.')],
    ['live', 'live', t('Live typing'), t('Let individual contacts see what you type while you’re writing.')],
    ['format', 'code', t('Write with formatting'), t('Markdown while writing: **bold**, lists, tables, code with colours. You see a preview above the text field.')]]],
  [t('Keep things in order'), [
    ['tags', 'hash', t('Tags'), t('Threads within a chat, and an overview of all of them.')],
    ['todos', 'todo', t('To-dos'), t('Turn messages into to-dos that only you see.')],
    ['polls', 'poll', t('Polls'), t('Ask everyone in the chat something, with hidden answers if you like.')],
    ['meetups', 'meetup', t('Meetups'), t('Suggest something in the chat and see who’s coming.')],
    ['expenses', 'expense', t('Shared expenses'), t('Keep track of who paid for what, on a trip or at home, and who gets something back.')],
    ['poker', 'cards', t('Planning and decision poker'), t('Estimate and decide together: everyone picks a card face down, then all are turned over.')],
    ['tasks', 'tasks', t('Shared tasks'), t('Tasks everyone in the chat sees, with who does them and by when.')],
    ['bridges', 'link', t('Connections'), t('Keep tasks in step with awork or Jira, and let your status follow your calendar.')],
    ['pins', 'pin', t('Pins and decisions'), t('Keep important messages at the top of the chat, and see later what was decided.')],
    ['later', 'clock', t('Send later'), t('Choose when a message goes out.')],
    ['months', 'calendar', t('History by month'), t('Look back at what happened when.')],
    ['place', 'find', t('Live location'), t('Show where you are for a while.')]]],
  [t('Just for me'), [
    (translator.able || m.uses('translate')) && ['translate', 'translate', t('Translate messages'), translator.able === false ? t('This device can’t do that.') : t('On this device, without sending the text anywhere. A language pack may be downloaded for it once.')],
    ['diary', 'diary', t('Diary'), t('Write down your day, with templates and reminders.')],
    ['health', 'pulse', t('Health'), t('Keep track of symptoms and what helps.')]]],
].map(([title, list]) => [title, list.filter(Boolean)]);

export const modulesNow = ctx => { const ids = all(ctx).flatMap(([, list]) => list.map(x => x[0])); return t('{n} of {all} on', { n: num(ids.filter(id => ctx.m.uses(id)).length), all: num(ids.length) }); };
export function modulesPage(ctx) {
  const { m } = ctx, boxes = new Map();
  const row = ([id, name, label, hint]) => {
    const box = h('input', { type: 'checkbox', role: 'switch', checked: m.uses(id), onchange: () => m.setSettings({ modules: { ...m.settings.modules, poker: m.uses('poker'), [id]: box.checked } }).catch(e => { box.checked = m.uses(id); toast(t(e.message)); }) });
    boxes.set(id, box); return h('label', { class: 'row toggle' }, typeof name === 'string' ? icon(name) : name(), h('span', { class: 'grow' }, label, h('span', { class: 'block muted small' }, hint)), box);
  };
  const box = h('div', { class: 'stack' }), draw = () => { boxes.clear(); box.replaceChildren(...all(ctx).map(([title, list]) => section(title, h('div', { class: 'rows' }, list.map(row))))); }; draw();
  if (translator.able === undefined) translator.look(ctx).then(draw); // only now it is known whether there is one part more
  return { body: [h('p', { class: 'muted small' }, t('Switch off what you don’t need. It only disappears from view: nothing is deleted, and you still get what others send you.')), box],
    off: live(ctx, ['settings', 'account'], () => { for (const [id, box] of boxes) box.checked = m.uses(id); }) };
}
