// Eingabe: Text, Stil, Emojis, Anhänge und Sprachnotizen.
import { newAlbum } from '../core/album.js';
import { replaceEmoticons } from '../core/text.js';
import { stopAudio } from './bubble-media.js';
import { summary } from './bubble.js';
import { confirmSheet, fmtDuration, fmtSize, h, icon, iconBtn, menuSheet, toast } from './dom.js';
import { createLiveNote, toggleLive } from './drafts.js';
import { emojiPanel } from './emoji-picker.js';
import { pickGame } from './game.js';
import { settlePhoto } from './files.js';
import { openImageSheet } from './image-sheet.js';
import { t, tn } from './lang.js';
import { laterItem, onHold, pickTime, planTime, silentItem } from './planned.js';
import { guard } from './parts.js';
import { createStyleBar } from './style-bar.js';
import { createTagTips } from './tag-tips.js';
import { applyStyle, isCryptic } from './style.js';
import { enqueue } from './uploads.js';

const drafts = new Map(); // je Chat und Thread, nur solange die App offen ist
let writing = null;
/** Steht irgendwo etwas Angefangenes? */
export const unsent = () => drafts.size > 0 || !!writing?.();
/** Öffnet den Chat; der Eintrag hängt schon an der nächsten Nachricht, den Text schreibt man selbst. */
export function talkAbout(ctx, conv, item) {
  const key = `${conv}/`;
  drafts.set(key, { text: '', style: null, ...drafts.get(key), replyTo: null, about: { title: item.title, topic: item.topic } });
  ctx.go(`chat/${conv}`);
}
const waiting = new Map(); // Gespräch → Dateien aus einer anderen App
/** Legt Geteiltes in diesen Chat. Abgeschickt wird es erst dort. */
export function handOver(conv, { text, files }) {
  const key = `${conv}/`, d = { text: '', style: null, ...drafts.get(key) };
  if (text) drafts.set(key, { ...d, text: [d.text, text].filter(Boolean).join('\n') });
  if (files.length) waiting.set(conv, files);
}
const touch = matchMedia('(hover: none) and (pointer: coarse)');
const isImage = f => f.type.startsWith('image/');

