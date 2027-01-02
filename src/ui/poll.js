// Polls, planning poker and decision poker: card in the chat, the page with answers and results, and creating them. What counts is worked out in core/poll.js.
import { DECKS, estimate, LEVELS, MAX_FIELDS, MAX_OPTIONS, missing, ranking, tally, UNSURE } from '../core/poll.js';
import { avatar, confirmSheet, h, icon, iconBtn, sheet } from './dom.js';
import { date, list, num, t, tk } from './lang.js';
import { guard, live, page, section, topBar } from './parts.js';
import { planTime, pollName } from './lines.js';

const KIND = { form: ['poll', tk('Ask one question or several: options, dates, numbers or text.')], plan: ['cards', tk('Everyone picks a card face down, then all are turned over at once.')], decide: ['flag', tk('Everyone rates the options face down, from “all for it” to “veto”.')] };
const LEVEL = [tk('Veto'), tk('Concerns'), tk('Can go along'), tk('All for it')]; // number = level
export const pollSign = kind => KIND[kind][0];
const short = n => num(n, { maximumFractionDigits: 1 });
/** Days are days, times are the same moment for everyone and are therefore sent in UTC */
const whenText = s => { const day = !s.includes('T'), d = new Date(day ? `${s}T12:00` : `${s}Z`); return date(d / 1000, { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }), ...(!day && { hour: '2-digit', minute: '2-digit' }) }); };
/** 0.5 is written the way it is here */
const shown = x => /^\d+[.,]\d+$/.test(x) ? num(Number(x.replace(',', '.'))) : x, card = (poll, i) => i === UNSURE ? '?' : shown(poll.options[i]);
export const names = (m, who) => list(who.map(p => p === m.me.pubkey ? t('You') : m.displayName(p)));
export const faces = (m, who) => who.length > 0 && h('span', { class: 'poll-faces', title: names(m, who), role: 'img', 'aria-label': names(m, who) }, who.slice(0, 8).map(p => avatar(p, m.displayName(p), { small: true })), who.length > 8 && h('span', { class: 'small' }, `+${num(who.length - 8)}`));

/** For list, quote and notification; once settled, with what came out */
/** Question and result, for the list of decisions */
export const pollText = (msg, m) => { const v = m.polls.view(msg), end = v ? outcome(v) : ''; return end ? `${msg.poll.title} ${end}` : msg.poll.title; };
function outcome(v) {
  if (v.pick !== null) return v.poll.kind === 'plan' ? [shown(v.poll.options[v.pick]), v.poll.unit].filter(Boolean).join(' ') : v.poll.options[v.pick];
  return '';
}
function state(v) {
  const { now, poll } = v, n = now.voted.length, all = v.people.length;
  if (v.pick !== null) return poll.kind === 'plan' ? t('Agreed: {result}', { result: outcome(v) }) : t('Decided: {result}', { result: outcome(v) });
  if (v.over && !n) return t('Finished without answers');
  if (!v.over && poll.hidden && now.shown) return t('Cards are on the table');
  const many = t('{n} of {all} have answered', { n: num(n), all: num(all) });
  if (v.over) return `${t('Finished|Poll')} · ${many}`;
  return poll.until ? `${many} · ${t('until {time}', { time: planTime(poll.until) })}` : many;
}
const single = poll => poll.kind === 'form' && poll.fields.length === 1 && ['one', 'many'].includes(poll.fields[0].t);

