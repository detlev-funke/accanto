// Makes the pictures for the README from the real app: five invented people in five browsers, connected over the test relay from dev/server.mjs.
// Usage: node dev/bilder.mjs [--en] [name …] (needs Playwright with Chromium; the map comes from the network). Result: docs/bilder/*.webp, with --en in English docs/bilder/en/*.webp
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startServer } from './server.mjs';
import { camera, face, PHOTOS } from './bilder-motive.mjs';

const { chromium } = createRequire(import.meta.url)('playwright'), args = process.argv.slice(2), EN = args.includes('--en'), OUT = new URL(EN ? '../docs/bilder/en/' : '../docs/bilder/', import.meta.url);
/** Text in the language of the pictures */
const L = (de, en) => EN ? en : de;
const PHONE = { width: 390, height: 780 }, DESK = { width: 1280, height: 800 }, only = args.filter(x => x !== '--en');
mkdirSync(OUT, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (test, what, ms = 20_000) => { for (const end = Date.now() + ms; !await test();) { if (Date.now() > end) throw new Error(`Kam nicht: ${what}`); await wait(60); } };

const server = await startServer({ port: Number(process.env.PORT ?? 0) });
const proxy = process.env.HTTPS_PROXY && { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' };
const browser = await chromium.launch({ ...(proxy && { proxy }), args: ['--autoplay-policy=no-user-gesture-required', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
const studio = await browser.newPage();
const paint = async (picture, type = 'jpeg') => { // SVG → image file
  const [, w, h] = picture.match(/viewBox="0 0 (\d+) (\d+)"/).map(Number);
  await studio.setViewportSize({ width: w, height: h }); await studio.setContent(`<style>body{margin:0}svg{display:block}</style>${picture}`);
  return studio.screenshot({ type, ...(type === 'jpeg' && { quality: 92 }) });
};

// --- People ---
const people = {};
/** All clocks are fast by the same amount. Into the future, so that nothing on the test server has already expired. */
let shift = 0; const day0 = new Date(Date.now() + 2 * 864e5);
async function clock(day, time) {
  const zone = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', dateStyle: 'short' }), date = zone.format(new Date(day0.getTime() + day * 864e5));
  const guess = Date.parse(`${date}T${time}:00Z`), there = Date.parse(`${new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', dateStyle: 'short', timeStyle: 'medium' }).format(guess).replace(' ', 'T')}Z`);
  shift = guess - (there - guess) - Date.now();
  for (const p of Object.values(people)) await p.page.evaluate(ms => { globalThis.shift = ms; }, shift);
}
async function open(id, name, { size = PHONE, look = 'light', key } = {}) {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 2, locale: L('de-DE', 'en-GB'), timezoneId: 'Europe/Berlin', ...(size === PHONE && { isMobile: true, hasTouch: true }), permissions: ['geolocation'], geolocation: { latitude: 52.4437, longitude: 13.2172, accuracy: 8 } });
  await context.addInitScript(({ ms, look }) => {
    globalThis.shift = ms;
    const Real = Date, now = () => Real.now() + globalThis.shift;
    globalThis.Date = class extends Real { constructor(...x) { x.length ? super(...x) : super(now()); } static now() { return now(); } };
    localStorage.setItem('accanto-einfuehrung', '1'); localStorage.setItem('accanto-neues', '999'); localStorage.setItem('accanto-ansicht', look);
    // Camera: a drawn picture that moves a little; microphone: silence
    navigator.mediaDevices.getUserMedia = async want => {
      const stream = new MediaStream();
      if (want.audio) stream.addTrack(new AudioContext().createMediaStreamDestination().stream.getAudioTracks()[0]);
      if (want.video) {
        const canvas = Object.assign(document.createElement('canvas'), { width: 720, height: 1280 }), c = canvas.getContext('2d');
        const image = await createImageBitmap(new Blob([Uint8Array.from(atob(globalThis.lens), x => x.charCodeAt(0))])); // The CSP of the app forbids data addresses
        setInterval(() => c.drawImage(image, 0, Math.sin(performance.now() / 500) * 3 - 3, 720, 1286), 50);
        stream.addTrack(canvas.captureStream(20).getVideoTracks()[0]);
      }
      return stream;
    };
  }, { ms: shift, look });
  const page = await context.newPage();
  page.on('pageerror', e => console.warn(id, e.message));
  await page.route('**/src/ui/app.js', async route => { const r = await route.fetch(); route.fulfill({ response: r, body: `${await r.text()}\nglobalThis.accanto = ctx;` }); });
  await page.goto(`${server.http}/`); await page.waitForFunction(() => globalThis.accanto?.m);
  const p = people[id] = { id, name, page, go: async path => { await page.evaluate(x => { location.hash = `#/${x}`; }, path); await wait(400); }, run: (fn, x) => page.evaluate(`(${fn})(accanto.m, ${JSON.stringify(x ?? null)}, accanto.platform)`) };
  if (key) await p.run((m, nsec) => m.importAccount(nsec), key); else await p.run((m, x) => m.createAccount(x), name);
  p.key = await p.run(m => m.me.pubkey);
  return p;
}
/** a invites, b opens the link and accepts, a confirms */
async function connect(a, b) {
  const code = await a.run(async m => m.inviteCode(m.invites()[0]?.id ?? await m.newInvite('')));
  await b.go(`add/${code}?n=${encodeURIComponent(a.name)}`);
  await b.page.getByRole('button', { name: L('Annehmen und schreiben', 'Accept and write') }).click();
  await until(() => a.run((m, id) => m.contact(id)?.status === 'request', b.key), `Anfrage von ${b.name}`);
  await a.run((m, id) => m.acceptConversation(id), b.key);
  await until(() => b.run((m, id) => !!m.contact(id)?.met, a.key), `Zusage von ${a.name}`);
  for (const [x, y] of [[a, b], [b, a]]) await x.run((m, id) => m.showPicture(id, true), y.key);
  await b.go('');
}
const group = { id: '', all: [] };
/** Conversation from p's point of view */
const place = (p, to) => to === group ? group.id : to.key, others = (p, to) => to === group ? group.all.filter(x => x !== p) : [to];
const arrived = (p, to, id) => Promise.all(others(p, to).map(o => until(() => o.run((m, x) => !!m.message(x), id), `Nachricht bei ${o.name}`)));
async function say(p, to, time, text, more = {}) {
  await clock(...(Array.isArray(time) ? time : [0, time]));
  const id = await p.run(async (m, x) => (await m.send(x.conv, x)).id, { conv: place(p, to), text, ...more });
  await arrived(p, to, id); return id;
}
async function react(p, id, sign) { await p.run((m, [x, s]) => m.react(x, s), [id, sign]); }
async function photos(p, to, time, names, thread) {
  await clock(...(Array.isArray(time) ? time : [0, time]));
  const files = await Promise.all(names.map(async n => (await art[n]).toString('base64')));
  const ids = await p.run(async (m, x, platform) => {
    const { newAlbum } = await import('/src/core/album.js'), album = x.files.length > 1 ? newAlbum() : undefined, ids = [];
    for (const [i, data] of x.files.entries()) {
      const file = new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], `${x.names[i]}.jpg`, { type: 'image/jpeg' });
      ids.push((await m.sendFile(x.conv, { ...await platform.encodeImage(file, 'hd'), album, thread: x.thread })).id);
    }
    return ids;
  }, { conv: place(p, to), files, names, thread });
  for (const id of ids) await arrived(p, to, id);
  return ids;
}
async function voice(p, to, time, duration, thread) {
  await clock(0, time);
  const id = await p.run(async (m, x) => {
    const rate = 8000, n = Math.round(rate * x.duration), wav = new DataView(new ArrayBuffer(44 + n)), text = (at, s) => [...s].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'RIFF'); wav.setUint32(4, 36 + n, true); text(8, 'WAVEfmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, rate, true); wav.setUint32(28, rate, true); wav.setUint16(32, 1, true); wav.setUint16(34, 8, true); text(36, 'data'); wav.setUint32(40, n, true);
    for (let i = 0; i < n; i++) wav.setUint8(44 + i, 128);
    const waveform = Array.from({ length: 48 }, (_, i) => Math.round(16 + 70 * Math.abs(Math.sin(i * .9) * Math.sin(i * .23 + .4))));
    return (await m.sendFile(x.conv, { bytes: new Uint8Array(wav.buffer), mime: 'audio/wav', duration: x.duration, waveform, thread: x.thread })).id;
  }, { conv: place(p, to), duration, thread });
  await arrived(p, to, id); return id;
}
const readAll = async (...list) => { for (const p of list) await p.run(async m => { for (const c of m.conversations()) await m.markRead(c.id); }); await wait(900); };

// --- Pictures ---
// As a stylesheet of the document, because the CSP of the app forbids inserted <style>
const CALM = '* { caret-color: transparent !important; } #toasts { visibility: hidden; }';
async function raw(p) {
  await p.page.evaluate(css => { const sheet = new CSSStyleSheet(); sheet.replaceSync(css); document.adoptedStyleSheets = [sheet]; return document.fonts.ready.then(() => {}); }, CALM); await wait(900);
  return p.page.screenshot({ animations: 'allow' });
}
/** Round corners and a fine edge, transparent outside: fits light and dark backgrounds. */
async function frame(name, html, width, height, quality = .84) {
  await studio.setViewportSize({ width: Math.ceil(width), height: Math.ceil(height) });
  const maker = await browser.newPage({ viewport: { width: Math.ceil(width), height: Math.ceil(height) }, deviceScaleFactor: 2 });
  await maker.setContent(`<style>body{margin:0;background:none}.f{position:absolute;box-sizing:border-box;overflow:hidden;border:1.5px solid #8a7f90;background:#8a7f90}.f img{display:block;width:100%}.bar{height:26px;background:#d9d3dd;display:flex;gap:7px;align-items:center;padding-left:12px}.dark .bar{background:#3a303f}.bar i{width:10px;height:10px;border-radius:50%;background:#a79cae}</style>${html}`);
  await maker.waitForFunction(() => [...document.images].every(x => x.complete));
  const png = (await maker.screenshot({ omitBackground: true })).toString('base64');
  const data = await maker.evaluate(async ([src, q]) => { const image = new Image(); image.src = `data:image/png;base64,${src}`; await image.decode(); const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }); c.getContext('2d').drawImage(image, 0, 0); return c.toDataURL('image/webp', q).split(',')[1]; }, [png, quality]);
  await maker.close();
  const bytes = Buffer.from(data, 'base64'); writeFileSync(new URL(`${name}.webp`, OUT), bytes); console.log(`${name}.webp`, `${Math.round(bytes.length / 1024)} kB`);
}
const src = png => `data:image/png;base64,${png.toString('base64')}`;
const phoneBox = (png, x = 0, y = 0, w = PHONE.width) => `<div class="f" style="left:${x}px;top:${y}px;width:${w}px;border-radius:${Math.round(w / 13)}px"><img src="${src(png)}"></div>`;
const deskBox = (png, w = DESK.width, dark = false) => `<div class="f ${dark ? 'dark' : ''}" style="left:0;top:0;width:${w}px;border-radius:14px"><div class="bar"><i></i><i></i><i></i></div><img src="${src(png)}"></div>`;
const wants = name => !only.length || only.includes(name);
const phoneShot = async (name, p) => { if (wants(name)) await frame(name, phoneBox(await raw(p)), PHONE.width, PHONE.height); };
const TALL = DESK.height + 29;

