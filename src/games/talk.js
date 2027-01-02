// Questions to get to know each other. Nobody wins and nobody waits for a turn (free): whoever has an idea asks, and both answer.
//   'frage <ref> <hash> <geheim>'           a question from the list together with the asker's commitment to their own answer
//   'eigen <hash> <geheim> <text>'          the same with a question of their own
//   'antwort <id> <text>'                   the other person answers in the open, because the asker is already bound
//   'zeig <id> <salt> <text>'               the asker's app reveals, by itself and at once
//   'weiter <id>'                           skipped by either of them: no answer is shown, and nobody is told
// <id> is the move the question came in. <ref>: 'o1.17' an open question, 'p1.3,14,15' pairs to choose from; list.number. The texts are in src/data/talk-<language>.json.
// Numbers never change their meaning and the lists only grow: an older app says that it does not know a question instead of showing another one.
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '../core/bytes.js';

export const LIST = 1, ROUND = 5, MAX_ANSWER = 500, MAX_QUESTION = 200;
const MAX_ASKED = 200; // stays below what a game may hold in moves per person (STACK in messenger.js)
const ID = '[0-9a-f]{64}', SECRET = '[A-Za-z0-9+/=]{1,2600}';
const ASK = new RegExp(`^frage (([op])(\\d{1,3})\\.(\\d{1,3}(?:,\\d{1,3}){0,9})) (${ID}) (${SECRET})$`), OWN = new RegExp(`^eigen (${ID}) (${SECRET}) (.+)$`, 's');
const ANSWER = new RegExp(`^antwort (${ID}) (.+)$`, 's'), SHOW = new RegExp(`^zeig (${ID}) ([0-9a-f]{32}) (.+)$`, 's'), SKIP = new RegExp(`^weiter (${ID})$`);

/** Free text as it may be sent: no control characters except line breaks */
export const clean = (text, max = MAX_ANSWER) => String(text ?? '').replace(/\r\n?/g, '\n').replace(/(?!\n)[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, max).toWellFormed().trim();
const tidy = (text, max) => text === clean(text, max);
/** An answer fits: text, or for pairs one character each: 0, 1 or - for passed over */
const fits = (q, text) => q.kind === 'pairs' ? text.length === q.items.length && /^[01-]*[01][01-]*$/.test(text) : tidy(text);
const refOf = q => q.kind === 'own' ? q.text : q.ref;
const seal = (q, text, salt) => bytesToHex(sha256(utf8ToBytes(`${salt}|${refOf(q)}|${text}`)));
const change = (state, q, what) => ({ ...state, asked: state.asked.map(x => x === q ? { ...q, ...what } : x) });
const settled = state => state.asked.length >= MAX_ASKED && state.asked.every(q => q.stage !== 'open' && q.stage !== 'answered') ? { ...state, over: { winner: null, reason: 'Finished' } } : state;

/** what: { kind: 'open', items: [17] } | { kind: 'pairs', items: [3, 14, …] } | { kind: 'own', text }; salt: 32 random hex digits; lock: seals something for the user's own devices */
export function ask(what, answer, salt, lock) {
  const ref = what.kind === 'own' ? null : `${what.kind === 'pairs' ? 'p' : 'o'}${LIST}.${what.items.join()}`, hash = seal({ ...what, ref }, answer, salt), secret = lock(JSON.stringify({ salt, answer }));
  return ref ? `frage ${ref} ${hash} ${secret}` : `eigen ${hash} ${secret} ${what.text}`;
}
/** What the asker answered, for their own devices → { salt, answer } or null */
export function mine(q, open) {
  try { const { salt, answer } = JSON.parse(open(q.secret)); return seal(q, answer, salt) === q.hash ? { salt, answer } : null; } catch { return null; }
}
export const reveal = (q, { salt, answer }) => `zeig ${q.id} ${salt} ${answer}`;

/** Questions already asked, as numbers; several games with the same person count together */
export const used = (states, kind) => new Set(states.flatMap(s => s.asked).filter(q => q.kind === kind && q.list === LIST).flatMap(q => q.items));
/** The next one from a list ordered from easy to more personal: only the beginning at first, a little further with every question. gone: not these, as long as there are others. */
export function pick(size, gone, count = 1, rnd = Math.random) {
  const all = [...Array(size).keys()], rest = all.filter(i => !gone.has(i)), from = rest.length >= count ? rest : all, pool = from.slice(0, Math.max(count, 10)), out = [];
  while (out.length < count && pool.length) out.push(...pool.splice(Math.floor(rnd() * pool.length), 1));
  return out;
}

export default {
  id: 'talk', title: 'Questions', free: true,
  start: () => ({ turn: 0, over: null, asked: [] }),
  moves: () => [],
  /** Is this person the one to do something? Whoever was invited may begin. */
  due: (state, player) => state.asked.some(q => q.stage === 'open' && q.by !== player) || (!state.asked.length && player === 0),
  /** Is a question waiting for an answer? */
  pending: state => state.asked.some(q => q.stage === 'open'),
  /** Nobody needs to hear of these: a question passed over, and what one's own app reveals */
  quiet: (move, own) => move.startsWith('weiter ') || (own && move.startsWith('zeig ')),
  play(state, player, move, id) {
    if (state.over || ![0, 1].includes(player) || typeof move !== 'string' || move.length > 3000) return null;
    const open = (q, by) => q.id && q.stage === 'open' && (by === undefined || q.by === by); let m;
    if ((m = ASK.exec(move)) || (m = OWN.exec(move))) {
      const own = m.length === 4, [hash, secret] = own ? [m[1], m[2]] : [m[5], m[6]], items = own ? [] : m[4].split(',').map(Number), kind = own ? 'own' : m[2] === 'p' ? 'pairs' : 'open';
      if (own ? !tidy(m[3], MAX_QUESTION) || m[3].includes('\n') : new Set(items).size !== items.length || (kind === 'open' && items.length !== 1)) return null;
      // One at a time: nobody gets a pile of questions. A copied commitment is none.
      if (state.asked.length >= MAX_ASKED || state.asked.some(q => q.hash === hash || (q.stage === 'open' && q.by === player))) return null;
      return { ...state, asked: [...state.asked, { id, by: player, kind, ...(own ? { text: m[3] } : { ref: m[1], list: Number(m[3]), items }), hash, secret, stage: 'open', answers: [null, null] }] };
    }
    const find = (test = () => true) => m && state.asked.find(q => q.id === m[1] && test(q));
    const write = (q, text, stage) => settled(change(state, q, { stage, answers: q.answers.map((x, i) => i === player ? text : x) })); let q;
    if (m = ANSWER.exec(move)) return (q = find(x => open(x, 1 - player))) && fits(q, m[2]) ? write(q, m[2], 'answered') : null;
    if (m = SHOW.exec(move)) return (q = find(x => x.stage === 'answered' && x.by === player)) && fits(q, m[3]) && seal(q, m[3], m[2]) === q.hash ? write(q, m[3], 'done') : null;
    if (m = SKIP.exec(move)) return (q = find(x => open(x))) ? settled(change(state, q, { stage: 'skipped' })) : null;
    return null;
  },
};