/** What was picked for one question with options. full: with who picked it, peek: a mere look from the chat */
function options(m, v, i, chosen, { full, peek } = {}) {
  const f = v.poll.fields[i], seen = v.now.shown && v.now.answers.size > 0, { rows, n } = tally(v.poll, i, v.now.answers);
  const tag = peek ? 'span' : 'div';
  return h(tag, { class: 'poll-options' }, rows.map((x, k) => {
    const value = x.own ? x.label : k, on = chosen?.some(c => c === value || (x.own && typeof c === 'string' && c.toLowerCase() === x.label.toLowerCase())), part = seen && n ? x.who.length / n : 0;
    return h(tag, { class: `poll-option ${on ? 'on' : ''}`, vars: { '--w': `${Math.round(part * 100)}%` } },
      on && h('span', { class: `poll-mark ${f.t}` }, icon('check', t('Your answer'))), h('span', { class: 'grow' }, x.label, full && seen && faces(m, x.who)), seen && h('b', {}, num(x.who.length)));
  }));
}
function deck(v, chosen, pick) {
  return h('div', { class: 'poll-deck', role: 'group', 'aria-label': t('Your card') }, [...v.poll.options.keys(), UNSURE].map(i => h('button', { type: 'button', class: 'poll-card', 'aria-pressed': String(chosen === i), 'aria-label': i === UNSURE ? t('Can’t say') : card(v.poll, i), onclick: () => pick(i) }, card(v.poll, i))));
}

export function pollCard(msg, { m, ctx }) {
  const v = m.polls.view(msg); if (!v) return h('p', {}, msg.poll.title);
  const { poll } = v, go = () => ctx.go(`poll/${msg.id}`), vote = guard(a => m.polls.vote(msg.id, a)), [sign] = KIND[poll.kind];
  const head = h('button', { type: 'button', class: 'poll-head', onclick: go }, h('span', { class: 'game-sign' }, icon(sign)), h('span', { class: 'grow' }, h('span', { class: 'block small poll-kind' }, pollName(poll.kind)), h('b', {}, poll.title), h('span', { class: 'block small' }, state(v))), icon('next'));
  const more = label => h('button', { type: 'button', class: 'btn small poll-more', onclick: go }, label);
  let rest;
  if (single(poll)) rest = [h('button', { type: 'button', class: 'poll-peek', onclick: go }, options(m, v, 0, v.own?.[0], { peek: true })), v.open && v.own === null && more(t('Answer'))]; // answering happens on the page, so that nobody votes by accident while reading
  else if (poll.kind === 'plan') rest = !v.now.shown ? deck(v, v.own, vote) : h('div', { class: 'poll-table' }, [...v.now.answers].map(([who, a]) => h('span', { class: 'poll-played' }, h('span', { class: 'poll-card' }, card(poll, a)), avatar(who, m.displayName(who), { small: true }))));
  else rest = more(v.open && v.own === null ? t('Answer') : v.now.shown ? t('See the results') : t('Change my answer'));
  return h('div', { class: 'poll' }, head, rest);
}

// --- The page ---
export function render(root, { id }, ctx) {
  const { m } = ctx, box = h('div', { class: 'stack poll-page' }), form = h('div', { class: 'stack' }), rest = h('div', { class: 'stack' }), title = h('h1', {}), info = h('p', { class: 'muted small' }), bar = topBar(ctx, t('Poll'));
  root.append(bar, page(box));
  let key = null, changing = false, gone = false;
  const draw = async () => {
    const msg = await m.recall(id), v = m.polls.view(msg); if (gone) return;
    if (!v) { key = null; return void box.replaceChildren(h('div', { class: 'empty' }, h('p', {}, t('This poll no longer exists.')))); }
    if (!title.isConnected) box.replaceChildren(title, info, form, rest);
    bar.querySelector('h1, h2').textContent = pollName(v.poll.kind); title.textContent = v.poll.title;
    const left = v.open && v.left.length > 0 && v.left.length <= 12;
    info.replaceChildren(...[state(v), v.poll.hidden && !v.now.shown && ` · ${v.poll.kind === 'form' ? t('Answers stay hidden until the end') : t('Nobody sees a card before all are turned over')}`, left && h('span', { class: 'block' }, t('Still missing: {names}', { names: names(m, v.left) }))].filter(Boolean));
    const answering = v.open && (v.own === null || changing || v.poll.kind === 'plan'), next = `${v.round} ${answering} ${v.open}`;
    if (next !== key) { key = next; form.replaceChildren(...[answering ? answerForm(ctx, v, () => { changing = false; key = null; draw(); }) : v.open && h('div', { class: 'stack' }, h('p', { class: 'poll-done' }, icon('check'), t('Your answer is in.')), h('button', { type: 'button', class: 'btn wide', onclick: () => { changing = true; draw(); } }, t('Change my answer')))].filter(Boolean)); }
    if (v.poll.kind === 'plan') for (const [i, el] of [...form.querySelectorAll('.poll-card')].entries()) el.setAttribute('aria-pressed', String(v.own === (i === v.poll.options.length ? UNSURE : i)));
    rest.replaceChildren(...[results(m, v), hostRow(ctx, v)].flat().filter(Boolean));
  };
  draw(); const off = live(ctx, ['message', 'conversations', 'contacts'], draw, 60); return () => { gone = true; off(); };
}

