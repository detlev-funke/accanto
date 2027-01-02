// Shared expenses: card in the chat, the overview with who gets how much back, the page of a single one, entering and changing. What counts is worked out in core/expense.js.
import { CURRENCIES, currencyFor, parseAmount, plainAmount } from '../core/currency.js';
import { byDay, expenseTable, sharesOf, TITLE_MAX } from '../core/expense.js';
import { utf8ToBytes } from '../core/bytes.js';
import { avatar, confirmSheet, h, icon, sheet } from './dom.js';
import { sayWhere } from './files.js';
import { compare, date, homeLand, lang, num, t } from './lang.js';
import { money } from './lines.js';
import { chunked, guard, live, page, topBar } from './parts.js';

const two = n => String(n).padStart(2, '0'), today = () => { const d = new Date(); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const dayText = day => date(new Date(`${day}T12:00`) / 1000, { day: 'numeric', month: 'short', ...(day.slice(0, 4) !== today().slice(0, 4) && { year: 'numeric' }) });
const name = (m, p) => p === m.me.pubkey ? t('You') : m.displayName(p), paidBy = (m, p) => t('Paid by: {name}', { name: name(m, p) }), pair = (m, a, b) => `${name(m, a)} → ${name(m, b)}`;
const decimal = () => /,/.test(num(1.5)) ? ',' : '.';
const titleOf = x => x.back ? t('Paid back') : x.title || t('Earlier expense');
/** Title, or for money given back who gave it to whom */
const about = (m, x) => x.back ? pair(m, x.by, x.shares[0][0]) : paidBy(m, x.by);
/** What it was before the amount last changed; '' if it never did */
function before(x) { const old = x.steps.findLast(s => s.sum !== x.sum || s.cur !== x.cur); return old ? money(old.sum, old.cur) : ''; }
const changed = x => x.steps.some(s => !s.off && ['title', 'sum', 'cur', 'by', 'day', 'shares'].some(k => JSON.stringify(s[k]) !== JSON.stringify(x[k])));

export function expenseCard(msg, { m, ctx }) {
  const x = m.expenseOf(msg), part = x.shares.find(([p]) => p === m.me.pubkey)?.[1], old = before(x);
  return h('div', { class: `poll expense ${x.off ? 'past' : ''}` }, h('button', { type: 'button', class: 'poll-head', onclick: () => ctx.go(`expense/${msg.id}`) }, h('span', { class: 'game-sign' }, icon('expense')),
    h('span', { class: 'grow' }, h('span', { class: 'block small poll-kind' }, x.off ? t('Deleted') : x.back ? t('Paid back') : t('Expense'), !x.off && changed(x) && ` · ${t('edited')}`),
      !x.back && h('b', { class: 'block expense-title' }, x.title), h('b', { class: 'block expense-sum' }, money(x.sum, x.cur)), !x.off && old && h('span', { class: 'block small' }, t('Before: {amount}', { amount: old })),
      h('span', { class: 'block small' }, about(m, x)), !x.off && !x.back && part !== undefined && h('span', { class: 'block small' }, t('Your share: {amount}', { amount: money(part, x.cur) }))), icon('next')));
}

// --- Overview of a chat ---
export function render(root, { id: conv }, ctx) {
  const { m } = ctx, can = () => { const c = m.conversation(conv); return !!c?.accepted && !c.out && !c.notes; };
  const open = h('div', { class: 'stack' }), list = h('div', { class: 'rows expense-list' }), foot = h('div', { class: 'rows' }); let stop = () => {};
  const act = (sign, label, cls, run) => h('button', { type: 'button', class: `btn ${cls}`, onclick: run }, icon(sign), label), acts = h('div', { class: 'expense-do' }, act('plus', t('New expense'), 'primary', () => newExpense(ctx, conv)), act('check', t('Settle up'), '', () => settle(ctx, conv)));
  const due = ({ from, to, sum, cur }) => { const amount = h('b', {}, money(sum, cur)), me = m.me.pubkey;
    return h(can() ? 'button' : 'div', { type: can() ? 'button' : null, class: 'row expense-due', onclick: can() ? () => settle(ctx, conv, { from, to, sum, cur }) : null }, avatar(to, m.displayName(to), { small: true }),
      h('span', { class: 'grow' }, h('span', { class: 'block' }, ...(to === me ? t('You get {amount} back', { amount: '\u0000' }) : t('{name} gets {amount} back', { name: m.displayName(to), amount: '\u0000' })).split('\u0000').flatMap((s, i) => i ? [amount, s] : [s])), h('span', { class: 'block muted small' }, pair(m, from, to))), can() && icon('next')); };
  const row = x => h('a', { class: `row ${x.off ? 'expense-off' : ''}`, href: `#/expense/${x.id}` }, h('span', { class: 'grow' }, h('span', { class: 'block expense-title' }, titleOf(x)), h('span', { class: 'block muted small' }, [x.off && t('Deleted'), dayText(x.day), about(m, x), !x.off && changed(x) && t('edited')].filter(Boolean).join(' · '))), h('b', { class: 'expense-sum' }, money(x.sum, x.cur)));
  function draw() {
    const all = m.expenses(conv).sort(byDay), due_ = m.evenOut(conv, all), top = root.querySelector('.scroll')?.scrollTop;
    acts.hidden = !can(); acts.lastChild.hidden = !all.length;
    open.replaceChildren(...due_.length ? [h('div', { class: 'rows' }, due_.map(due))] : [h('p', { class: 'expense-even' }, icon(all.length ? 'check' : 'expense'), all.length ? t('You’re all even.') : t('Nobody has entered anything yet.'))]);
    stop(); list.replaceChildren(); stop = chunked(list, all, part => part.map(row)); list.hidden = !all.length;
    foot.replaceChildren(...all.some(x => !x.off) ? [h('button', { type: 'button', class: 'row', onclick: guard(() => save(ctx, conv)) }, icon('download'), h('span', { class: 'grow' }, t('Save as a table')))] : []);
    if (top) root.querySelector('.scroll').scrollTop = top;
  }
  root.append(topBar(ctx, t('Shared expenses')), page(h('div', { class: 'stack' }, open, acts, list, foot)));
  draw(); const off = live(ctx, ['message', 'conversations', 'contacts'], draw, 120); return () => { off(); stop(); };
}
async function save({ m, platform }, conv) {
  const all = m.expenses(conv).filter(x => !x.off).map(x => ({ ...x, title: titleOf(x) })), text = expenseTable(all, { head: [t('Day'), t('Expense'), t('Who paid?'), t('Amount'), t('Currency')], back: t('Paid back'), name: p => m.displayName(p), dec: decimal() });
  sayWhere(await platform.saveManually(`${t('Shared expenses')} ${m.conversation(conv)?.name ?? ''} ${today()}.csv`.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' '), utf8ToBytes(text), 'text/csv'));
}

