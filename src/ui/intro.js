// Kurze Einführung: vor der ersten Namenseingabe (onboarding.js) und später noch einmal aus „Über Accanto“.
import { privacySheet } from './about.js';
import { h, icon, iconBtn } from './dom.js';
import { burningHero } from './fire.js';
import { t } from './lang.js';
import { langSelect } from './parts.js';
import { applyStyle } from './style.js';
import { symbolPicker } from './symbol.js';

const KEY = 'accanto-einfuehrung', calm = matchMedia('(prefers-reduced-motion: reduce)');
export const seen = () => { try { return !!localStorage.getItem(KEY); } catch { return false; } };
export const sawIt = () => { try { localStorage.setItem(KEY, '1'); } catch { /* privater Modus */ } };

// --- Bilder ---
const s = (tag, attrs = {}, ...children) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
};
const at = (x, y, ...children) => s('g', { transform: `translate(${x} ${y})` }, ...children);
const path = (d, cls) => s('path', { d, class: cls });
const box = (x, y, width, height, rx, cls) => s('rect', { x, y, width, height, rx, class: cls });
const svg = (...children) => s('svg', { viewBox: '0 0 320 220', class: 'intro-svg', 'aria-hidden': 'true' }, ...children);

/** Eine der beiden Gestalten aus dem Logo, Füße bei (0, 0). arm: 1 hebt die rechte Hand, -1 die linke. */
const person = (x, y, color, arm = 0) => at(x, y, path('M-25 0v-26a25 25 0 0 1 50 0v26z', color), s('circle', { cy: -69, r: 16, class: color }),
  arm ? s('g', { transform: `scale(${arm} 1)` }, path('M18-28q16-4 19-30', `arm ${color}`)) : '');
const envelope = (x, y) => at(x, y, box(-21, -14, 42, 28, 5, 'paper'), path('M-19-11 0 4l19-15', 'line'), s('circle', { cy: 4, r: 5.5, class: 'gold' }));
const balloon = (x, y, w, flip, ...inside) => at(x, y, path(`M${-w / 2 + 12}-17h${w - 24}a12 12 0 0 1 12 12v10a12 12 0 0 1-12 12h${flip ? 0 : -w + 34}l-10 10v-10h${flip ? -w + 34 : 0}a12 12 0 0 1-12-12v-10a12 12 0 0 1 12-12z`, flip ? 'mine' : 'paper'), ...inside);
const words = (...rows) => rows.map(([x, y, w]) => path(`M${x} ${y}h${w}`, 'words'));
const phone = (x, y) => at(x, y, box(-33, -62, 66, 124, 12, 'phone'), box(-26, -52, 52, 98, 5, 'paper'), path('M-7 54h14', 'line'));

const letters = () => {
  const line = (own, id, text) => { const el = h('div', { class: `bubble ${own ? 'own' : 'other'}` }, h('div', { class: 'msg-text' }, text)); applyStyle(el, { id }); return el; };
  return h('div', { class: 'intro-letters', 'aria-hidden': 'true' },
    line(false, 'schwung', t('Coming to the seaside?')), line(true, 'technik', t('Only if there’s ice cream.')), line(false, 'mittelerde', t('Off on an adventure!')), line(true, 'herzlich', t('I’m already packing!')),
    h('span', { class: 'chip thread' }, icon('hash'), t('vacation')));
};
const bluetooth = () => h('div', { class: 'intro-swap', 'aria-hidden': 'true' }, svg(
  person(62, 214, 'brand', 1), person(258, 214, 'gold', -1), balloon(92, 66, 96, false, ...words([-34, -5, 58], [-34, 6, 36])), balloon(226, 40, 96, true, ...words([-34, -5, 40], [-34, 6, 62])),
  path('M124 150q9 12 0 24M138 142q15 20 0 40', 'wave a'), path('M196 150q-9 12 0 24M182 142q-15 20 0 40', 'wave b'), at(148, 150, path('M7 8l10 8-5 4.5v-17L17 8 7 16', 'line strong'))),
h('span', { class: 'chip' }, icon('share'), t('Exchange Nostr contacts')));
/** Das Symbol der App, nur winken die beiden hier; darunter seine Farben */
const symbol = native => h('div', { class: 'intro-symbol' }, s('svg', { viewBox: '0 0 167 167', class: 'intro-svg', 'aria-hidden': 'true' }, person(55.5, 126, 'a', -1), person(111.5, 126, 'b', 1)),
  h('p', { class: 'muted small' }, t('Pick the colours of your icon')), symbolPicker({ native }), langSelect());
