// “Technical details”: how Accanto works and why. What happens to the data is briefly explained on the privacy page (about.js).
// Every statement is backed by the code; references in docs/ARCHITEKTUR.md under “Technikseite”, test/privacy.test.mjs pins the numbers.
import { REPO } from '../core/project.js';
import { box, way } from './data-map.js';
import { h, icon, sheet } from './dom.js';
import { t } from './lang.js';
import { page, topBar } from './parts.js';

const text = (...list) => list.map(x => h('p', {}, x));
/** Three side by side: [icon, name] */
const three = (kind, items) => h('div', { class: 'map-pair three' }, items.map(([sign, name]) => box(kind, sign, name)));
const list = (...items) => h('ul', { class: 'facts' }, items.map(x => h('li', {}, x)));
const more = (title, ...items) => h('details', { class: 'topic exact' }, h('summary', {}, h('span', { class: 'grow' }, title), icon('down')), h('ul', {}, items.map(x => h('li', {}, x))));
const why = (...texts) => [h('h3', {}, t('Why this way?')), ...text(...texts)];
const limits = (...texts) => [h('h3', {}, t('Where the limits are')), ...text(...texts)];

// --- Diagrams: real text, the lines in between are only decoration ---
const figure = (caption, ...parts) => h('figure', { class: 'data-map' }, parts, h('figcaption', { class: 'muted small' }, caption));
/** Sequence from top to bottom: [[who or what, what happens, other side?]] */
const course = steps => h('ol', { class: 'course' }, steps.map(([who, what, other]) => h('li', { class: other ? 'other' : '' }, h('strong', {}, who), h('span', {}, what))));
/** Box with a second one inside */
const nested = (outer, inner) => { outer.append(inner); return outer; };

/** Always there, even if everything is collapsed */
const overview = () => [
  h('div', { class: 'key-point' }, icon('lock'), h('div', {}, h('strong', {}, t('Everything on the relays is encrypted')), h('p', {}, t('Your device encrypts everything before it goes out: messages, names, lists and the links to pictures. No relay ever gets to see the content.')))),
  figure(t('A message takes several routes at once'),
    box('here', 'phone', t('Your device'), null, t('Seals the message.')), way('split3', t('The same envelope goes to several servers')),
    three('net', ['A', 'B', 'C'].map(name => ['globe', t('Server {name}', { name })])),
    way('join3', t('One that accepts it is enough')), box('them', 'users', t('Your contact’s device'), null, t('Opens the envelope and checks the signature.'))),
];