function answerForm(ctx, v, done) {
  const { m } = ctx, { poll } = v;
  if (poll.kind === 'plan') return deck(v, v.own, guard(i => m.polls.vote(v.id, i)));
  if (poll.kind === 'decide') {
    const now = v.own ? [...v.own] : poll.options.map(() => null);
    const rows = poll.options.map((label, i) => h('div', { class: 'poll-rate', role: 'group', 'aria-label': label }, h('p', { class: 'poll-asked' }, label), h('div', { class: 'poll-levels' }, Array.from({ length: LEVELS }, (_, k) => LEVELS - 1 - k).map(l => h('label', { class: `level-${l}` }, h('input', { type: 'radio', name: `rate-${i}`, checked: now[i] === l, onchange: () => { now[i] = l; } }), h('span', {}, t(LEVEL[l])))))));
    return h('form', { class: 'stack', onsubmit: guard(async () => { if (now.includes(null)) throw new Error(t('Rate every option first')); await m.polls.vote(v.id, now); done(); }) }, rows, h('button', { class: 'btn primary wide' }, t('Send answer')));
  }
  const now = v.own ? structuredClone(v.own) : poll.fields.map(() => null), parts = poll.fields.map((f, i) => { const el = field(m, v, f, i, now), node = h('div', { class: 'poll-field', role: 'group', 'aria-label': f.q || poll.title }, (f.q || poll.fields.length > 1) && h('p', { class: 'poll-asked' }, f.q || t('Question {n}', { n: num(i + 1) }), f.must && h('span', { class: 'muted small' }, ` (${t('needs an answer')})`)), el); return node; });
  return h('form', { class: 'stack', novalidate: true, onsubmit: guard(async () => {
    const i = missing(poll, now); if (i >= 0) { parts[i].classList.add('lacking'); parts[i].scrollIntoView({ block: 'center', behavior: 'smooth' }); throw new Error(t('This question needs an answer')); }
    await m.polls.vote(v.id, now); done();
  }) }, parts, h('button', { class: 'btn primary wide' }, t('Send answer')), v.own && !poll.hidden && h('button', { type: 'button', class: 'btn wide danger', onclick: guard(async () => { await m.polls.vote(v.id, null); done(); }) }, t('Take back my answer')));
}
/** Three answers side by side: [[level, label]], best first; now: the level chosen */
export const steps = (name, list, now, pick) => h('div', { class: 'poll-levels three' }, list.map(([l, label]) => h('label', { class: `level-${[0, 1, 3][l]}` }, h('input', { type: 'radio', name, value: String(l), checked: now === l, onchange: e => pick(l, e.target) }), h('span', {}, label))));
function field(m, v, f, i, now) {
  const clear = el => el.closest('.lacking')?.classList.remove('lacking');
  if (f.t === 'one' || f.t === 'many') {
    const box = h('div', { class: 'stack' }), known = f.options.length, other = () => (now[i] ?? []).filter(x => typeof x === 'string');
    const own = f.own && h('input', { class: 'input', maxLength: 120, placeholder: t('Something else …'), 'aria-label': t('Something else …'), value: other()[0] ?? '', oninput: () => { const x = own.value.trim(), rest = f.t === 'one' && x ? [] : (now[i] ?? []).filter(y => typeof y === 'number'); now[i] = x ? [...rest, x] : rest.length ? rest : null; if (f.t === 'one') draw(); clear(box); } });
    const list = h('div'), draw = () => list.replaceChildren(h('div', { class: 'poll-options', role: 'group' }, Array.from({ length: known }, (_, k) => { const on = now[i]?.includes(k); return h('button', { type: 'button', class: `poll-option ${on ? 'on' : ''}`, 'aria-pressed': String(!!on), onclick: () => { const rest = (now[i] ?? []).filter(x => x !== k); now[i] = f.t === 'one' ? on ? null : [k] : on ? rest.length ? rest : null : [...rest, k]; if (f.t === 'one' && own) own.value = ''; draw(); clear(box); } }, h('span', { class: `poll-mark ${f.t}` }, on && icon('check')), h('span', { class: 'grow' }, f.options[k])); })));
    draw(); box.append(...[list, own].filter(Boolean)); return box;
  }
  if (f.t === 'when') {
    now[i] ??= f.options.map(() => null);
    return h('div', { class: 'stack' }, f.options.map((o, k) => h('div', { class: 'poll-date', role: 'radiogroup', 'aria-label': whenText(o) }, h('span', { class: 'grow' }, whenText(o)), steps(`when-${i}-${k}`, [[2, t('Yes')], [1, t('If need be')], [0, t('No')]], now[i][k], (l, el) => { now[i][k] = l; clear(el); }))));
  }
  if (f.t === 'scale') return h('div', { class: 'stack' }, h('div', { class: 'poll-scale' }, Array.from({ length: f.to }, (_, k) => h('label', {}, h('input', { type: 'radio', name: `scale-${i}`, checked: now[i] === k + 1, onchange: e => { now[i] = k + 1; clear(e.target); } }), h('span', {}, num(k + 1))))), (f.low || f.high) && h('div', { class: 'poll-ends muted small' }, h('span', {}, f.low), h('span', {}, f.high)));
  if (f.t === 'number') { const el = h('input', { class: 'input', type: 'number', step: 'any', inputMode: 'decimal', value: now[i] ?? '', 'aria-label': f.q || t('Number'), oninput: () => { now[i] = el.value === '' ? null : el.valueAsNumber; clear(el); } }); return h('div', { class: 'inline poll-number' }, el, f.unit && h('span', {}, f.unit)); }
  const el = h('textarea', { class: 'input', rows: 2, maxLength: 1000, value: now[i] ?? '', 'aria-label': f.q || t('Text'), oninput: () => { now[i] = el.value.trim() || null; clear(el); } }); return el;
}

