// Updates der Android-App: einmal am Tag bei GitHub nachsehen, auf Wunsch laden und Android übergeben (Update.java). Der Browser hält sich selbst aktuell.
import { REPO } from '../core/project.js';
import { h, icon, iconBtn, sheet, toast } from './dom.js';
import { t, tk } from './lang.js';

const DAY = 86_400_000, RETRY = 3_600_000, KEY = 'accanto-update';
const WHY = { net: tk('GitHub ist gerade nicht erreichbar. Versuch es später noch einmal.'), fake: tk('Die geladene Datei ist beschädigt oder nicht echt. Accanto hat sie gelöscht.') };
const why = e => WHY[e.code] ? t(WHY[e.code]) : t(e.message);
const state = { found: null, busy: false }; // found: neuere Version
const watchers = new Set(), changed = () => watchers.forEach(fn => fn());
export const watchUpdates = fn => { watchers.add(fn); return () => watchers.delete(fn); };
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
const write = patch => { try { localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch })); } catch { /* voll */ } };
const code = version => Number(/\.(\d+)$/.exec(version ?? '')?.[1] ?? 0);

async function check(native) {
  if (state.busy) return;
  state.busy = true; changed();
  try { state.found = (await native.update.check()) ?? null; write({ next: Date.now() + DAY, found: state.found }); }
  catch (e) { write({ next: Date.now() + RETRY }); throw e; }
  finally { state.busy = false; changed(); }
}

/** Nach dem Start und beim Zurückkehren, wenn der letzte Blick einen Tag her ist. Unsichtbar nie. */
export function startUpdates({ m }, native) {
  changed(); // Ob es Updates gibt, weiß die Seite erst jetzt
  if (!native.updates) return;
  const { found } = read();
  if (code(found) > code(native.version)) state.found = found;
  changed();
  const look = () => {
    const { next = 0 } = read();
    if (m.me && m.settings.updates && native.visible && (Date.now() >= next || next > Date.now() + DAY)) check(native).catch(e => console.info('Update', e.message)); // next weit voraus: Die Uhr ging falsch
  };
  look(); native.on('visible', e => { if (e.on) look(); });
}

/** Eine Zeile auf dem Startbildschirm, je Version einmal wegzutippen */
export function updateRow({ platform: { native } }) {
  const name = h('span', { class: 'grow' }), el = h('div', { class: 'notice news-row', hidden: true }, h('button', { onclick: () => open(native) }, icon('download'), name),
    iconBtn('close', t('Schließen'), () => { write({ hidden: state.found }); draw(); }));
  function draw() { el.hidden = !state.found || read().hidden === state.found; if (!el.hidden) name.textContent = t('Accanto {version} ist da', { version: state.found }); }
  draw();
  return { el, off: watchUpdates(draw) };
}

export const updateState = native => state.found ? t('Accanto {version} ist da', { version: state.found }) : t('Version {version}', { version: native.version });
/** Für die Einstellungen */
export function updateButton({ platform: { native } }) {
  const label = h('span', { class: 'block' }), hint = h('span', { class: 'block muted small', role: 'status' });
  let fresh = false;
  const el = h('button', { class: 'row', onclick: async () => {
    if (state.found) return open(native);
    try { await check(native); fresh = !state.found; draw(); if (state.found) open(native); } catch (e) { toast(why(e), 5000); }
  } }, icon('download'), h('span', { class: 'grow' }, label, hint));
  function draw() {
    el.disabled = state.busy;
    label.textContent = state.found ? t('Accanto {version} ist da', { version: state.found }) : t('Jetzt nachsehen');
    hint.textContent = state.busy ? t('Wird nachgesehen …') : state.found ? t('Ansehen und installieren') : fresh ? t('Du hast die neueste Version.') : t('Version {version}', { version: native.version });
  }
  draw();
  return { el, off: watchUpdates(draw) };
}

function open(native) {
  const version = state.found, bar = h('div', { class: 'progress', role: 'progressbar', 'aria-label': t('Wird geladen …'), 'aria-valuemin': '0', 'aria-valuemax': '100', hidden: true });
  const at = p => { bar.hidden = p === null; bar.style.setProperty('--p', p ?? 0); bar.setAttribute('aria-valuenow', String(Math.round((p ?? 0) * 100))); };
  const go = h('button', { class: 'btn primary wide', onclick: async () => {
    go.disabled = true; at(0);
    try { await native.update.install(version); } catch (e) { toast(why(e), 6000); rest(); }
  } }, t('Aktualisieren'));
  const rest = () => { go.disabled = false; at(null); };
  const off = native.update.watch(({ step, part }) => {
    if (step === 'load') return at(part);
    rest(); // Android fragt jetzt, wurde abgebrochen oder lehnt ab: Ein neuer Versuch bleibt möglich
    if (step === 'failed') toast(t('Android hat das Update nicht installiert.'), 6000);
  });
  sheet(h('div', { class: 'stack' },
    h('p', {}, t('Accanto lädt die neue Version von GitHub und prüft, ob sie echt ist. Dann fragt Android, ob du sie installieren möchtest. Beim ersten Mal musst du dafür Apps aus dieser Quelle erlauben.')),
    h('p', {}, t('Deine Chats bleiben erhalten. Öffne Accanto danach einmal, vorher kommen im Hintergrund keine Nachrichten an.')),
    bar, go, h('a', { class: 'btn wide', href: `${REPO}/releases/tag/v${version}`, target: '_blank', rel: 'noopener noreferrer' }, t('Was ist neu?'))),
  { title: t('Accanto {version} ist da', { version }), onclose: off });
}
