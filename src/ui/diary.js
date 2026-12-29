// Tagebuch: Einträge nach Tagen, jeder in seiner eigenen Schrift. Beim Verlassen und wenn die App in den Hintergrund geht, wird von selbst gespeichert.
import { cleanEntry, dayOf, fits, noonOf, partsOf } from '../core/jots.js';
import { confirmSheet, fmtDay, fmtTime, h, icon, iconBtn, toast } from './dom.js';
import { FORMS, formOf, MOODS, reshape } from './diary-forms.js';
import { glowOnSight } from './glow.js';
import { date, t } from './lang.js';
import { lightThrough } from './light.js';
import { head, onlyMe } from './mine.js';
import { chunked, fitKeyboard, guard, live, page, topBar } from './parts.js';
import { diaryReminder } from './planned.js';
import { richText } from './richtext.js';
import { createStyleBar } from './style-bar.js';
import { applyStyle, isCryptic, isGlowing } from './style.js';
import { dressLetters } from './letters.js';
import { moodTip, moodWord } from './mood.js';

const flipped = new Set(); // Einträge, deren Stil hier umgeschaltet ist
const dayName = day => fmtDay(noonOf(day));

export function render(root, { id }, ctx) { return id ? editor(root, id, ctx) : overview(root, ctx); }

function overview(root, ctx) {
  const { m } = ctx, days = h('div', { class: 'diary' }), none = h('div', { class: 'empty' }, h('p', {}, t('This is a place for whatever is on your mind. Every entry can have its own lettering.')), onlyMe(m));
  const sight = new IntersectionObserver(list => { for (const e of list) if (e.isIntersecting) { sight.unobserve(e.target); e.target.onseen(); } }, { rootMargin: '-24px' });
  const onSight = (el, fn) => { el.onseen = fn; sight.observe(el); };
  const bell = diaryReminder(ctx);
  let stop = () => {};

  /** Bei einer Vorlage steht über jeder Antwort ihre Frage. */
  function answers(x) {
    const form = formOf(x.form), parts = form && partsOf(x);
    if (parts?.length !== form?.parts.length || !parts) return richText(x.text);
    return parts.map((text, i) => text && [h('h3', { class: 'entry-ask' }, t(form.parts[i])), h('div', { class: form.mood && !i ? 'entry-mood' : '' }, richText(text))]);
  }

  function entry(x) {
    const plain = m.settings.plainStyles !== flipped.has(x.id), styled = x.style && !plain, ring = styled && x.style.paper === 'ring';
    const flip = () => { flipped.has(x.id) ? flipped.delete(x.id) : flipped.add(x.id); box.replaceWith(entry(x)); };
    const box = h('article', { class: 'bubble other page-entry', 'data-id': x.id }, h('div', { class: 'msg-text' }, plain && moodWord(x.style), answers(x)),
      h('div', { class: 'entry-foot small' }, h('span', { class: 'grow' }, x.created && dayOf(x.created) === x.day ? fmtTime(x.created) : ''),
        x.style && (isCryptic(x.style) || plain) && h('button', { type: 'button', class: 'meta-btn', onclick: flip }, plain ? t('Show style') : t('Read plainly')),
        iconBtn('edit', t('Edit entry'), () => ctx.go(`diary/${x.id}`))));
    if (!plain) moodTip(box, x.style);
    if (styled) { applyStyle(box, x.style); dressLetters(box.querySelector('.msg-text'), x.style); }
    if (ring) box.append(h('span', { class: 'rim', 'aria-hidden': 'true' }));
    if (styled && isGlowing(x.style)) glowOnSight(box, x.id, onSight, ring ? lightThrough(box) : null);
    return box;
  }
  function draw() {
    const all = m.diary(); let day = '';
    stop(); days.replaceChildren(); none.hidden = all.length > 0;
    stop = chunked(days, all, part => part.flatMap(x => { const first = x.day !== day; day = x.day; return [first && h('h2', { class: 'diary-day' }, h('time', { datetime: day }, dayName(day))), entry(x)].filter(Boolean); }), 20);
  }
  root.append(...head(ctx, 'diary', t('Diary')), page(
    h('div', {}, h('button', { type: 'button', class: 'input diary-new', onclick: () => ctx.go('diary/neu') }, icon('edit'), h('span', { class: 'muted' }, t('How was your day?'))), h('div', { class: 'rows' }, bell.el)), h('div', { class: 'stack' }, none, days)));
  draw();
  const off = live(ctx, ['diary', 'settings'], draw), offBell = live(ctx, ['planned'], bell.draw);
  return () => { off(); offBell(); stop(); sight.disconnect(); };
}

