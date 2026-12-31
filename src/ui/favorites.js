// What I love: things, places and activities, each favourite with a category. Contacts see the list, strangers before waving only shared broad areas or, if I want, the exact categories.
// Below that: what I can be challenged to, and my languages. Every change is saved at once.
import { guess, suggest, toInterest } from '../core/interests.js';
import { normalize, words } from '../core/text.js';
import { talkAbout } from './composer.js';
import { avatar, confirmSheet, h, icon, sheet, toast } from './dom.js';
import { t, tk, tn } from './lang.js';
import { catalog, interestName, languages, storedInterest } from './names.js';
import { guard, live, page, section, topBar } from './parts.js';

const LISTS = [
  { key: 'doubts', max: 500, free: true, title: tk('Where I like to be challenged'), hint: tk('Topics you’re skeptical about, but would enjoy discussing with someone who loves them.'), add: tk('Add a topic'), placeholder: tk('For example, Opera'), browse: tk('Browse topics') },
  { key: 'languages', max: 8, title: tk('Languages I chat in'), hint: tk('So you know beforehand whether you’ll understand each other.'), add: tk('Add a language'), placeholder: tk('For example, English'), browse: tk('Show all languages'), spoken: true },
];
const FEW = 12, MORE = 100;

/** In a profile for work it is about what someone knows */
const atWork = ctx => ctx.profile.kind === 'work';
export const lovesTitle = (ctx, name) => atWork(ctx) ? t('What you can ask {name} about', { name }) : t('What {name} loves', { name });

