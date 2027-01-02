// Input: text, style, emojis, attachments and voice notes.
import { newAlbum } from '../core/album.js';
import { extractTags, replaceEmoticons } from '../core/text.js';
import { stopAudio } from './bubble-media.js';
import { summary } from './bubble.js';
import { confirmSheet, fmtDay, fmtDuration, fmtSize, h, icon, iconBtn, menuSheet, toast } from './dom.js';
import { createLiveNote, toggleLive } from './drafts.js';
import { emojiPanel } from './emoji-picker.js';
import { pickGame } from './game.js';
import { settlePhoto } from './files.js';
import { openImageSheet } from './image-sheet.js';
import { t, tn } from './lang.js';
import { restStrip } from './state.js';
import { planTime } from './lines.js';
import { laterItem, onHold, pickTime, silentItem } from './planned.js';
import { createFormatBar, formatted, inFence } from './formatted.js';
import { hasMarkup } from '../core/markdown.js';
import { guard, tagMarks } from './parts.js';
import { createStyleBar } from './style-bar.js';
import { createTagMenu, createTagTips, NAMES } from './tag-tips.js';
import { applyStyle, isCryptic } from './style.js';
import { pollTitle, startPoll } from './poll.js';
import { newExpense } from './expenses.js';
import { newMeetup } from './meetups.js';
import { newTask } from './tasks.js';
import { enqueue } from './uploads.js';

const keyOf = (conv, part = '') => `${conv}/${part}`; // per chat and thread: what was typed but not sent is in m.unsent and survives a restart
const SAVE = 300;
let writing = null;
/** Is there anything that would be lost if the app closed now? Typed text is only on its way to disk for a moment. */
export const unsent = () => waiting.size > 0 || !!writing?.();
/** Opens the chat; the entry is already attached to the next message, the text is up to the user. */
export function talkAbout(ctx, conv, item) {
  const { m } = ctx, key = keyOf(conv);
  m.keepUnsent(key, { text: '', style: null, ...m.unsent.get(key), replyTo: null, about: { title: item.title, topic: item.topic } });
  ctx.go(`chat/${conv}`);
}
const waiting = new Map(); // conversation → files from another app
/** Puts shared content into this chat. It is not sent until the user does so there. */
export function handOver(m, conv, { text, files }) {
  const key = keyOf(conv), d = { text: '', style: null, ...m.unsent.get(key) };
  if (text) m.keepUnsent(key, { ...d, text: [d.text, text].filter(Boolean).join('\n') });
  if (files.length) waiting.set(`${m.me.pubkey}/${key}`, files);
}
const touch = matchMedia('(hover: none) and (pointer: coarse)');
const MIN_BUTTON = 36; // pixels, narrower is hard to hit
const isImage = f => f.type.startsWith('image/');