// --- Results ---
const line = (label, value) => h('div', { class: 'poll-fact' }, h('span', { class: 'muted small' }, label), h('b', {}, value));
const bars = rows => h('div', { class: 'poll-options' }, rows);
function results(m, v) {
  const { poll } = v, out = v.rounds.filter(r => r.shown && (r.answers.size || r.closed.length || r.r === v.round)).toReversed().map((r, k) => {
    const last = r.r === v.round, inner = r.answers.size ? { form: formResults, plan: planResults, decide: decideResults }[poll.kind](m, v, r.answers) : h('p', { class: 'muted' }, r.closed.length ? t('Waiting for the answers …') : t('No answers yet.'));
    const wait = r.closed.length > 0 && h('p', { class: 'muted small' }, t('Not turned over yet, their device has to be online for that: {names}', { names: names(m, r.closed) }));
    return last && !k ? section(v.round > 1 ? t('Round {n}', { n: num(r.r) }) : t('Results'), inner, wait) : h('details', { class: 'topic' }, h('summary', {}, h('span', { class: 'grow' }, t('Round {n}', { n: num(r.r) })), icon('down')), h('div', { class: 'stack' }, inner, wait));
  });
  return out;
}
function formResults(m, v, answers) {
  return v.poll.fields.map((f, i) => {
    const { n, rows, stats } = tally(v.poll, i, answers); let body;
    if (f.t === 'one' || f.t === 'many') body = options(m, v, i, answers.get(v.me)?.[i], { full: true });
    else if (f.t === 'when') body = bars(rows.map(x => h('div', { class: `poll-option ${x.best ? 'best' : ''}`, vars: { '--w': `${n ? Math.round((x.yes.length + x.maybe.length / 2) / n * 100) : 0}%` } }, h('span', { class: 'grow' }, whenText(x.label), x.best && h('span', { class: 'poll-best small' }, icon('star'), t('Suits best')), h('span', { class: 'block muted small' }, [x.yes.length && t('Yes: {names}', { names: names(m, x.yes) }), x.maybe.length && t('If need be: {names}', { names: names(m, x.maybe) })].filter(Boolean).join(' · '))), h('b', {}, num(x.yes.length)))));
    else if (f.t === 'text') body = rows.length ? h('div', { class: 'stack' }, rows.map(x => h('div', { class: 'poll-said' }, avatar(x.who, m.displayName(x.who), { small: true }), h('p', { class: 'grow' }, x.text)))) : null;
    else body = stats && [h('div', { class: 'poll-facts' }, line(t('Average'), `${short(stats.mean)} ${f.unit ?? ''}`), line(t('Median'), `${short(stats.median)} ${f.unit ?? ''}`), stats.min !== stats.max && line(t('Range'), `${short(stats.min)}–${short(stats.max)}`)),
      f.t === 'scale' ? h('div', { class: 'poll-columns' }, rows.map(x => h('div', { title: names(m, x.who), vars: { '--w': `${Math.round(x.who.length / Math.max(...rows.map(y => y.who.length)) * 100)}%` } }, h('span', { class: 'small' }, x.who.length ? num(x.who.length) : ''), h('i', {}), h('span', { class: 'muted small' }, num(x.label))))) : h('p', { class: 'muted small' }, rows.map(x => `${m.displayName(x.who)}: ${short(x.value)}`).join(' · '))];
    return h('div', { class: 'stack poll-result' }, (f.q || v.poll.fields.length > 1) && h('h3', {}, f.q || t('Question {n}', { n: num(i + 1) })), body || h('p', { class: 'muted' }, t('No answers yet.')));
  });
}
function planResults(m, v, answers) {
  const { poll } = v, e = estimate(poll, answers), unit = poll.unit ? ` ${poll.unit}` : '', order = [...answers].sort((a, b) => a[1] - b[1]);
  return h('div', { class: 'stack' },
    e.agreed ? h('p', { class: 'poll-done' }, icon('check'), t('Everyone agrees: {result}', { result: `${card(poll, e.low)}${unit}` }))
      : e.low !== null && h('div', { class: 'poll-facts' }, e.stats && line(t('Average'), `${short(e.stats.mean)}${unit}`), e.stats && line(t('Median'), `${short(e.stats.median)}${unit}`), line(t('Range'), `${card(poll, e.low)}–${card(poll, e.high)}${unit}`)),
    h('div', { class: 'poll-table' }, order.map(([who, a]) => h('span', { class: `poll-played ${!e.agreed && e.low !== e.high && a >= 0 && (a === e.low || a === e.high) ? 'edge' : ''}` }, h('span', { class: 'poll-card' }, card(poll, a)), avatar(who, m.displayName(who), { small: true }), h('span', { class: 'small ellipsis' }, who === v.me ? t('You') : m.displayName(who))))),
    !e.agreed && e.low !== e.high && h('p', { class: 'muted small' }, t('Whoever has the highest and the lowest card could say why.')));
}
function decideResults(m, v, answers) {
  return h('div', { class: 'stack' }, ranking(v.poll, answers).map((x, k) => h('div', { class: `poll-choice ${v.pick === x.i ? 'picked' : ''}` },
    h('div', { class: 'poll-choice-head' }, h('b', { class: 'grow' }, x.label), v.pick === x.i ? h('span', { class: 'poll-best small' }, icon('flag'), t('Decided')) : v.pick === null && !k && !x.veto && v.poll.options.length > 1 && h('span', { class: 'poll-best small' }, icon('star'), t('Most support'))),
    h('div', { class: 'poll-split', 'aria-hidden': 'true' }, [3, 2, 1, 0].filter(l => x.who[l].length).map(l => h('i', { class: `level-${l}`, vars: { '--n': x.who[l].length } }))),
    [3, 2, 1, 0].filter(l => x.who[l].length).map(l => h('p', { class: `small poll-level level-${l}` }, h('i', {}), h('b', {}, `${t(LEVEL[l])}: `), names(m, x.who[l]))))));
}