export function render(root, _params, ctx) {
  const { m } = ctx, chosen = {}, spoken = new Map(languages().map(l => [l.id, l]));
  let saving = 0, last = Promise.resolve();
  const read = () => { for (const { key, spoken: tongue } of LISTS) chosen[key] = tongue ? (m.settings[key] ?? []).map(id => spoken.get(id)).filter(Boolean) : [...m.settings[key] ?? []]; };
  read();

  /** Save one after another: quick tapping must not lose anything. */
  function save({ key, spoken: tongue }) {
    const value = chosen[key].map(x => tongue ? x.id : storedInterest(x));
    saving++;
    last = last.then(() => m.setSettings({ [key]: value })).catch(e => toast(t(e.message))).finally(() => { if (!--saving) refresh(); });
  }
  const refresh = () => { if (saving) return; read(); pickers.forEach(p => p.draw()); };
  const work = atWork(ctx), pickers = LISTS.filter(l => !work || l.spoken).map(l => picker(l, chosen, () => save(l), () => m.topics())), mine = collection(m, work);
  const secret = h('span'), open = h('input', { type: 'checkbox', role: 'switch', onchange: guard(async () => { try { await m.setSettings({ openTopics: open.checked }); } finally { drawOpen(); } }) });
  function drawOpen() {
    open.checked = m.settings.openTopics;
    secret.textContent = work ? t('Your contacts can see what’s here.') : open.checked ? t('Your contacts can see what’s here. Strangers nearby see your categories and the languages you share, but not your name or your entries.')
      : t('Your contacts can see what’s here. Strangers nearby only see which broad areas, like music or sports, and which languages you have in common. You only see more once you’ve both waved.');
  }
  drawOpen();

  const others = theirs(ctx), own = h('div', { class: 'stack lists' },
    mine.el,
    h('div', { class: 'who-sees' }, h('p', { class: 'secret-note' }, icon('user'), secret),
      !work && h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Show categories to everyone nearby'), h('span', { class: 'block muted small' }, t('For example “Chess” instead of “Games and puzzles”, even before waving. Categories you wrote yourself are only seen by people who have the same one.'))), open)),
    pickers.map(p => p.el));
  const both = twoTabs([[t('Me'), own], [t('My contacts'), others.el]]);
  root.append(topBar(ctx, work ? t('Expertise') : t('Interests')), both.bar, page(own, others.el));
  const off = [live(ctx, ['contacts', 'favorites'], others.draw), live(ctx, ['settings'], () => { refresh(); drawOpen(); }), live(ctx, ['favorites'], () => { mine.draw(); pickers.forEach(p => p.draw()); })];
  return () => { off.forEach(f => f()); pickers.forEach(p => p.close()); };
}

/** Favourites with categories to filter by. pick(f): tapping allowed. view.only: chosen category */
export function favoriteList(m, source, pick, shared, few = FEW) {
  const view = { only: null }; let many = few;
  const filters = h('div', { class: 'tags', role: 'group', 'aria-label': t('Categories') }), list = h('ul', { class: 'favorites' }), more = h('button', { type: 'button', class: 'btn', onclick: () => { many += MORE; draw(); } });
  const search = h('input', { class: 'input', type: 'search', autocomplete: 'off', enterkeyhint: 'search', placeholder: t('Search this list'), 'aria-label': t('Search this list'), oninput: () => { many = few; draw(); } });
  const none = h('p', { class: 'muted' }, t('Nothing found.'));
  const chip = (id, name, n) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(view.only === id), onclick: () => { view.only = view.only === id ? null : id; many = few; draw(); filters.querySelector('[aria-pressed=true]')?.focus(); } }, h('span', { class: 'ellipsis' }, name), h('span', { class: 'count' }, n));
  function draw() {
    const items = source(), topics = m.topics(items);
    if (!topics.some(x => x.id === view.only)) view.only = null;
    const terms = words(search.value), has = f => { const s = normalize(`${f.title} ${f.why ?? ''} ${interestName(f.topic)} ${f.who ?? ''}`); return terms.every(x => s.includes(x)); };
    const seen = items.filter(f => (!view.only || f.topic.id === view.only) && has(f));
    search.hidden = items.length <= FEW && !search.value;
    filters.hidden = topics.length < 2;
    filters.replaceChildren(chip(null, t('All'), items.length), ...topics.map(x => chip(x.id, interestName(x), x.n)));
    list.replaceChildren(...seen.slice(0, many).map(f => h('li', {}, h(pick ? 'button' : 'div', { ...(pick && { type: 'button', onclick: () => pick(f) }), class: 'favorite' },
      h('span', { class: 'favorite-title' }, f.title), h('span', { class: 'favorite-topic' }, shared?.(f) && icon('star', t('You’re both into')), interestName(f.topic)), f.why && h('span', { class: 'favorite-why' }, f.why), f.who && h('span', { class: 'favorite-who' }, avatar(f.pubkey, f.who, { small: true }), h('span', { class: 'ellipsis' }, f.who))))));
    none.hidden = seen.length > 0 || !items.length; more.hidden = seen.length <= many; more.textContent = seen.length - many > MORE ? t('Show {n} more (of {all})', { n: MORE, all: seen.length }) : t('Show {n} more', { n: seen.length - many });
  }
  draw();
  return Object.assign(view, { draw, el: h('div', { class: 'stack' }, search, filters, list, none, more) });
}
/** What the contacts like, all together: first what we have in common */
function theirs(ctx) {
  const { m } = ctx, hint = h('p', { class: 'muted' }, t('Tap something to talk about it.')), none = h('div', { class: 'favorites-none' }, icon('star'), h('p', {}, t('As soon as your contacts add something, it shows up here.')));
  const mine = () => new Set(m.topics().map(x => x.id));
  const all = () => { const own = mine(); return m.contacts().flatMap(({ id }) => m.theirFavorites(id).map(f => ({ ...f, pubkey: id, who: m.displayName(id) }))).sort((a, b) => own.has(b.topic.id) - own.has(a.topic.id)); };
  const list = favoriteList(m, all, f => talkAbout(ctx, f.pubkey, f), f => mine().has(f.topic.id)), draw = () => { list.draw(); none.hidden = all().length > 0; hint.hidden = !none.hidden; };
  draw();
  return { draw, el: h('section', { class: 'stack' }, none, hint, list.el) };
}
/** What this person loves, with categories to filter by; tapping attaches the entry to a new message. state.only: chosen category, kept when redrawing */
export function loves(ctx, id, name, { state = {}, few } = {}) {
  const { m } = ctx, items = m.theirFavorites(id);
  if (!items.length) return null;
  const mine = new Set(m.topics().map(x => x.id)), both = m.topics(items).filter(x => mine.has(x.id)), talk = m.isContact(id), list = favoriteList(m, () => items, talk && (f => talkAbout(ctx, id, f)), undefined, few);
  list.only = state.only ?? null; list.draw(); list.el.addEventListener('click', () => { state.only = list.only; });
  return h('section', { class: 'stack' }, h('h2', {}, lovesTitle(ctx, name)), both.length > 0 && !atWork(ctx) && h('p', { class: 'muted' }, t('You’re both into: {topics}.', { topics: both.map(interestName).join(', ') })), talk && h('p', { class: 'muted small' }, t('Tap something to talk about it.')), list.el);
}
/** [[title, content], …], one visible */
let lastTab = 0;
function twoTabs(tabs) {
  const show = i => { lastTab = i; tabs.forEach(([, el], n) => { el.hidden = n !== i; buttons[n].setAttribute('aria-selected', String(n === i)); buttons[n].tabIndex = n === i ? 0 : -1; }); };
  const buttons = tabs.map(([label], i) => h('button', { type: 'button', role: 'tab', onclick: () => show(i) }, h('span', { class: 'ellipsis' }, label)));
  const bar = h('div', { class: 'tabs two', role: 'tablist', 'aria-label': t('Interests'), onkeydown: e => { const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (step) { show((lastTab + step + tabs.length) % tabs.length); buttons[lastTab].focus(); } } }, buttons);
  show(lastTab);
  return { bar };
}
function collection(m, work) {
  const none = h('div', { class: 'favorites-none' }, icon('star'), h('p', {}, h('strong', { class: 'block' }, work ? t('What do you know well?') : t('What do you love?')), work ? t('A tool, a subject, a customer: write down what colleagues can ask you about, and pick a category for it.') : t('Climbing, a book, a place, cooking for friends: write it down whenever something comes to mind, and pick a category for it.')));
  const list = favoriteList(m, () => m.favorites(), f => edit(m, f, work)), draw = () => { list.draw(); none.hidden = !!m.favorites().length; };
  draw();
  return { draw, el: h('section', { class: 'stack' }, none, list.el, h('button', { type: 'button', class: 'btn primary wide', onclick: () => edit(m, list.only && { topic: m.topics().find(x => x.id === list.only) }, work) }, icon('plus'), t('Add something'))) };
}

