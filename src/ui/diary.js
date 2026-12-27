// Tagebuch: Einträge nach Tagen, jeder in seiner eigenen Schrift. Beim Verlassen und wenn die App in den Hintergrund geht, wird von selbst gespeichert.
import { dayOf, fits, noonOf } from '../core/jots.js';
import { confirmSheet, fmtDay, fmtTime, h, icon, iconBtn, toast } from './dom.js';
import { glowOnSight } from './glow.js';
import { date, t } from './lang.js';
import { lightThrough } from './light.js';
import { head, onlyMe } from './mine.js';
import { chunked, fitKeyboard, guard, live, page, topBar } from './parts.js';
import { richText } from './richtext.js';
import { createStyleBar } from './style-bar.js';
import { applyStyle, isCryptic, isGlowing } from './style.js';

const flipped = new Set(); // Einträge, deren Stil hier umgeschaltet ist
const dayName = day => fmtDay(noonOf(day));

export function render(root, { id }, ctx) { return id ? editor(root, id, ctx) : overview(root, ctx); }

function overview(root, ctx) {
  const { m } = ctx, days = h('div', { class: 'diary' }), none = h('div', { class: 'empty' }, h('p', {}, t('Hier ist Platz für das, was dich bewegt. Jeder Eintrag kann seine eigene Schrift haben.')), onlyMe(m));
  const sight = new IntersectionObserver(list => { for (const e of list) if (e.isIntersecting) { sight.unobserve(e.target); e.target.onseen(); } }, { rootMargin: '-24px' });
  const onSight = (el, fn) => { el.onseen = fn; sight.observe(el); };
  let stop = () => {};

  function entry(x) {
    const plain = m.settings.plainStyles !== flipped.has(x.id), styled = x.style && !plain, ring = styled && x.style.paper === 'ring';
    const flip = () => { flipped.has(x.id) ? flipped.delete(x.id) : flipped.add(x.id); box.replaceWith(entry(x)); };
    const box = h('article', { class: 'bubble other page-entry', 'data-id': x.id }, h('div', { class: 'msg-text' }, richText(x.text)),
      h('div', { class: 'entry-foot small' }, h('span', { class: 'grow' }, x.created && dayOf(x.created) === x.day ? fmtTime(x.created) : ''),
        x.style && (isCryptic(x.style) || plain) && h('button', { type: 'button', class: 'meta-btn', onclick: flip }, plain ? t('Im Stil zeigen') : t('Klar lesen')),
        iconBtn('edit', t('Eintrag bearbeiten'), () => ctx.go(`diary/${x.id}`))));
    if (styled) applyStyle(box, x.style);
    if (ring) box.append(h('span', { class: 'rim', 'aria-hidden': 'true' }));
    if (styled && isGlowing(x.style)) glowOnSight(box, x.id, onSight, ring ? lightThrough(box) : null);
    return box;
  }
  function draw() {
    const all = m.diary(); let day = '';
    stop(); days.replaceChildren(); none.hidden = all.length > 0;
    stop = chunked(days, all, part => part.flatMap(x => { const first = x.day !== day; day = x.day; return [first && h('h2', { class: 'diary-day' }, h('time', { datetime: day }, dayName(day))), entry(x)].filter(Boolean); }), 20);
  }
  root.append(...head(ctx, 'diary', t('Tagebuch')), page(
    h('button', { type: 'button', class: 'input diary-new', onclick: () => ctx.go('diary/neu') }, icon('edit'), h('span', { class: 'muted' }, t('Wie war dein Tag?'))), h('div', { class: 'stack' }, none, days)));
  draw();
  const off = live(ctx, ['diary', 'settings'], draw);
  return () => { off(); stop(); sight.disconnect(); };
}

function editor(root, id, ctx) {
  const { m } = ctx; let old = m.diary().find(x => x.id === id), style = null, gone = false, last = '';
  if (!old && id !== 'neu') { root.append(topBar(ctx, t('Tagebuch')), h('div', { class: 'empty' }, h('p', {}, t('Diesen Eintrag gibt es nicht mehr.')))); return () => {}; }
  const today = dayOf(), day = h('input', { type: 'date', class: 'diary-date', max: old && old.day > today ? old.day : today, value: old?.day ?? today, 'aria-label': t('Tag'), onchange: () => { if (!day.value) day.value = old?.day ?? dayOf(); shown(); } }), title = h('h1', { class: 'ellipsis' });
  // „Heute“, „Gestern“, „Montag“; weiter zurück genügt das Datum daneben
  const shown = () => { const label = dayName(day.value); title.hidden = label === date(noonOf(day.value), { day: 'numeric', month: 'long', year: 'numeric' }); title.textContent = label; };
  const readable = h('p', { class: 'readable', hidden: true, 'aria-hidden': 'true' }, h('span', {}));
  const field = h('textarea', { class: 'diary-field', placeholder: t('Wie war dein Tag?'), 'aria-label': t('Eintrag'), autocapitalize: 'sentences', value: old?.text ?? '', oninput: changed });
  function changed() {
    if (fits(field.value.trim())) last = field.value;
    else {
      // So viel behalten, wie passt
      let [a, b] = [0, field.value.length]; while (a < b) { const mid = (a + b + 1) >> 1; if (fits(field.value.slice(0, mid).trim())) a = mid; else b = mid - 1; }
      field.value = last = field.value.slice(0, a).toWellFormed(); toast(t('Mehr passt nicht in einen Eintrag'));
    }
    readable.hidden = !isCryptic(style) || !field.value.trim(); readable.firstChild.textContent = field.value.replace(/\s+/g, ' ').slice(-200);
  }
  const styles = createStyleBar({ m, label: t('Stil dieses Eintrags'), onChange: s => { style = s; applyStyle(field, s); changed(); } });
  let saving = Promise.resolve();
  /** Nacheinander, damit jede Fassung auf der vorigen aufbaut */
  const save = () => saving = saving.then(async () => {
    const text = field.value.trim(), now = { day: day.value, text, style };
    if (gone || !text || (old && old.day === now.day && old.text === text && JSON.stringify(old.style) === JSON.stringify(style))) return;
    const fresh = !old; old = await m.saveDiary({ id: old?.id, version: old?.version, ...now });
    if (fresh && location.hash === '#/diary/neu') history.replaceState(history.state, '', `#/diary/${old.id}`); // nach einem Neuladen geht es im selben Eintrag weiter
  }).catch(e => toast(t(e.message)));
  const finish = async () => { if (!field.value.trim() && old) return toast(t('Zum Entfernen kannst du den Eintrag löschen')); await save(); ctx.back(); };
  const remove = guard(async () => {
    if (old && !await confirmSheet({ title: t('Eintrag löschen?'), text: t('Er verschwindet auf allen deinen Geräten.'), ok: t('Löschen'), danger: true })) return;
    gone = true; if (old) await m.removeDiary(old.id); ctx.back();
  });
  root.append(h('header', { class: 'bar' }, iconBtn('back', t('Zurück'), finish), h('div', { class: 'title diary-title' }, title, day), iconBtn('trash', t('Löschen'), remove), iconBtn('check', t('Fertig'), finish, { class: 'icon-btn diary-done' })),
    h('div', { class: 'diary-paper' }, field), h('div', { class: 'diary-tools' }, readable, styles.el));
  styles.set(old?.style ?? null); shown();
  if (!old) field.focus();
  const hide = () => { if (document.hidden) save(); }, unfit = fitKeyboard(root);
  document.addEventListener('visibilitychange', hide);
  return () => { document.removeEventListener('visibilitychange', hide); unfit(); save(); };
}
