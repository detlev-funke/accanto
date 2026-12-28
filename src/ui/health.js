// Gesundheitstagebuch: Wer Migräne hat, soll mit einem Tippen fertig sein. Was gerade läuft, steht oben; alles Weitere lässt sich später nachtragen.
import { dayOf } from '../core/jots.js';
import { LEVELS, NAME_MAX, names, NOTE_MAX, review, table } from '../core/health.js';
import { utf8ToBytes } from '../core/bytes.js';
import { confirmSheet, copyText, fmtDay, fmtMonth, fmtTime, h, icon, iconBtn, sheet, toast } from './dom.js';
import { date, dateRange, firstDay, num, t, tk, tn } from './lang.js';
import { head, onlyMe } from './mine.js';
import { chunked, guard, live, page, section, topBar } from './parts.js';

const CASES = [tk('Migräne'), tk('Kopfschmerzen'), tk('Rückenschmerzen'), tk('Allergie'), tk('Schwindel')], STEPS = [tk('Triptan'), tk('Schmerzmittel'), tk('Ruhe'), tk('Kälte'), tk('Wärme')];
const HELP = { yes: tk('Hat geholfen'), some: tk('Hat etwas geholfen'), no: tk('Hat nicht geholfen') }, RANGES = [30, 90, 365];
const secs = () => Math.floor(Date.now() / 1000), view = { range: 30, only: '' };
const local = ts => { const d = new Date(ts * 1000); return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const typed = field => new Date(field.value).getTime() / 1000;
const unit = (n, name) => num(n, { style: 'unit', unit: name, maximumFractionDigits: 1 });
/** „45 Min.“, „2 Std. 5 Min.“, „1,5 Tage“ */
const long = s => { const min = Math.max(0, Math.round(s / 60)); return min < 60 ? unit(min, 'minute') : min < 2880 ? [unit(Math.floor(min / 60), 'hour'), min % 60 && unit(min % 60, 'minute')].filter(Boolean).join(' ') : num(min / 1440, { style: 'unit', unit: 'day', unitDisplay: 'long', maximumFractionDigits: 1 }); };
const strength = n => t('Stärke {n} von {max}', { n: num(n), max: num(LEVELS) });
const spanOf = x => dayOf(x.at) === dayOf(x.to) ? dateRange(x.at, x.to, { timeStyle: 'short' }) : dateRange(x.at, x.to, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const mixed = (own, common) => { const seen = new Set(own.map(x => x.toLowerCase())); return [...own, ...common.map(x => t(x)).filter(x => !seen.has(x.toLowerCase()))].slice(0, Math.max(6, Math.min(own.length, 10))); };
const chip = (label, run, more) => h('button', { type: 'button', class: 'chip', onclick: guard(run), ...more }, h('span', { class: 'ellipsis' }, label));

export function render(root, { id }, ctx) { return !id ? overview(root, ctx) : id === 'auswertung' ? summary(root, ctx) : editor(root, id, ctx); }

// --- Maßnahmen ---
function addStep({ m }, of = '', near) {
  const add = (name, at) => async () => { const label = typeof name === 'function' ? name() : name; await m.addHealth('step', { of, name: label, at: at ? at() : undefined }); s.close(); toast(t('{name} eingetragen', { name: label })); };
  const name = h('input', { class: 'input', maxLength: NAME_MAX, required: true, autocomplete: 'off', placeholder: t('z. B. Name und Menge'), 'aria-label': t('Maßnahme') }), at = h('input', { type: 'datetime-local', class: 'input', required: true, max: local(secs()), value: local(secs()), 'aria-label': t('Tag und Uhrzeit') });
  const now = local(secs()), when = () => at.value === now ? undefined : typed(at);
  const s = sheet(h('div', { class: 'stack' }, h('p', { class: 'muted small' }, t('Antippen trägt sie mit der jetzigen Uhrzeit ein.')), h('div', { class: 'tags' }, mixed(names(m.health(), 'step', near), STEPS).map(x => chip(x, add(x)))),
    h('form', { class: 'stack', onsubmit: guard(add(() => name.value.trim(), when)) }, name, at, h('button', { class: 'btn primary wide' }, t('Eintragen')))), { title: t('Was hast du genommen oder getan?') });
}
function editStep({ m }, x) {
  let help = x.help;
  const name = h('input', { class: 'input', maxLength: NAME_MAX, required: true, value: x.name, 'aria-label': t('Maßnahme') }), at = h('input', { type: 'datetime-local', class: 'input', required: true, value: local(x.at), 'aria-label': t('Tag und Uhrzeit') }), note = h('textarea', { class: 'input', rows: 2, maxLength: NOTE_MAX, value: x.note, placeholder: t('Notiz'), 'aria-label': t('Notiz') }), was = at.value;
  const kinds = h('div', { class: 'tags', role: 'group', 'aria-label': t('Hat es geholfen?') }, [['yes', t('Ja')], ['some', t('Etwas')], ['no', t('Nein')]].map(([id, label]) => h('button', { type: 'button', class: 'chip', 'data-id': id, onclick: () => { help = help === id ? '' : id; paint(); } }, label)));
  const paint = () => { for (const el of kinds.children) el.setAttribute('aria-pressed', String(el.dataset.id === help)); };
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { await m.saveHealth(x.id, { name: name.value, help, note: note.value, ...(at.value !== was && { at: typed(at) }) }); s.close(); }) },
    h('h3', {}, t('Hat es geholfen?')), kinds, name, at, note, h('button', { class: 'btn primary wide' }, t('Speichern')),
    h('button', { type: 'button', class: 'btn danger wide', onclick: guard(async () => { await m.removeHealth(x.id); s.close(); }) }, t('Löschen'))), { title: x.name });
  paint();
}
const stepRow = (ctx, x, day) => h('button', { type: 'button', class: 'step', onclick: () => editStep(ctx, x) }, h('time', { class: 'muted' }, dayOf(x.at) === day ? fmtTime(x.at) : date(x.at, { weekday: 'short', hour: '2-digit', minute: '2-digit' })), h('span', { class: 'grow' }, x.name, h('span', { class: `block small ${x.help ? 'muted' : 'ask-help'}` }, x.help ? t(HELP[x.help]) : t('Hat es geholfen?'))));