function editor(root, id, ctx) {
  const { m } = ctx; let old = m.diary().find(x => x.id === id), style = null, gone = false;
  const kept = old && formOf(old.form) && partsOf(old)?.length === formOf(old.form).parts.length; // eine Vorlage, die diese Fassung nicht kennt, wird ein freier Eintrag
  let form = kept ? formOf(old.form) : old ? null : formOf(m.settings.diaryForm);
  if (!old && id !== 'neu') { root.append(topBar(ctx, t('Diary')), h('div', { class: 'empty' }, h('p', {}, t('This entry no longer exists.')))); return () => {}; }
  const today = dayOf(), day = h('input', { type: 'date', class: 'diary-date', max: old && old.day > today ? old.day : today, value: old?.day ?? today, 'aria-label': t('Day'), onchange: () => { if (!day.value) day.value = old?.day ?? dayOf(); shown(); } }), title = h('h1', { class: 'ellipsis' });
  // „Heute“, „Gestern“, „Montag“; weiter zurück genügt das Datum daneben
  const shown = () => { const label = dayName(day.value); title.hidden = label === date(noonOf(day.value), { day: 'numeric', month: 'long', year: 'numeric' }); title.textContent = label; };
  const readable = h('p', { class: 'readable', hidden: true, 'aria-hidden': 'true' }, h('span', {}));
  // Je Frage ein Feld; ein freier Eintrag hat genau eins. Die Stimmung ist kein Text, sondern eine Reihe zum Antippen.
  let answers = [], now = null;
  const paper = h('div', { class: 'diary-paper' }), clip = x => x.trim(), total = () => answers.map(a => clip(a.value)).filter(Boolean).join('\n\n');
  function textField(label, value, free) {
    const el = h('textarea', { class: 'diary-field', placeholder: free ? label : '', 'aria-label': free ? t('Entry') : label, autocapitalize: 'sentences', rows: free ? null : 2, value, onfocus: () => { now = el; read(); }, oninput: () => changed(el) });
    return el;
  }
  function moodField(label, value) {
    const el = { value };
    el.row = h('div', { class: 'moods', role: 'radiogroup', 'aria-label': label }, MOODS.map(([sign, name]) => h('button', { type: 'button', role: 'radio', 'aria-label': t(name), title: t(name), 'aria-checked': String(sign === value), onclick: e => {
      el.value = el.value === sign ? '' : sign;
      for (const x of el.row.children) x.setAttribute('aria-checked', String(x === e.currentTarget && !!el.value));
    } }, sign)));
    return el;
  }
  function build(parts) {
    answers = form ? form.parts.map((ask, i) => form.mood && !i ? moodField(t(ask), parts[i]) : textField(t(ask), parts[i])) : [textField(t('How was your day?'), parts[0], true)];
    paper.classList.toggle('asking', !!form); now = answers.find(a => !a.row);
    paper.replaceChildren(...answers.map((a, i) => form ? h('section', {}, h('h2', { class: 'ask', 'aria-hidden': 'true' }, t(form.parts[i])), a.row ?? a) : a));
    for (const a of answers) if (!a.row) applyStyle(a, style);
    read();
  }
  const read = () => { const text = now?.value ?? ''; readable.hidden = !isCryptic(style) || !text.trim(); readable.firstChild.textContent = text.replace(/\s+/g, ' ').slice(-200); };
  function changed(el) {
    if (!fits(total())) {
      // So viel behalten, wie passt
      const all = el.value; let [a, b] = [0, all.length];
      while (a < b) { const mid = (a + b + 1) >> 1; el.value = all.slice(0, mid); if (fits(total())) a = mid; else b = mid - 1; }
      el.value = all.slice(0, a).toWellFormed(); toast(t('No more fits into one entry'));
    }
    read(); styles.refresh();
  }
  const before = new Map(); // Vorlage → was dort stand, damit Hin und Zurück nichts durcheinanderbringt
  function choose(next) {
    if (next === form) return;
    const parts = answers.map(a => clip(a.value)), same = x => x.join('\n\n').split(/\n{2,}/).filter(Boolean).sort().join('\n\n'), back = before.get(next);
    before.set(form, parts); form = next;
    build(back && same(back) === same(parts) ? back : reshape(parts, next)); chips();
    if (!old) m.setSettings({ diaryForm: next?.id ?? '' }).catch(e => console.warn('Vorlage', e.message));
  }
  const kinds = h('div', { class: 'chips diary-forms', role: 'group', 'aria-label': t('Template') });
  const chips = () => { for (const [i, f] of [null, ...FORMS].entries()) kinds.children[i].setAttribute('aria-pressed', String(f === form)); };
  kinds.append(...[null, ...FORMS].map(f => h('button', { type: 'button', class: 'chip', onclick: e => { choose(f); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }, f ? t(f.name) : t('Free'))));
  const styles = createStyleBar({ m, label: t('Style of this entry'), text: () => now?.value ?? '', onChange: s => { style = s; for (const a of answers) if (!a.row) applyStyle(a, s); read(); } });
  let saving = Promise.resolve();
  /** Nacheinander, damit jede Fassung auf der vorigen aufbaut */
  const save = () => saving = saving.then(async () => {
    const parts = answers.map(a => a.value), next = cleanEntry({ day: day.value, style, ...(form ? { form: form.id, parts } : { text: answers[0].value }) });
    if (gone || !next.text || (old && ['day', 'text', 'style', 'form', 'cuts'].every(k => JSON.stringify(old[k] ?? null) === JSON.stringify(next[k] ?? null)))) return;
    const fresh = !old; old = await m.saveDiary({ id: old?.id, version: old?.version, day: next.day, style, ...(form ? { form: form.id, parts } : { text: next.text }) });
    if (fresh && location.hash === '#/diary/neu') history.replaceState(history.state, '', `#/diary/${old.id}`); // nach einem Neuladen geht es im selben Eintrag weiter
  }).catch(e => toast(t(e.message)));
  const finish = async () => { if (!total() && old) return toast(t('To remove it, you can delete the entry')); await save(); ctx.back(); };
  const remove = guard(async () => {
    if (old && !await confirmSheet({ title: t('Delete entry?'), text: t('It will disappear from all your devices.'), ok: t('Delete'), danger: true })) return;
    gone = true; if (old) await m.removeDiary(old.id); ctx.back();
  });
  root.append(h('header', { class: 'bar' }, iconBtn('back', t('Back'), finish), h('div', { class: 'title diary-title' }, title, day), iconBtn('trash', t('Delete'), remove), iconBtn('check', t('Done'), finish, { class: 'icon-btn diary-done' })),
    kinds, paper, h('div', { class: 'diary-tools' }, readable, styles.el));
  build(kept ? partsOf(old) : form ? form.parts.map(() => '') : [old?.text ?? '']); chips(); styles.set(old?.style ?? null); shown();
  if (!old && !form?.mood) now.focus();
  const hide = () => { if (document.hidden) save(); }, unfit = fitKeyboard(root);
  document.addEventListener('visibilitychange', hide);
  return () => { document.removeEventListener('visibilitychange', hide); unfit(); save(); };
}
