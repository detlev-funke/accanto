// Meine Interessen: was ich mag, wobei ich mich herausfordern lasse und meine Sprachen. Jede Änderung wird sofort gespeichert.
import { CATALOG, LANGUAGES, suggest, toInterest } from '../core/interests.js';
import { h, icon, sheet, toast } from './dom.js';
import { live, page, section, topBar } from './parts.js';

const LISTS = [
  { key: 'interests', other: 'doubts', max: 24, title: 'Das mag ich', hint: 'Je mehr ihr teilt, desto heller leuchtet ihr einander am Lagerfeuer.', add: 'Interesse hinzufügen', placeholder: 'Zum Beispiel Klettern', browse: 'In Themen stöbern' },
  { key: 'doubts', other: 'interests', max: 8, title: 'Da lasse ich mich gern herausfordern', hint: 'Themen, bei denen du skeptisch bist und über die du gern mit jemandem redest, der dafür brennt.', add: 'Thema hinzufügen', placeholder: 'Zum Beispiel Oper', browse: 'In Themen stöbern' },
  { key: 'languages', max: 8, title: 'Sprachen, in denen ich mich unterhalte', hint: 'So seht ihr vorher, ob ihr euch versteht.', add: 'Sprache hinzufügen', placeholder: 'Zum Beispiel Deutsch', browse: 'Alle Sprachen zeigen', list: LANGUAGES },
];
const language = new Map(LANGUAGES.map(l => [l.id, l]));

export function render(root, _params, ctx) {
  const { m } = ctx, chosen = {};
  let saving = 0, last = Promise.resolve();
  const read = () => { for (const { key, list } of LISTS) chosen[key] = list ? (m.settings[key] ?? []).map(id => language.get(id)).filter(Boolean) : [...m.settings[key] ?? []]; };
  read();

  /** Nacheinander speichern: Schnelles Antippen darf nichts verlieren. */
  function save({ key, list }) {
    const value = chosen[key].map(({ id, text }) => list ? id : { id, text });
    saving++;
    last = last.then(() => m.setSettings({ [key]: value })).catch(e => toast(e.message)).finally(() => { if (!--saving) refresh(); });
  }
  const refresh = () => { if (saving) return; read(); pickers.forEach(p => p.draw()); };
  const pickers = LISTS.map(l => picker(l, chosen, () => save(l)));

  root.append(topBar(ctx, 'Meine Interessen'), page(
    h('p', { class: 'secret-note' }, icon('key'), h('span', {}, 'Accanto zeigt Fremden deine Listen nicht, nur wie viele Interessen und welche Sprachen ihr teilt. Welche Interessen es sind, seht ihr erst, wenn ihr euch beide ein Herz gegeben habt. Eine manipulierte App könnte aber einzelne Themen erraten: Trag nur ein, was du auch Fremden erzählen würdest.')),
    pickers.map(p => p.el)));
  const off = live(ctx, ['settings'], refresh);
  return () => { off(); pickers.forEach(p => p.close()); };
}