function levelField(value, label, change) {
  const out = h('span', { class: 'level-now' }), show = () => { out.textContent = +el.value ? strength(+el.value) : t('Stärke: keine Angabe'); el.setAttribute('aria-valuetext', out.textContent); };
  const el = h('input', { type: 'range', min: 0, max: LEVELS, step: 1, value, 'aria-label': label, oninput: show, onchange: () => change?.(+el.value) }); show();
  return { el: h('label', { class: 'level' }, out, el), input: el };
}

// --- Übersicht ---
function overview(root, ctx) {
  const { m, go } = ctx, starts = h('div', { class: 'tags' }), running = h('div', { class: 'stack' }), days = h('div', { class: 'diary' }), none = h('div', { class: 'empty' }, h('p', {}, t('Halte fest, was dir zu schaffen macht und was du dagegen tust. Mit der Zeit siehst du, wie oft es kommt und was hilft.')), onlyMe(m));
  const insight = h('a', { class: 'row', href: '#/health/auswertung' }, icon('calendar'), h('span', { class: 'grow' }, t('Auswertung'), h('span', { class: 'block muted small' }, t('Tage, Dauer und Wirkung, auch als Tabelle für den Arztbesuch'))), icon('next'));
  let stop = () => {};
  const start = name => async () => { if (m.health().some(x => x.kind === 'case' && !x.to && x.name.toLowerCase() === name.toLowerCase())) return toast(t('Das läuft schon')); await m.addHealth('case', { name }); };

  function card(x) {
    const level = levelField(x.level, t('Stärke von {name}', { name: x.name }), n => m.saveHealth(x.id, { level: n }).catch(e => toast(t(e.message)))); level.input.dataset.level = x.id;
    return h('article', { class: 'case-now' }, h('div', { class: 'line' }, h('h2', { class: 'grow' }, x.name), iconBtn('edit', t('{name} bearbeiten', { name: x.name }), () => go(`health/${x.id}`))),
      h('p', { class: 'muted small' }, t('Seit {time}, {long}', { time: dayOf(x.at) === dayOf() ? fmtTime(x.at) : date(x.at, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), long: long(secs() - x.at) })), level.el, x.steps.map(s => stepRow(ctx, s, dayOf())),
      h('div', { class: 'case-do' }, h('button', { type: 'button', class: 'btn primary', onclick: () => addStep(ctx, x.id, x.name) }, icon('plus'), t('Maßnahme')), h('button', { type: 'button', class: 'btn', onclick: guard(async () => { await m.saveHealth(x.id, { to: Math.max(secs(), x.at) }); toast(t('{name} ist vorbei, nach {long}', { name: x.name, long: long(secs() - x.at) })); }) }, icon('check'), t('Vorbei'))));
  }
  const past = x => x.kind === 'step' ? h('div', { class: 'case' }, stepRow(ctx, x, dayOf(x.at))) : h('div', { class: 'case' },
    h('button', { type: 'button', class: 'case-head', onclick: () => go(`health/${x.id}`) }, h('span', { class: 'grow' }, h('b', {}, x.name), h('span', { class: 'block muted small' }, [spanOf(x), long(x.to - x.at), x.level && strength(x.level)].filter(Boolean).join(' · ')), x.note && h('span', { class: 'block small case-note' }, x.note)), icon('next')),
    x.steps.map(s => stepRow(ctx, s, dayOf(x.at))));
  function draw() {
    const all = m.health(), open = all.filter(x => x.kind === 'case' && !x.to), rest = all.filter(x => !open.includes(x)), focus = document.activeElement?.dataset?.level; let day = '';
    starts.replaceChildren(...mixed(names(all, 'case'), CASES).map(x => chip(x, start(x))), chip(t('Anderes …'), () => go('health/neu')), chip(t('Nur eine Maßnahme'), () => addStep(ctx)));
    running.hidden = !open.length; running.replaceChildren(...open.map(card)); if (focus) running.querySelector(`[data-level="${focus}"]`)?.focus({ preventScroll: true });
    none.hidden = all.length > 0; insight.hidden = !all.length;
    stop(); days.replaceChildren();
    stop = chunked(days, rest, part => part.flatMap(x => { const now = dayOf(x.at), first = now !== day; day = now; return [first && h('h2', { class: 'diary-day' }, h('time', { datetime: now }, fmtDay(x.at))), past(x)].filter(Boolean); }), 20);
  }
  root.append(...head(ctx, 'health', t('Gesundheit')), page(running, h('section', {}, h('h2', {}, t('Was ist los?')), h('p', { class: 'muted small' }, t('Antippen startet es jetzt. Unter „Anderes“ kannst du auch etwas nachtragen.')), starts), h('div', { class: 'rows' }, insight), h('div', { class: 'stack' }, none, days)));
  draw();
  const off = live(ctx, ['health'], draw), clock = setInterval(() => { if (!document.hidden && !running.hidden && !running.contains(document.activeElement)) draw(); }, 60_000);
  return () => { off(); stop(); clearInterval(clock); };
}