/** [ID, icon, title, the essentials in one sentence, content] */
const CHAPTERS = [
  ['nostr', 'globe', () => t('What Nostr is'), () => t('Many independent servers pass sealed envelopes on. None of them belongs to Accanto.'), () => [
    ...text(t('Nostr isn’t a service but a common language for many independent servers. They’re called relays; they accept small packets of data, keep them and pass them on.')),
    ...why(t('With most messengers, the servers belong to one company. If it goes down or changes the rules, everyone is affected. With Nostr you can switch servers and your contacts still recognize you: your Accanto key is on your device, not with the servers.'),
      t('Accanto only uses Nostr as a mailbox. It publishes neither a profile nor a contact list, and no relay says whose key belongs to which chat.')),
    ...limits(t('Other Nostr apps can’t join in Accanto chats. Accanto addresses its envelopes differently, so that neither your public key nor those of your contacts are written on them.')),
    more(t('Packets and relays in more detail'),
      t('In Nostr, a packet is called an event. It consists of kind, time, content, labels (tags), the sender’s key and a signature. Its ID is the SHA-256 value of all of this except the signature, so any change would be noticed.'),
      t('Three relays are set by default, and Accanto tells your contacts about up to six. If you switch, it keeps reading the old ones for another 30 days so that nothing gets lost.'),
      t('If a relay requires a login, it gets a throwaway key and never your Accanto key.')),
  ]],
  ['schluessel', 'key', () => t('A key instead of an account'), () => t('No account, no phone number. Your key is created on your side and stays on your devices.'), () => [
    ...text(t('Your Accanto key is a pair that your device creates itself. You sign with the secret part, and your contacts recognize you by the public one.')),
    figure(t('The others can be calculated from the secret key, but not the other way around'),
      box('here', 'key', t('Secret key'), null, t('Stays on your devices')),
      h('ul', { class: 'branches' }, [
        [t('Public key'), t('Known to your contacts, your groups and anyone who has an invite from you.')],
        [t('Key for your storage'), t('Only for your own devices, if you use “Multiple devices”.')],
        [t('Key for notes to yourself'), t('It gives them a mailbox of their own.')],
        [t('One key per file'), t('Your device uses it to identify itself to the file server without naming your Accanto key.')]].map(([a, b]) => h('li', {}, h('strong', {}, a), h('span', {}, b))))),
    ...text(t('The keys of your chats aren’t among them. Each one is created separately; see “Invite and shared key”.')),
    ...why(t('An account with a phone number or email address needs someone who manages it and knows you by it. A key doesn’t: there are so many possible ones that practically nobody can guess it or happen to create it again.')),
    ...limits(t('A lost key only comes back from a backup, a second device or friends who help with it. And anyone who has your secret key can pretend to be you.')),
    h('h3', {}, t('Help from friends')),
    ...text(t('You can ask three to seven contacts. Your device then splits the secret key with Shamir’s method: a random curve runs through the key, and everyone gets one point on it. Enough points show the curve again, while fewer fit any key there could be.'),
      t('A new device shows a code with a throwaway key. Whoever helps picks you in their app, compares a word with you and sends their part encrypted to that key. If you’re together, it goes out at once, otherwise after a day. Your old device hears about every attempt and can stop it.'),
      t('If you choose other people, everyone gets new parts and the apps delete the old ones. Nobody can check that, though: enough old parts that people kept would still make the same key.')),
    more(t('The mathematics of the keys'),
      t('The secret part is a random number with 256 bits, the public one a point on the curve secp256k1. Written down, the secret one starts with “nsec” and carries a checksum against typos.'),
      t('Derived keys are made with HMAC-SHA256 from the secret key and a fixed purpose, such as “accanto/ablage”. Anyone who knows one of them can’t get to the secret key or to the others.'),
      t('In the apps, the phone’s keychain locks away the secret key if the phone allows it. In the browser, there’s no place for it that protects more than the device itself.')),
  ]],
  ['nachricht', 'send', () => t('The path of a message'), () => t('Sign, encrypt, wrap, send. There’s next to nothing on the outside of the envelope.'), () => [
    ...text(t('Your device signs the message, encrypts it and puts it in an envelope with almost nothing written on it. Only someone who has the key of your chat can open it.')),
    figure(t('The outside only shows what a server needs to pass it on'), nested(
      box('net', 'globe', t('The envelope: what a server sees'), [
        ['send', t('Sender'), t('A throwaway key, only for this envelope')], ['find', t('Recipient'), t('An address that only you two can match to your chat')],
        ['clock', t('Time'), t('Set back at random by up to two days')], ['trash', t('Expiry date'), t('The server is supposed to keep it until then')]]),
      box('here', 'lock', t('Sealed inside: only you two see this'), [['edit', t('Text, text style and hashtags')], ['user', t('Your public key as the sender and the exact time')], ['check', t('Your signature')]]))),
    h('h3', {}, t('Step by step')),
    h('ol', { class: 'steps' }, [
      t('Signing: your secret key puts a signature under the message. If anyone changes even one character along the way, it no longer matches.'),
      t('Encrypting: the key of your chat turns it into an unreadable string of characters. Accanto pads short texts so that their length gives away less.'),
      t('Packing: a new sender key is created for every envelope and disappears afterwards. It doesn’t show that two envelopes come from you.'),
      t('Sending: the envelope goes to the others’ relays and to yours. Once at least one has accepted it for each person, the message counts as sent.'),
      t('Opening: the other device asks for the address of your chat, opens the envelope and checks the signature. It usually sends a receipt back the same way.')].map(x => h('li', {}, x))),
    h('h3', {}, t('How long an envelope is kept')),
    ...text(t('Every envelope carries an expiry date, two weeks by default. You can also choose one week, one month, three months or no limit. After that the servers are supposed to delete it, while the message stays on your devices.')),
    figure(t('The expiry date doesn’t reveal exactly when you wrote either'), course([
      [t('Time on the envelope'), t('Random, up to two days before sending')],
      [t('Actually sent'), t('Not written anywhere on the envelope')],
      [t('Expiry date'), t('Time on the envelope plus two days plus the period you’ve set')]])),
    ...text(t('If neither a receipt nor anything new has come back since a message, your device sends it again before it expires. Invites and group keys last at least 90 days, so that people who were away for longer still get them.')),
    ...limits(t('The expiry date is a request. Accanto can’t force a server to delete something afterwards, and the server may also delete it earlier.')),
    more(t('From text to envelope, in full detail'),
      t('Inside is an event with a Schnorr signature. It names the chat it belongs to; otherwise it could be moved into another one.'),
      t('On the outside it’s an event of kind 1059, encrypted with NIP-44. The expiry date is in the “expiration” tag, following NIP-40.'),
      t('Messages are sent again about a day before they expire, after 29 days at the latest, and for up to 90 days in total. It’s the same message in a new envelope. Anyone who already has it doesn’t see it twice.'),
      t('Your rough location expires after one week at most, even if you’ve chosen no limit.'),
      t('The model is the “gift wrap” from NIP-59. There, the recipient’s public key is on the outside; with Accanto it’s only an address calculated from the key of the chat.'),
      t('“typing…”, “Live typing” and connecting calls use fleeting envelopes of kind 21059. Relays are only supposed to pass them on, not keep them.'),
      t('The relay that accepts an envelope does notice when it arrives, of course. The shifted time helps against anyone who looks later.')),
  ]],
  ['einladung', 'link', () => t('Invite and shared key'), () => t('Both devices work out the same key from a link, without ever sending it.'), () => [
    ...text(t('An invite is a link or QR code with your public key and a random secret. From these, both devices calculate the same key for your chat without ever sending it.')),
    figure(t('Two calculations, one result'),
      h('div', { class: 'map-pair' },
        box('here', 'user', t('You'), [['key', t('Your secret key')], ['link', t('Secret of the invite')], ['globe', t('The other person’s public throwaway key')]]),
        box('them', 'user', t('The other person'), [['key', t('Their secret throwaway key')], ['link', t('Secret of the invite')], ['globe', t('Your public key')]])),
      way('join', t('Each device calculates for itself')),
      box('here', 'lock', t('The same key for your chat'), null, t('The address on the relays and the key for the content are made from it.'))),
    ...why(t('If the finished key were sent, anyone who intercepted it could read along. This way, only things that aren’t enough on their own travel. And because the result is fixed right away, the invited person can start writing while you’re offline.'),
      t('The important part of the link comes after the # sign. The browser keeps this part to itself; the website’s server never gets it.')),
    ...limits(t('Anyone who has the link can write to you until you withdraw the invite. It doesn’t let them read your other chats: every time someone accepts, a separate key is created.')),
    more(t('The calculation behind it'),
      t('Each device combines one secret and one public key (Diffie-Hellman on secp256k1), and both arrive at the same number. HMAC-SHA256 mixes in the secret of the invite and both public keys.'),
      t('The invite code contains a version number, your public key, a 16-byte secret and your relays if they aren’t the usual ones. Your name is attached as a suggestion.'),
      t('If someone fakes a link with your public key, they can’t read along with it. The secret part is missing from the calculation, and only your device has that.')),
  ]],
  ['gruppen', 'users', () => t('Groups'), () => t('One shared key for all members and only one envelope per message.'), () => [
    ...text(t('When a group is created, the device makes a new random key. Each member gets it separately, in an encrypted envelope in your one-to-one chat. With this key, every device then seals and opens the group’s messages.')),
    figure(t('One envelope for the whole group'),
      box('here', 'lock', t('Your device'), null, t('Signs the message and seals it with the group’s key.')), way('one', t('A single envelope')),
      box('net', 'globe', t('Relay'), null, t('It doesn’t say how many people it’s for.')), way('split3', t('Everyone fetches the same one')),
      three('them', [t('Anna'), t('Ben'), t('Cem')].map(name => ['key', name]))),
    ...why(t('If every message were sealed separately for each member, a group of 50 would need 49 envelopes. This way one is enough, even for your own other devices.'),
      t('The signature inside the envelope shows who wrote something. Everyone has the group’s key, but nobody can use it to write in someone else’s name.')),
    ...limits(t('Whoever was removed keeps what has already arrived on their device; nobody can take that back. The person who created the group can only leave it themselves. If an admin removes someone while your device is offline, it seals with the old key until it’s back online.')),
    more(t('Groups in more detail'),
      t('The key consists of 32 random bytes. As in a one-to-one chat, it yields the address on the relays and the key for the content.'),
      t('Along with the key come the group’s name and the list of members: their public keys, the names they give themselves and their relays, if they aren’t the usual ones.'),
      t('The group’s ID is a checksum of the public key of the person who created it and a random number. So nobody can recreate someone else’s group under that person’s name.'),
      t('Admins add and remove people. After every change the group gets a new random key, sealed once for each remaining member. The change is signed, and every device checks that it comes from an admin.'),
      t('Admins are ordered by when they became one, and nobody can remove those before them. If two change something at the same moment, all devices settle on the same order.'),
      t('If you leave a group, Accanto deletes its key from your devices. The device of an admin then gives the others a new one.'),
      t('New members can’t open anything from before. If the group allows it, an admin’s device hands over earlier messages as an encrypted file. The signatures don’t go along, so newcomers have to trust that person.'),
      t('Every message names its group on the inside. It only counts if a member signed it.'),
      t('Messages go to relays of all members. A message counts as sent once at least one relay per person has accepted it.'),
      t('A group has at most 100 members. With more than 30, there are no ticks for “delivered”, and “read” is reported every few minutes at most.')),
    more(t('Teams'),
      t('A team is a group that everyone belongs to. Its admins sign a list of the other groups and the file servers, and every device checks it like any other change.'),
      t('A team invite works for one person and expires. The admin’s device hands over the keys of the chosen groups as soon as it’s online.'),
      t('Members of a team become contacts by themselves. Their devices calculate the key for the chat from their two Accanto keys, so nobody has to send it, not even an admin.'),
      t('When someone leaves, all groups get new keys. A profile that was made for the team deletes itself when an admin of that team asks for it, and confirms that. This only works if the app goes online there again.'),
      t('Admins can only read the groups they’re in themselves.')),
  ]],
  ['dateien', 'image', () => t('Photos and files'), () => t('The file lies sealed on a file server; its key travels separately.'), () => [
    ...text(t('Your device locks every file with its own key and puts it on a file server. The key travels separately in an envelope.')),
    figure(t('File and key take separate routes'),
      box('here', 'image', t('Your device'), null, t('Locks the photo with a new key.')), way('split'),
      h('div', { class: 'map-pair' }, box('net', 'send', t('Relay'), null, t('Envelope containing the file’s location and key')), box('net', 'file', t('File servers'), null, t('Locked file, without name or type'))),
      way('join'), box('them', 'users', t('Your contact’s device'), null, t('Opens the envelope, fetches the file, checks it and unlocks it.'))),
    ...why(t('An envelope holds 40,000 bytes at most, and a photo is usually much bigger. That’s what Blossom is for, a method from the Nostr world: a file is stored under its checksum, and the other device notices right away if it has been changed.'),
      t('In the apps, photos are kept in your phone’s gallery. Accanto only remembers where and doesn’t take up the space twice.'),
      t('Your device’s own speech recognition turns voice messages into text. If it can’t do that without a network, Accanto doesn’t offer it at all.')),
    ...limits(t('Files have no expiry date. If you delete one for everyone, Accanto asks the server to remove it. Otherwise the operator decides how long it’s kept.')),
    more(t('Files in more detail'),
      t('Files are encrypted with AES-256-GCM; key and starting value are new and random for each one. If the check fails, Accanto doesn’t open the file.'),
      t('File servers require a signature for uploads. Accanto uses a different key for each file. It doesn’t show which files come from the same person.'),
      t('If a team has its own file server, each upload also shows that it comes from someone in the team, but not from whom. Admins’ devices tell the server their public keys and which key counts at the moment.'),
      t('Three file servers are set by default. The file ends up on the first one that accepts it.'),
      t('Status photos are at most 1920 pixels long and carry no metadata. Each one is uploaded once, and only contacts you show your photos to get its location and key. If you only know each other via Bluetooth, the file comes straight from your device.'),
      t('Once a status photo expires or you hide it, your contacts’ app deletes its location and key. The encrypted file stays on the server until you remove the photo.'),
      t('Your profile photo is at most 16 kilobytes and fits in the envelope. If you stop showing your photos to someone, their app deletes the profile photo, locations and keys. Whatever that person saved themselves before stays with them.')),
  ]],
  ['geraete', 'sliders', () => t('Multiple devices'), () => t('If you like, your devices stay in sync and help each other out with older messages.'), () => [
    ...text(t('If you turn on “Multiple devices”, your contacts, lists, to-dos and diary are stored encrypted on your servers. For older messages, your devices help each other out.')),
    figure(t('Question and answer travel in encrypted envelopes to yourself'), course([
      [t('New device'), t('First fetches everything that’s still on the servers.')],
      [t('New device'), t('Asks: what do you have from this period? This is what I already have.')],
      [t('Another device of yours'), t('Compares and packs only what’s missing.'), true],
      [t('Another device of yours'), t('Sends small amounts right in the envelope, larger ones as an encrypted file.'), true],
      [t('New device'), t('Sorts everything in. The file is then deleted from the file server.')]])),
    ...text(t('This happens by itself when a device is new or was away for a while. A short notice shows the start and the end, and there’s a log in the settings under “Multiple devices”.')),
    ...why(t('Envelopes on the servers expire; the messages on your devices don’t. Because one device can ask another, your history doesn’t have to stay on other people’s servers forever just so that a new phone can find it.')),
    ...limits(t('Older messages can only come from a device that still has them and is online. Photos themselves aren’t included, only the reference to them: if one is no longer on the file server, it’s missing on the new device.')),
    more(t('Storage and syncing in more detail'),
      t('A device counts as having been away after six days, just under the shortest period. It lists the messages it already has by the first six bytes of their IDs, plus one byte each for whether they’ve been read and delivered.'),
      t('An answer of up to 20,000 bytes fits right in the envelope; otherwise it becomes a file. The answering device announces itself first, so that two devices don’t send the same thing. After 90 days without an answer, the device stops asking.'),
      t('Chats that exist only over Bluetooth aren’t part of the syncing.'),
      t('In the storage, every field of an entry carries its own time, and the newer one wins. If you change a contact’s name on one device and their color on the other, both changes are kept.'),
      t('The storage has no expiry date, because it’s meant to stay as long as “Multiple devices” is on. If you turn it off, Accanto deletes it from the servers, except for an encrypted hint for your other devices.')),
  ]],
  ['bluetooth', 'near', () => t('Bluetooth'), () => t('The same envelopes, straight from phone to phone and without internet.'), () => [
    ...text(t('When you’re close to each other, your phones send each other the envelopes directly over Bluetooth, even without internet. Only the apps can do this, not the browser.')),
    figure(t('How two phones recognize each other'), course([
      [t('Identifier'), t('Both phones send out a random number that changes about every 15 minutes.')],
      [t('Handshake'), t('They set up an encrypted connection with new throwaway keys. Neither knows yet who the other one is.')],
      [t('Marks'), t('Both show the same number of values, at least 128. Among them is a real mark for each contact; the rest is random.')],
      [t('Recognized'), t('Only someone with the key of the same chat finds their mark. Then envelopes go back and forth.')]])),
    ...why(t('With a fixed identifier, someone could track where your phone turns up. That’s why it changes, and why the question “Do we know each other?” only comes up inside the encrypted connection.'),
      t('The same envelopes travel over Bluetooth as over the relays. As soon as there’s internet, they go there too, so that all your devices get them. Accanto shows anything that arrives twice only once.')),
    ...limits(t('Anyone looking for it can tell that someone here uses Accanto, but not who. And on the iPhone, Bluetooth only works while Accanto is open.')),
    more(t('Handshake and marks in more detail'),
      t('The throwaway keys of both sides produce a separate ChaCha20-Poly1305 key for each direction. Whoever starts the connection commits to their key beforehand with a checksum.'),
      t('A mark is an HMAC made from the key of the chat, this one connection, the direction and the public key. The next time you meet, it looks different.'),
      t('When they meet again, both list the beginnings of the IDs of their own messages from the last seven days. The other side requests whatever is missing.'),
      t('When you connect as new contacts over Bluetooth, both phones show a six-digit code. If someone were in between, the codes would almost certainly differ.'),
      t('If two people never meet, phones of contacts and group members bring a message along, in five steps at most. It expires after four days at most.'),
      t('For this, the envelope gets an address that changes every two days. Along the way, phones see its size, its expiry date and which envelopes belong together, but not who they’re for. That’s why each phone takes everything it doesn’t have yet.'),
      t('A phone keeps at most 100 envelopes from one person and 500 in all. Every envelope is signed, so nobody along the way can change it unnoticed.')),
  ]],
  ['naehe', 'find', () => t('New people nearby'), () => t('The phones secretly compare what you have in common. Names only come once you’ve both waved.'), () => [
    ...text(t('When you’re visible to people nearby, the phones secretly compare what you have in common. Names only come once you’ve both waved.')),
    figure(t('Only areas and languages are compared, no individual topics'),
      h('div', { class: 'map-pair' },
        box('here', 'user', t('You'), [['star', t('Music and dance')], ['star', t('Nature, animals and gardens')], ['more', t('Padded with random values'), null, true]]),
        box('them', 'user', t('The other person'), [['star', t('Sports and fitness')], ['star', t('Music and dance')], ['more', t('Padded with random values'), null, true]])),
      way('join', t('Secret comparison'), 'lock'),
      box('here', 'check', t('In common: Music and dance'), null, t('Neither side learns anything about the rest of the other list.'))),
    h('table', { class: 'outcome' }, h('caption', { class: 'muted small' }, t('What waving reveals')), h('tbody', {}, [
      [t('Both wave'), t('Both find out and share their names and topics.')],
      [t('Only one side waves'), t('Nobody finds out.')],
      [t('Nobody waves'), t('It looks exactly the same to both.')]].map(([a, b]) => h('tr', {}, h('th', { scope: 'row' }, a), h('td', {}, b))))),
    ...why(t('An open list would be simpler, but then anyone in the room could read it. And with waving, nobody should get a rejection or notice when the other person tapped. That’s why the phones always check at the same steady pace.'),
      t('Once you’ve found each other, you chat over Bluetooth only at first. You exchange your Nostr contacts if you both want to. Then you can carry on over the internet too.')),
    ...limits(t('A modified app can ask about all twelve areas and about languages and find out which ones apply to you. If it waves at everyone, it learns the names of those who wave too. It doesn’t see your individual topics before that, unless you show them openly.')),
    more(t('How the secret comparison works'),
      t('Every term becomes a point on a curve, and each side multiplies it by a secret number of its own. The order doesn’t matter: if both have the same term, they end up at the same point.'),
      t('Every list has 20 entries, shuffled and padded with random values. That also hides how many are real.'),
      t('When waving, both calculate with the same point if they wave, and with a random one otherwise. The check only works out if both had the same point.'),
      t('Your phone doesn’t answer more than three comparisons per minute from the same party.')),
  ]],
  ['anrufe', 'phone', () => t('Calls'), () => t('Sound and video go straight from device to device.'), () => [
    ...text(t('During a call, sound and video go straight from device to device. Servers only help with the ringing and with the devices finding each other.')),
    figure(t('Who does what in a call'),
      box('here', 'phone', t('Your device')), way('one', t('Sound and video, encrypted'), 'lock'), box('them', 'phone', t('Your contact’s device')),
      h('p', { class: 'map-aside small muted' }, t('Only for connecting')),
      h('div', { class: 'map-pair' }, box('net', 'send', t('Relay'), null, t('Passes on the ringing and the connection data in envelopes.')), box('net', 'globe', t('STUN server'), null, t('Tells your device the address under which it can be seen on the internet.')))),
    ...why(t('A server in the middle would have to pass everything on and would know who talks for how long. The direct route is shorter. The technology for it is called WebRTC and is built into every current browser.'),
      t('A shared screen takes the same route. Your browser asks what should be seen, Accanto can’t pick that itself.'),
      t('In groups, every device connects to every other one and sends its video to each of them separately. That’s why five people is the limit.')),
    ...limits(t('Direct also means that everyone you talk to sees your IP address. And at least one person has to be on Wi-Fi, because two phones on mobile data usually can’t connect directly. Then only a TURN server that you enter yourself will help. It passes on what it can’t open.')),
    more(t('From ringing to connecting'),
      t('A call rings for 45 seconds at most. Before you answer, no connection is made and your device doesn’t give out any address.'),
      t('WebRTC encrypts sound and video with DTLS and SRTP. The fingerprint of these keys travels in a signed envelope, so a relay can’t swap it.'),
      t('Cloudflare’s STUN server is set by default; you can change it in the settings. No TURN server is entered.')),
  ]],
  ['umfragen', 'poll', () => t('Polls and poker'), () => t('Nobody can peek at a hidden answer, not even whoever asked.'), () => [
    ...text(t('A poll is a message with questions, and every answer is a small message about it. There is no server that counts, every device works out the result itself.'),
      t('Meetups and shared expenses work the same way.'),
      t('With hidden answers, your device first only sends a checksum. It pins your answer down without revealing it. Once the poll ends or the cards are turned over, your device sends the answer itself, and the others check it against the checksum.')),
    ...why(t('That way nobody can wait to see what others say, and nobody can change their answer afterwards.')),
    ...limits(t('Everyone sees who has answered, and at the end also what. If someone’s device is off when the cards are turned over, their answer only shows up once it’s back online.')),
    more(t('What’s in the checksum'),
      t('SHA-256 over the poll, the person, the round, the answer and a random value. Without the random value, the few possible answers could simply be tried out.')),
  ]],
  ['bruecke', 'link', () => t('Bridges to other programs'), () => t('A bridge is an ordinary member with its own key. It runs on your server, not with us.'), () => [
    ...text(t('It gets exactly what you give it: the messages in groups you add it to, and what you tell it about yourself. Its access to awork, Jira and Personio stays on your server and never reaches the app.'),
      t('Every minute it looks for tasks that have changed and compares them with the last state both sides agreed on. If a field is different, it carries over just that field.')),
    ...why(t('End-to-end encryption means that no outside service can look into a group. So the bridge has to be a member that everyone can see. If an admin removes it, it gets no more messages, like anyone else.')),
    ...limits(t('While it’s a member, the bridge can read everything in the group. It only stores tasks, but you have to trust whoever runs it. If both sides change the same field at the same time, the one that arrives last counts.')),
    more(t('Calendar and status'),
      t('The bridge reads your calendar and Personio every ten minutes and sends your devices only from when to when you’re busy during the next 14 days. No titles, places or guests.'),
      t('Your device sets the status from that itself. It only trusts bridges you have set up yourself.')),
  ]],
  ['standort', 'map', () => t('Live location'), () => t('Your location only goes to people who are sharing or watching right now, encrypted separately for each person.'), () => [
    ...text(t('Your device sends your location at the pace you set, in fleeting envelopes. Relays only pass them on and don’t keep them. Opening the map lets the others know, and only then do you receive a location.')),
    ...why(t('That way you always see who’s watching. The pace is fixed whether you’re moving or standing still, and every envelope is the same size. Nothing can be read from that on the outside.'),
      t('Accanto draws the map itself and only loads large squares from OpenFreeMap for it, about one and a half kilometres wide in Central Europe. So the server only sees roughly which area it’s about, and nothing about who is there.')),
    ...limits(t('Anyone who has seen your location can remember it. Only the Android app keeps sharing when you leave Accanto. In a browser and on an iPhone it has to stay open.')),
  ]],
  ['grenzen', 'search', () => t('What servers see and where the technology ends'), () => t('Servers see your IP address and when something arrives, but never the content.'), () => [
    ...text(t('Encryption protects what you write. It doesn’t make you invisible, because your device has to take the envelopes somewhere.')),
    figure(t('The view from outside'), h('div', { class: 'map-pair' },
      box('net', 'search', t('What servers see'), [['globe', t('Your IP address and when you’re connected')], ['file', t('How big something is and when it arrives')], ['find', t('Which addresses a connection asks for and who else asks for them')]]),
      box('here', 'lock', t('What they don’t see'), [['edit', t('What you write and send')], ['user', t('Your names and Accanto keys')], ['users', t('Who is in which group')]]))),
    h('h3', {}, t('What the technology can’t do')),
    list(
      t('No protection in hindsight: a chat’s key stays the same until you connect anew. Anyone who gets hold of it can open older envelopes too. Methods with “forward secrecy” prevent this by changing the key all the time. Accanto doesn’t do that. In return, all your devices can read the same envelope, even after a long break.'),
      t('No cloak of invisibility: every server you’re connected to knows your IP address. If you don’t want that, you also need a VPN or something similar.'),
      t('No archive: relays and file servers may delete things at any time. Only rely on what’s on your devices or in your backup.'),
      t('No taking back: anyone who has read your message can copy it down or photograph it. Because it’s signed, it could also be proven that it came from you.'),
      [t('No substitute for a safe device: anyone holding your unlocked phone can read along.'), ' ', t('If you turn on the app lock, nobody can look around in Accanto when they have your unlocked device in their hands. It doesn’t encrypt your messages any further.')]),
  ]],
  ['verfahren', 'lock', () => t('All methods at a glance'), () => t('Which encryption is used where.'), () => [
    list(
      t('Envelopes: NIP-44, meaning ChaCha20 with HMAC-SHA256. The time on them is set back at random by up to two days.'),
      t('Signature: Schnorr on secp256k1, visible only once the envelope is opened.'),
      t('Shared key: Diffie-Hellman on secp256k1, plus HMAC-SHA256.'),
      t('Files: AES-256-GCM.'),
      t('Storage: each entry on its own with NIP-44. The servers see how many there are and when one changes, but not what’s in it or what it’s called.'),
      t('Bluetooth: ChaCha20-Poly1305 with new keys for every connection.'),
      t('Calls: WebRTC with DTLS and SRTP.'),
      t('Backup: AES-256-GCM, with the key derived from the password using PBKDF2 and one million rounds.'),
      t('App lock: only a check value of the PIN is stored, made with PBKDF2 and 600,000 rounds. It stays on this device, it isn’t in a backup either.')),
    ...text(t('The calculations are done by the free library “noble” and the browser’s own cryptography. If you want to know every detail, read the source code.')),
  ]],
];

