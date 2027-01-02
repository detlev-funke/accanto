// Bringing over chats from WhatsApp and Threema: choose the file, say who is who, go. Everything is read on this device (core/takeover.js) and stays there.
import { APPS } from '../core/past.js';
import { step } from '../core/takeover.js';
import { lane } from '../core/lane.js';
import { normalize } from '../core/text.js';
import { confirmSheet, fmtSize, h, icon, sheet, toast } from './dom.js';
import { date, num, t, tn } from './lang.js';
import { guard, plural } from './parts.js';

const AT_ONCE = 500, MAX_KEPT = 64 * 1024 * 1024; // the phone's gallery does not give back anything larger
const run = lane(() => new Worker(new URL('../core/takeover-worker.js', import.meta.url), { type: 'module' }), step);
const day = ts => date(ts, { day: 'numeric', month: 'long', year: 'numeric' }), span = (from, to) => day(from) === day(to) ? day(from) : `${day(from)} – ${day(to)}`;
const isPack = f => /\.(zip|txt)$/i.test(f.name) && /whatsapp|threema|^_?chat\b|^messages\b/i.test(f.name);
/** Shared from another app: could that be a chat from there? */
export const looksOld = files => files.some(isPack);

const choose = (label, options, value, props) => { const el = h('select', { class: 'input', ...props }, options.map(([id, name]) => h('option', { value: id }, name))); el.value = value; return { el: h('label', { class: 'field' }, h('span', {}, label), el), get value() { return el.value; } }; };