// --- The page of a single one ---
export function renderOne(root, { id }, ctx) {
  const { m } = ctx, box = h('div', { class: 'stack poll-page expense-page' }); let gone = false, shown = '';
  root.append(topBar(ctx, t('Expense')), page(box));
  const draw = async () => {
    const x = m.expenseOf(await m.recall(id)); if (gone) return;
    const next = JSON.stringify([x, x?.steps.flatMap(s => [s.by, ...s.shares.map(([p]) => p)]).map(p => m.displayName(p))]); if (next === shown) return; shown = next;
    box.replaceChildren(...x ? content(ctx, x).filter(Boolean) : [h('div', { class: 'empty' }, h('p', {}, t('This expense no longer exists.')))]);
  };
  draw(); const off = live(ctx, ['message', 'conversations', 'contacts'], draw, 60); return () => { gone = true; off(); };
}
function content(ctx, x) {
  const { m } = ctx, even = x.shares.filter(([p]) => !(p in x.fixed)).map(([, n]) => n), odd = new Set(even).size > 1, can = x.mine && !x.off && !m.conversation(x.conv)?.out;
  const row = (sign, label, run, danger) => h('button', { type: 'button', class: `row ${danger ? 'danger' : ''}`, onclick: guard(run) }, icon(sign), h('span', { class: 'grow' }, label));
  const steps = x.steps.map((s, i) => [s, x.steps[i - 1]]).slice(1).map(([s, old]) => h('li', {}, h('span', { class: 'block muted small' }, date(s.ts, { dateStyle: 'medium', timeStyle: 'short' })), what(m, old, s).map(text => h('span', { class: 'block' }, text)))).reverse();
  return [
    h('div', { class: x.off ? 'expense-off' : '' }, h('h1', {}, titleOf(x)), h('p', { class: 'expense-big' }, money(x.sum, x.cur)), h('p', { class: 'muted' }, `${about(m, x)} · ${dayText(x.day)}`)),
    x.off && h('p', { class: 'meetup-off' }, t('Deleted')),
    !x.back && h('div', { class: 'rows' }, x.shares.toSorted((a, b) => compare(m.displayName(a[0]), m.displayName(b[0]))).map(([p, n]) => h('div', { class: 'row' }, avatar(p, m.displayName(p), { small: true }), h('span', { class: 'grow ellipsis' }, name(m, p)), h('span', { class: 'expense-sum' }, money(n, x.cur))))),
    !x.back && !x.off && odd && h('p', { class: 'muted small' }, t('It doesn’t divide evenly, so some shares are {amount} higher.', { amount: money(1, x.cur) })),
    steps.length > 0 && h('div', {}, h('h2', {}, t('Edited')), h('ul', { class: 'expense-steps' }, steps)),
    h('div', { class: 'rows' }, can && row('edit', t('Change'), () => x.back ? settle(ctx, x.conv, x) : expenseSheet(ctx, x.conv, x)), h('a', { class: 'row', href: `#/expenses/${x.conv}` }, icon('expense'), h('span', { class: 'grow' }, t('Shared expenses')), icon('next')), can && row('trash', t('Delete'), () => dropExpense(m, x.id), true)),
  ];
}
/** What a change was about, one line each */
function what(m, a, b) {
  if (b.off) return [t('Deleted')];
  const who = s => s.back ? name(m, s.shares[0][0]) : s.shares.map(([p, n]) => p in s.fixed ? `${name(m, p)} (${money(n, s.cur)})` : name(m, p)).sort(compare).join(', '), sides = [[titleOf(a), titleOf(b)], [money(a.sum, a.cur), money(b.sum, b.cur)], [about(m, a), about(m, b)], [dayText(a.day), dayText(b.day)], ...(a.back ? [] : [[who(a), who(b)]])];
  return sides.filter(([p, q]) => p !== q).map(([p, q]) => `${p} → ${q}`);
}
export async function dropExpense(m, id) {
  if (await confirmSheet({ title: t('Delete this expense?'), text: t('It no longer counts. Everyone in the chat can still see that it was there.'), ok: t('Delete'), danger: true })) await guard(() => m.remove(id, { everyone: true }))();
}