/** inside: within the app, otherwise as a sheet before signing in, where there are no other pages yet */
function chapters(inside) {
  const all = CHAPTERS.map(([id, sign, title, gist, body]) => ({ id, el: h('details', { class: 'chapter' },
    h('summary', {}, icon(sign), h('div', { class: 'grow' }, h('h2', {}, title()), h('p', { class: 'muted small' }, gist())), icon('down')), h('section', {}, body())) }));
  const go = id => { const el = all.find(c => c.id === id)?.el; if (el) { el.open = true; el.scrollIntoView(); el.querySelector('summary').focus({ preventScroll: true }); } };
  const out = (href, sign, name, away) => h('a', { class: 'row', href, ...(away && { target: '_blank', rel: 'noopener noreferrer' }) }, icon(sign), h('span', { class: 'grow' }, name), icon(away ? 'share' : 'next'));
  return { go, nodes: [
    h('section', {}, h('p', {}, t('Accanto sends messages via Nostr, an open network of many independent servers called relays.')), overview()),
    h('div', { class: 'chapters' }, h('p', { class: 'muted small' }, t('Tap whatever you’d like to know more about.')), all.map(c => c.el)),
    h('div', { class: 'rows' }, inside && out('#/privacy', 'lock', t('Privacy')), out(REPO, 'file', t('Source code on GitHub'), true)),
  ] };
}

export function render(root, { at }, ctx) {
  const { go, nodes } = chapters(true);
  root.append(topBar(ctx, t('Technical details')), page(nodes));
  if (at) requestAnimationFrame(() => go(at));
}
export const techSheet = () => sheet(h('div', { class: 'privacy-sheet' }, chapters(false).nodes), { title: t('Technical details') });