/** files: shared from another app, otherwise the sheet asks for one */
export function openTakeover(ctx, files) {
  const { m, platform: { gallery } } = ctx, body = h('div', { class: 'stack takeover' }); let closed = false, turn = 0;
  const s = sheet(body, { title: t('Bring over chats from WhatsApp or Threema'), onclose: () => { closed = true; run({ job: 'close' }); } });
  const input = h('input', { type: 'file', hidden: true, 'aria-label': t('Choose file'), onchange: () => { const f = input.files[0]; input.value = ''; if (f) read([f]); } });
  const error = h('p', { class: 'danger small', role: 'alert' }), busy = text => body.replaceChildren(h('p', { class: 'muted', role: 'status' }, h('span', { class: 'spinner' }), ' ', text));
  const fail = e => { console.warn('Takeover', e.message); error.textContent = t(e.message); };

  function start() {
    const how = (app, text) => h('p', {}, h('b', {}, app), h('span', { class: 'block muted small' }, text));
    body.replaceChildren(how(APPS.whatsapp, t('Open the chat there and choose “Export chat” in its menu.')), how(APPS.threema, t('All chats at once from the data backup in its settings, or a single one from the menu of the chat.')),
      error, h('button', { type: 'button', class: 'btn primary wide', onclick: () => input.click() }, icon('file'), t('Choose file')), input, h('p', { class: 'muted small' }, t('All of it stays on your device. Nothing is sent, and no one is notified.')));
  }
  async function read(list, password) {
    const file = list.length > 1 ? list.find(isPack) ?? list[0] : list[0], mine = ++turn; error.textContent = ''; busy(t('Loading…'));
    try {
      const found = await run({ job: 'open', file, password, loose: list.filter(f => f !== file) }); if (closed || mine !== turn) return;
      found.locked ? ask(list) : found.all ? many(found) : one(found);
    } catch (e) { if (closed) return; fail(e); password === undefined ? start() : ask(list); }
  }
  function ask(list) {
    const field = h('input', { class: 'input', type: 'password', required: true, maxLength: 300, autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' });
    body.replaceChildren(h('form', { class: 'stack', onsubmit: e => { e.preventDefault(); read(list, field.value); } }, h('label', { class: 'field' }, h('span', {}, t('Password of this file')), field), error, h('button', { class: 'btn primary wide' }, t('Next')))); field.focus();
  }

  // --- Who is who? ---
  const places = m.conversations().filter(c => c.accepted && !c.out && c.id !== m.me.pubkey && !m.nearOnly(c.id));
  /** Where could this chat belong? If it is not certain whether it was a group, everything is offered. */
  const fitting = chat => places.filter(c => chat.group ? c.group : chat.known ? !c.group : !c.group || chat.people.length < 3);
  const like = (a, b) => { const x = normalize(a ?? '').trim(), y = normalize(b ?? '').trim(); return !!x && (x === y || x.split(' ')[0] === y || y.split(' ')[0] === x); };
  const guess = (chat, list) => { const names = [chat.name, ...(chat.group ? [] : chat.people.filter(p => p.name !== chat.self).map(p => p.name))]; return (list.find(c => names.some(n => normalize(n) === normalize(c.name))) ?? list.filter(c => names.some(n => like(n, c.name))).find((_, __, all) => all.length === 1))?.id ?? ''; };
  /** In a group by name, in a chat of two there is only one other person. */
  function whoIs(chat, conv, self) {
    const c = m.conversation(conv), others = chat.people.map(p => p.name).filter(n => chat.known || n !== self); if (!c.group) return Object.fromEntries(others.map(n => [n, conv]));
    return Object.fromEntries(others.flatMap(n => { const exact = c.peers.filter(p => normalize(m.displayName(p)) === normalize(n)), near = exact.length ? exact : c.peers.filter(p => like(m.displayName(p), n)); return near.length === 1 ? [[n, near[0]]] : []; }));
  }
  const nobody = () => h('p', { class: 'muted small' }, t('Is someone missing? Invite them first, you can bring over the chat any time later.'));
  const sum = (chat, ...more) => h('span', { class: 'block muted small' }, [plural(chat.n, 'message', 'messages'), span(chat.from, chat.to), ...more].join(' · '));

  /** Photos and files: into the gallery, or they stay out. Nothing of them goes to a server. */
  async function mediaSwitch(list) {
    const box = h('input', { type: 'checkbox', role: 'switch' }), hint = h('span', { class: 'block muted small' }), state = list().length ? await gallery.state() : 'unsupported';
    const el = h('label', { class: 'row toggle' }, h('span', { class: 'grow' }, t('Put photos and files in your gallery'), hint), box);
    const draw = () => { const all = list(), n = all.reduce((a, c) => a + c.media, 0); el.hidden = !n || state === 'unsupported'; hint.textContent = `${num(n)} · ${fmtSize(all.reduce((a, c) => a + c.bytes, 0))}`; };
    box.checked = state === 'ready'; draw();
    box.addEventListener('change', async () => { if (!box.checked) return; try { const now = await gallery.state(); box.checked = now === 'ready' || (now === 'locked' ? await gallery.unlock() : await gallery.choose()); } catch (e) { box.checked = false; fail(e); } });
    return { el, draw, get on() { return !el.hidden && box.checked; } };
  }

  async function one({ source, chats: [chat] }) {
    const list = fitting(chat), people = chat.people.map(p => [p.name, p.name]);
    const names = chat.people.map(p => p.name), own = m.me.name, self = names.find(n => normalize(n) === normalize(own)) ?? chat.self ?? names.find(n => like(n, own) && !m.contacts().some(c => like(c.name, n))) ?? '';
    const me = !chat.known && choose(t('Who are you?'), [...(self ? [] : [['', '']]), ...people], self, { required: true });
    const first = chat.ask && choose(t('When was the first message?'), chat.ask.map(x => [x.order, day(x.ts)]), chat.ask[0].order);
    const to = choose(t('Which chat does it belong to?'), [['', ''], ...list.map(c => [c.id, c.name])], guess(chat, list), { required: true }), media = await mediaSwitch(() => [chat]); if (closed) return;
    body.replaceChildren(h('form', { class: 'stack', onsubmit: e => { e.preventDefault(); go(source, [{ chat, conv: to.value, self: me?.value, order: first?.value }], media.on); } },
      h('p', {}, h('b', {}, chat.name || chat.people.map(p => p.name).slice(0, 3).join(', ')), sum(chat)), me?.el, first?.el, to.el, media.el, nobody(), error, h('button', { class: 'btn primary wide' }, t('Bring over'))));
  }
  async function many({ source, chats }) {
    const picks = chats.map(chat => { const list = fitting(chat), pick = h('select', { class: 'input', 'aria-label': chat.name }, h('option', { value: '' }, t('Leave out')), list.map(c => h('option', { value: c.id }, c.name))); pick.value = guess(chat, list); pick.addEventListener('change', () => draw()); return { chat, pick }; });
    const chosen = () => picks.filter(x => x.pick.value), media = await mediaSwitch(() => chosen().map(x => x.chat)), ok = h('button', { class: 'btn primary wide' }, t('Bring over')); if (closed) return;
    const draw = () => { media.draw(); ok.disabled = !chosen().length; }; draw();
    body.replaceChildren(h('form', { class: 'stack', onsubmit: e => { e.preventDefault(); go(source, chosen().map(x => ({ chat: x.chat, conv: x.pick.value })), media.on); } },
      h('p', { class: 'muted small' }, t('Which chat does it belong to?')), h('ul', { class: 'take-list' }, picks.map(({ chat, pick }) => h('li', {}, h('span', { class: 'take-name' }, icon(chat.group ? 'users' : 'user'), h('span', { class: 'grow' }, h('b', { class: 'block ellipsis' }, chat.name || chat.people[0]?.name || t('Unnamed')), sum(chat))), pick))),
      nobody(), media.el, error, ok));
  }

  // --- Off it goes ---
  async function go(source, jobs, withMedia) {
    const bar = h('div', { class: 'progress', role: 'progressbar', 'aria-label': t('Bring over chats from WhatsApp or Threema'), 'aria-valuemin': '0', 'aria-valuemax': '100' }), line = h('p', { class: 'muted small', role: 'status' });
    const show = (done, all) => { const p = all ? done / all : 1; bar.style.setProperty('--p', p); bar.setAttribute('aria-valuenow', String(Math.round(p * 100))); line.textContent = t('{n} of {all}', { n: num(done), all: num(all) }); };
    let stop = false, added = 0, failed = 0, problem = null; const all = jobs.reduce((n, j) => n + j.chat.n, 0), files = [], halt = () => { stop = true; }; error.textContent = '';
    body.replaceChildren(line, bar, h('button', { type: 'button', class: 'btn wide', onclick: halt }, t('Cancel'))); show(0, all);
    const over = () => stop || closed || !m.me;
    try {
      let past = 0;
      for (const { chat, conv, self, order } of jobs) {
        const { n } = await run({ job: 'make', key: chat.key, conv, me: m.me.pubkey, self, who: whoIs(chat, conv, self), order });
        try {
          for (let from = 0; from < n && !over(); from += AT_ONCE) {
            const rows = await run({ job: 'next', from, n: AT_ONCE }); added += await m.takeOver(rows);
            if (withMedia) for (const r of rows) if (r.medium) files.push({ id: r.id, medium: r.medium, type: r.type, file: r.file });
            show(past += rows.length, all);
          }
        } finally { if (m.me) await m.tookOver(conv, source); }
        if (over()) break;
      }
      let done = 0;
      for (const x of files) {
        if (over()) break;
        show(done++, files.length); const old = await m.past.find(x.id); if (!old || old.saved && !old.moved) continue;
        if (x.file.size > MAX_KEPT) { failed++; continue; }
        try {
          const bytes = await run({ job: 'medium', name: x.medium }); if (over()) break;
          const more = x.type === 'image' ? await sizeOf(bytes, x.file.mime) : x.type === 'audio' && !x.file.duration ? await lengthOf(bytes, x.file.mime) : {}, ref = await gallery.save(x.file.name || (/\.\w{2,5}$/.test(x.medium) ? x.medium : '') || `${APPS[source]} ${new Date(old.ts * 1000).toLocaleDateString('sv')}${ENDING[x.file.mime] ?? ''}`, bytes, x.file.mime);
          await m.setMedium(x.id, ref, { name: x.file.name, mime: x.file.mime, size: bytes.length, ...more }); // the first time it may have been an export without media: then only now is it known what it is
        } catch (e) { const { message } = e; failed++; console.warn('Takeover', message); if (HOPELESS.test(message)) { problem = e; break; } } // the next one would fail as well
      }
      if (files.length && m.me) for (const conv of new Set(jobs.map(j => j.conv))) await m.tookOver(conv, source);
    } catch (e) { problem = e; }
    if (stop || closed) { if (!closed) s.close(); return toast(t('Stopped. Choose the same file again to carry on.'), 6000); }
    if (problem) fail(problem);
    const single = jobs.length === 1 && jobs[0].conv;
    body.replaceChildren(...!problem || added ? [h('p', { class: 'state-ok' }, icon('check'), added ? tn(added, '{n} message brought over', '{n} messages brought over') : t('Everything from this file is already here.'))] : [], error, failed > 0 && !problem ? h('p', { class: 'muted small' }, t('Couldn’t be loaded: {n}', { n: num(failed) })) : '',
      single ? h('button', { type: 'button', class: 'btn primary wide', onclick: () => { s.close(); ctx.go(`chat/${single}`); } }, t('Go to chat')) : h('button', { type: 'button', class: 'btn primary wide', onclick: () => s.close() }, t('Done')));
  }
  if (files) read(files); else start();
}
const HOPELESS = /gallery folder|out of space|enough space|isn’t allowed/;
const ENDING = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'audio/aac': '.aac', 'audio/mp4': '.m4a', 'audio/ogg': '.ogg', 'video/mp4': '.mp4' };
const sizeOf = async (bytes, type) => { try { const b = await createImageBitmap(new Blob([bytes], { type })), size = { w: b.width, h: b.height }; b.close(); return size; } catch { return {}; } };

const lengthOf = (bytes, type) => new Promise(ok => {
  const src = URL.createObjectURL(new Blob([bytes], { type })), a = new Audio(), done = () => { clearTimeout(late); URL.revokeObjectURL(src); a.removeAttribute('src'); }, late = setTimeout(() => { done(); ok({}); }, 2000);
  a.onloadedmetadata = () => { const { duration } = a; done(); ok(Number.isFinite(duration) ? { duration } : {}); }; a.onerror = () => { done(); ok({}); }; a.preload = 'metadata'; a.src = src;
});

/** In the chat info: what came from elsewhere, and out with it again in one step */
export function takenRows(ctx, conv) {
  const { m } = ctx, blocks = m.past.of(conv);
  return blocks.length > 0 && h('div', { class: 'rows' }, blocks.map(b => h('button', { type: 'button', class: 'row', onclick: guard(async () => {
    if (await confirmSheet({ title: t('Remove these messages?'), text: t('Everything brought over from {app} disappears from this chat. Photos and files in your gallery stay.', { app: APPS[b.took] }), ok: t('Remove'), danger: true })) await m.dropTaken(conv, b.took);
  }) }, icon('archive'), h('span', { class: 'grow' }, t('Brought over from {app}', { app: APPS[b.took] }), h('span', { class: 'block muted small' }, `${plural(b.n, 'message', 'messages')} · ${span(b.first.ts, b.last.ts)}`)), icon('trash'))));
}