/** on: { sent() } */
export function createComposer({ ctx, conv, tag, on }) {
  const { m, platform } = ctx, key = `${conv.id}/${tag ?? ''}`;
  let style = null, replyTo = null, about = null, editing = null, parked = null, recorder = null, choosing = false, dead = false;

  // --- Aufbau ---
  const field = h('textarea', { rows: '1', 'aria-label': tag ? t('Nachricht im Thread {tag}', { tag }) : t('Nachricht'), placeholder: tag ? t('In #{tag} schreiben', { tag }) : t('Nachricht'), autocapitalize: 'sentences', oninput: () => { grow(); typed(); tips.draw(); } });
  const tips = createTagTips({ field, load: () => m.usedTags(conv.id), own: tag, changed: () => { grow(); typed(); } });
  /** Was hier entsteht, geht nur mit, wenn ich diese Person live mitlesen lasse. */
  const typed = () => { if (!editing) m.typing(conv.id, !!field.value.trim(), { text: field.value, style, tag }); };
  const live = createLiveNote(ctx, conv.id);
  const context = h('div', { class: 'context', hidden: true });
  const styleBar = createStyleBar({ m, text: () => field.value, onChange: s => { style = s; applyStyle(field, s); styleBtn.classList.toggle('active', !!s); grow(); if (m.livesTo(conv.id)) typed(); document.fonts.ready.then(grow); } });
  const drawer = h('div', { class: 'drawer', hidden: true });
  const readable = h('p', { class: 'readable', hidden: true, 'aria-hidden': 'true' }, h('span', {})); // Mitlesen bei Sütterlin und Ringschrift
  let drawerKind = null, panel;
  // Tippen auf die Knöpfe soll die Tastatur nicht schließen.
  const keep = { onpointerdown: e => { if (document.activeElement === field) e.preventDefault(); } };
  const clipBtn = iconBtn('clip', t('Bild, Datei, Spiel oder Standort anhängen'), () => attach(), keep);
  const emojiBtn = iconBtn('smile', t('Emojis'), () => toggleDrawer('emoji'), { 'aria-expanded': 'false' });
  const styleBtn = iconBtn('style', t('Stil dieser Nachricht'), () => toggleDrawer('style'), { 'aria-expanded': 'false', ...keep });
  const liveBtn = !conv.group && !conv.notes && iconBtn('live', t('Live mittippen'), guard(async () => { await toggleLive(ctx, conv.id); showLive(); if (m.livesTo(conv.id)) typed(); }), { 'aria-pressed': 'false' });
  function showLive() { live.draw(); if (!liveBtn) return; const on = m.livesTo(conv.id); liveBtn.hidden = !m.isContact(conv.id); liveBtn.classList.toggle('active', on); liveBtn.setAttribute('aria-pressed', String(on)); }
  const sendBtn = h('button', { type: 'button', class: 'send', ...keep, onclick: () => canSend() ? send() : record() });
  const images = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, 'aria-label': t('Bilder auswählen'), onchange: () => picked(images, addFiles) });
  // Android erreicht die Kamera über die Hülle (Requests.java), sonst öffnet sie der Browser selbst
  const camera = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, 'aria-label': t('Foto aufnehmen'), onchange: () => { choosing = false; picked(camera, ([photo]) => addFiles([photo], { photo })); }, oncancel: () => { choosing = false; } });
  const cameraBtn = touch.matches && iconBtn('camera', t('Foto aufnehmen'), () => { choosing = true; camera.click(); }, keep);
  const files = h('input', { type: 'file', multiple: true, hidden: true, 'aria-label': t('Dateien auswählen'), onchange: () => picked(files, sendFiles) });
  onHold(sendBtn, () => !editing && !!field.value.trim() && !!menuSheet(otherWays()));
  const recording = h('div', { class: 'recording', hidden: true });
  const row = h('div', { class: 'compose' }, field, h('div', { class: 'tools' }, clipBtn, cameraBtn, emojiBtn, styleBtn, liveBtn), sendBtn);
  const el = h('div', { class: 'composer' }, live.el, context, drawer, readable, ...tips.el, row, recording, images, camera, files);

  const canSend = () => editing || field.value.trim();
  function grow() {
    if (drawerKind === 'style') styleBar.refresh();
    row.style.minHeight = `${row.offsetHeight}px`; // beim Messen darf der Verlauf darüber nicht rucken
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
    row.style.minHeight = '';
    readable.hidden = !isCryptic(style) || !field.value.trim();
    readable.firstChild.textContent = field.value.replace(/\s+/g, ' ').slice(-200);
    const mode = editing ? 'check' : field.value.trim() ? 'send' : 'mic';
    if (sendBtn.dataset.mode === mode) return;
    sendBtn.dataset.mode = mode;
    sendBtn.replaceChildren(icon(mode));
    sendBtn.setAttribute('aria-label', { check: t('Änderung speichern'), send: t('Senden'), mic: t('Sprachnachricht aufnehmen') }[mode]);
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
  /** Ein Vorschlag ersetzt nur den vorigen, nie etwas Eigenes. */
  function suggest(text) {
    const own = field.value.trim() && field.value !== idea ? `${field.value.trimEnd()} ` : '';
    field.value = own + text; idea = field.value; grow(); if (m.livesTo(conv.id)) typed(); field.focus(); field.setSelectionRange(field.value.length, field.value.length);
  }
  const insert = emoji => { field.setRangeText(emoji, field.selectionStart, field.selectionEnd, 'end'); grow(); typed(); };

  // --- Antworten und Bearbeiten ---
  function setContext() {
    const msg = editing ?? (replyTo && m.message(replyTo));
    context.hidden = !msg && !about; showLive();
    if (!msg && about) return context.replaceChildren(icon('star'), h('div', { class: 'grow' }, h('b', {}, t('Es geht um')), h('div', { class: 'ellipsis muted' }, about.title)), iconBtn('close', t('Bezug entfernen'), cancelContext));
    if (msg) context.replaceChildren(icon(editing ? 'edit' : 'reply'),
      h('div', { class: 'grow' }, h('b', {}, editing ? t('Nachricht bearbeiten') : msg.mine ? t('Antwort an dich') : t('Antwort an {name}', { name: m.displayName(msg.from) })), h('div', { class: 'ellipsis muted' }, summary(msg))),
      iconBtn('close', editing ? t('Bearbeiten abbrechen') : t('Antwort verwerfen'), cancelContext));
  }
  function cancelContext() { if (editing) stopEditing(); else { replyTo = about = null; setContext(); } field.focus(); }
  function reply(msg) { stopEditing(); replyTo = msg.id; about = null; setContext(); field.focus(); }
  function edit(msg) {
    parked ??= { text: field.value, style, replyTo, about }; about = null;
    editing = msg; field.value = msg.text; styleBar.set(msg.style); setContext(); grow(); field.focus();
    field.setSelectionRange(msg.text.length, msg.text.length);
  }
  function stopEditing() { if (!editing) return; editing = null; restore(parked); parked = null; }
  function restore(d) { field.value = d?.text ?? ''; replyTo = d?.replyTo ?? null; about = d?.about ?? null; styleBar.set(d?.style ?? null); setContext(); grow(); }

  // --- Senden ---
  const outgoing = () => { const text = field.value.trim(); return m.settings.emoticons ? replaceEmoticons(text) : text; };
  const otherWays = () => [!conv.notes && silentItem(() => send({ silent: true })), laterItem(later)];
  /** Der Entwurf bleibt stehen, bis eine Zeit gewählt ist. */
  function later() {
    pickTime(ctx, { own: conv.notes, plan: async (at, silent) => {
      await m.plan(conv.id, { at, silent, text: outgoing(), style, replyTo, about, thread: tag });
      tips.hide(); restore(null); if (m.livesTo(conv.id)) m.typing(conv.id, false);
      if (conv.notes) platform.native?.allowNotify().catch(() => {});
      toast(t('Geplant: {time}', { time: planTime(at) }));
    } });
  }
  async function send({ silent } = {}) {
    const text = outgoing();
    if (editing) {
      const msg = editing;
      if (!text) return toast(t('Zum Entfernen kannst du die Nachricht löschen'));
      try { if (text !== msg.text || JSON.stringify(style) !== JSON.stringify(msg.style)) await m.edit(msg.id, { text, style }); stopEditing(); } catch (e) { toast(t(e.message)); }
      return;
    }
    const draft = { text: field.value, style, replyTo, about };
    tips.hide(); restore(null); // sofort leeren, damit ein zweites Enter nichts doppelt sendet
    if (drawerKind) toggleDrawer(drawerKind);
    try { const msg = await m.send(conv.id, { text, style: draft.style, replyTo: draft.replyTo, about: draft.about, thread: tag, silent }); on.sent(msg); } catch (e) {
      if (!field.value) restore(draft);
      toast(t(e.message));
    }
  }
  field.addEventListener('keydown', e => {
    if (tips.key(e)) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !touch.matches) { e.preventDefault(); if (canSend()) send(); }
    if (e.key === 'Escape' && (editing || replyTo || about)) { e.preventDefault(); cancelContext(); } else if (e.key === 'Escape' && drawerKind) toggleDrawer(drawerKind);
  });

  // --- Anhänge ---
  const attach = () => menuSheet([{ icon: 'image', label: t('Bilder'), run: () => images.click() }, { icon: 'file', label: t('Datei'), run: () => files.click() },
    m.isContact(conv.id) && { icon: 'game', label: t('Spiel'), run: () => pickGame(m, conv.id, () => on.sent()) },
    m.canFind(conv.id) && { icon: 'find', label: t('Live-Standort'), run: () => ctx.go(`find/${conv.id}`) }, ...(!editing && field.value.trim() ? otherWays() : [])], { title: t('Anhängen') });
  function picked(input, use) { const list = [...input.files]; input.value = ''; if (list.length) use(list); }
  const takeContext = () => { const x = { replyTo, about }; replyTo = about = null; setContext(); return x; };
  function submit(jobs, silent) {
    const first = takeContext();
    enqueue(ctx, conv.id, jobs.map((j, i) => ({ ...j, thread: tag, silent, ...(!i && first) })));
    on.sent();
  }
  /** photo: eben mit der Kamera aufgenommen und noch nicht in der Galerie des Nutzers */
  function addFiles(list, { photo } = {}) {
    stopEditing();
    const pics = list.filter(isImage), rest = list.filter(f => !isImage(f));
    const others = () => { if (rest.length) confirmSheet({ title: tn(rest.length, 'Datei senden?', '{n} Dateien senden?'), text: rest.map(f => `${f.name} (${fmtSize(f.size)})`).join(', '), ok: t('Senden') }).then(ok => ok && sendFiles(rest)); };
    if (pics.length) choosing = true;
    if (pics.length) openImageSheet(ctx, pics, (chosen, encode, quality, silent) => {
      choosing = false;
      const kept = photo && settlePhoto(ctx, photo, true).catch(e => { toast(t(e.message)); return null; }), album = chosen.length > 1 ? newAlbum() : undefined;
      const prepare = async f => { const data = await encode(f), saved = quality === 'original' && await kept; return saved ? { ...data, saved } : data; };
      const jobs = chosen.map(f => ({ kind: 'image', preview: f, album, prepare: () => prepare(f) })), text = outgoing();
      // Getippter Text folgt den Bildern als eigene Nachricht.
      if (text) { const s = style; jobs.push({ kind: 'text', label: text, style: s, prepare: () => ({ text, style: s }) }); const kept = { replyTo, about }; restore(kept); }
      submit(jobs, silent); others();
    }, () => { choosing = false; if (photo) settlePhoto(ctx, photo, false).catch(e => console.warn('Kamera', e.message)); others(); });
    else others();
  }
  function sendFiles(list) {
    submit(list.map(f => ({ kind: 'file', label: f.name, size: f.size, prepare: async () => isImage(f) ? platform.encodeImage(f, 'original') : { bytes: await platform.readFile(f), mime: f.type, name: f.name } })));
  }
  const fromKeyboard = e => { if (document.activeElement === field) addFiles([e.detail]); };
  document.addEventListener('keyboardimage', fromKeyboard);
  field.addEventListener('paste', e => { const list = [...e.clipboardData.files]; if (list.length) { e.preventDefault(); addFiles(list); } });

  // --- Sprachnotiz ---
  async function record() {
    if (recorder) return;
    stopAudio();
    const me = recorder = {}, meter = h('div', { class: 'meter', 'aria-hidden': 'true' }), time = h('span', { class: 'rec-time', role: 'timer' }, '0:00');
    const finish = () => { clearInterval(me.timer); recorder = null; recording.hidden = true; row.hidden = false; };
    const drop = iconBtn('trash', t('Aufnahme verwerfen'), () => { finish(); me.rec?.cancel(); field.focus(); });
    const done = h('button', { type: 'button', class: 'send', 'aria-label': t('Sprachnachricht senden'), title: t('Sprachnachricht senden'), disabled: true, onclick: () => ready() }, icon('send'));
    const ready = async silent => {
      finish();
      try {
        const { bytes, mime, duration, waveform } = await me.rec.stop();
        submit([{ kind: 'audio', duration, prepare: () => ({ bytes, mime, duration, waveform }) }], silent);
      } catch (e) { toast(t(e.message)); }
    };
    onHold(done, () => !done.disabled && !!menuSheet([silentItem(() => ready(true))]));
    const hold = iconBtn('pause', t('Anhalten'), () => {
      if (me.rec.paused) me.rec.resume(); else me.rec.pause();
      const { paused } = me.rec, label = paused ? t('Weiter aufnehmen') : t('Anhalten');
      recording.classList.toggle('paused', paused); hold.replaceChildren(icon(paused ? 'mic' : 'pause')); hold.title = label; hold.setAttribute('aria-label', label);
    }, { disabled: true });
    me.cancel = () => { finish(); me.rec?.cancel(); };
    recording.replaceChildren(drop, h('span', { class: 'rec-dot' }), time, meter, hold, done);
    recording.classList.remove('paused'); recording.hidden = false; row.hidden = true;
    try {
      const rec = await platform.startRecording({ onLevel: v => { meter.append(h('i', { vars: { '--v': Math.round(v * 100) } })); if (meter.childElementCount > 80) meter.firstChild.remove(); } });
      if (dead || recorder !== me) return rec.cancel(); // inzwischen verworfen oder Chat verlassen
      me.rec = rec; done.disabled = hold.disabled = false; done.focus();
      me.timer = setInterval(() => { time.textContent = fmtDuration(rec.seconds); }, 200);
    } catch (e) { if (recorder === me) { finish(); toast(t(e.message), 5000); } }
  }

  restore(drafts.get(key));
  if (!tag && waiting.has(conv.id)) { const list = waiting.get(conv.id); waiting.delete(conv.id); setTimeout(() => { if (!dead) addFiles(list); }); } // erst muss der Chat dastehen
  const mine = writing = () => !!(field.value || replyTo || about || editing || recorder || choosing);
  return {
    el, reply, edit, addFiles, suggest,
    /** Die nächste Nachricht dreht sich um diesen Eintrag. */
    talk(item) { stopEditing(); about = { title: item.title, topic: item.topic }; replyTo = null; setContext(); field.focus(); },
    refresh: setContext, focus: () => { if (!touch.matches) field.focus(); },
    /** Nachricht wurde gelöscht: nicht länger darauf antworten oder sie bearbeiten. */
    forget(id) { if (editing?.id === id) stopEditing(); if (replyTo === id) { replyTo = null; setContext(); } },
    destroy() {
      dead = true; tips.destroy(); document.removeEventListener('keyboardimage', fromKeyboard); recorder?.cancel(); if (m.livesTo(conv.id)) m.typing(conv.id, false); if (writing === mine) writing = null;
      const d = editing ? parked : { text: field.value, style, replyTo, about };
      d.text || d.replyTo || d.about ? drafts.set(key, d) : drafts.delete(key);
    },
  };
}