/** For whoever asked: turn over, another round, settle it */
function hostRow(ctx, v) {
  const { m } = ctx, { poll, now } = v; if (!v.host || v.over) return null;
  const btn = (label, run, cls = '') => h('button', { type: 'button', class: `btn wide ${cls}`, onclick: guard(run) }, label);
  if (poll.hidden && !now.shown) return !now.voted.length ? null : btn(poll.kind === 'form' ? t('End poll and show the answers') : t('Turn over the cards'), async () => {
    if (!v.left.length || await confirmSheet({ title: t('Not everyone has answered yet'), text: t('Still missing: {names}', { names: names(m, v.left) }), ok: t('Show anyway') })) await m.polls.reveal(v.id);
  });
  if (poll.kind === 'form') return !poll.hidden && btn(t('End poll'), async () => { if (await confirmSheet({ title: t('End poll?'), text: t('After that, nobody can answer or change anything.'), ok: t('End poll') })) await m.polls.end(v.id); });
  const e = poll.kind === 'plan' && estimate(poll, now.answers), best = poll.kind === 'plan' ? e.near : ranking(poll, now.answers)[0]?.i;
  const settle = () => {
    const s = sheet(h('div', { class: 'stack' }, h('p', { class: 'muted small' }, poll.kind === 'decide' ? t('The result goes on the list of decisions in this chat.') : poll.task ? t('The estimate is added to the task.') : t('Everyone sees what you agreed on.')),
      h('div', { class: 'chips wrap' }, poll.options.map((x, i) => h('button', { type: 'button', class: `chip ${i === best ? 'thread' : ''}`, onclick: guard(async () => { await m.polls.end(v.id, i); s.close(); }) }, poll.kind === 'plan' ? shown(x) : x))), h('button', { type: 'button', class: 'btn plain wide', onclick: guard(async () => { await m.polls.end(v.id); s.close(); }) }, t('End without a result'))), { title: poll.kind === 'plan' ? t('What did you agree on?') : t('What was decided?') });
  };
  return h('div', { class: 'stack' }, btn(t('Record the result'), settle, 'primary'), btn(t('Another round'), () => m.polls.again(v.id)));
}