/** Create or change */
function edit(m, f, work) {
  let topic = f?.topic ?? null;
  const all = catalog(), job = c => c.group === t('Work'), list = work ? [...all.filter(job), ...all.filter(c => !job(c))] : all, title = h('input', { class: 'input', maxLength: 80, autocomplete: 'off', enterkeyhint: 'next', value: f?.title ?? '', oninput: hints }), why = h('textarea', { class: 'input', rows: 2, maxLength: 300, value: f?.why ?? '' });
  const field = h('input', { class: 'input', maxLength: 40, autocomplete: 'off', placeholder: work ? t('e.g. {name}', { name: list[0].text }) : t('For example, Books'), 'aria-label': t('Category'), oninput: hints }), found = h('div', { class: 'tags' });
  const picked = h('div', { class: 'picked' }), browseBtn = h('button', { type: 'button', class: 'btn', onclick: () => browseTopics(list, choose) }, icon('search'), t('Browse categories'));
  const choose = c => { topic = c; field.value = ''; draw(); (c ? picked.firstChild : field).focus(); };
  const chip = (c, label = interestName(c)) => h('button', { type: 'button', class: 'chip', onclick: () => choose(c) }, h('span', { class: 'ellipsis' }, label));
  function hints() {
    if (topic) return found.replaceChildren();
    const text = field.value, hits = suggest(text, [], 8, list), item = toInterest(text, list);
    // Nothing typed yet: what the name contains, what I already use, then the general ones
    const [named, basic] = work ? [[], list.slice(0, 8)] : [guess(title.value, list), guess('', list)], ideas = text.trim() ? hits : [...work ? [] : named.slice(0, -basic.length), ...m.topics().slice(0, 4), ...basic].filter((c, i, l) => l.findIndex(x => x.id === c.id) === i).slice(0, 8);
    found.replaceChildren(...ideas.map(c => chip(c)), ...item && !hits.some(c => c.id === item.id) ? [chip(item, t('Add “{text}” as is', { text: item.text }))] : []);
    found.hidden = !found.children.length;
  }
  function draw() {
    picked.replaceChildren(...topic ? [h('button', { type: 'button', class: 'chip', 'aria-label': t('Remove {name}', { name: interestName(topic) }), onclick: () => choose(null) }, h('span', { class: 'ellipsis' }, interestName(topic)), icon('close'))] : []);
    picked.hidden = !topic; field.hidden = browseBtn.hidden = !!topic;
    hints();
  }
  const save = guard(async () => {
    const kind = topic ?? toInterest(field.value, list);
    if (!title.value.trim()) title.focus(); else if (!kind) field.focus();
    await m.saveFavorite({ id: f?.id, title: title.value, why: why.value, topic: kind && storedInterest(kind) });
    s.close();
  });
  const remove = guard(async () => {
    if (!await confirmSheet({ title: t('Delete “{name}”?', { name: f.title }), text: t('It disappears from all your devices and for your contacts.'), ok: t('Delete'), danger: true })) return;
    await m.removeFavorite(f.id); s.close();
  });
  const label = (text, input) => h('label', { class: 'field' }, h('span', {}, text), input);
  const s = sheet(h('form', { class: 'stack favorite-form', onsubmit: save }, label(t('What is it?'), title),
    h('div', { class: 'field', role: 'group', 'aria-label': t('Category') }, h('span', {}, t('Category')), picked, field, found, browseBtn),
    label(work ? t('Say more (optional)') : t('Why is it great? (optional)'), why),
    h('button', { class: 'btn primary wide' }, t('Save')), f?.id && h('button', { type: 'button', class: 'btn wide danger', onclick: remove }, t('Delete'))), { title: f?.id ? t('Edit') : work ? t('What do you know well?') : t('What do you love?') });
  draw();
  if (!f?.id) title.focus();
}
/** All categories by group; one tap selects and closes. */
function browseTopics(list, choose) {
  const groups = list.reduce((map, c) => map.set(c.group, [...map.get(c.group) ?? [], c]), new Map());
  const s = sheet(h('div', {}, [...groups].map(([name, items]) => h('details', { class: 'topic', name: 'kategorie' }, h('summary', {}, h('span', { class: 'grow' }, name), icon('down')),
    h('div', { class: 'tags' }, items.map(c => h('button', { type: 'button', class: 'chip', onclick: () => { s.close(); choose(c); } }, c.text)))))), { title: t('Category') });
  s.el.classList.add('browse-sheet');
}

