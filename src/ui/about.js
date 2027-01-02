// “About Accanto” and privacy. Every statement here is backed by the code; the places are listed in docs/ARCHITEKTUR.md under “Datenschutzseite”.
import { copyText, h, icon, sheet, toast } from './dom.js';
import { date, t } from './lang.js';
import { dataMap } from './data-map.js';
import { logo, page, section, topBar } from './parts.js';
import { techSheet } from './tech.js';

/** App: version of the native shell. Browser: when the loaded page was published; if the server does not say, the browser gives the load time, in which case better nothing. */
export function version(ctx) {
  const { native } = ctx.platform;
  if (native) return native.version ? t('Version {version}', { version: native.version }) : '';
  const built = Date.parse(document.lastModified);
  return built && built < performance.timeOrigin - 60_000 ? t('As of {date}', { date: date(built / 1000, { dateStyle: 'long' }) }) : '';
}

/** Only in versions of the native shell that write an event log. Nothing is sent until someone picks a target in the share menu. */
function shareLog(native) {
  const go = h('button', { class: 'btn primary wide', onclick: async () => { go.disabled = true; try { await native.shareLog(); s.close(); } catch (e) { toast(t(e.message)); go.disabled = false; } } }, t('Share'));
  const s = sheet(h('div', { class: 'stack' }, h('p', {}, t('A text file: when Accanto connected, sent and slept, plus phone model and Android version.')),
    h('p', {}, t('It contains no messages, names or keys. You choose who gets it.')), go), { title: t('Share log') });
}

/** Address of the web version, to open on the same device or take along to another */
function webSheet({ platform: { home, native, share } }) {
  const away = share && (() => share(home).catch(e => { if (e.name !== 'AbortError') toast(t('Couldn’t share that')); }));
  sheet(h('div', { class: 'stack' }, h('p', {}, t('Accanto also works on a computer and on other phones, without installing anything. Open this address there:')), h('p', { class: 'address' }, home),
    h('div', { class: 'actions' }, native && h('a', { class: 'btn primary', href: home, target: '_blank', rel: 'noopener noreferrer' }, icon('globe'), t('Open')),
      away && h('button', { type: 'button', class: 'btn', onclick: away }, icon('share'), t('Share')), h('button', { type: 'button', class: 'btn', onclick: () => copyText(home, t('Link copied')) }, icon('copy'), t('Copy link'))),
    h('p', { class: 'muted small' }, t('The link contains nothing about you. To carry on there as yourself, you need your secret key or a backup. You’ll find both in the settings, along with “Multiple devices” to keep everything in sync.'))), { title: t('Accanto in the browser') });
}

export function render(root, _params, ctx) {
  const { native } = ctx.platform;
  root.append(topBar(ctx, t('About Accanto')), page(
    h('div', { class: 'stack' }, h('div', { class: 'wordmark about-mark' }, logo(), h('h2', {}, 'Accanto')),
      h('p', {}, t('“Accanto” is Italian for “next to”. The app is for people who are close to you, or could be one day: private chats where every message can have its own handwriting.')),
      h('p', {}, t('It uses Nostr, an open network of many independent servers. There’s no company to sign up with. All you have is an Accanto key, and it belongs to you alone.')),
      h('p', { class: 'muted small' }, version(ctx))),
    h('div', { class: 'rows' },
      h('a', { class: 'row', href: '#/news' }, icon('star'), h('span', { class: 'grow' }, t('What’s new')), icon('next')),
      h('a', { class: 'row', href: '#/intro' }, icon('play'), h('span', { class: 'grow' }, t('Watch the intro')), icon('next')),
      h('button', { type: 'button', class: 'row', onclick: () => webSheet(ctx) }, icon('globe'), h('span', { class: 'grow' }, t('Accanto in the browser')), icon('next')),
      h('a', { class: 'row', href: '#/feedback' }, icon('edit'), h('span', { class: 'grow' }, t('Give feedback')), icon('next')),
      h('a', { class: 'row', href: '#/privacy' }, icon('lock'), h('span', { class: 'grow' }, t('Privacy')), icon('next')),
      h('a', { class: 'row', href: '#/tech' }, icon('sliders'), h('span', { class: 'grow' }, t('Technical details')), icon('next'))),
    h('p', { class: 'muted small' }, t('Includes the “noble” encryption library by Paul Miller (MIT license) and free fonts (OFL, LPPL and Apache licence).'), ' Natural Earth. © GeoNames (geonames.org, CC BY 4.0).'),
    native?.debug && h('button', { class: 'faint', onclick: () => shareLog(native) }, t('Share log'))));
}

