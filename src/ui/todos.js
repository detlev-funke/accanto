// To-dos: write at the top, tap to tick off. New ones are at the top, completed ones collapsed below.
import { TODO_MAX } from '../core/jots.js';
import { signOf } from './bubble.js';
import { confirmSheet, h, icon, iconBtn, sheet } from './dom.js';
import { t } from './lang.js';
import { thumbnails } from './media.js';
import { head, onlyMe } from './mine.js';
import { chunked, guard, live, page } from './parts.js';
import { richText } from './richtext.js';
import { openViewer } from './viewer.js';

let open = false; // Completed ones expanded?

export function render(root, { id: wanted }, ctx) {
  const { m } = ctx;
  const field = h('input', { class: 'input', maxLength: TODO_MAX, autocomplete: 'off', enterkeyhint: 'done', placeholder: t('What needs doing?'), 'aria-label': t('New to-do') });
  const add = h('form', { class: 'inline', onsubmit: guard(async () => { await m.addTodo({ text: field.value }); field.value = ''; draw(); field.focus(); }) }, field, h('button', { class: 'btn', 'aria-label': t('Add') }, icon('plus')));
  const list = h('ul', { class: 'todos' }), done = h('ul', { class: 'todos' }), none = h('div', { class: 'empty' }, h('p', {}, t('Nothing left to do. You can turn any message into a to-do: press and hold it, then “Save as to-do”.')), onlyMe(m));
  const count = h('span', { class: 'grow' }), clear = h('button', { type: 'button', class: 'btn wide danger', onclick: guard(async () => { if (await confirmSheet({ title: t('Delete all completed to-dos?'), ok: t('Delete'), danger: true })) await m.clearDone(); }) }, t('Delete completed'));
  const fold = h('details', { class: 'topic', open: open ||= m.todos().some(x => x.id === wanted && x.done), ontoggle: () => { open = fold.open; if (open) draw(); } }, h('summary', {}, count, icon('down')), done, clear);
  const tiles = thumbnails(ctx); let stop = [];

  /** If it came from an image, that is shown small next to it, otherwise an icon for the kind of message. */
  function attach(li, x, msg) {
    if (!msg || msg.deleted || msg.type === 'text') return;
    if (msg.type === 'image') { const pic = tiles.tile(msg, () => openViewer(ctx, [msg])); pic.classList.add('todo-pic'); li.lastChild.before(pic); }
    else li.querySelector('.todo-text').prepend(icon(signOf(msg)), ' ');
  }

  function row(x) {
    const flip = guard(async () => { await m.tickTodo(x.id, !x.done); draw(); });
    const conv = x.from && (m.conversation(x.from.conv) ?? m.conversation(m.movedTo(x.from.conv) ?? ''));
    const li = h('li', { class: `todo ${x.done ? 'done' : ''} ${x.id === wanted ? 'found' : ''}`, 'data-id': x.id },
      h('button', { type: 'button', class: 'todo-check', role: 'checkbox', 'aria-checked': String(!!x.done), 'aria-label': x.text, onclick: flip }, h('span', { class: 'tick' }, icon('check'))),
      h('div', { class: 'grow' }, h('div', { class: 'todo-text' }, richText(x.text)),
        conv && h('a', { class: 'todo-from small', href: `#/chat/${conv.id}/m/${x.from.id}` }, icon('reply'), h('span', { class: 'ellipsis' }, t('From “{chat}”', { chat: conv.name })))),
      iconBtn('more', t('Edit to-do'), () => edit(m, x)));
    const msg = x.from && m.message(x.from.id);
    if (msg) attach(li, x, msg); else if (x.from) m.recall(x.from.id).then(old => attach(li, x, old), () => {});
    return li;
  }
  function draw() {
    const all = m.todos(), ready = all.filter(x => x.done), waiting = all.filter(x => !x.done);
    const at = document.activeElement?.closest?.('.todo')?.dataset.id, kind = at && document.activeElement.className;
    stop.forEach(f => f()); list.replaceChildren(); done.replaceChildren();
    stop = [chunked(list, waiting, part => part.map(row)), ...(open ? [chunked(done, ready, part => part.map(row))] : [])];
    none.hidden = waiting.length > 0; list.hidden = !waiting.length; fold.hidden = !ready.length; count.textContent = t('Done ({n})', { n: ready.length });
    if (at) [...root.querySelectorAll('.todo')].find(el => el.dataset.id === at)?.querySelector(`.${kind.split(' ').at(-1)}`)?.focus({ preventScroll: true });
    if (at && document.activeElement === document.body) list.querySelector('.todo-check')?.focus({ preventScroll: true }); // ticked off and collapsed: continue with the next one
  }
  root.append(...head(ctx, 'todos', t('To-dos')), page(add, h('div', { class: 'stack' }, none, list, fold)));
  draw();
  if (wanted) root.querySelector('.found')?.scrollIntoView({ block: 'center' });
  const off = live(ctx, ['todos', 'conversations'], draw);
  return () => { off(); stop.forEach(f => f()); tiles.stop(); };
}

function edit(m, x) {
  const field = h('textarea', { class: 'input', rows: 3, maxLength: TODO_MAX, value: x.text, 'aria-label': t('To-do') });
  const act = (sign, label, run, danger) => h('button', { type: 'button', class: `row ${danger ? 'danger' : ''}`, onclick: guard(async () => { await run(); s.close(); }) }, icon(sign), h('span', { class: 'grow' }, label));
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { await m.saveTodo(x.id, field.value); s.close(); }) }, field, h('button', { class: 'btn primary wide' }, t('Save')),
    h('div', { class: 'rows' }, !x.done && act('up', t('Move to top'), () => m.raiseTodo(x.id)), act('trash', t('Delete'), () => m.removeTodo(x.id), true))), { title: t('Edit to-do') });
}