const art = Object.fromEntries(Object.entries(PHOTOS).map(([k, v]) => [k, null]));
for (const k of Object.keys(PHOTOS)) art[k] = await paint(PHOTOS[k]);

try {
  await clock(-1, '15:00');
  const nele = await open('nele', 'Nele', { size: DESK }), jonas = await open('jonas', 'Jonas'), mira = await open('mira', 'Mira'), tarek = await open('tarek', 'Tarek'), hilde = await open('hilde', L('Oma Hilde', 'Grandma Hilde'));
  for (const p of [nele, jonas, mira, tarek, hilde]) {
    const data = (await paint(face(p.id))).toString('base64');
    await p.run(async (m, data, platform) => { const image = await platform.openFace(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: 'image/jpeg' })); await m.setPicture(await platform.encodeFace(image, 0, 0, image.width)); }, data);
  }
  for (const p of [jonas, mira, tarek, hilde]) await connect(nele, p);
  await connect(jonas, mira); await connect(jonas, tarek); await connect(mira, tarek);
  await until(() => nele.run((m, ids) => ids.every(id => m.picture(id)), [jonas, mira, tarek, hilde].map(p => p.key)), 'Profilbilder');

  // Group
  group.all = [nele, jonas, mira, tarek]; group.id = await nele.run((m, [name, ...ids]) => m.createGroup(ids, name), [L('Hüttenwochenende', 'Cabin weekend'), jonas.key, mira.key, tarek.key]);
  for (const p of [jonas, mira, tarek]) { await until(() => p.run((m, id) => !!m.conversation(id), group.id), 'Gruppe'); await p.run((m, id) => m.acceptConversation(id), group.id); }

  // Yesterday
  await say(hilde, nele, [-1, '17:12'], L('Mein liebes Kind, der Kirschkuchen ist im Ofen.', 'My dear, the cherry cake is in the oven.'), { style: { id: 'schwung', size: 120 } });
  const ride = await say(tarek, group, [-1, '19:02'], L('Ich fahre Freitag um drei los und habe noch zwei Plätze. #anreise', 'I’m leaving at three on Friday and have two seats left. #travel'));
  await say(mira, group, [-1, '19:05'], L('Einer davon ist meiner! #anreise', 'One of them is mine! #travel')); await react(jonas, ride, '🚗');
  // Game
  await clock(-1, '20:15');
  const game = await tarek.run(async (m, conv) => (await m.invitePlay(conv, 'chess')).id, nele.key); await arrived(tarek, nele, game);
  const moves = 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6 e1g1 e8g8 f1e1 a7a6 a2a4 c5a7'.split(' ');
  for (const [i, move] of moves.entries()) {
    const [p, o] = i % 2 ? [tarek, nele] : [nele, tarek];
    await p.run((m, x) => m.playMove(...x), [game, move]); await until(() => o.run((m, [id, n]) => m.game(id).moves.length === n, [game, i + 1]), `Zug ${move}`);
  }
  // Today, group
  await say(jonas, group, '16:40', L('Der Grill ist repariert 🎉 Wer kümmert sich um Salat? #essen/grillen', 'The grill is fixed 🎉 Who’s doing the salad? #food/grill'));
  const salad = await say(tarek, group, '16:44', L('Ich! Und ich bringe Halloumi mit. #essen/grillen', 'Me! And I’ll bring halloumi. #food/grill')); await react(mira, salad, '😋'); await react(nele, salad, '😋');
  await say(nele, group, '16:52', L('Kirschkuchen kommt von Oma. #essen', 'Grandma is making cherry cake. #food'));
  const [hut] = await photos(jonas, group, '17:31', ['huette', 'see']); await react(mira, hut, '😍'); await react(tarek, hut, '😍');
  await say(jonas, group, '17:32', L('So sah es letztes Jahr aus.', 'This is what it looked like last year.'));
  await say(mira, group, '17:35', L('Noch dreimal schlafen!', 'Three more sleeps!'), { style: { id: 'froh3', deco: ['konfetti'] } });
  await say(nele, group, '17:38', L('Ich packe die Karten und die Hängematte ein. #packliste', 'I’ll pack the cards and the hammock. #packing'));
  const lamp = await say(tarek, group, '17:41', L('Stirnlampen nicht vergessen, der Weg zum Steg ist stockdunkel. #packliste', 'Don’t forget headlamps, the path to the jetty is pitch dark. #packing')); await react(jonas, lamp, '👍');

  // Today, Jonas: fonts and decorations
  await say(jonas, nele, '17:50', L('Der Chef hat den Freitag genehmigt!', 'The boss said yes to Friday!'), { style: { id: 'jube2', deco: ['konfetti', 'sterne'] } });
  await say(nele, jonas, '17:51', L('Auf ins Abenteuer!', 'Off on an adventure!'), { style: { id: 'mittelerde', size: 120, deco: ['schnoerkel'] } });
  await say(jonas, nele, '17:53', L('Nur der Zug hat schon wieder Verspätung.', 'But the train is late yet again.'), { style: { id: 'wut3', deco: ['blitze'] } });
  await say(nele, jonas, '17:54', L('Atmen. Der See läuft nicht weg.', 'Breathe. The lake isn’t going anywhere.'), { style: { id: 'traeum1', deco: ['wolken'] } });
  await say(jonas, nele, '17:56', L('pruefe Laune … 100 %', 'checking mood … 100%'), { style: { id: 'technik' } });
  const love = await say(nele, jonas, '17:58', L('Ich freu mich so auf euch', 'I can’t wait to see you all'), { style: { id: 'zart1', size: 130, deco: ['herzen', 'ranken'] } }); await react(jonas, love, '❤️');

  // Today, Mira: pictures and voice message
  await say(mira, nele, '18:02', L('Rate mal, wer auf meinem Koffer sitzen wollte', 'Guess who wanted to sit on my suitcase'));
  const [cat] = await photos(mira, nele, '18:02', ['katze']); await react(nele, cat, '😂');
  await say(nele, mira, '18:04', L('Pack sie einfach mit ein 😄', 'Just pack her too 😄')); await voice(mira, nele, '18:06', 14.2);
  await say(nele, mira, '18:08', L('Haha, abgemacht!', 'Haha, deal!'));
  const [cake] = await photos(hilde, nele, '18:12', ['kuchen']); await react(nele, cake, '😍');
  await say(hilde, nele, '18:13', L('Für dich und deine Freunde', 'For you and your friends'), { style: { id: 'herzlich', deco: ['blumen'] } });

  // Only for Nele
  await nele.run(async (m, { from, kayak, todos, lamps, off }) => {
    await m.saveFavorite({ title: kayak, topic: { id: 'canoeing' }, why: '' }).catch(() => {});
    for (const text of todos) await m.addTodo({ text });
    await m.addTodo({ text: lamps, from }); await m.addTodo({ text: off }); await m.tickTodo(m.todos().find(t => t.text === off).id, true);
  }, { from: { conv: group.id, id: lamp }, kayak: L('Kajakfahren', 'Kayaking'), todos: [L('Bei Oma den Kuchen abholen', 'Pick up the cake from Grandma'), L('Hängematte suchen', 'Find the hammock'), L('Pflanzen gießen lassen', 'Ask someone to water the plants')], lamps: L('Stirnlampen nicht vergessen', 'Don’t forget headlamps'), off: L('Freitag Urlaub eintragen', 'Put in for Friday off') });
  const today = await nele.run(() => { const d = new Date(), f = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; const y = new Date(d - 864e5); return [f(d), f(y)]; });
  await nele.run(async (m, { days: [now, before], text, parts }) => {
    await m.saveDiary({ day: before, text, style: { id: 'schwung', size: 120, paper: 'pergament', ink: 'sepia' } });
    await m.saveDiary({ day: now, form: 'dank', parts, style: null });
  }, { days: today, text: L('Lange mit Oma telefoniert. Sie hat vom ersten Sommer am See erzählt, als es dort noch keinen Steg gab.', 'Long call with Grandma. She told me about the first summer at the lake, before there was a jetty.'),
    parts: [L('Der Spaziergang in der Mittagspause', 'The walk in my lunch break'), L('Endlich die Kisten im Flur ausgeräumt', 'Finally unpacked the boxes in the hall'), L('Dass alle vier am Wochenende können', 'That all four of us are free this weekend')] });
  await readAll(jonas, mira, tarek, hilde, nele);
  await clock(0, '18:24');

  // --- At the computer ---
  await nele.go(`chat/${group.id}`); await wait(1500);
  const light = await raw(nele);
  if (wants('rechner-hell')) await frame('rechner-hell', deskBox(light), DESK.width, TALL, .8);
  await nele.page.evaluate(() => globalThis.accantoLook('dark'));
  if (wants('rechner-dunkel')) await frame('rechner-dunkel', deskBox(await raw(nele), DESK.width, true), DESK.width, TALL, .8);
  await nele.page.evaluate(() => globalThis.accantoLook('light'));

  // --- Second device: the phone, signed in with the same secret key ---
  await nele.run(m => m.setDevices(true)); await wait(2500);
  const hand = await open('hand', 'Nele', { key: await nele.run(m => m.me.nsec) });
  await until(() => hand.run((m, id) => m.contacts().length === 4 && !!m.conversation(id)?.last && m.conversations().filter(c => c.last).length >= 5, group.id), 'Abgleich', 40_000);
  await until(() => hand.run((m, id) => !!m.message(id), lamp), 'Verlauf'); await wait(5000); await readAll(hand);
  await until(() => hand.run((m, ids) => ids.every(id => m.picture(id)), [nele, jonas, mira, tarek, hilde].map(p => p.key)), 'Bilder auf dem Handy').catch(e => console.warn(e.message));
  await hand.go(`chat/${group.id}`); await wait(1500);
  if (wants('zwei-geraete')) {
    const w = 1000, h = Math.round(w / DESK.width * DESK.height) + 28, small = 262, tall = Math.round(small / PHONE.width * PHONE.height);
    await frame('zwei-geraete', deskBox(light, w) + phoneBox(await raw(hand), w - 110, h - tall + 60, small), w - 110 + small, h + 62, .8);
  }
  await hand.go(`chat/${jonas.key}`); await phoneShot('schriften', hand);
  await hand.go(`chat/${mira.key}`); await phoneShot('bilder', hand);
  await hand.go(`chat/${group.id}/t/${L('essen', 'food')}`); await phoneShot('thread', hand);
  await hand.go(`game/${game}`); await phoneShot('schach', hand);
  await hand.go('todos'); await phoneShot('todos', hand);
  await hand.go('diary'); await phoneShot('tagebuch', hand);
  await hand.go('add'); await phoneShot('einladung', hand);
  await hand.go('settings/look'); await hand.page.locator('.symbol-pick [data-symbol=petrol]').click(); await phoneShot('farben', hand); await hand.page.locator('.symbol-pick [data-symbol=pflaume]').click();
  await hand.go('settings/keys'); await hand.page.evaluate(title => [...document.querySelectorAll('#main section')].find(x => x.textContent.startsWith(title)).scrollIntoView(), L('Sicherung', 'Backup')); await phoneShot('mehrere-geraete', hand);

  // Choosing a font
  await hand.go(`chat/${jonas.key}`); await hand.page.locator('.compose textarea').fill(L('Wer zuerst am Steg ist!', 'Race you to the jetty!'));
  await hand.page.getByRole('button', { name: L('Stil dieser Nachricht', 'Style for this message') }).click(); await hand.page.locator('.style-pick').first().click(); await phoneShot('gefuehl', hand);
  await hand.page.keyboard.press('Escape'); await hand.page.locator('.compose textarea').fill('');

  // Status picture of Jonas
  await jonas.run(async (m, { data, title, text }, platform) => {
    const image = await platform.openFace(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: 'image/jpeg' }), 3840);
    await m.addShot({ ...await platform.encodeShot(image, 300, 0, 600, 900), title, text, style: { id: 'traeum1', deco: ['sterne'] } });
  }, { data: art.see.toString('base64'), title: L('Letzter Abend am See', 'Last evening at the lake'), text: L('Bald sitzen wir wieder hier.', 'We’ll be back here soon.') });
  await until(() => hand.run((m, id) => m.shots(id).length > 0 && !!m.shots(id)[0].url, jonas.key), 'Statusbild');
  await hand.go(`contact/${jonas.key}`); await hand.page.locator('.shot-strip button').first().click(); await wait(1200); await phoneShot('statusbild', hand);
  await hand.page.keyboard.press('Escape'); await wait(300);

  // Live location
  if (wants('standort')) {
  const spots = { hand: [52.4424, 13.2180], jonas: [52.4391, 13.2093], mira: [52.4462, 13.2236] };
  await hand.run((m, id) => m.startFind(id, 60), group.id); await wait(800);
  for (const p of [jonas, mira]) { await until(() => p.run((m, id) => !!m.openFind(id), group.id), 'Standort'); await p.run((m, id) => m.startFind(id, 60), group.id); }
  await hand.go(`find/${group.id}`);
  for (let i = 8; i >= 0; i--) { for (const p of [hand, jonas, mira]) { const [lat, lon] = spots[p.id]; await p.page.context().setGeolocation({ latitude: lat - i * .00022, longitude: lon - i * (p === jonas ? .0004 : -.0004), accuracy: 6 }); } await wait(1800); }
  await wait(9000); await phoneShot('standort', hand);
  for (const p of [hand, jonas, mira]) await p.run((m, id) => m.endFind(id), group.id);
  }

  // Video call
  if (wants('anruf')) {
  await hand.go(`chat/${mira.key}`);
  for (const [p, who] of [[hand, 'nele'], [mira, 'mira']]) await p.page.evaluate(x => { globalThis.lens = x; }, (await paint(camera(who))).toString('base64'));
  await hand.run(async (m, id) => { const { openMedia } = await import('/src/platform/media.js'); const { audio, video } = await openMedia(true); await m.startCall(id, { audio, video }, true); }, mira.key);
  await until(() => mira.run(m => m.phone.view()?.state === 'ring'), 'Klingeln');
  await mira.run(async m => { const { openMedia } = await import('/src/platform/media.js'); const { audio, video } = await openMedia(true); await m.acceptCall({ audio, video }); });
  await until(() => hand.run(m => !!m.phone.view()?.since), 'Anruf'); await wait(9000); await phoneShot('anruf', hand);
  await hand.run(m => m.phone.hangup());
  }
} catch (e) {
  console.error(e); process.exitCode = 1;
  for (const p of Object.values(people)) await p.page.screenshot({ path: `${process.env.TMPDIR ?? '/tmp'}/fehler-${p.id}.png` }).catch(() => {});
} finally { await browser.close(); await server.close(); }