// --- Ein Ereignis ---
function editor(root, id, ctx) {
  const { m } = ctx, fresh = id === 'neu', find = () => m.health().find(x => x.id === id), x = fresh ? { name: '', at: secs(), to: 0, level: 0, note: '', steps: [] } : find();
  if (!x) { root.append(topBar(ctx, t('Gesundheit')), h('div', { class: 'empty' }, h('p', {}, t('Diesen Eintrag gibt es nicht mehr.')))); return () => {}; }
  if (x.kind === 'step') { root.append(topBar(ctx, t('Gesundheit')), page(stepRow(ctx, x, ''))); return () => {}; }
  const name = h('input', { class: 'input', maxLength: NAME_MAX, required: true, autocomplete: 'off', value: x.name }), from = h('input', { type: 'datetime-local', class: 'input', required: true, value: local(x.at) }), to = h('input', { type: 'datetime-local', class: 'input', value: x.to ? local(x.to) : '' });
  const level = levelField(x.level, t('Stärke')), note = h('textarea', { class: 'input', rows: 4, maxLength: NOTE_MAX, value: x.note, placeholder: t('Auslöser, Begleiterscheinungen, was dir auffällt') }), steps = h('div'), was = [from.value, to.value];
  const label = (text, el, hint) => h('label', { class: 'field' }, h('span', {}, text), el, hint && h('span', { class: 'small' }, hint));
  const save = async () => {
    // Nur Geändertes: Das Feld kennt keine Sekunden, und ein anderes Gerät kann inzwischen weitergeschrieben haben
    const all = { name: name.value, level: +level.input.value, note: note.value, ...((fresh || from.value !== was[0]) && { at: typed(from) }), ...((fresh || to.value !== was[1]) && { to: to.value ? typed(to) : 0 }) };
    if (fresh) return void await m.addHealth('case', { ...all, at: from.value === was[0] ? undefined : all.at });
    await m.saveHealth(id, Object.fromEntries(Object.entries(all).filter(([k, v]) => v !== x[k])));
  };
  const drawSteps = () => steps.replaceChildren(...(find()?.steps ?? []).map(s => stepRow(ctx, s, dayOf(x.at))));
  root.append(topBar(ctx, fresh ? t('Eintragen') : x.name), page(h('form', { class: 'stack', onsubmit: guard(async () => { await save(); ctx.back(); }) },
    label(t('Was ist los?'), name), label(t('Beginn'), from), label(t('Ende'), to, t('Leer heißt: läuft noch')), level.el, label(t('Notiz'), note), h('button', { class: 'btn primary wide' }, t('Speichern'))),
    !fresh && section(t('Maßnahmen'), steps, h('button', { type: 'button', class: 'btn wide', onclick: () => addStep(ctx, id, x.name) }, icon('plus'), t('Maßnahme'))),
    !fresh && h('button', { type: 'button', class: 'btn danger wide', onclick: guard(async () => { if (!await confirmSheet({ title: t('Diesen Eintrag löschen?'), text: t('Auch die Maßnahmen dazu verschwinden, auf allen deinen Geräten.'), ok: t('Löschen'), danger: true })) return; await m.removeHealth(id); ctx.back(); }) }, icon('trash'), t('Löschen'))));
  drawSteps(); if (fresh) name.focus();
  return live(ctx, ['health'], drawSteps);
}