// --- Entering and changing ---
const labelled = (label, el, cls = '') => h('label', { class: `field ${cls}` }, h('span', {}, label), el);
/** What was used last in this chat, otherwise what is usual here */
const usual = (m, conv) => m.expenses(conv).at(-1)?.cur ?? currencyFor(homeLand(), Intl.DateTimeFormat().resolvedOptions().timeZone);
const symbol = cur => { try { return new Intl.NumberFormat(lang(), { style: 'currency', currency: cur, currencyDisplay: 'narrowSymbol' }).formatToParts(1).find(p => p.type === 'currency').value; } catch { return cur; } };
/** Amount with its currency next to it */
function amount(sum, cur, changed = () => {}) {
  const words = new Intl.DisplayNames([lang()], { type: 'currency' }), all = [...new Set([cur, ...CURRENCIES])].map(c => [c, words.of(c)]).sort((a, b) => compare(a[1], b[1])), sign = h('span', { 'aria-hidden': 'true' });
  const pick = h('select', { 'aria-label': t('Currency'), onchange: () => { say(); changed(); } }, all.map(([c, label]) => h('option', { value: c }, `${label} (${c})`))); pick.value = cur;
  const field = h('input', { class: 'input', inputMode: 'decimal', autocomplete: 'off', maxLength: 20, value: sum ? plainAmount(sum, cur, decimal()) : '', 'aria-label': t('Amount'), placeholder: '0', oninput: changed }), say = () => { sign.textContent = symbol(pick.value); }; say();
  return { field, el: h('div', { class: 'field' }, h('span', {}, t('Amount')), h('div', { class: 'expense-amount' }, field, h('span', { class: 'expense-cur' }, sign, icon('down'), pick))), cur: () => pick.value, read: () => parseAmount(field.value, pick.value, decimal()) || null };
}
const need = (ok, field) => { if (ok) return; field.focus(); throw new Error(t('Something is still missing')); };
const dayField = day => h('input', { type: 'date', class: 'input', required: true, value: day ?? today(), min: '2000-01-01', max: '2099-12-31' });
/** Everyone in the chat, me first, and whoever was part of it and has left since */
const everyone = (m, conv, also = []) => [...new Set([m.me.pubkey, ...m.voters(conv).filter(p => p !== m.me.pubkey).sort((a, b) => compare(m.displayName(a), m.displayName(b))), ...also])];
const person = (m, people, chosen) => { const el = h('select', { class: 'input' }, people.map(p => h('option', { value: p }, name(m, p)))); el.value = chosen; return el; };