/** Was andere verlangen, durchgestrichen; dazu die Gestalt mit ihrem Schlüssel. */
const noAccount = () => h('div', { class: 'intro-free', 'aria-hidden': 'true' }, h('div', { class: 'intro-crossed' }, [t('Phone number'), t('Email address'), t('Password')].map(x => h('span', { class: 'chip' }, x))),
  svg(person(128, 214, 'brand', 1), at(186, 92, s('g', { class: 'key' }, s('circle', { r: 21, class: 'key-line' }), path('M21 0h58M62 0v17M78 0v13', 'key-line')))));
const invitation = () => svg(person(54, 214, 'brand', 1), person(266, 214, 'gold', -1),
  at(160, 92, box(-58, -58, 116, 116, 18, 'paper'), ...[[-42, -42], [14, -42], [-42, 14]].flatMap(([x, y]) => [box(x, y, 28, 28, 7, 'ring'), box(x + 9, y + 9, 10, 10, 2, 'brand')]),
    path('M18 18h8v8h-8zM34 18h8M18 38h8M34 30h8v12h-8M-8-38v12M0-20h-8M-4-4h12M-40 0h10M-20 0h4M24 0h16M-4 12v14M4 38h-8', 'dots')));
const closed = () => svg(phone(72, 114), at(72, 98, s('g', { transform: 'translate(-24 -26) scale(2)' }, path('M7 11h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', 'line strong'))),
  at(72, 146, ...words([-16, 0, 32])), path('M118 104h76', 'way'), s('g', { class: 'letter' }, envelope(146, 104)),
  ...[62, 102, 142].flatMap(y => [box(206, y, 92, 34, 9, 'rack'), s('circle', { cx: 222, cy: y + 17, r: 3.5, class: 'gold' })]), envelope(262, 79), envelope(262, 119), envelope(262, 159));

// --- Seiten ---
/** Bluetooth gibt es nur in der App, deshalb erzählt der Browser an dieser Stelle von Einladungen. */
export function introPages(native) {
  const fire = native && burningHero(s('svg', { viewBox: '0 0 320 220', class: 'intro-svg' }, person(46, 206, 'brand', 1), person(274, 206, 'gold', -1)));
  const page = (picture, title, text, ...more) => { const head = h('h2', { tabIndex: -1 }, title); return { title: head, el: h('div', { class: 'intro-page' }, h('div', { class: 'intro-picture' }, picture), h('div', { class: 'intro-text' }, head, h('p', {}, text), more)) }; };
  return {
    pages: [
      page(symbol(native), t('Welcome to Accanto'), t('“Accanto” is Italian for “next door” or “beside you”. That is what this is about: being close to the people who matter to you. Whether they are sitting next to you or far away.')),
      page(noAccount(), t('No account needed'), t('No sign-up, no phone number, no email address. You pick a name, and your key is created on your device. It belongs to you alone.')),
      page(closed(), t('Your data belongs to you'), t('Contacts and history live on your device, and a backup lets you take them anywhere. Servers only get sealed envelopes, and you decide which servers you use. No ads, no tracking.'),
        h('button', { type: 'button', class: 'btn plain small', onclick: () => privacySheet({ native }) }, icon('lock'), t('Privacy in plain words'))),
      page(letters(), t('Write the way you feel'), t('Every message can have its own handwriting, from Middle-earth to Sütterlin. And with a hashtag, a topic gets its own thread.')),
      ...native ? [
        page(fire.el, t('Who’s near you?'), t('Light a campfire or check the list on the home screen. Wave at someone who likes similar things. You only learn each other’s names once you’ve both waved.')),
        page(bluetooth(), t('Just the two of you at first'), t('After waving, you chat over Bluetooth. If you want to stay in touch, exchange your Nostr contacts with one tap and reach each other from anywhere.')),
      ] : [page(invitation(), t('You do the inviting'), t('Send someone your invite link or show the QR code. Strangers can’t write to you.'))],
    ],
    destroy: () => fire?.destroy(),
  };
}

