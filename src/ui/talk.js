// Questions: both answer the same one and only then see what the other person wrote. Rules in games/talk.js; here are the cards, and the lists of questions, which are only loaded when someone opens this.
import { bytesToHex, randomBytes } from '../core/bytes.js';
import { LIST, MAX_ANSWER, MAX_QUESTION, ROUND, ask, clean, mine, pick, used } from '../games/talk.js';
import { avatar, gameStatus, h, icon, iconBtn, menuSheet, toast } from './dom.js';
import { capital, lang, list, t } from './lang.js';
import { fitKeyboard, page } from './parts.js';

const KINDS = ['open', 'pairs'], fail = e => toast(t(e.message));
let texts = null, loading = null; // { open: [question], pairs: [[a, b]] }
const fetched = async id => { const r = await fetch(new URL(`../data/talk-${id}.json`, import.meta.url)); if (!r.ok) throw new Error(`Status ${r.status}`); return r.json(); };
const load = () => loading ??= fetched(lang()).catch(e => { if (lang() === 'en') throw e; return fetched('en'); }).then(x => { texts = x; }).catch(e => { loading = null; throw e; });
/** What a question reads in the user's own language: text, [[a, b]] or null if this app does not know it yet */
function wording(q) {
  if (q.kind === 'own') return q.text;
  const all = q.items.map(i => (q.list ?? LIST) === LIST && texts?.[q.kind][i]);
  return all.every(Boolean) ? q.kind === 'pairs' ? all : all[0] : null;
}

/** One conversation made of questions per person: whoever taps the game again goes on where they were → id */
export async function meet(m, conv) {
  const open = m.plays().filter(g => g.game === 'talk' && g.conv === conv && !g.over).sort((a, b) => b.moves.length - a.moves.length || (a.id < b.id ? -1 : 1))[0];
  return (open ?? await m.invitePlay(conv, 'talk')).id;
}

const drafts = new Map(); // game (own question) or game and question → what has been typed or chosen, as long as the app is open

