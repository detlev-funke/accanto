// To-dos: oben schreiben, antippen zum Abhaken. Neues steht oben, Erledigtes eingeklappt darunter.
import { TODO_MAX } from '../core/jots.js';
import { confirmSheet, h, icon, iconBtn, sheet } from './dom.js';
import { t } from './lang.js';
import { head, onlyMe } from './mine.js';
import { chunked, guard, live, page } from './parts.js';
import { richText } from './richtext.js';

let open = false; // Erledigtes aufgeklappt?

export function render(root, { id: wanted }, ctx) {
  const { m } = ctx;
  const field = h('input', { class: 'input', maxLength: TODO_MAX, autocomplete: 'off', enterkeyhint: 'done', placeholder: t('Was ist zu tun?'), 'aria-label': t('Neues To-do') });
  const add = h('form', { class: 'inline', onsubmit: guard(async () => { await m.addTodo({ text: field.value }); field.value = ''; draw(); field.focus(); }) }, field, h('button', { class: 'btn', 'aria-label': t('Hinzufügen') }, icon('plus')));
  const list = h('ul', { class: 'todos' }), done = h('ul', { class: 'todos' }), none = h('div', { class: 'empty' }, h('p', {}, t('Nichts offen. Aus jeder Nachricht kannst du ein To-do machen: lange drücken und „Als To-do merken“.')), onlyMe(m));
  const count = h('span', { class: 'grow' }), clear = h('button', { type: 'button', class: 'btn wide danger', onclick: guard(async () => { if (await confirmSheet({ title: t('Alle erledigten To-dos löschen?'), ok: t('Löschen'), danger: true })) await m.clearDone(); }) }, t('Erledigte löschen'));
  const fold = h('details', { class: 'topic', open: open ||= m.todos().some(x => x.id === wanted && x.done), ontoggle: () => { open = fold.open; if (open) draw(); } }, h('summary', {}, count, icon('down')), done, clear);
  let stop = [];

  function row(x) {
    const flip = guard(async () => { await m.tickTodo(x.id, !x.done); draw(); });
    const conv = x.from && (m.conversation(x.from.conv) ?? m.conversation(m.movedTo(x.from.conv) ?? ''));
    return h('li', { class: `todo ${x.done ? 'done' : ''} ${x.id === wanted ? 'found' : ''}`, 'data-id': x.id },
      h('button', { type: 'button', class: 'todo-check', role: 'checkbox', 'aria-checked': String(!!x.done), 'aria-label': x.text, onclick: flip }, h('span', { class: 'tick' }, icon('check'))),
      h('div', { class: 'grow' }, h('div', { class: 'todo-text' }, richText(x.text)),
        conv && h('a', { class: 'todo-from small', href: `#/chat/${conv.id}/m/${x.from.id}` }, icon('reply'), h('span', { class: 'ellipsis' }, t('Aus „{chat}“', { chat: conv.name })))),
      iconBtn('more', t('To-do bearbeiten'), () => edit(m, x)));
  }
  function draw() {
    const all = m.todos(), ready = all.filter(x => x.done), waiting = all.filter(x => !x.done);
    const at = document.activeElement?.closest?.('.todo')?.dataset.id, kind = at && document.activeElement.className;
    stop.forEach(f => f()); list.replaceChildren(); done.replaceChildren();
    stop = [chunked(list, waiting, part => part.map(row)), ...(open ? [chunked(done, ready, part => part.map(row))] : [])];
    none.hidden = waiting.length > 0; list.hidden = !waiting.length; fold.hidden = !ready.length; count.textContent = t('Erledigt ({n})', { n: ready.length });
    if (at) [...root.querySelectorAll('.todo')].find(el => el.dataset.id === at)?.querySelector(`.${kind.split(' ').at(-1)}`)?.focus({ preventScroll: true });
    if (at && document.activeElement === document.body) list.querySelector('.todo-check')?.focus({ preventScroll: true }); // abgehakt und eingeklappt: weiter beim nächsten
  }
  root.append(...head(ctx, 'todos', t('To-dos')), page(add, h('div', { class: 'stack' }, none, list, fold)));
  draw();
  if (wanted) root.querySelector('.found')?.scrollIntoView({ block: 'center' });
  const off = live(ctx, ['todos', 'conversations'], draw);
  return () => { off(); stop.forEach(f => f()); };
}

function edit(m, x) {
  const field = h('textarea', { class: 'input', rows: 3, maxLength: TODO_MAX, value: x.text, 'aria-label': t('To-do') });
  const act = (sign, label, run, danger) => h('button', { type: 'button', class: `row ${danger ? 'danger' : ''}`, onclick: guard(async () => { await run(); s.close(); }) }, icon(sign), h('span', { class: 'grow' }, label));
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { await m.saveTodo(x.id, field.value); s.close(); }) }, field, h('button', { class: 'btn primary wide' }, t('Speichern')),
    h('div', { class: 'rows' }, !x.done && act('up', t('Ganz nach oben'), () => m.raiseTodo(x.id)), act('trash', t('Löschen'), () => m.removeTodo(x.id), true))), { title: t('To-do bearbeiten') });
}