export function renderPrivacy(root, { at }, ctx) {
  root.append(topBar(ctx, t('Privacy')), page(privacy(ctx.platform, ctx.m.devices, ctx.m.bridges().length > 0)));
  if (at) requestAnimationFrame(() => root.querySelector('.data-map')?.closest('section').scrollIntoView());
}
/** There are no screens before sign-in, hence a sheet. */
export const privacySheet = platform => sheet(h('div', { class: 'privacy-sheet' }, privacy(platform)), { title: t('Privacy') });

/** Bluetooth and gallery exist in this form only in the app; the browser gets what applies to it instead. */
function privacy({ native }, devices, bridged) {
  const part = (title, ...texts) => section(title, texts.filter(Boolean).map(text => h('p', {}, text)));
  const label = [icon('sliders'), h('span', { class: 'grow' }, t('How it works in detail')), icon('next')]; // before sign-in the address does not exist yet
  return [
    part(t('In short'), t('Only you and the people you write to can read your messages. Accanto doesn’t ask for a phone number or an email address, shows no ads and doesn’t analyze what you do.')),
    section(t('How your data travels'), dataMap(devices), native && h('p', {}, t('When you’re within Bluetooth range of each other, the same encrypted envelopes go straight from phone to phone.'))),
    section(t('How encryption works'), h('ol', { class: 'steps' }, [
      t('Every chat and every group has its own key. It’s created when you connect, and no server ever gets to see it.'),
      t('Your device signs each message, encrypts it with this key and puts it in an envelope. The sender on it is a key that exists only for this one envelope.'),
      t('Every photo and every file gets its own key. It travels inside the envelope, while the encrypted file is stored separately.'),
      t('Your storage for other devices is encrypted with a key that can only be derived from your secret key.')].map(x => h('li', {}, x))),
    h('p', {}, t('A chat’s key stays the same until you connect anew. Anyone who got hold of it could open older envelopes too.')),
    h('div', { class: 'rows' }, devices === undefined ? h('button', { class: 'row', onclick: techSheet }, label) : h('a', { class: 'row', href: '#/tech' }, label))),
    part(t('How long things are kept'),
      t('Everything stays on your devices until you delete it. On the servers, every envelope carries an expiry date: after two weeks they’re supposed to delete it. In the settings you can choose one week, one month, three months or no limit instead.'),
      t('Accanto can’t enforce this, and servers may also delete things earlier. If neither a receipt nor anything new has come back since a message, your device sends it again before it expires.'),
      t('Invites and group keys last at least 90 days, so that people who were away for longer still get them. Files on the file server and the storage for your own devices have no expiry date.')),
    part(t('Multiple devices'),
      t('When it’s off, contacts, groups, lists, to-dos, diary and notes stay on this device. If it gets lost, you can only get them back from a backup. The envelopes of your chats still pass through the servers, otherwise they wouldn’t arrive.'),
      t('When it’s on, your device stores all of this on your servers, encrypted entry by entry. You give a new device your secret key, and with it the device fetches and opens the entries and your chats. The secret key itself never goes to a server.'),
      t('If a device was away for a while or is new, it first fetches everything from the servers and then asks your other devices for the rest. Question and answer travel encrypted. Larger amounts are briefly stored on the file server as an encrypted file, which is deleted once it has been picked up. Photos themselves aren’t included, only the reference to them.'),
      t('This happens by itself. A short notice shows the start and the end, and the log is in the settings under “Multiple devices”.'),
      t('If you turn it off again, Accanto deletes the storage from the servers. Only an encrypted hint for your other devices stays there. Accanto can’t take back envelopes with earlier notes to yourself; they stay sealed until they expire or the operator cleans up.')),
    part(t('On your device'),
      !native || native.safe.failed ? t('Your key, your contacts and your history are stored on this device. Accanto doesn’t encrypt them again there, so they’re as well protected as the device itself.')
        : t('Your secret key and the keys to your chats are stored locked on this device. Only Accanto can open them, with the help of your phone’s keystore.'),
      native && !native.safe.failed && t('Accanto does not encrypt your contacts and history a second time there, so they are as well protected as the device itself.'),
      native ? t('Photos go to your phone’s gallery, and Accanto only remembers where they are. Anything a contact might still pick up over Bluetooth, such as a voice message, stays in the app, encrypted, for seven days at most.')
        : t('In the browser, Accanto only saves photos if you allow access to a folder. Otherwise it gets them from the server again when needed.'),
      t('If you turn on the app lock, nobody can look around in Accanto when they have your unlocked device in their hands. It doesn’t encrypt your messages any further.'),
      t('Only your device itself turns a voice message into text, never an online service. The text isn’t sent anywhere.'),
      t('Messages are only translated if you want that, and then on your device too, never by an online service.'),
      t('Language packs for this are only downloaded when you tap for them. Your operating system or browser gets them from its maker.'),
      t('If you schedule a message, it waits on this device until it goes out. No server knows about it before then, and it isn’t included in a backup.'),
      t('Accanto treats your health diary like to-dos and diary: no contact sees it, and counting happens only on your device. A table for your doctor’s visit is only created when you save one. It isn’t encrypted.'),
      t('When a contact adds something new to their list, it shows up as a line in the chat. Your device creates it itself; nothing extra is sent for it.'),
      t('A backup file is only made when you create it. It’s encrypted with your password and stays where you put it.'),
      t('Chats you bring over from WhatsApp or Threema are read on this device and stay on it. They aren’t sent to anyone, not even to your other devices, but they’re part of a backup.'),
      native && t('Your phone creates notifications itself, without a push service from Google or Apple.'),
      native?.staysAwake && t('If you turn on “Recent chats when sharing”, Android gets the names and pictures of your four most recent chats for the share menu and the menu on the app icon. If you turn it off, Accanto removes them there again.'),
      native?.debug && t('This test version records when it connects and sleeps, to help find bugs. The log contains no content, names or keys, and it stays on your phone, unless you share it yourself.')),
    part(t('Help from friends'),
      t('If you ask friends to help with your key, each of them keeps one part in their app and in their backup. One part alone reveals nothing, but enough of them together have your key. So pick people you’d trust with it.'),
      t('About once a month, their apps confirm that the part is still there. They don’t learn who else is helping. If someone asks them for the parts, your devices show you.')),
    part(t('On the servers'),
      t('Messages travel through Nostr servers called relays. They receive sealed envelopes with no name, no sender and an inexact time. Your own things like contacts, to-dos and diary are only stored there if you turn on “Multiple devices”.'),
      t('Your device encrypts photos, recordings and files before they go to a file server.'),
      t('Only contacts you show them to can see your profile photo and status photos. Other contacts learn at most that there are some. The profile photo travels encrypted in the envelope and stays in your contacts’ app until you remove it or stop showing it. Status photos stay encrypted on a file server until you remove them.'),
      t('The servers can see your IP address, when you’re connected, how big things are, and that two connections pick up the same envelopes. For your storage they see how many entries there are and when one changes, but not what’s in it. You can view and change your servers in the settings.'),
      t('If you turn on “Live typing” for a contact, that person sees what you type while you are still writing. This is encrypted too, and Accanto does not keep it.'),
      t('Your contacts see when you’re using Accanto and when you last did, and you see it from them. You can turn this off for everyone in the settings or for one person on their contact page. Their app then deletes it, and after 30 days without an update it no longer counts.'),
      t('For this, each contact gets the same key from you once, when you connect. After that, one encrypted message reaches them all. If you block or remove someone, the others get a new key. A server can tell that several devices fetch the same message, but not whose it is or what it says.'),
      t('Your contacts also see your status, when you have quiet times and whether you let urgent messages through. That way they know when you won’t notice something right away. Your time zone isn’t sent.'),
      t('Everyone in the chat sees who has answered a poll and what. Hidden answers stay hidden until the end. Everyone in the chat can see and change shared tasks.'),
      t('Everyone in the chat also sees the meetups suggested there and who’s coming.'),
      t('Everyone in the chat also sees shared expenses. People who join a group later get the earlier amounts as well, so that the sums are right for everyone. What they were for only comes along with earlier messages.'),
      bridged && t('A bridge is a member of your groups that belongs to a machine. It can read what’s written there while it’s a member, but only keeps the tasks. Whoever runs it sees the work address and the calendar address you give it. Tasks from a connected group also end up in awork or Jira.'),
      t('During a call, sound and video go straight from device to device, end-to-end encrypted. Everyone you talk to and the STUN server, Cloudflare’s by default, see your IP address. If the call runs through a TURN server, that server sees it. Nothing is recorded.'),
      native?.updates && t('Accanto asks GitHub at most once a day whether there is a new version. GitHub sees your IP address and that an Accanto app is asking. You can turn this off in the settings.'),
      !native && t('Your browser loads the app itself from the address where you open it. That server sees your IP address too.')),
    native && part(t('Near you'),
      t('When Bluetooth is turned on in Accanto, your phone sends out a random number that changes about every 15 minutes. Anyone looking for it can tell that someone here uses Accanto, but not who. What you send each other over Bluetooth is encrypted.'),
      t('If “Pass on for others” is on, phones of your contacts and groups take your sealed messages along when you have no internet, and yours takes theirs, for four days at most. They don’t see who a message is for or what it says. Once one of them has internet, it hands them in at its servers.'),
      t('When you’re visible to people nearby, strangers learn broad areas like music or sports and your languages at most. They only see your exact topics if you turn that on under “What I love”. Until you stop, a device that has already seen you can recognize you.'),
      t('You only share your names and topics once you’ve both waved, and your Nostr contacts only when you tap the button.'),
      t('Accanto remembers when a contact was last within Bluetooth range and how often you have met. Only you see this, on your devices.')),
    part(t('Your location'),
      t('Only people you turn it on for in their contact page get your rough location. They learn the center of an area about 11 kilometers wide, and after seven days without an update it no longer counts.'),
      t('Places you name yourself are stored on your devices with their exact location. The same people get only the name, and only while you’re there and have allowed it for that place.'),
      t('Others see exactly where you are only when you share your live location in a chat. It goes encrypted to the people in that chat until the time is up or you stop. Anyone who is just watching is shown. The map draws your way as a line for as long as you share. Accanto stores neither places nor the way.'),
      t('The map comes from OpenFreeMap via Cloudflare. They can see your IP address and roughly the area you’re looking at, but not who is where. The compass works without a map server.')),
    part(t('Who can write to you'), native
      ? t('Only people who have an invite from you, share a group with you, or have waved at you when you waved back. Accanto doesn’t show anything else.')
      : t('Only people who have an invite from you or share a group with you. Accanto doesn’t show anything else.')),
    part(t('If you block someone'),
      t('Nothing from this person reaches you anymore: no messages, no files, no calls. In groups you share, Accanto leaves out what they write from then on. The chat disappears from your list, but its history stays on your device.'),
      t('They don’t get anything new from you either, such as receipts, pictures, your rough location or when you last had Accanto open. But in groups you share, they can still read what you write there.'),
      native && t('Over Bluetooth, their phone no longer recognizes yours.'),
      t('Accanto doesn’t tell them. They may still notice, because their messages to you are never shown as delivered. They keep what they already have from you.'),
      t('You can undo this in the settings or on their contact page. After that, messages from the meantime may still arrive, as far as the servers still have them. Your location and “last seen” stay off until you turn them on again.')),
    part(t('Feedback'), t('Accanto never sends error reports on its own. When you give feedback, you see beforehand what goes along. Via Accanto only the project reads it, and it becomes a contact of yours. On GitHub it is public.')),
    part(t('Delete'),
      t('If you delete a message for everyone, it also disappears for the others as soon as their app connects again. A note stays behind unless you take the message back. Accanto asks the file server to delete the file. The encrypted envelope may still be on the relays until it expires, and a photo that’s already in a gallery stays there.'),
      t('When you sign out, Accanto deletes your key, contacts and history from this device. Your photos stay in the gallery, and encrypted data stays on the servers until it expires or the people who run them remove it.')),
  ].filter(Boolean);
}