/** seat(table): chat below or next to it, see game.js */
export function render(root, { id }, ctx, seat) {
  const { m } = ctx, bar = h('div'), body = h('div', { class: 'game talk' }), table = h('div', { class: 'game-table' }, page(body)), chat = seat(table);
  const status = h('div', { class: 'game-said', role: 'status' }), top = h('div', { class: 'game-state' }, status), cards = new Map();
  let gone = false, sending = false, broken = false, here = '';
  root.append(bar, table);
  const unfit = fitKeyboard(root), who = (g, player) => player === g.me ? t('You') : m.displayName(g.players[player]).split(' ')[0];
  const face = (g, player) => player === g.me ? avatar(m.me.pubkey, m.me.name, { small: true }) : avatar(g.conv, m.displayName(g.conv), { small: true });

  async function play(move, key) {
    if (sending) return;
    sending = true;
    try { await m.playMove(id, move); drafts.delete(key); body.closest('.scroll').scrollTop = 0; } catch (e) { fail(e); } finally { sending = false; draw(); }
  }

  // --- Asking and answering ---
  function begin(kind, seen = new Set()) {
    const g = m.game(id), states = m.plays().filter(x => x.game === 'talk' && x.conv === g.conv).map(x => x.state), gone = kind === 'own' ? null : new Set([...used(states, kind), ...seen]);
    const what = kind === 'own' ? { kind, text: '' } : { kind, items: pick(texts[kind].length, gone, kind === 'pairs' ? ROUND : 1) };
    drafts.set(id, { what, text: '', picks: [], seen: new Set([...seen, ...what.items ?? []]), n: (drafts.get(id)?.n ?? 0) + 1 });
    draw(); if (kind === 'own') body.querySelector('input').focus();
  }
  /** One question to answer. d: the draft; send(answer) and the buttons to the left of it */
  function form(q, d, text, send, others, head) {
    const go = h('button', { type: 'button', class: 'btn primary', onclick: () => send(q.kind === 'pairs' ? q.items.map((_, i) => d.picks[i] ?? '-').join('') : clean(d.text)) }, t('Send'));
    const ready = () => { go.disabled = q.kind === 'pairs' ? !d.picks.some(Boolean) : !clean(d.text) || (q.kind === 'own' && !clean(q.text, MAX_QUESTION)); };
    const own = q.kind === 'own' && !q.id && h('input', { class: 'input', maxlength: MAX_QUESTION, value: q.text, placeholder: t('What would you like to know?'), 'aria-label': t('Your own question'), oninput: e => { q.text = e.target.value; ready(); } });
    const field = q.kind !== 'pairs' && h('textarea', { class: 'input', rows: 3, maxlength: MAX_ANSWER, placeholder: t('Your answer'), 'aria-label': t('Your answer'), oninput: e => { d.text = e.target.value; ready(); } });
    if (field) field.value = d.text;
    const either = q.kind === 'pairs' && h('div', { class: 'talk-pairs' }, text.map((pair, i) => h('div', { class: 'talk-pair', role: 'group', 'aria-label': pair.join(' / ') }, pair.map((word, side) => h('button', { type: 'button', 'aria-pressed': String(d.picks[i] === String(side)),
      onclick: ({ currentTarget: el }) => { d.picks[i] = d.picks[i] === String(side) ? undefined : String(side); [...el.parentNode.children].forEach((x, k) => x.setAttribute('aria-pressed', String(d.picks[i] === String(k)))); ready(); } }, capital(word))))));
    ready();
    return h('section', { class: 'talk-card' }, head, own || (q.kind !== 'pairs' && h('h2', {}, text)), field, either, h('div', { class: 'talk-actions' }, others, go));
  }
  const asked = d => form(d.what, d, d.what.kind === 'own' ? '' : wording(d.what), answer => play(ask(d.what.kind === 'own' ? { ...d.what, text: clean(d.what.text, MAX_QUESTION) } : d.what, answer, bytesToHex(randomBytes(16)), x => m.sealForMe(x)), id),
    [iconBtn('close', t('Cancel'), () => { drafts.delete(id); draw(); }), d.what.kind !== 'own' && h('button', { type: 'button', class: 'btn', onclick: () => begin(d.what.kind, d.seen) }, t('Another one'))]);
  const skip = q => h('button', { type: 'button', class: 'btn', onclick: () => play(`weiter ${q.id}`) }, t('Skip'));
  /** Above a question somebody thought up */
  const by = (g, q) => q.kind === 'own' && h('p', { class: 'talk-by small muted' }, face(g, q.by), who(g, q.by));
  function answering(g, q) {
    const key = `${id} ${q.id}`, text = wording(q);
    if (!text) return h('section', { class: 'talk-card' }, h('p', {}, texts ? t('Get the latest version of Accanto to join in.') : t('Loading…')), h('div', { class: 'talk-actions' }, skip(q)));
    if (!drafts.has(key)) drafts.set(key, { text: '', picks: [] });
    return form(q, drafts.get(key), text, answer => play(`antwort ${q.id} ${answer}`, key), skip(q), by(g, q));
  }

  // --- What has been answered ---
  function shown(g, q) {
    const own = q.by === g.me && !q.answers[g.me] ? mine(q, x => m.openForMe(x))?.answer : null, answers = q.answers.map((x, p) => p === g.me ? x ?? own : x), text = wording(q), other = 1 - g.me;
    const name = who(g, other), note = q.stage === 'open' ? t('{name} sees your answer after answering too.', { name }) : q.by === other && q.stage === 'answered' ? t('{name}’s answer is on its way', { name }) : '';
    const line = p => answers[p] && h('div', { class: 'talk-answer' }, face(g, p), h('div', { class: 'grow' }, h('span', { class: 'block small muted' }, who(g, p)), h('p', {}, answers[p])));
    let said = q.kind !== 'pairs' && [line(other), line(g.me)], same = '';
    if (q.kind === 'pairs' && text) {
      const chose = (i, side) => [other, g.me].filter(p => answers[p]?.[i] === String(side)), met = text.flatMap((pair, i) => pair.filter((_, side) => chose(i, side).length === 2)), apart = text.some((_, i) => [0, 1].every(side => chose(i, side).length === 1));
      if (q.stage === 'done' || q.by === g.me) same = met.length ? t('You have this in common: {topics}', { topics: list(met) }) : apart ? t('So different! Plenty to talk about.') : '';
      said = h('div', { class: 'talk-pairs' }, text.map((pair, i) => h('div', { class: 'talk-pair' }, pair.map((word, side) => { const people = chose(i, side); return h('div', { class: people.length === 2 ? 'both' : people.length ? 'one' : '' }, h('span', {}, capital(word)), people.length > 0 && h('span', { class: 'talk-who', role: 'img', 'aria-label': list(people.map(p => who(g, p))) }, people.map(p => face(g, p)))); }))));
    }
    return h('section', { class: 'talk-card' }, by(g, q), q.kind !== 'pairs' && text && h('h2', {}, text), same && h('p', { class: 'talk-same' }, same), said, note && h('p', { class: 'small muted' }, note), q.stage === 'open' && h('div', { class: 'talk-actions' }, skip(q)));
  }
  const again = async () => { try { ctx.go(`game/${await m.playAgain(id)}`, { replace: true }); } catch (e) { fail(e); } };
  const retry = () => { broken = false; load().catch(e => { console.warn('Questions', e.message); broken = true; }).finally(draw); };
  const choose = first => broken ? h('section', { class: 'talk-card' }, h('p', {}, t('That didn’t work')), h('div', { class: 'talk-actions' }, h('button', { type: 'button', class: 'btn primary', onclick: retry }, t('Try again'))))
    : h('section', { class: 'talk-next' }, first && h('p', { class: 'muted' }, t('You both answer, then you see each other’s answers.')),
      KINDS.map(kind => h('button', { type: 'button', class: 'btn primary', disabled: !texts, onclick: () => begin(kind) }, kind === 'pairs' ? t('This or that') : t('Question'))), h('button', { type: 'button', class: 'btn plain', onclick: () => begin('own') }, icon('edit'), t('Your own question')));

  /** Cards stay where they are as long as nothing about them changes: whoever is writing is not interrupted. */
  function draw() {
    const g = m.game(id);
    if (!g) { bar.replaceChildren(); return body.replaceChildren(h('div', { class: 'empty' }, h('p', {}, t('This game isn’t here anymore.')))); }
    if (g.id !== id) { if (!gone) { gone = true; ctx.go(`game/${g.id}`, { replace: true }); } return; }
    chat.sit(g.conv); if (!document.hidden) m.markSeen(id);
    const title = t(g.engine.title), foe = m.displayName(g.conv), names = `${foe} ${!!texts} ${broken}`, { over, state } = g;
    if (here !== foe) { here = foe; bar.replaceChildren(h('header', { class: 'bar' }, iconBtn('back', t('Back'), ctx.back), h('div', { class: 'title' }, h('h1', { class: 'ellipsis' }, title), h('div', { class: 'small muted ellipsis' }, foe)), iconBtn('more', t('More'), () => menuSheet([{ icon: 'reply', label: t('Go to chat'), run: () => ctx.go(`chat/${g.conv}`) }], { title })))); }
    const now = gameStatus(m, g); if (status.textContent !== now) status.replaceChildren(h('strong', {}, now));
    top.classList.toggle('turn', g.turn);
    const own = !over && drafts.get(id), theirs = state.asked.find(q => q.stage === 'open' && q.by !== g.me), waiting = state.asked.find(q => q.stage === 'open' && q.by === g.me), past = state.asked.filter(q => ['answered', 'done'].includes(q.stage)).reverse(), wanted = [];
    const card = q => wanted.push([q.id, `${q.stage} ${names}`, () => shown(g, q)]);
    const busy = own && (own.what.kind === 'own' || texts) ? ['own', `${own.n}`, () => asked(own)] : theirs && [`re ${theirs.id}`, names, () => answering(g, theirs)];
    if (!own || g.turn) wanted.push(['top', '', () => top]); // while choosing a question only if something has come in
    if (busy) wanted.push(busy); else if (waiting) card(waiting); else if (past.length) card(past.shift());
    if (over) wanted.push(['again', '', () => h('button', { type: 'button', class: 'btn primary', onclick: again }, t('Play again'))]); else if (!busy && !waiting) wanted.push(['next', `${past.length || state.asked.length > 0} ${names}`, () => choose(!state.asked.length)]);
    past.forEach(card);
    table.classList.toggle('asking', !!busy);
    const keys = new Set(wanted.map(x => x[0])); for (const [k, { el }] of cards) if (!keys.has(k)) { el.remove(); cards.delete(k); }
    let cursor = body.firstChild;
    for (const [k, sig, build] of wanted) {
      const old = cards.get(k); let el = old?.el;
      if (old?.sig !== sig) { el = build(); if (old) { if (cursor === old.el) cursor = el; old.el.replaceWith(el); } cards.set(k, { el, sig }); }
      if (cursor === el) cursor = el.nextSibling; else body.insertBefore(el, cursor);
    }
  }

  const onChange = ({ detail: { type, message } }) => { if ((type === 'message' && (message.id === id || message.type === 'game')) || ['contacts', 'moved'].includes(type)) draw(); };
  m.addEventListener('change', onChange); document.addEventListener('visibilitychange', draw);
  draw(); if (!texts) retry();
  return () => { m.removeEventListener('change', onChange); document.removeEventListener('visibilitychange', draw); chat.leave(); unfit(); };
}