function picker(cfg, chosen, save, liked) {
  const { key, max } = cfg, free = !cfg.spoken, list = free ? catalog() : languages(), name = x => free ? interestName(x) : x.text;
  const mine = () => chosen[key], theirs = () => free ? liked() : [];
  const count = h('span', { class: 'muted small' }), picked = h('ul', { class: 'picked', 'aria-label': t(cfg.title) }), found = h('div', { class: 'tags' });
  const said = h('p', { class: 'visually-hidden', role: 'status' }), full = h('p', { class: 'muted small' }, t('There’s only room for {max}. Take something out to make space.', { max }));
  const field = h('input', { class: 'input', maxLength: 40, autocomplete: 'off', enterkeyhint: 'done', placeholder: t(cfg.placeholder), 'aria-label': t(cfg.add), oninput: hints });
  const form = h('form', { class: 'inline', onsubmit: e => { e.preventDefault(); submit(); } }, field, h('button', { class: 'btn', 'aria-label': t(cfg.add) }, icon('plus')));
  let open = null;

  function submit() {
    const item = free ? toInterest(field.value, list) : suggest(field.value, [], 1, list)[0];
    if (!item) return field.value.trim() ? toast(t('Accanto doesn’t know this language yet')) : field.focus();
    if (add(item)) { field.value = ''; hints(); }
    field.focus();
  }
  function add(item) {
    if (mine().some(i => i.id === item.id)) { toast(t('{name} is already there', { name: name(item) })); return true; }
    if (theirs().some(i => i.id === item.id)) { toast(t('{name} is already on your list above', { name: name(item) })); return false; }
    if (mine().length >= max) { toast(t('There’s only room for {max}', { max })); return false; }
    chosen[key] = [...mine(), { id: item.id, text: item.text }];
    said.textContent = t('{name} added', { name: name(item) });
    draw(); save();
    return true;
  }
  function remove(id) {
    const at = mine().findIndex(i => i.id === id);
    if (at < 0) return;
    said.textContent = t('{name} removed', { name: name(mine()[at]) });
    chosen[key] = mine().filter(i => i.id !== id);
    draw(); save();
    return at;
  }
  function hints() {
    const text = field.value, item = free && toInterest(text, list), hits = suggest(text, [...mine(), ...theirs()], 8, list);
    const own = item && !hits.some(c => c.id === item.id) && ![...mine(), ...theirs()].some(c => c.id === item.id);
    const chip = (c, label = c.text) => h('button', { type: 'button', class: 'chip', onclick: () => { if (add(c)) { field.value = ''; hints(); field.focus(); } } }, icon('plus'), h('span', { class: 'ellipsis' }, label));
    found.replaceChildren(...hits.map(c => chip(c)), ...own ? [chip(item, t('Add “{text}” as is', { text: item.text }))] : []);
    found.hidden = !found.children.length;
    if (text.trim()) said.textContent = tn(hits.length, 'One suggestion', '{n} suggestions');
  }
  function draw() {
    const focus = picked.contains(document.activeElement) ? [...picked.children].findIndex(li => li.contains(document.activeElement)) : -1;
    count.textContent = cfg.free ? '' : t('{n} of {max}', { n: mine().length, max });
    picked.hidden = !mine().length;
    picked.replaceChildren(...mine().map(i => h('li', {}, h('button', { type: 'button', class: 'chip', 'aria-label': t('Remove {name}', { name: name(i) }), onclick: () => remove(i.id) }, h('span', { class: 'ellipsis' }, name(i)), icon('close')))));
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
    const s = sheet(h('div', {}, body), { title: t(cfg.title), onclose: () => { open = null; } });
    s.el.classList.add('browse-sheet'); s.el.querySelector('h2').append(rest);
    open = { close: s.close, draw() {
      const ids = new Set(mine().map(i => i.id)), taken = new Set(theirs().map(i => i.id));
      rest.textContent = cfg.free ? tn(mine().length, '{n} selected', '{n} selected') : t('{n} of {max} selected', { n: mine().length, max });
      for (const [id, chip] of chips) { chip.setAttribute('aria-pressed', String(ids.has(id))); chip.disabled = taken.has(id); chip.title = taken.has(id) ? t('That’s already on your list above') : ''; }
      for (const [sum, items] of sums) { const n = items.filter(i => ids.has(i.id)).length; sum.hidden = !n; sum.textContent = n; sum.setAttribute('aria-label', tn(n, '{n} selected', '{n} selected')); }
    } };
    open.draw();
  }

  const el = section(null, h('div', { class: 'picker-head' }, h('h2', {}, t(cfg.title)), count), h('p', { class: 'muted small' }, t(cfg.hint)), picked, full, form, found, said,
    h('button', { type: 'button', class: 'btn', onclick: browse }, icon('search'), t(cfg.browse)));
  el.classList.add('picker');
  draw();
  return { el, draw, close: () => open?.close() };
}
