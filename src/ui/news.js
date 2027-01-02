// News: what was added in recent versions, newest at the top. Only what people notice themselves, the rest is in the release and in Git.
import { version } from './about.js';
import { h, icon, iconBtn } from './dom.js';
import { t, tk } from './lang.js';
import { page, section, topBar } from './parts.js';

// Add to the top here before a release; id counts up. Item: [icon, title, text, address?, app only?]
const NEWS = [
  { id: 7, title: tk('Helping each other and meeting up'), items: [
    ['key', tk('Help from friends'), tk('Lost your phone? Friends can give you your key back. Each of them keeps one part, and one part alone reveals nothing.'), 'rescue'],
    ['calendar', tk('Suggest a meetup'), tk('Several times and a place, right in the chat. Everyone says when they can make it.')],
    ['game', tk('Questions'), tk('You both answer, then you see each other’s answers.'), 'games'],
    ['lock', tk('App lock'), tk('Opens only after unlocking. Messages and calls still arrive.'), 'settings/privacy'],
    ['archive', tk('Bring over chats from WhatsApp or Threema'), tk('Choose the exported file. The messages stay on this device.'), 'settings/keys'],
    ['near', tk('Messages travel along'), tk('Without internet, you carry sealed messages for each other until they arrive. Nobody can read them on the way.'), null, true],
  ] },
  { id: 6, title: tk('Thirty languages'), items: [
    ['globe', tk('Accanto in your language'), tk('Accanto now speaks thirty languages and starts in the one your device uses. You can pick another at the top of the settings.'), 'settings'],
    ['image', tk('Arrange status photos'), tk('Your status photos now have their own page. Crop and arrange them, add a title and a description, and choose how long they stay visible.'), 'status'],
    ['forward', tk('Forward messages'), tk('Press and hold a message, then “Forward” or “Select”. You can send several at once, and to several chats.')],
    ['clock', tk('Last seen'), tk('Your contacts see when you’re using Accanto or last did, and you see it from them. You can turn this off in the settings or for a single contact.')],
  ] },
  { id: 5, title: tk('Write with feeling'), items: [
    ['style', tk('New fonts by mood'), tk('In a message’s style area, first pick a mood, then a font to go with it. There are 35 new ones, from cheerful to creepy.')],
    ['star', tk('Borders and patterns'), tk('Decorate your message with flower vines, confetti, flames and more. You can combine up to five decorations.')],
    ['info', tk('Moods in words'), tk('Tap a message to see which mood is meant. If you read everything in plain type, it appears in italics before the text.'), 'settings/look'],
    ['settings', tk('Tidier settings'), tk('They are now split into small pages. Your profile and “About Accanto” have their own buttons at the top of the start screen.'), 'settings'],
  ] },
  { id: 4, title: tk('Send later, and the diary'), items: [
    ['pulse', tk('Health diary'), tk('Log a migraine or anything else with one tap, plus what you took and whether it helped. You can take the summary along to your doctor.'), 'health'],
    ['clock', tk('Schedule messages'), tk('Press and hold the send button and pick a time. In your notes it becomes a reminder.')],
    ['mute', tk('Send silently'), tk('This is behind the send button too, when you press and hold it: the message arrives without a sound, and so do pictures and recordings.')],
    ['diary', tk('Questions for your diary'), tk('Instead of writing freely, you can answer a few questions, for example about three good things. If you like, Accanto reminds you every day.'), 'diary'],
    ['live', tk('Live typing'), tk('You’ll now find the switch right below the text field. Your contact then sees what you type while you’re writing.')],
    ['download', tk('New versions made easy'), tk('When there’s a new version, you’ll see it on the start screen. Two taps and it’s installed. You can turn this off in the settings.'), 'settings', true],
  ] },
  { id: 3, title: tk('Sharing and smoother pictures'), items: [
    ['share', tk('Share from other apps'), tk('Tap “Share” in another app, choose Accanto and then the chat. This works with text, links, pictures and files. In the settings you can also offer your recent chats right there.'), 'settings', true],
    ['search', tk('Search by time'), tk('Today, this week or your own range, even without a search word. You can select which results to copy.'), 'search'],
    ['mic', tk('Voice messages'), tk('You can pause while recording. Long recordings now turn into text completely, where your device supports it.')],
    ['image', tk('Pictures without stutter'), tk('Large photos no longer hold up the chat or the full-screen view.')],
  ] },
  { id: 2, title: tk('Colours, tags and trails'), items: [
    ['user', tk('Your icon, your colours'), tk('Two people shoulder to shoulder, in twelve colour combinations. You’ll find them in the settings under “Look”.'), 'settings'],
    ['find', tk('Trails for live location'), tk('The map now also shows the way you have come, for as long as you share.')],
    ['calendar', tk('History by month'), tk('A chat’s menu shows how much you wrote and when. One tap takes you there.')],
    ['hash', tk('Tags with subtopics'), tk('#politics/china sits under #politics. The “Tags” tile shows them all at a glance.'), 'tags'],
    ['flip', tk('Everyone can switch cameras'), tk('In a video call, the person being called can now switch between front and back camera too.')],
    ['check', tk('Less battery in the background'), tk('Accanto keeps fewer connections open and goes back to sleep faster after a message.'), null, true],
  ] },
  { id: 1, title: tk('Calls and live location'), items: [
    ['phone', tk('Voice and video calls'), tk('One to one and in groups of up to five, directly from device to device.')],
    ['map', tk('Live location'), tk('See on a map where you all are right now, for as long and as often as you choose.')],
    ['trash', tk('Taking messages back'), tk('When deleting, you can make them disappear without a notice staying behind.')],
    ['image', tk('Profile and status pictures'), tk('Contacts only see them once you allow it.'), 'settings'],
    ['game', tk('Pong and Four in a Row'), tk('Pong runs in real time. All games are under the “Games” tile.'), 'games'],
    ['share', tk('Multiple devices'), tk('If you like, your devices keep each other up to date, even after a long break.'), 'settings'],
  ] },
];
const KEY = 'accanto-neues';
/** Someone just starting out knows nothing old: for them everything counts as read. */
export const readNews = () => { try { localStorage.setItem(KEY, String(NEWS[0].id)); } catch { /* private mode */ } };
const unread = () => { try { return !(Number(localStorage.getItem(KEY)) >= NEWS[0].id); } catch { return false; } };

/** Once after an update on the home screen; viewing or closing settles it. */
export function newsRow() {
  const el = h('div', { class: 'notice news-row', hidden: !unread() }, h('a', { href: '#/news' }, icon('star'), h('span', { class: 'grow' }, t('New in Accanto'), h('span', { class: 'block small' }, t(NEWS[0].title)))),
    iconBtn('close', t('Close'), () => { readNews(); el.hidden = true; }));
  return { el, draw: () => { el.hidden = !unread(); } };
}

export function render(root, _params, ctx) {
  const { native } = ctx.platform;
  readNews();
  const row = ([sign, title, text, path, app]) => (!app || native) && h(path ? 'a' : 'div', { class: 'row news-item', ...(path && { href: `#/${path}` }) }, icon(sign), h('span', { class: 'grow' }, h('b', { class: 'block' }, t(title)), h('span', { class: 'block muted small' }, t(text))), path && icon('next'));
  root.append(topBar(ctx, t('What’s new')), page(NEWS.map(n => section(t(n.title), h('div', { class: 'rows' }, n.items.map(row).filter(Boolean)))), h('p', { class: 'muted small' }, version(ctx))));
}