/** old: one that is there already */
function expenseSheet(ctx, conv, old, { thread, done } = {}) {
  const { m } = ctx, people = everyone(m, conv, old ? [old.by, ...old.shares.map(([p]) => p)] : []), me = m.me.pubkey;
  const title = h('input', { class: 'input', maxLength: TITLE_MAX, autocomplete: 'off', value: old?.title ?? '', placeholder: t('What was it for?'), 'aria-label': t('What was it for?') }), sum = amount(old?.sum, old?.cur ?? usual(m, conv), () => count()), by = person(m, people, old?.by ?? me), day = dayField(old?.day); by.addEventListener('change', () => count());
  const own = h('input', { type: 'checkbox', role: 'switch', checked: !!old && Object.keys(old.fixed).length > 0, onchange: () => { count(); if (own.checked) rows.find(r => r.box.checked)?.field.focus(); } }), hint = h('span', { class: 'block muted small' }, t('Whatever you leave empty is split equally.'));
  const here = m.voters(conv), rows = people.map(p => {
    const box = h('input', { type: 'checkbox', checked: old ? old.shares.some(([q]) => q === p) : here.includes(p), onchange: () => count() }), share = h('span', { class: 'expense-sum muted' }), fixed = old?.fixed[p], field = h('input', { class: 'input', inputMode: 'decimal', autocomplete: 'off', maxLength: 20, value: fixed === undefined ? '' : plainAmount(fixed, old.cur, decimal()), 'aria-label': `${t('Amount')}: ${name(m, p)}`, oninput: () => count() });
    return { p, box, share, field, el: h('div', { class: 'expense-who' }, h('label', { class: 'row pick' }, box, h('span', { class: 'tick' }, icon('check')), avatar(p, m.displayName(p), { small: true }), h('span', { class: 'grow ellipsis' }, name(m, p))), share, field) };
  });
  const all = h('input', { type: 'checkbox', onchange: () => { for (const r of rows) r.box.checked = all.checked; count(); } });
  /** null: not ready yet. strict: say what is missing */
  function read(strict) {
    const total = sum.read(), cur = sum.cur(), who = {}; if (strict) { need(title.value.trim(), title); need(total, sum.field); need(rows.some(r => r.box.checked), all); need(day.value, day); } if (!total) return null;
    for (const r of rows) if (r.box.checked) { const typed = own.checked && r.field.value.trim(), n = typed ? parseAmount(typed, cur, decimal()) : null; if (typed && n === null) { if (strict) need(false, r.field); return null; } who[r.p] = n; }
    const parts = Object.values(who), fixed = parts.reduce((s, n) => s + (n ?? 0), 0); if (!parts.length) return null;
    if (parts.includes(null) ? fixed > total : fixed !== total) { if (strict) throw new Error(t('The shares don’t add up to the amount')); return null; }
    return { title: title.value, sum: total, cur, by: by.value, for: who, day: day.value };
  }
  function count() {
    const x = read(), shares = new Map(x ? sharesOf(x) : []), n = rows.filter(r => r.box.checked).length; all.checked = n === rows.length; all.indeterminate = n > 0 && n < rows.length; hint.hidden = !own.checked;
    for (const r of rows) { const text = shares.has(r.p) ? money(shares.get(r.p), x.cur) : ''; r.share.hidden = own.checked; r.field.hidden = !own.checked; r.field.disabled = !r.box.checked; r.share.textContent = text; r.field.placeholder = shares.has(r.p) ? plainAmount(shares.get(r.p), x.cur, decimal()) : ''; }
  }
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { const x = read(true); if (old) await m.changeExpense(old.id, x); else { const msg = await m.addExpense(conv, x, { thread }); done?.(msg); } s.close(); }) },
    title, h('div', { class: 'expense-pair' }, sum.el, labelled(t('Day'), day)), labelled(t('Who paid?'), by),
    h('fieldset', { class: 'expense-for' }, h('legend', {}, t('For whom?')), rows.length > 3 && h('div', { class: 'expense-who' }, h('label', { class: 'row pick' }, all, h('span', { class: 'tick' }, icon('check')), h('span', { class: 'grow' }, t('All')))), rows.map(r => r.el)),
    h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Different amounts'), hint), own),
    h('div', { class: 'meetup-go' }, h('button', { class: 'btn primary wide' }, old ? t('Save') : t('Add')))), { title: old ? t('Change') : t('New expense') });
  count(); if (!old) title.focus();
}
export const newExpense = (ctx, conv, more) => expenseSheet(ctx, conv, null, more);

