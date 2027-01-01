// Shared tasks: card in the chat, the list per chat and across all of them, creating and changing. What counts is worked out in core/task.js.
import { NOTE_MAX, TITLE_MAX } from '../core/task.js';
import { confirmSheet, h, icon, sheet, toast } from './dom.js';
import { date, num, t } from './lang.js';
import { chunked, guard, live, page, topBar } from './parts.js';
import { newPoll } from './poll.js';
import { richText } from './richtext.js';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayText = day => { const far = Math.round((Date.parse(day) - Date.parse(today())) / 864e5); return far === 0 ? t('Today') : far === 1 ? t('Tomorrow') : far === -1 ? t('Yesterday') : date(new Date(`${day}T12:00`) / 1000, { weekday: 'short', day: 'numeric', month: 'short', ...(day.slice(0, 4) !== today().slice(0, 4) && { year: 'numeric' }) }); };
const who = (m, x) => x.who === m.me.pubkey ? t('You') : m.displayName(x.who);

const facts = (m, x) => h('span', { class: 'task-facts small' },
  x.done ? x.doneBy && h('span', {}, t('Done by {name}', { name: x.doneBy === m.me.pubkey ? t('You') : m.displayName(x.doneBy) })) : h('span', {}, icon('user'), x.who ? who(m, x) : t('Nobody yet')),
  !x.done && x.due && h('span', { class: x.due < today() ? 'late' : '' }, icon('calendar'), dayText(x.due)), x.size && h('span', {}, icon('cards'), x.size), x.link && h('span', {}, icon('link'), x.link.split(' ')[0]));
const box = (m, id, x) => h('button', { type: 'button', class: 'todo-check', role: 'checkbox', 'aria-checked': String(x.done), 'aria-label': x.title, onclick: guard(() => m.changeTask(id, { done: !x.done })) }, h('span', { class: 'tick' }, icon('check')));

export function taskCard(msg, { m, ctx }) {
  const x = m.taskOf(msg);
  return h('div', { class: `task-card ${x.done ? 'done' : ''}` }, box(m, msg.id, x), h('button', { type: 'button', class: 'grow', onclick: () => openTask(ctx, msg.id) }, h('span', { class: 'block small poll-kind' }, t('Task')), h('span', { class: 'todo-text block' }, x.title), facts(m, x)));
}

// --- Creating and changing ---
/** x: values to start with; id: an existing one */
function taskSheet(ctx, conv, x, { id, replyTo, thread, done } = {}) {
  const { m } = ctx, people = m.voters(conv);
  const title = h('textarea', { class: 'input', rows: 2, maxLength: TITLE_MAX, value: x.title ?? '', placeholder: t('What needs doing?'), 'aria-label': t('Task') }), note = h('textarea', { class: 'input', rows: 2, maxLength: NOTE_MAX, value: x.note ?? '', placeholder: t('Details') , 'aria-label': t('Details') });
  const by = h('select', { class: 'input' }, h('option', { value: '' }, t('Nobody yet')), [m.me.pubkey, ...people.filter(p => p !== m.me.pubkey)].map(p => h('option', { value: p }, p === m.me.pubkey ? t('You') : m.displayName(p)))); by.value = x.who ?? '';
  const due = h('input', { type: 'date', class: 'input', value: x.due ?? '' }), size = h('input', { class: 'input', maxLength: 40, value: x.size ?? '', placeholder: t('such as 3 days') });
  const labelled = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el), msg = id && m.message(id), act = (sign, label, run, danger) => h('button', { type: 'button', class: `row ${danger ? 'danger' : ''}`, onclick: guard(async () => { if (await run() !== false) s.close(); }) }, icon(sign), h('span', { class: 'grow' }, label));
  const save = async () => { const values = { title: title.value, note: note.value, who: by.value, due: due.value, size: size.value }; if (!title.value.trim()) { title.focus(); throw new Error(t('Write down what needs doing')); } if (id) await m.changeTask(id, values); else { const sent = await m.addSharedTask(conv, values, { replyTo, thread }); done?.(sent); } };
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { await save(); s.close(); }) }, title, labelled(t('Who takes care of it?'), by), h('div', { class: 'inline task-pair' }, labelled(t('By when?'), due), labelled(t('Effort'), size)), note, h('button', { class: 'btn primary wide' }, id ? t('Save') : t('Share task')),
    msg && h('div', { class: 'rows' }, !x.done && m.uses('poker') && act('cards', t('Estimate together'), () => { newPoll(ctx, conv, 'plan', { title: title.value, task: id, done: () => ctx.go(`chat/${conv}`) }); }), x.link && h('a', { class: 'row', href: x.link.split(' ')[1], target: '_blank', rel: 'noopener noreferrer' }, icon('link'), h('span', { class: 'grow' }, t('Open {key}', { key: x.link.split(' ')[0] }))), act('reply', t('Show in the chat'), () => ctx.go(`chat/${conv}/m/${id}`)),
      msg.mine && act('trash', t('Delete'), async () => { if (!await confirmSheet({ title: t('Delete task?'), text: t('It disappears for everyone in this chat.'), ok: t('Delete'), danger: true })) return false; await m.remove(id, { everyone: true }); }, true))), { title: id ? t('Task') : t('New shared task') });
  if (!x.title) title.focus();
}
export const newTask = (ctx, conv, x = {}, more) => taskSheet(ctx, conv, x, more);
export async function openTask(ctx, id) { const msg = await ctx.m.recall(id); if (msg?.task && !msg.deleted) taskSheet(ctx, msg.conv, ctx.m.taskOf(msg), { id }); else toast(t('Message not available')); }