// --- Auswertung ---
function summary(root, ctx) {
  const { m, platform } = ctx, ranges = h('div', { class: 'chips' }), kinds = h('div', { class: 'chips' }), out = h('div', { class: 'stack' });
  const first = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - view.range + 1) / 1000; };
  const chosen = () => m.health().filter(x => (!view.only || x.name.toLowerCase() === view.only.toLowerCase()) && (x.kind === 'case' && !x.to ? secs() : x.to || x.at) >= first());
  const press = (label, on, run) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(on), onclick: () => { run(); draw(); } }, label);
  function month(y, mo, marks) {
    const start = first(), today = dayOf(), lead = (new Date(y, mo, 1).getDay() - firstDay() + 7) % 7, n = new Date(y, mo + 1, 0).getDate(), cells = Array.from({ length: lead }, () => h('i'));
    for (let d = 1; d <= n; d++) {
      const ts = new Date(y, mo, d, 12) / 1000, day = dayOf(ts), mark = marks.get(day), outside = ts < start || day > today;
      const words = mark && [mark.case && (mark.level ? strength(mark.level) : t('Ereignis')), mark.step && t('Maßnahme')].filter(Boolean).join(', ');
      cells.push(h('span', { class: `cal-day ${mark?.case ? 'on' : ''} ${mark?.case && mark.level > 6 ? 'much' : ''} ${mark?.step ? 'step-day' : ''} ${outside ? 'out' : ''}`, vars: mark?.case ? { '--much': (mark.level || 3) / LEVELS } : {}, ...(words && { role: 'img', title: words, 'aria-label': `${date(ts, { day: 'numeric', month: 'long' })}: ${words}` }) }, num(d)));
    }
    return h('section', { class: 'cal' }, h('h3', {}, fmtMonth(new Date(y, mo, 15) / 1000)), h('div', { class: 'cal-grid' }, cells));
  }
  function draw() {
    const all = m.health(), known = names(all, 'case'); if (view.only && !known.some(x => x.toLowerCase() === view.only.toLowerCase())) view.only = '';
    const r = review(all, { from: first(), now: secs(), only: view.only }), days = n => tn(n, 'An {n} Tag', 'An {n} Tagen'), times = n => tn(n, '{n}-mal', '{n}-mal');
    ranges.replaceChildren(...RANGES.map(n => press(n === 30 ? t('30 Tage') : n === 90 ? t('3 Monate') : t('12 Monate'), view.range === n, () => { view.range = n; })));
    kinds.hidden = known.length < 2; kinds.replaceChildren(press(t('Alles'), !view.only, () => { view.only = ''; }), ...known.map(x => press(x, view.only === x, () => { view.only = x; })));
    const months = []; for (let d = new Date(first() * 1000), now = new Date(), at = new Date(now.getFullYear(), now.getMonth(), 1); at >= new Date(d.getFullYear(), d.getMonth(), 1); at = new Date(at.getFullYear(), at.getMonth() - 1, 1)) months.push(month(at.getFullYear(), at.getMonth(), r.marks));
    out.replaceChildren(...(!r.cases.length && !r.steps.length ? [h('div', { class: 'empty' }, h('p', {}, t('Aus dieser Zeit gibt es nichts.')))] : [
      r.cases.length > 0 && h('div', { class: 'sum-cards' }, r.cases.map(c => h('article', { class: 'sum-card' }, h('h2', {}, c.name), h('p', { class: 'sum-big' }, days(c.days)),
        h('p', { class: 'muted small' }, [times(c.n), c.hours !== null && t('im Schnitt {long}', { long: long(c.hours * 3600) }), c.level !== null && t('Stärke {n}', { n: num(c.level, { maximumFractionDigits: 1 }) }), c.open > 0 && t('läuft noch')].filter(Boolean).join(' · '))))),
      h('div', { class: 'cals' }, months),
      h('p', { class: 'cal-key muted small', 'aria-hidden': 'true' }, h('span', {}, t('schwach')), h('i', { class: 'cal-scale' }), h('span', {}, t('stark')), h('i', { class: 'cal-dot' }), h('span', {}, t('Maßnahme'))),
      r.steps.length > 0 && section(t('Maßnahmen'), h('ul', { class: 'sum-steps' }, r.steps.map(s => h('li', {}, h('b', {}, s.name), h('span', { class: 'muted small' }, [`${days(s.days)}, ${times(s.n)}`, s.asked > 0 && t('geholfen: {n} von {all}', { n: num(s.helped), all: num(s.asked) })].filter(Boolean).join(' · ')))))),
      section(t('Für den Arztbesuch'), h('div', { class: 'rows' }, h('button', { type: 'button', class: 'row', onclick: guard(save) }, icon('download'), h('span', { class: 'grow' }, t('Als Tabelle sichern'), h('span', { class: 'block muted small' }, t('Alle Einträge aus dieser Auswahl. Die Datei ist nicht verschlüsselt.')))),
        h('button', { type: 'button', class: 'row', onclick: () => copyText(asText(r, days, times)) }, icon('copy'), h('span', { class: 'grow' }, t('Als Text kopieren'))))),
      h('p', { class: 'muted small' }, t('Accanto zählt nur, was du einträgst, und bewertet es nicht. „Geholfen“ zählt auch „etwas“.'))]).filter(Boolean));
  }
  const stamp = ts => date(ts, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }), helped = x => HELP[x] ? t(HELP[x]) : '';
  const heads = () => [t('Beginn'), t('Ende'), t('Ereignis'), t('Stärke'), t('Zeit der Maßnahme'), t('Maßnahme'), t('Wirkung'), t('Notiz')];
  async function save() {
    const bytes = utf8ToBytes(table(chosen(), { head: heads(), time: stamp, help: helped })), { native } = platform;
    if (await platform.saveManually(`${t('Gesundheitstagebuch')} ${dayOf()}.csv`, bytes, 'text/csv')) toast(!native ? t('Du findest die Datei bei deinen Downloads.') : native.staysAwake ? t('Du findest die Datei unter „Downloads“ im Ordner „Accanto“.') : t('Du findest die Datei in der App „Dateien“ im Ordner „Accanto“.'), 5000);
  }
  function asText(r, days, times) {
    const line = x => x.kind === 'step' ? [`${stamp(x.at)} ${x.name}${x.help ? ` (${helped(x.help)})` : ''}`] : [`${stamp(x.at)} – ${x.to ? stamp(x.to) : t('läuft noch')}: ${[x.name, x.level && strength(x.level), x.note].filter(Boolean).join(', ')}`, ...x.steps.map(s => `  ${line(s)[0]}`)];
    return [`${t('Gesundheitstagebuch')}, ${dateRange(first(), secs(), { dateStyle: 'medium' })}`, [...r.cases, ...r.steps].map(x => `${x.name}: ${days(x.days)}, ${times(x.n)}`).join('\n'), chosen().toReversed().flatMap(line).join('\n')].join('\n\n');
  }
  root.append(topBar(ctx, t('Auswertung')), page(h('div', { class: 'stack' }, ranges, kinds), out)); draw();
  return live(ctx, ['health'], draw);
}
