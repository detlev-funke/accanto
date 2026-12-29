// Einstellungen, „Server“: wie lange sie etwas aufheben, Relays, Datei-Server, STUN und TURN.
import { KEEPS } from '../core/messenger.js';
import { h, iconBtn, toast } from './dom.js';
import { t } from './lang.js';
import { guard, live, section } from './parts.js';

export const keepName = days => ({ 7: t('1 Woche'), 14: t('2 Wochen'), 30: t('1 Monat'), 90: t('3 Monate'), 0: t('Ohne Grenze') })[days];

export function serversPage(ctx) {
  const { m } = ctx, keep = keepSection(ctx), boxes = Object.fromEntries(['relays', 'blossom', 'calls'].map(id => [id, h('div', { class: 'stack' })]));
  function adder(key, placeholder, label) {
    const field = h('input', { class: 'input', required: true, placeholder, 'aria-label': label, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', inputmode: 'url' });
    return h('form', { class: 'inline', onsubmit: guard(async () => {
      const address = field.value.trim().replace(/^\w+:\/\//, ''), secure = !/^(ws|http):/.test(field.value.trim()) || /^localhost(:|\/|$)/.test(address);
      if (!secure || !/^[a-z0-9.-]+(:\d+)?(\/\S*)?$/i.test(address)) throw new Error(t('Diese Adresse passt nicht. Sie beginnt mit {start}', { start: placeholder.slice(0, -1) }));
      await m.setSettings({ [key]: [...m.settings[key], key === 'relays' && !/^wss?:/.test(field.value.trim()) ? `wss://${address}` : field.value] });
      field.value = '';
    }) }, field, h('button', { class: 'btn' }, t('Hinzufügen')));
  }
  const server = (key, url, status) => h('div', { class: 'row server' }, status, h('span', { class: 'grow address' }, url.replace(/^(wss|https):\/\//, '')),
    m.settings[key].length > 1 && iconBtn('close', t('{name} entfernen', { name: url }), guard(() => m.setSettings({ [key]: m.settings[key].filter(x => x !== url) }))));
  function drawServers() {
    boxes.relays.replaceChildren(h('div', { class: 'rows' }, m.relays().map(r => server('relays', r.url, h('span', { class: `dot ${r.connected ? 'on' : ''}`, role: 'img', 'aria-label': r.connected ? t('Verbunden') : t('Nicht verbunden'), title: r.connected ? t('Verbunden') : t('Nicht verbunden') })))));
    boxes.blossom.replaceChildren(h('div', { class: 'rows' }, m.settings.blossom.map(url => server('blossom', url))));
  }
  /** Felder für STUN und TURN; ein leeres Feld schaltet den Server aus. */
  function drawCalls() {
    const { stun, turn } = m.settings, bare = url => (url ?? '').replace(/^(stun|turn):/, '');
    const field = (label, value, placeholder, props = {}) => { const input = h('input', { class: 'input', value, placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', ...props }); return [input, h('label', { class: 'field' }, h('span', {}, label), input)]; };
    const [s, sBox] = field('STUN', bare(stun), 'stun.example.org:3478', { inputmode: 'url' }), [u, uBox] = field('TURN', bare(turn?.url), 'turn.example.org:3478', { inputmode: 'url' });
    const [n, nBox] = field(t('Benutzername'), turn?.name ?? '', ''), [p, pBox] = field(t('Kennwort'), turn?.pass ?? '', '', { type: 'password', autocomplete: 'new-password' });
    const more = h('div', { class: 'stack', hidden: !turn }, nBox, pBox), save = h('button', { class: 'btn', disabled: true }, t('Speichern'));
    const form = h('form', { class: 'stack', onsubmit: guard(async () => { await m.setSettings({ stun: s.value, turn: u.value.trim() ? { url: u.value, name: n.value, pass: p.value } : null }); drawCalls(); toast(t('Gespeichert')); }), oninput: () => { save.disabled = false; more.hidden = !u.value.trim(); } }, sBox, uBox, more, save);
    boxes.calls.replaceChildren(form);
  }
  drawServers(); drawCalls();
  const offs = [live(ctx, ['relays', 'settings'], drawServers), live(ctx, ['settings'], () => { keep.draw(); if (boxes.calls.querySelector('.btn').disabled) drawCalls(); })];
  return { off: () => offs.forEach(off => off()), body: [
    keep.el,
    section(t('Relays'), h('p', { class: 'muted small' }, t('Über diese Server laufen deine Nachrichten, verschlüsselt, ohne Absender und ohne deinen Namen. Nur deine IP-Adresse sehen sie. Entfernst du ein Relay, liest Accanto dort noch 30 Tage mit, damit nichts verloren geht.')), boxes.relays, adder('relays', 'wss://…', t('Relay hinzufügen'))),
    section(t('Datei-Server'), h('p', { class: 'muted small' }, t('Hier liegen verschlüsselte Bilder, Aufnahmen und Dateien. Viele öffentliche Server nehmen keine verschlüsselten Dateien an.')), boxes.blossom, adder('blossom', 'https://…', t('Datei-Server hinzufügen'))),
    section(t('Server für Anrufe'), h('p', { class: 'muted small' }, t('Ton und Bild gehen direkt von Gerät zu Gerät, Ende zu Ende verschlüsselt. Der STUN-Server hilft euch, einander zu finden. Wo Netze keine direkte Verbindung zulassen, leitet ein eigener TURN-Server weiter.')), boxes.calls),
  ] };
}

/** Wie lange Server Nachrichten aufheben sollen */
function keepSection({ m }) {
  const chips = KEEPS.map(days => h('button', { class: 'chip', onclick: guard(() => m.setSettings({ keep: days })) }, keepName(days))), title = t('Aufheben auf den Servern'), hint = h('p', { class: 'muted small' });
  const draw = () => {
    chips.forEach((chip, i) => chip.setAttribute('aria-pressed', String(m.settings.keep === KEEPS[i])));
    hint.textContent = m.settings.keep ? t('Danach sollen die Server deine Nachrichten löschen. Auf euren Geräten bleiben sie. Hat jemand eine Nachricht bis dahin nicht abgeholt, schickt Accanto sie noch einmal.')
      : t('Die Server entscheiden selbst, wie lange sie deine Nachrichten aufheben, oft ein bis zwei Monate. Auf euren Geräten bleiben sie.');
  };
  draw();
  return { draw, el: section(title, h('div', { class: 'chips keep-chips', role: 'group', 'aria-label': title }, chips), hint) };
}