// --- Creating ---
/** What can be started here, going by the modules that are on */
export const pollTitle = m => !m.uses('poker') ? t('Poll') : m.uses('polls') ? t('Poll or poker') : t('Planning and decision poker');
/** Which of the three? With polls alone there is nothing to choose */
export function startPoll(ctx, conv, more) {
  const { m } = ctx, kinds = Object.entries(KIND).filter(([kind]) => m.uses(kind === 'form' ? 'polls' : 'poker'));
  if (kinds.length === 1) return newPoll(ctx, conv, kinds[0][0], more);
  const s = sheet(h('div', { class: 'rows' }, kinds.map(([kind, [sign, hint]]) => h('button', { type: 'button', class: 'row', onclick: () => { s.close(); newPoll(ctx, conv, kind, more); } }, icon(sign), h('span', { class: 'grow' }, pollName(kind), h('span', { class: 'block muted small' }, t(hint)))))), { title: pollTitle(m) });
}
const choice = (label, items, value, change) => { const el = h('select', { class: 'input', 'aria-label': label, onchange: () => change?.(el.value) }, items.map(([id, name]) => h('option', { value: id }, name))); el.value = value; return el; };
const tick = (label, hint, on = false) => { const box = h('input', { type: 'checkbox', role: 'switch', checked: on }); return { box, el: h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, label, hint && h('span', { class: 'block muted small' }, hint)), box) }; };