// --- The list ---
let open = false, mine = false; // completed ones expanded? only my own?
export function render(root, { id: conv }, ctx) {
  const { m } = ctx, list = h('ul', { class: 'todos' }), ready = h('ul', { class: 'todos' }), none = h('div', { class: 'empty' }, h('p', {})), count = h('span', { class: 'grow' });
  const fold = h('details', { class: 'topic', open, ontoggle: () => { open = fold.open; draw(); } }, h('summary', {}, count, icon('down')), ready); let stop = [];
  const field = conv && h('input', { class: 'input', maxLength: TITLE_MAX, autocomplete: 'off', enterkeyhint: 'done', placeholder: t('What needs doing?'), 'aria-label': t('New shared task') });
  const add = conv && h('form', { class: 'inline', onsubmit: guard(async () => { await m.addSharedTask(conv, { title: field.value }); field.value = ''; draw(); field.focus(); }) }, field, h('button', { class: 'btn', 'aria-label': t('Add') }, icon('plus')));
  const chips = h('div', { class: 'chips' }, [['no', t('All')], ['yes', t('For me')]].map(([on, label]) => h('button', { type: 'button', class: 'chip', 'data-mine': on, onclick: () => { mine = on === 'yes'; draw(); } }, label)));
  const row = ({ id, conv: at, task: x }) => h('li', { class: `todo task ${x.done ? 'done' : ''}`, 'data-id': id }, box(m, id, x), h('button', { type: 'button', class: 'grow', onclick: () => openTask(ctx, id) }, h('span', { class: 'todo-text block' }, richText(x.title)), facts(m, x), !conv && h('span', { class: 'block muted small ellipsis' }, m.conversation(at)?.name)));
  function draw() {
    const all = m.tasks(conv).filter(x => !mine || x.task.who === m.me.pubkey), wait = all.filter(x => !x.task.done), done = all.filter(x => x.task.done), top = root.querySelector('.scroll')?.scrollTop;
    for (const c of chips.children) c.setAttribute('aria-pressed', String((c.dataset.mine === 'yes') === mine));
    stop.forEach(f => f()); list.replaceChildren(); ready.replaceChildren(); stop = [chunked(list, wait, part => part.map(row)), ...(open ? [chunked(ready, done, part => part.map(row))] : [])];
    none.hidden = wait.length > 0; none.firstChild.textContent = conv || all.length ? t('Nothing left to do.') : t('No shared tasks yet. In a chat, tap the symbol with the task list next to the text field.'); list.hidden = !wait.length; fold.hidden = !done.length; count.textContent = t('Done ({n})', { n: num(done.length) });
    if (top) root.querySelector('.scroll').scrollTop = top;
  }
  root.append(topBar(ctx, t('Shared tasks')), page(...[add, chips, h('div', { class: 'stack' }, none, list, fold)].filter(Boolean)));
  draw(); const off = live(ctx, ['message', 'conversations', 'contacts'], draw, 120); return () => { off(); stop.forEach(f => f()); };
}
