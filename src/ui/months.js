// Verlauf nach Monaten: Wie viel wurde wann geschrieben? Ein Tipp auf einen Monat springt im Chat zu seiner ersten Nachricht.
import { fmtMonth, fmtShortMonth, h } from './dom.js';
import { num, t } from './lang.js';
import { live, page, plural, topBar } from './parts.js';

export function render(root, { id }, ctx) {
  const { m } = ctx;
  let token = 0;
  async function draw() {
    const mine = ++token, conv = m.conversation(id);
    if (!conv && m.movedTo(id)) return ctx.go(`months/${m.movedTo(id)}`, { replace: true });
    if (!conv) return root.replaceChildren(topBar(ctx, t('Verlauf')), page(h('div', { class: 'empty' }, h('p', {}, t('Dieses Gespräch gibt es nicht mehr.')))));
    const years = new Map(), list = (await m.messages(id)).filter(x => !x.deleted && x.type !== 'love');
    if (mine !== token) return;
    for (const msg of list) {
      const day = new Date(msg.ts * 1000), y = day.getFullYear(), months = years.get(y) ?? years.set(y, Array(12).fill(null)).get(y), at = months[day.getMonth()] ??= { n: 0, first: msg };
      at.n++; if (msg.ts < at.first.ts) at.first = msg;
    }
    const all = [...years].sort((a, b) => b[0] - a[0]), most = Math.max(...all.flatMap(([, months]) => months.map(x => x?.n ?? 0))), now = new Date();
    const cell = (year, x, i) => {
      const ts = new Date(year, i, 15) / 1000, name = h('span', {}, fmtShortMonth(ts));
      if (!x) return h('li', { class: 'month' }, h('b', {}, '–'), name);
      return h('li', {}, h('button', { type: 'button', class: 'month', vars: { '--much': (x.n / most).toFixed(3) }, 'aria-label': `${fmtMonth(ts)}, ${plural(x.n, 'Nachricht', 'Nachrichten')}`, onclick: () => ctx.go(`chat/${id}/m/${x.first.id}`) }, h('b', {}, num(x.n)), name));
    };
    root.replaceChildren(topBar(ctx, conv.group || conv.peers[0] === m.me.pubkey ? conv.name : t('Verlauf mit {name}', { name: conv.name })), page(
      all.map(([year, months]) => h('section', { class: 'year' }, h('h2', {}, String(year), h('span', { class: 'muted small' }, plural(months.reduce((n, x) => n + (x?.n ?? 0), 0), 'Nachricht', 'Nachrichten'))),
        h('ul', { class: 'months' }, months.slice(0, year === now.getFullYear() ? Math.max(now.getMonth(), months.findLastIndex(Boolean)) + 1 : 12).map((x, i) => cell(year, x, i))))),
      all.length > 0 ? h('p', { class: 'muted small center' }, t('Tippe auf einen Monat, um im Chat dorthin zu springen.')) : h('div', { class: 'empty' }, h('p', {}, t('Hier gibt es noch keine Nachrichten.')))));
  }
  draw();
  const off = live(ctx, ['message', 'conversations'], draw, 1000);
  return () => { token++; off(); };
}