function picker(cfg, chosen, save) {
  const { key, other, max, list = CATALOG } = cfg, free = !cfg.list;
  const mine = () => chosen[key], theirs = () => other ? chosen[other] : [];
  const count = h('span', { class: 'muted small' }), picked = h('ul', { class: 'picked', 'aria-label': cfg.title }), found = h('div', { class: 'tags' });
  const said = h('p', { class: 'visually-hidden', role: 'status' }), full = h('p', { class: 'muted small' }, `Mehr als ${max} passen nicht hinein. Nimm etwas heraus, um Platz zu schaffen.`);
  const field = h('input', { class: 'input', maxLength: 40, autocomplete: 'off', enterkeyhint: 'done', placeholder: cfg.placeholder, 'aria-label': cfg.add, oninput: hints });
  const form = h('form', { class: 'inline', onsubmit: e => { e.preventDefault(); submit(); } }, field, h('button', { class: 'btn', 'aria-label': cfg.add }, icon('plus')));
  let open = null;

  function submit() {
    const item = free ? toInterest(field.value) : suggest(field.value, [], 1, list)[0];
    if (!item) return field.value.trim() ? toast('Diese Sprache kennt Accanto noch nicht') : field.focus();
    if (add(item)) { field.value = ''; hints(); }
    field.focus();
  }
  function add(item) {
    if (mine().some(i => i.id === item.id)) { toast(`${item.text} steht schon da`); return true; }
    if (theirs().some(i => i.id === item.id)) { toast(`${item.text} steht schon auf deiner anderen Liste`); return false; }
    if (mine().length >= max) { toast(`Mehr als ${max} passen nicht hinein`); return false; }
    chosen[key] = [...mine(), { id: item.id, text: item.text }];
    said.textContent = `${item.text} hinzugefügt`;
    draw(); save();
    return true;
  }
  function remove(id) {
    const at = mine().findIndex(i => i.id === id);
    if (at < 0) return;
    said.textContent = `${mine()[at].text} entfernt`;
    chosen[key] = mine().filter(i => i.id !== id);
    draw(); save();
    return at;
  }
  function hints() {
    const text = field.value, item = free && toInterest(text), hits = suggest(text, [...mine(), ...theirs()], 8, list);
    const own = item && !hits.some(c => c.id === item.id) && ![...mine(), ...theirs()].some(c => c.id === item.id);
    const chip = (c, label = c.text) => h('button', { type: 'button', class: 'chip', onclick: () => { if (add(c)) { field.value = ''; hints(); field.focus(); } } }, icon('plus'), h('span', { class: 'ellipsis' }, label));
    found.replaceChildren(...hits.map(c => chip(c)), ...own ? [chip(item, `„${item.text}“ so übernehmen`)] : []);
    found.hidden = !found.children.length;
    if (text.trim()) said.textContent = hits.length === 1 ? 'Ein Vorschlag' : `${hits.length} Vorschläge`;
  }
  function draw() {
    const focus = picked.contains(document.activeElement) ? [...picked.children].findIndex(li => li.contains(document.activeElement)) : -1;
    count.textContent = `${mine().length} von ${max}`;
    picked.hidden = !mine().length;
    picked.replaceChildren(...mine().map(i => h('li', {}, h('button', { type: 'button', class: 'chip', 'aria-label': `${i.text} entfernen`, onclick: () => remove(i.id) }, h('span', { class: 'ellipsis' }, i.text), icon('close')))));
    const was = form.hidden;
    form.hidden = mine().length >= max; full.hidden = !form.hidden;
    if (was !== form.hidden || !form.hidden) hints();
    if (form.hidden) found.hidden = true;
    if (focus >= 0) (picked.children[Math.min(focus, picked.children.length - 1)]?.firstChild ?? field).focus();
    open?.draw();
  }

  function browse() {
    const chips = new Map(), sums = [], rest = h('span', { class: 'block muted small', role: 'status' });
    const tags = items => h('div', { class: 'tags' }, items.map(c => {
      const chip = h('button', { type: 'button', class: 'chip', onclick: () => mine().some(i => i.id === c.id) ? remove(c.id) : add(c) }, c.text);
      chips.set(c.id, chip);
      return chip;
    }));
    const groups = free && list.reduce((map, c) => map.set(c.group, [...map.get(c.group) ?? [], c]), new Map());
    const body = groups ? [...groups].map(([name, items]) => {
      const sum = h('span', { class: 'badge' });
      sums.push([sum, items]);
      return h('details', { class: 'topic' }, h('summary', {}, h('span', { class: 'grow' }, name), sum, icon('down')), tags(items));
    }) : tags(list);
    const s = sheet(h('div', {}, body), { title: cfg.title, onclose: () => { open = null; } });
    s.el.classList.add('browse-sheet'); s.el.querySelector('h2').append(rest);
    open = { close: s.close, draw() {
      const ids = new Set(mine().map(i => i.id)), taken = new Set(theirs().map(i => i.id));
      rest.textContent = `${mine().length} von ${max} ausgewählt`;
      for (const [id, chip] of chips) { chip.setAttribute('aria-pressed', String(ids.has(id))); chip.disabled = taken.has(id); chip.title = taken.has(id) ? 'Steht schon auf deiner anderen Liste' : ''; }
      for (const [sum, items] of sums) { const n = items.filter(i => ids.has(i.id)).length; sum.hidden = !n; sum.textContent = n; sum.setAttribute('aria-label', `${n} ausgewählt`); }
    } };
    open.draw();
  }

  const el = section(null, h('div', { class: 'picker-head' }, h('h2', {}, cfg.title), count), h('p', { class: 'muted small' }, cfg.hint), picked, full, form, found, said,
    h('button', { type: 'button', class: 'btn', onclick: browse }, icon('search'), cfg.browse));
  el.classList.add('picker');
  draw();
  return { el, draw, close: () => open?.close() };
}
