// Settings, “Servers”: how long they keep things, relays, file servers, STUN and TURN.
import { KEEPS } from '../core/messenger.js';
import { h, iconBtn, toast } from './dom.js';
import { t } from './lang.js';
import { guard, live, section } from './parts.js';

export const keepName = days => ({ 7: t('1 week'), 14: t('2 weeks'), 30: t('1 month'), 90: t('3 months'), 0: t('No limit') })[days];

export function serversPage(ctx) {
  const { m } = ctx, keep = keepSection(ctx), boxes = Object.fromEntries(['relays', 'blossom', 'calls'].map(id => [id, h('div', { class: 'stack' })]));
  function adder(key, placeholder, label) {
    const field = h('input', { class: 'input', required: true, placeholder, 'aria-label': label, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', inputmode: 'url' });
    return h('form', { class: 'inline', onsubmit: guard(async () => {
      const address = field.value.trim().replace(/^\w+:\/\//, ''), secure = !/^(ws|http):/.test(field.value.trim()) || /^localhost(:|\/|$)/.test(address);
      if (!secure || !/^[a-z0-9.-]+(:\d+)?(\/\S*)?$/i.test(address)) throw new Error(t('That address doesn’t look right. It starts with {start}', { start: placeholder.slice(0, -1) }));
      await m.setSettings({ [key]: [...m.settings[key], key === 'relays' && !/^wss?:/.test(field.value.trim()) ? `wss://${address}` : field.value] });
      field.value = '';
    }) }, field, h('button', { class: 'btn' }, t('Add')));
  }
  const server = (key, url, status) => h('div', { class: 'row server' }, status, h('span', { class: 'grow address' }, url.replace(/^(wss|https):\/\//, '')),
    m.settings[key].length > 1 && iconBtn('close', t('Remove {name}', { name: url }), guard(() => m.setSettings({ [key]: m.settings[key].filter(x => x !== url) }))));
  function drawServers() {
    boxes.relays.replaceChildren(h('div', { class: 'rows' }, m.relays().map(r => server('relays', r.url, h('span', { class: `dot ${r.connected ? 'on' : ''}`, role: 'img', 'aria-label': r.connected ? t('Connected') : t('Not connected'), title: r.connected ? t('Connected') : t('Not connected') })))));
    const own = m.teams.files();
    boxes.blossom.replaceChildren(own ? h('p', { class: 'muted small' }, t('Your team has its own file server, so everything goes there: {server}', { server: own.urls.map(u => new URL(u).host).join(', ') })) : '', h('div', { class: 'rows' }, m.settings.blossom.map(url => server('blossom', url))));
  }
  /** Fields for STUN and TURN; an empty field turns the server off. */
  function drawCalls() {
    const { stun, turn } = m.settings, bare = url => (url ?? '').replace(/^(stun|turn):/, '');
    const field = (label, value, placeholder, props = {}) => { const input = h('input', { class: 'input', value, placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', ...props }); return [input, h('label', { class: 'field' }, h('span', {}, label), input)]; };
    const [s, sBox] = field('STUN', bare(stun), 'stun.example.org:3478', { inputmode: 'url' }), [u, uBox] = field('TURN', bare(turn?.url), 'turn.example.org:3478', { inputmode: 'url' });
    const [n, nBox] = field(t('Username'), turn?.name ?? '', ''), [p, pBox] = field(t('Password'), turn?.pass ?? '', '', { type: 'password', autocomplete: 'new-password' });
    const more = h('div', { class: 'stack', hidden: !turn }, nBox, pBox), save = h('button', { class: 'btn', disabled: true }, t('Save'));
    const form = h('form', { class: 'stack', onsubmit: guard(async () => { await m.setSettings({ stun: s.value, turn: u.value.trim() ? { url: u.value, name: n.value, pass: p.value } : null }); drawCalls(); toast(t('Saved')); }), oninput: () => { save.disabled = false; more.hidden = !u.value.trim(); } }, sBox, uBox, more, save);
    boxes.calls.replaceChildren(form);
  }
  drawServers(); drawCalls();
  const offs = [live(ctx, ['relays', 'settings'], drawServers), live(ctx, ['settings'], () => { keep.draw(); if (boxes.calls.querySelector('.btn').disabled) drawCalls(); })];
  return { off: () => offs.forEach(off => off()), body: [
    keep.el,
    section(t('Relays'), h('p', { class: 'muted small' }, t('Your messages travel through these servers, encrypted, with no sender and without your name. All they see is your IP address. If you remove a relay, Accanto keeps checking it for 30 days so nothing gets lost.')), boxes.relays, adder('relays', 'wss://…', t('Add relay'))),
    section(t('File servers'), h('p', { class: 'muted small' }, t('This is where encrypted photos, recordings and files are kept. Many public servers don’t accept encrypted files.')), boxes.blossom, adder('blossom', 'https://…', t('Add file server'))),
    section(t('Servers for calls'), h('p', { class: 'muted small' }, t('Sound and video go straight from device to device, end-to-end encrypted. The STUN server helps you find each other. Where networks don’t allow a direct connection, your own TURN server passes things on.')), boxes.calls),
  ] };
}

/** How long servers should keep messages */
function keepSection({ m }) {
  const chips = KEEPS.map(days => h('button', { class: 'chip', onclick: guard(() => m.setSettings({ keep: days })) }, keepName(days))), title = t('Kept on the servers'), hint = h('p', { class: 'muted small' });
  const draw = () => {
    chips.forEach((chip, i) => chip.setAttribute('aria-pressed', String(m.settings.keep === KEEPS[i])));
    hint.textContent = m.settings.keep ? t('After that, servers should delete your messages. They stay on your devices. If someone hasn’t picked up a message by then, Accanto sends it again.')
      : t('The servers decide how long they keep your messages, often one to two months. They stay on your devices.');
  };
  draw();
  return { draw, el: section(title, h('div', { class: 'chips keep-chips', role: 'group', 'aria-label': title }, chips), hint) };
}