/** Someone has given someone else money. x: a suggestion { from, to, sum, cur }, or one that is there already */
function settle(ctx, conv, x) {
  const { m } = ctx, old = x?.id && x, me = m.me.pubkey, next = old ? { ...old, from: old.by, to: old.shares[0][0] } : x ?? m.evenOut(conv)[0], people = everyone(m, conv, m.expenses(conv).flatMap(e => [e.by, ...e.shares.map(([p]) => p)]));
  const from = person(m, people, next?.from ?? me), to = person(m, people, next?.to ?? people.find(p => p !== from.value)), sum = amount(next?.sum, next?.cur ?? usual(m, conv)), day = dayField(old?.day);
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => {
    need(from.value !== to.value, to); const total = sum.read(); need(total, sum.field); need(day.value, day);
    const y = { back: true, sum: total, cur: sum.cur(), by: from.value, for: { [to.value]: null }, day: day.value }; if (old) await m.changeExpense(old.id, y); else await m.addExpense(conv, y); s.close();
  }) }, labelled(t('Who gave the money?'), from), labelled(t('Who got it?'), to), h('div', { class: 'expense-pair' }, sum.el, labelled(t('Day'), day)), h('div', { class: 'meetup-go' }, h('button', { class: 'btn primary wide' }, old ? t('Save') : t('Add')))), { title: old ? t('Change') : t('Settle up') });
}