/** A list of text fields, always with an empty one at the end */
function optionList(start = [], { min = 2, max = MAX_OPTIONS, input = {}, label = t('Option') } = {}) {
  const box = h('div', { class: 'poll-inputs' }), all = () => [...box.querySelectorAll('input')];
  const add = (value = '') => box.append(h('input', { class: 'input', maxLength: 120, autocomplete: 'off', ...input, value, 'aria-label': label, placeholder: `${label} ${num(all().length + 1)}`, oninput: grow, onkeydown: e => { if (e.key !== 'Enter') return; e.preventDefault(); all()[all().indexOf(e.target) + 1]?.focus(); } }));
  const grow = () => { if (all().every(x => x.value) && all().length < max) add(); };
  for (const x of start) add(x); while (all().length < min) add(); grow();
  return { el: box, value: () => all().map(x => x.value.trim()).filter(Boolean) };
}
const TYPES = () => [['one', t('Pick one')], ['many', t('Pick several')], ['when', t('Find a date')], ['scale', t('Scale')], ['number', t('Number')], ['text', t('Text')]];
function dates() {
  const box = h('div', { class: 'poll-inputs' }), lines = () => [...box.children];
  const add = () => { const day = h('input', { type: 'date', class: 'input', 'aria-label': t('Day'), onchange: () => { if (lines().every(x => x.firstChild.value) && lines().length < MAX_OPTIONS) add(); } }), time = h('input', { type: 'time', class: 'input', 'aria-label': t('Time, if it matters') }); box.append(h('div', { class: 'inline' }, day, time)); };
  add(); add();
  return { el: box, value: () => lines().map(x => { const [day, time] = [...x.children].map(y => y.value); return !day ? '' : time ? new Date(`${day}T${time}`).toISOString().slice(0, 16) : day; }).filter(Boolean) };
}
/** One question; the first one alone needs no text of its own, the title asks it */
function question(remove) {
  const q = h('input', { class: 'input', maxLength: 200, autocomplete: 'off', placeholder: t('Question'), 'aria-label': t('Question') }), body = h('div', { class: 'stack' }), must = tick(t('Needs an answer')); let get = () => ({});
  const type = choice(t('Kind of answer'), TYPES(), 'one', show);
  function show(kind) {
    if (kind === 'one' || kind === 'many') { const list = optionList(), own = tick(t('Others can add their own')); body.replaceChildren(list.el, own.el); get = () => ({ options: list.value(), own: own.box.checked }); }
    else if (kind === 'when') { const list = dates(); body.replaceChildren(list.el); get = () => ({ options: list.value() }); }
    else if (kind === 'scale') { const to = choice(t('Steps'), [3, 4, 5, 7, 10].map(n => [n, t('1 to {n}', { n: num(n) })]), 5), low = h('input', { class: 'input', maxLength: 40, placeholder: t('What 1 means'), 'aria-label': t('What 1 means') }), high = h('input', { class: 'input', maxLength: 40, placeholder: t('What the top means'), 'aria-label': t('What the top means') }); body.replaceChildren(to, h('div', { class: 'inline' }, low, high)); get = () => ({ to: Number(to.value), low: low.value, high: high.value }); }
    else if (kind === 'number') { const unit = h('input', { class: 'input', maxLength: 20, placeholder: t('Unit, such as € or km'), 'aria-label': t('Unit, such as € or km') }); body.replaceChildren(unit); get = () => ({ unit: unit.value }); }
    else { body.replaceChildren(); get = () => ({}); }
  }
  show('one'); const drop = iconBtn('close', t('Remove question'), () => remove(el)), top = h('div', { class: 'inline' }, type, drop), el = h('div', { class: 'poll-question stack' }, q, top, body, must.el);
  return { el, alone: on => { q.hidden = on; drop.hidden = on; must.el.hidden = on; el.classList.toggle('alone', on); }, value: () => ({ t: type.value, q: q.hidden ? '' : q.value, must: !must.el.hidden && must.box.checked, ...get() }), focus: () => q.focus() };
}
const DECK = 'accanto-deck'; // the cards used last, on this device
const UNITS = () => [['days', t('Days'), t('PT|person days')], ['hours', t('Hours'), t('h|hours')], ['points', t('Complexity'), t('points|story points')], ['shirts', t('T-shirt sizes'), ''], ['own', t('Own cards'), '']];

