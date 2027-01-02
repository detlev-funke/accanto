// Tagging messages afterwards, one or many. Everyone in the chat sees the tags; those written in the text itself stay.
import { tagsIn } from '../core/messenger.js';
import { cleanTag, isTag } from '../core/text.js';
import { h, icon, sheet, toast } from './dom.js';
import { num, t } from './lang.js';
import { guard } from './parts.js';

const OFFERED = 12;
export const canTag = msg => !msg.deleted && !msg.took && ['text', 'image', 'audio', 'file'].includes(msg.type);

/** done(): after saving, not on cancel */
export async function tagSheet(m, conv, list, done) {
  const msgs = list.filter(canTag), fixed = x => msgs.every(y => tagsIn(y).includes(x)), has = x => msgs.filter(y => y.tags.includes(x)).length;
  const there = [...new Set(msgs.flatMap(x => x.tags))], used = (await m.usedTags(conv, true).catch(() => [])).filter(x => !there.includes(x)).slice(0, OFFERED);
  const want = new Map(), row = h('div', { class: 'tag-pick', role: 'group', 'aria-label': t('Tags') });
  const state = x => want.get(x) ?? (has(x) === msgs.length ? true : has(x) ? 'mixed' : false);
  const chip = x => { const on = state(x); return h('button', { type: 'button', class: 'chip thread', 'aria-pressed': String(on), disabled: fixed(x), onclick: () => { want.set(x, on !== true); draw(x); } }, icon(on === true ? 'check' : 'hash'), x); };
  let names = [...there, ...used];
  function draw(focus) { row.replaceChildren(...names.map(chip)); if (focus) row.children[names.indexOf(focus)]?.focus(); }
  const field = h('input', { class: 'input', type: 'text', placeholder: t('New tag'), 'aria-label': t('New tag'), maxLength: 51, autocapitalize: 'off', autocomplete: 'off', enterKeyHint: 'done' });
  /** Whatever is still in the field counts, also without “Add” */
  function take() {
    const x = cleanTag(field.value.trim().replace(/\s+/g, '-')); if (!x) return true;
    if (!isTag(x)) { toast(t('A tag needs at least one letter and no special characters.')); return false; }
    if (!names.includes(x)) names = [x, ...names];
    want.set(x, true); field.value = ''; draw(); return true;
  }
  const save = h('button', { type: 'submit', class: 'btn primary wide' }, t('Save'));
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async e => {
    e.preventDefault(); if (document.activeElement === field && field.value.trim()) return void take(); // Enter in the field adds the tag
    if (!take()) return;
    save.disabled = true;
    try { await m.tag(msgs.map(x => x.id), { add: [...want].filter(([, on]) => on).map(([x]) => x), remove: [...want].filter(([, on]) => !on).map(([x]) => x) }); } finally { save.disabled = false; }
    s.close(); done?.();
  }) }, row, field, h('p', { class: 'muted small' }, t('Everyone in this chat sees the tags.')), save), { title: msgs.length > 1 ? `${t('Tags')} (${num(msgs.length)})` : t('Tags') });
  draw();
}