/** Wischbare Seiten [{ el, title, bare: ohne Leiste, seen() }]. done: Ende und Überspringen; ohne done führt beides zur letzten Seite. */
export function pager(pages, { start = 0, done } = {}) {
  const steps = pages.filter(p => !p.bare), dots = steps.map(() => h('span')), end = pages.length - 1;
  let now = -1, aim = null;
  const status = h('span', { class: 'visually-hidden', role: 'status' }), next = h('button', { type: 'button', class: 'btn primary', onclick: () => now === end ? done() : go(now + 1) });
  const nav = h('div', { class: 'intro-nav' }, h('button', { type: 'button', class: 'btn plain', onclick: () => done ? done() : go(end) }, done ? t('Close') : t('Skip')), h('div', { class: 'intro-dots', 'aria-hidden': 'true' }, dots), next);
  const track = h('div', { class: 'intro-track' }, pages.map(p => h('section', { class: 'intro-panel' }, p.el)));
  // Die Leiste steht im Dokument vorn, sonst führte die Tabtaste zuerst in Seiten, die noch nicht zu sehen sind.
  const el = h('div', { class: 'intro' }, status, nav, track);

  function show(i) {
    if (i === now) return;
    const first = now < 0, p = pages[i], focused = nav.contains(document.activeElement);
    now = i;
    [...track.children].forEach((panel, n) => panel.classList.toggle('now', n === i));
    dots.forEach((dot, n) => dot.classList.toggle('on', n === i));
    nav.classList.toggle('away', !!p.bare);
    next.textContent = i === end ? t('Done') : t('Next');
    if (!first) status.textContent = p.bare ? '' : t('Page {n} of {total}: {title}', { n: i + 1, total: steps.length, title: p.title.textContent });
    if (p.bare && focused) p.title.focus({ preventScroll: true }); // die Leiste mit dem Knopf ist weg
    p.seen?.();
  }
  const place = i => Math.sign(getComputedStyle(track).direction === 'rtl' ? -1 : 1) * i * track.clientWidth;
  function go(i, behavior = calm.matches ? 'instant' : 'smooth') { aim = Math.abs(track.scrollLeft - place(i)) > 1 ? i : null; show(i); track.scrollTo({ left: place(i), behavior }); }
  track.addEventListener('scroll', () => {
    const i = Math.round(Math.abs(track.scrollLeft) / (track.clientWidth || 1));
    if (aim !== null && i !== aim) return; // unterwegs zur gewählten Seite
    aim = null; show(Math.min(end, i));
  }, { passive: true });
  for (const type of ['pointerdown', 'wheel', 'focusin', 'scrollend']) track.addEventListener(type, () => { aim = null; }, { passive: true });
  const size = new ResizeObserver(() => track.scrollTo({ left: place(now), behavior: 'instant' }));
  /** Erst aufrufen, wenn el im Dokument steht. */
  return { el, go, begin() { go(start, 'instant'); size.observe(track); }, destroy: () => size.disconnect() };
}

/** Noch einmal ansehen */
export function render(root, _params, ctx) {
  const intro = introPages(ctx.platform.native), view = pager(intro.pages, { done: () => ctx.back() });
  root.append(h('header', { class: 'bar' }, iconBtn('back', t('Back'), () => ctx.back()), h('div', { class: 'title' }, h('h1', { class: 'ellipsis' }, t('Intro')))), view.el); view.begin();
  return () => { view.destroy(); intro.destroy(); };
}