/** on: { sent(), last(): the user's newest text here }; play: id of the game this is written in */
export function createComposer({ ctx, conv, tag, play, on }) {
  const { m, platform } = ctx, key = keyOf(conv.id, play ?? tag), shared = `${m.me.pubkey}/${key}`;
  let style = null, replyTo = null, about = null, editing = null, parked = null, recorder = null, choosing = false, dead = false, saving = 0, open = false;

  // --- Structure ---
  const field = h('textarea', { rows: '1', 'aria-label': tag ? t('Message in thread {tag}', { tag }) : t('Message'), placeholder: tag ? t('Write in #{tag}', { tag }) : t('Message'), autocapitalize: 'sentences', oninput: () => { grow(); typed(); tips.draw(); names && names.draw(); } });
  const tips = createTagTips({ field, load: () => m.usedTags(conv.id), own: tag, changed: () => { grow(); typed(); } });
  const names = conv.group && createTagTips({ field, kind: NAMES, load: async () => m.people(conv.id).map(p => ({ ...p, label: p.id === 'all' ? p.name : m.displayName(p.id) })), changed: () => { grow(); typed(); } });
  const tagMenu = createTagMenu({ field, load: () => m.usedTags(conv.id, true), own: tag, insert: text => { insert(text); tips.draw(); } });
  /** What is written here only goes along if I let this person read live. */
  const typed = () => { if (!editing) m.typing(conv.id, !!field.value.trim(), { text: field.value, style, tag }); };
  const live = createLiveNote(ctx, conv.id);
  const context = h('div', { class: 'context', hidden: true });
  const styleBar = createStyleBar({ m, text: () => field.value, onChange: s => { style = s; applyStyle(field, s); styleBtn.classList.toggle('active', !!s); grow(); if (m.livesTo(conv.id)) typed(); document.fonts.ready.then(grow); } });
  const drawer = h('div', { class: 'drawer', hidden: true });
  const readable = h('p', { class: 'readable', hidden: true, 'aria-hidden': 'true' }, h('span', {})); // Reading along with Sütterlin and ring script
  // Formatting: the buttons above the field, and how it will look
  const formats = createFormatBar(field, () => { grow(); typed(); }), look = h('div', { class: 'format-look', role: 'group', 'aria-label': t('Preview'), hidden: true });
  const formatBtn = iconBtn('code', t('Formatting'), () => { formats.el.hidden = !formats.el.hidden; formatBtn.setAttribute('aria-expanded', String(!formats.el.hidden)); }, { 'aria-expanded': 'false', onpointerdown: e => { if (document.activeElement === field) e.preventDefault(); } });
  /** Only what really contains formatting is sent as such */
  const isMd = text => (m.uses('format') || !!editing?.md) && hasMarkup(text);
  let drawerKind = null, panel;
  // Tapping the buttons should not close the keyboard.
  const keep = { onpointerdown: e => { if (document.activeElement === field) e.preventDefault(); } };
  const clipBtn = iconBtn('clip', t('Attach'), () => attach(), keep);
  const emojiBtn = iconBtn('smile', t('Emoji'), () => toggleDrawer('emoji'), { 'aria-expanded': 'false' });
  const styleBtn = iconBtn('style', t('Style for this message'), () => toggleDrawer('style'), { 'aria-expanded': 'false', ...keep });
  const liveBtn = !conv.group && !conv.notes && iconBtn('live', t('Live typing'), guard(async () => { await toggleLive(ctx, conv.id); showLive(); if (m.livesTo(conv.id)) typed(); }), { 'aria-pressed': 'false' });
  function showLive() {
    live.draw(); for (const [b, id] of [[styleBtn, 'style'], [formatBtn, 'format'], [tagMenu.button, 'tags']]) b.hidden = !m.uses(id);
    if (gameBtn) gameBtn.hidden = !m.uses('play') || !m.isContact(conv.id);
    if (findBtn) findBtn.hidden = !m.uses('place') || !m.canFind(conv.id); if (taskBtn) taskBtn.hidden = !m.uses('tasks'); if (meetupBtn) meetupBtn.hidden = !m.uses('meetups'); if (expenseBtn) expenseBtn.hidden = !m.uses('expenses');
    if (pollBtn) { pollBtn.hidden = !m.uses('polls') && !m.uses('poker'); pollBtn.title = pollTitle(m); pollBtn.setAttribute('aria-label', pollTitle(m)); pollBtn.replaceChildren(icon(pollSign())); }
    if (!liveBtn) return fit(); const on = m.livesTo(conv.id); liveBtn.hidden = !m.uses('live') || !m.isContact(conv.id); liveBtn.classList.toggle('active', on); liveBtn.setAttribute('aria-pressed', String(on)); fit();
  }
  const sendBtn = h('button', { type: 'button', class: 'send', ...keep, onclick: () => canSend() ? send() : record() });
  const images = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, 'aria-label': t('Choose photos'), onchange: () => picked(images, addFiles) });
  // Android reaches the camera via the native shell (Requests.java), otherwise the browser opens it itself
  const camera = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, 'aria-label': t('Take a photo'), onchange: () => { choosing = false; picked(camera, ([photo]) => addFiles([photo], { photo })); }, oncancel: () => { choosing = false; } });
  const pollSign = () => m.uses('polls') ? 'poll' : 'cards';
  const pollBtn = !conv.notes && !play && iconBtn('poll', '', () => startPoll(ctx, conv.id, { thread: tag, done: () => on.sent() }));
  const cameraBtn = touch.matches && iconBtn('camera', t('Take a photo'), () => { choosing = true; camera.click(); }, keep);
  const files = h('input', { type: 'file', multiple: true, hidden: true, 'aria-label': t('Choose files'), onchange: () => picked(files, sendFiles) });
  onHold(sendBtn, () => !editing && !!field.value.trim() && otherWays().length > 0 && !!menuSheet(otherWays()));
  const recording = h('div', { class: 'recording', hidden: true });
  const rest = !conv.group && !conv.notes && restStrip(ctx, conv.id), urgent = silent => { const on = !silent && !!rest && rest.urgent(); if (on) rest.spent(); return on; }; // counts for one message
  const gameBtn = !play && !conv.group && !conv.notes && iconBtn('game', t('Game'), () => pickGame(m, conv.id, () => on.sent()));
  const taskBtn = !conv.notes && !play && iconBtn('tasks', t('Shared task'), () => newTask(ctx, conv.id, { title: editing ? '' : field.value.trim() }, { thread: tag, done: msg => { if (!editing) restore(null); on.sent(msg); } }));
  const meetupBtn = !conv.notes && !play && iconBtn('meetup', t('Suggest a meetup'), () => newMeetup(ctx, conv.id, { thread: tag, done: msg => on.sent(msg) }));
  const expenseBtn = !conv.notes && !play && iconBtn('expense', t('New expense'), () => newExpense(ctx, conv.id, { thread: tag, done: msg => on.sent(msg) }));
  const findBtn = !play && !conv.notes && iconBtn('find', t('Live location'), () => ctx.go(`find/${conv.id}`));
  // The most important first: whatever no longer fits goes into a menu at the end
  const buttons = [clipBtn, cameraBtn, emojiBtn, styleBtn, formatBtn, tagMenu.button, pollBtn, meetupBtn, expenseBtn, findBtn, taskBtn, gameBtn, liveBtn].filter(Boolean);
  const over = () => buttons.filter(b => b.classList.contains('over') && !b.hidden), moreBtn = iconBtn('more', t('More'), () => menuSheet(over().map(b => ({ icon: b === pollBtn ? pollSign() : SIGN.get(b), label: b.title, run: () => b.click() })), { title: t('More') }), { ...keep, hidden: true });
  const SIGN = new Map([[styleBtn, 'style'], [formatBtn, 'code'], [tagMenu.button, 'hash'], [findBtn, 'find'], [taskBtn, 'tasks'], [meetupBtn, 'meetup'], [expenseBtn, 'expense'], [gameBtn, 'game'], [liveBtn, 'live'], [emojiBtn, 'smile'], [cameraBtn, 'camera'], [clipBtn, 'clip']]);
  const tools = h('div', { class: 'tools' }, buttons, moreBtn);
  function fit() {
    const room = row.clientWidth - sendBtn.offsetWidth - 8, here = buttons.filter(b => !b.hidden), n = Math.floor(room / MIN_BUTTON);
    if (!(room > 0)) return;
    // with a single one too many, two go: the button for the rest needs room as well
    here.forEach((b, i) => b.classList.toggle('over', here.length > n && i >= n - 1)); moreBtn.hidden = here.length <= n;
  }
  const row = h('div', { class: 'compose' }, field, tools, tagMenu.el, sendBtn);
  const el = h('div', { class: 'composer' }, live.el, rest && rest.el, context, drawer, readable, look, formats.el, ...tips.el, ...names ? names.el : [], row, recording, images, camera, files);

  const sizes = new ResizeObserver(fit); sizes.observe(row);

  const canSend = () => editing || field.value.trim();
  const keepNow = () => { clearTimeout(saving); saving = 0; if (!m.me) return; const d = editing ? parked : { text: field.value, style, replyTo, about }; m.keepUnsent(key, d.text || d.replyTo || d.about ? d : null); };
  const keepSoon = () => { if (!open || dead) return; clearTimeout(saving); saving = setTimeout(keepNow, SAVE); };
  function grow() {
    keepSoon();
    if (drawerKind === 'style') styleBar.refresh();
    row.style.minHeight = `${row.offsetHeight}px`; // the history above must not jerk while measuring
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
    row.style.minHeight = '';
    look.hidden = !isMd(field.value); look.replaceChildren(...look.hidden ? [] : [formatted(field.value, { still: true })]); if (!look.hidden) look.scrollTop = look.scrollHeight;
    readable.hidden = !isCryptic(style) || !field.value.trim();
    readable.firstChild.textContent = field.value.replace(/\s+/g, ' ').slice(-200);
    const mode = editing ? 'check' : field.value.trim() ? 'send' : 'mic';
    if (sendBtn.dataset.mode === mode) return;
    sendBtn.dataset.mode = mode;
    sendBtn.replaceChildren(icon(mode));
    sendBtn.setAttribute('aria-label', { check: t('Save changes'), send: t('Send'), mic: t('Record a voice message') }[mode]);
    sendBtn.title = sendBtn.getAttribute('aria-label');
  }
  function toggleDrawer(kind) {
    drawerKind = drawerKind === kind ? null : kind;
    drawer.hidden = !drawerKind;
    emojiBtn.setAttribute('aria-expanded', String(drawerKind === 'emoji')); styleBtn.setAttribute('aria-expanded', String(drawerKind === 'style'));
    if (drawerKind) drawer.replaceChildren(kind === 'emoji' ? panel ??= emojiPanel(insert) : styleBar.el);
    if (drawerKind === 'emoji') touch.matches ? field.blur() : drawer.querySelector('input').focus();
  }
  let idea = '';
  /** A suggestion only replaces the previous one, never the user's own text. */
  function suggest(text) {
    const own = field.value.trim() && field.value !== idea ? `${field.value.trimEnd()} ` : '';
    field.value = own + text; idea = field.value; grow(); if (m.livesTo(conv.id)) typed(); field.focus(); field.setSelectionRange(field.value.length, field.value.length);
  }
  const insert = emoji => { field.setRangeText(emoji, field.selectionStart, field.selectionEnd, 'end'); grow(); typed(); };

  // --- Replying and editing ---
  function setContext() {
    keepSoon();
    const msg = editing ?? (replyTo && m.message(replyTo));
    context.hidden = !msg && !about; showLive();
    if (!msg && about) return context.replaceChildren(icon('star'), h('div', { class: 'grow' }, h('b', {}, t('About')), h('div', { class: 'ellipsis muted' }, about.title)), iconBtn('close', t('Remove topic'), cancelContext));
    if (msg) context.replaceChildren(icon(editing ? 'edit' : 'reply'),
      h('div', { class: 'grow' }, h('b', {}, editing ? t('Edit message') : msg.mine ? t('Reply to yourself') : t('Reply to {name}', { name: m.author(msg) })), h('div', { class: 'ellipsis muted' }, summary(msg))),
      iconBtn('close', editing ? t('Stop editing') : t('Discard reply'), cancelContext));
  }
  function cancelContext() { if (editing) stopEditing(); else { replyTo = about = null; setContext(); } field.focus(); }
  function reply(msg) {
    stopEditing(); if (msg.took) return citeOld(msg);
    replyTo = msg.id; about = null; setContext(); field.focus();
  }
  /** Taken over from another messenger: nobody else has this message in Accanto. So its words come along, as a quote. */
  function citeOld(msg) {
    const text = (msg.text || msg.file?.name || summary(msg).textContent).replace(/\s+/g, ' ');
    field.value = `> ${msg.mine ? m.displayName(msg.from) : m.author(msg)}, ${fmtDay(msg.ts)}: ${text.length > 200 ? `${text.slice(0, 200)}…` : text}\n\n${field.value}`; grow(); typed(); field.focus(); field.setSelectionRange(field.value.length, field.value.length);
  }
  function edit(msg) {
    parked ??= { text: field.value, style, replyTo, about }; about = null;
    editing = msg; field.value = msg.text; styleBar.set(msg.style); setContext(); grow(); field.focus();
    field.setSelectionRange(msg.text.length, msg.text.length);
  }
  function stopEditing() { if (!editing) return; editing = null; restore(parked); parked = null; }
  function restore(d) { field.value = d?.text ?? ''; replyTo = d?.replyTo ?? null; about = d?.about ?? null; styleBar.set(d?.style ?? null); setContext(); grow(); }

  // --- Sending ---
  const outgoing = () => { const text = field.value.trim(); return m.settings.emoticons ? replaceEmoticons(text) : text; };
  const otherWays = () => [!conv.notes && silentItem(() => send({ silent: true })), m.uses('later') && laterItem(later)].filter(Boolean);
  /** The draft stays until a time is chosen. */
  function later() {
    pickTime(ctx, { own: conv.notes, plan: async (at, silent) => {
      await m.plan(conv.id, { at, silent, text: outgoing(), style, md: isMd(field.value), replyTo, about, thread: tag, play });
      tips.hide(); names && names.hide(); restore(null); if (m.livesTo(conv.id)) m.typing(conv.id, false);
      if (conv.notes) platform.native?.allowNotify().catch(() => {});
      toast(t('Scheduled: {time}', { time: planTime(at) }));
    } });
  }
  async function send({ silent } = {}) {
    const text = outgoing(), md = isMd(text);
    if (editing) {
      const msg = editing;
      if (!text) return toast(t('To remove the message, just delete it'));
      try { if (text !== msg.text || JSON.stringify(style) !== JSON.stringify(msg.style)) await m.edit(msg.id, { text, style, md }); stopEditing(); } catch (e) { toast(t(e.message)); }
      return;
    }
    const draft = { text: field.value, style, replyTo, about };
    tips.hide(); names && names.hide(); restore(null); // clear at once so a second Enter does not send anything twice
    if (drawerKind) toggleDrawer(drawerKind);
    try { const msg = await m.send(conv.id, { text, style: draft.style, md, replyTo: draft.replyTo, about: draft.about, thread: tag, play, silent, urgent: urgent(silent) }); on.sent(msg); } catch (e) {
      if (!field.value) restore(draft);
      toast(t(e.message));
    }
  }
  field.addEventListener('keydown', e => {
    if (tips.key(e) || (names && names.key(e)) || (m.uses('format') && formats.key(e))) return;
    if (e.key === 'ArrowUp' && !field.value && !editing && !(e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.isComposing)) { const msg = on.last(); if (msg) { e.preventDefault(); edit(msg); } return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !touch.matches && !(m.uses('format') && inFence(field))) { e.preventDefault(); if (canSend()) send(); }
    if (e.key === 'Escape' && (editing || replyTo || about)) { e.preventDefault(); cancelContext(); } else if (e.key === 'Escape' && drawerKind) toggleDrawer(drawerKind);
  });

  // --- Attachments ---
  const attach = () => menuSheet([{ icon: 'image', label: t('Photos'), run: () => images.click() }, { icon: 'file', label: t('File'), run: () => files.click() }], { title: t('Attach') });
  function picked(input, use) { const list = [...input.files]; input.value = ''; if (list.length) use(list); }
  /** Hashtags in the text being written also count for what is attached to it. */
  const written = () => editing ? [] : extractTags(field.value).filter(x => x !== tag);
  const takeContext = () => { const x = { replyTo, about }; replyTo = about = null; setContext(); return x; };
  function submit(jobs, silent) {
    const first = { ...takeContext(), urgent: urgent(silent) };
    enqueue(ctx, conv.id, jobs.map((j, i) => ({ ...j, thread: tag, play, silent, ...(!i && first) })));
    on.sent();
  }
  /** photo: just taken with the camera and not yet in the user's gallery */
  function addFiles(list, { photo } = {}) {
    stopEditing();
    const pics = list.filter(isImage), rest = list.filter(f => !isImage(f)), hashtags = written(), marks = [tag, ...hashtags].filter(Boolean);
    const others = () => { if (rest.length) confirmSheet({ title: tn(rest.length, 'Send file?', 'Send {n} files?'), text: rest.map(f => `${f.name} (${fmtSize(f.size)})`).join(', '), extra: tagMarks(marks), ok: t('Send') }).then(ok => ok && sendFiles(rest, hashtags)); };
    if (pics.length) choosing = true;
    if (pics.length) openImageSheet(ctx, pics, marks, (chosen, encode, quality, silent, sizeOf) => {
      choosing = false;
      const kept = photo && settlePhoto(ctx, photo, true).catch(e => { toast(t(e.message)); return null; }), album = chosen.length > 1 ? newAlbum() : undefined;
      const prepare = async f => { const data = await encode(f), saved = quality === 'original' && await kept; return saved ? { ...data, saved } : data; };
      const jobs = chosen.map(f => ({ kind: 'image', preview: f, size: sizeOf(f), album, hashtags, prepare: () => prepare(f) })), text = outgoing();
      // Typed text follows the pictures as its own message.
      if (text) { const s = style; jobs.push({ kind: 'text', label: text, style: s, prepare: () => ({ text, style: s }) }); const kept = { replyTo, about }; restore(kept); }
      submit(jobs, silent); others();
    }, () => { choosing = false; if (photo) settlePhoto(ctx, photo, false).catch(e => console.warn('Camera', e.message)); others(); });
    else others();
  }
  function sendFiles(list, hashtags = written()) {
    submit(list.map(f => ({ kind: 'file', hashtags, label: f.name, size: f.size, prepare: async () => isImage(f) ? platform.encodeImage(f, 'original') : { bytes: (await platform.readFile(f.slice(0, 1)), f), mime: f.type, name: f.name } })));
  }
  const fromKeyboard = e => { if (document.activeElement === field) addFiles([e.detail]); };
  document.addEventListener('keyboardimage', fromKeyboard);
  field.addEventListener('paste', e => { const list = [...e.clipboardData.files]; if (list.length) { e.preventDefault(); addFiles(list); } });

  // --- Voice note ---
  async function record() {
    if (recorder) return;
    stopAudio();
    const me = recorder = {}, meter = h('div', { class: 'meter', 'aria-hidden': 'true' }), time = h('span', { class: 'rec-time', role: 'timer' }, '0:00');
    const finish = () => { clearInterval(me.timer); recorder = null; recording.hidden = true; row.hidden = false; };
    const drop = iconBtn('trash', t('Discard recording'), () => { finish(); me.rec?.cancel(); field.focus(); });
    const done = h('button', { type: 'button', class: 'send', 'aria-label': t('Send voice message'), title: t('Send voice message'), disabled: true, onclick: () => ready() }, icon('send'));
    const ready = async silent => {
      finish();
      try {
        const { bytes, mime, duration, waveform } = await me.rec.stop();
        submit([{ kind: 'audio', duration, prepare: () => ({ bytes, mime, duration, waveform }) }], silent);
      } catch (e) { toast(t(e.message)); }
    };
    onHold(done, () => !done.disabled && !!menuSheet([silentItem(() => ready(true))]));
    const hold = iconBtn('pause', t('Pause'), () => {
      if (me.rec.paused) me.rec.resume(); else me.rec.pause();
      const { paused } = me.rec, label = paused ? t('Continue recording') : t('Pause');
      recording.classList.toggle('paused', paused); hold.replaceChildren(icon(paused ? 'mic' : 'pause')); hold.title = label; hold.setAttribute('aria-label', label);
    }, { disabled: true });
    me.cancel = () => { finish(); me.rec?.cancel(); };
    recording.replaceChildren(drop, h('span', { class: 'rec-dot' }), time, meter, hold, done);
    recording.classList.remove('paused'); recording.hidden = false; row.hidden = true;
    try {
      const rec = await platform.startRecording({ onLevel: v => { meter.append(h('i', { vars: { '--v': Math.round(v * 100) } })); if (meter.childElementCount > 80) meter.firstChild.remove(); } });
      if (dead || recorder !== me) return rec.cancel(); // discarded or chat left in the meantime
      me.rec = rec; done.disabled = hold.disabled = false; done.focus();
      me.timer = setInterval(() => { time.textContent = fmtDuration(rec.seconds); }, 200);
    } catch (e) { if (recorder === me) { finish(); toast(t(e.message), 5000); } }
  }

  restore(m.unsent.get(key)); open = true;
  if (!tag && !play && waiting.has(shared)) { const list = waiting.get(shared); waiting.delete(shared); setTimeout(() => { if (!dead) addFiles(list); }); } // the chat has to be there first
  const mine = writing = () => !!(saving || editing || recorder || choosing);
  return {
    el, reply, edit, addFiles, suggest,
    /** The next message is about this entry. */
    talk(item) { stopEditing(); about = { title: item.title, topic: item.topic }; replyTo = null; setContext(); field.focus(); },
    refresh: setContext, focus: () => { if (!touch.matches) field.focus(); },
    /** Message was deleted: stop replying to it or editing it. */
    forget(id) { if (editing?.id === id) stopEditing(); if (replyTo === id) { replyTo = null; setContext(); } },
    destroy() {
      keepNow(); dead = true; sizes.disconnect(); rest && rest.off(); tips.destroy(); names && names.destroy(); tagMenu.destroy(); document.removeEventListener('keyboardimage', fromKeyboard); recorder?.cancel(); if (m.livesTo(conv.id)) m.typing(conv.id, false); if (writing === mine) writing = null;
    },
  };
}