/** preset: { title, task } when a task is to be estimated */
export function newPoll(ctx, conv, kind, { title: text = '', task, thread, done } = {}) {
  const { m } = ctx, title = h('input', { class: 'input', maxLength: 200, autocomplete: 'off', value: text, placeholder: { form: t('What do you want to know?'), plan: t('What do you want to estimate?'), decide: t('What is it about?') }[kind], 'aria-label': t('Title') }); let body, get;
  if (kind === 'form') {
    const box = h('div', { class: 'stack' }), all = [], fit = () => all.forEach(x => x.alone(all.length === 1)), more = h('button', { type: 'button', class: 'btn plain wide', onclick: () => { add().focus(); } }, icon('plus'), t('Another question'));
    const add = () => { const x = question(el => { all.splice(all.findIndex(y => y.el === el), 1); el.remove(); fit(); }); all.push(x); box.append(x.el); fit(); more.hidden = all.length >= MAX_FIELDS; return x; }; add();
    const hidden = tick(t('Hide answers until the end'), t('Nobody can see them before that, not even you.')), end = choice(t('Ends'), [['', t('When I end it')], [3600, t('In an hour')], [86400, t('In a day')], [3 * 86400, t('In 3 days')], [7 * 86400, t('In a week')], [14 * 86400, t('In 2 weeks')]], '');
    body = [box, more, h('div', { class: 'rows' }, hidden.el), h('label', { class: 'field' }, h('span', {}, t('Ends')), end)];
    get = () => ({ fields: all.map(x => x.value()), hidden: hidden.box.checked, ...(end.value && { until: Math.floor(Date.now() / 1000) + Number(end.value) }) });
  } else if (kind === 'plan') {
    let last = {}; try { last = JSON.parse(localStorage.getItem(DECK)) ?? {}; } catch { /* none yet */ }
    const units = UNITS(), cards = h('input', { class: 'input', autocomplete: 'off', 'aria-label': t('Cards, separated by spaces') }), unit = h('input', { class: 'input', maxLength: 20, autocomplete: 'off', 'aria-label': t('Unit') }), chips = h('div', { class: 'chips wrap', role: 'group', 'aria-label': t('Unit') }); let now;
    const pick = id => { now = id; const [, , name] = units.find(u => u[0] === id); cards.value = id === 'own' ? last.cards ?? '' : DECKS[id].join(' '); unit.value = id === 'own' ? last.unit ?? '' : name; for (const c of chips.children) c.setAttribute('aria-pressed', String(c.dataset.id === id)); };
    chips.append(...units.map(([id, label]) => h('button', { type: 'button', class: 'chip', 'data-id': id, onclick: () => pick(id) }, label))); pick(units.some(u => u[0] === last.id) ? last.id : 'days');
    body = [chips, h('label', { class: 'field' }, h('span', {}, t('Cards, separated by spaces')), cards), h('label', { class: 'field' }, h('span', {}, t('Unit')), unit)];
    get = () => { const list = cards.value.split(/[\s;]+/).filter(Boolean); try { localStorage.setItem(DECK, JSON.stringify({ id: now, cards: now === 'own' ? cards.value : last.cards, unit: now === 'own' ? unit.value : last.unit })); } catch { /* private window */ } return { options: list, unit: unit.value, task }; };
  } else { const options = optionList(); body = [options.el, h('p', { class: 'muted small' }, t('A single proposal is enough, too.'))]; get = () => ({ options: options.value() }); }
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { if (!title.value.trim()) { title.focus(); throw new Error(t('Something is still missing')); } const msg = await m.polls.start(conv, { kind, title: title.value, ...get() }, thread); s.close(); done?.(msg); }) }, title, body, h('button', { class: 'btn primary wide' }, t('Send'))), { title: pollName(kind) });
  if (!text) title.focus();
}
