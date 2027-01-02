// History by month: how much was written when? Tapping a month jumps to its first message in the chat. Above it the meetups still to come.
import { fmtMonth, fmtShortMonth, h, icon, isNote } from './dom.js';
import { num, t } from './lang.js';
import { placeName, spanTime } from './lines.js';
import { live, page, plural, section, topBar } from './parts.js';

export function render(root, { id }, ctx) {
  const { m } = ctx;
  /** What I have agreed to; in my notes from all chats */
  const ahead = () => { const notes = id === m.me.pubkey, all = m.meetups(notes ? undefined : id); return all.length > 0 && section(t('Coming up'), h('div', { class: 'rows' }, all.map(x => h('a', { class: 'row', href: `#/meetup/${x.id}` }, icon('meetup'), h('span', { class: 'grow' }, x.title, h('span', { class: 'block muted small' }, [spanTime(x.when[0]), placeName(x.place), notes && m.conversation(x.conv)?.name].filter(Boolean).join(' · '))), icon('next'))))); };
  let token = 0;
  async function draw() {
    const mine = ++token, conv = m.conversation(id);
    if (!conv && m.movedTo(id)) return ctx.go(`months/${m.movedTo(id)}`, { replace: true });
    if (!conv) return root.replaceChildren(topBar(ctx, t('History')), page(h('div', { class: 'empty' }, h('p', {}, t('This conversation no longer exists.')))));
    const years = new Map(), list = (await m.messages(id)).filter(x => !x.deleted && !isNote(x));
    if (mine !== token) return;
    for (const msg of list) {
      const day = new Date(msg.ts * 1000), y = day.getFullYear(), months = years.get(y) ?? years.set(y, Array(12).fill(null)).get(y), at = months[day.getMonth()] ??= { n: 0, first: msg };
      at.n++; if (msg.ts < at.first.ts) at.first = msg;
    }
    // What was taken over: the database counts it month by month
    const old = m.past.of(id); if (old.length) {
      const first = new Date(Math.min(...old.map(x => x.first.ts)) * 1000), last = Math.max(...old.map(x => x.last.ts)), starts = [];
      for (let i = first.getMonth(); (starts.at(-1) ?? 0) <= last; i++) starts.push(new Date(first.getFullYear(), i) / 1000);
      const counts = await m.past.tally(id, starts); if (mine !== token) return;
      counts.forEach((n, i) => { if (!n) return; const day = new Date(starts[i] * 1000), months = years.get(day.getFullYear()) ?? years.set(day.getFullYear(), Array(12).fill(null)).get(day.getFullYear()), at = months[day.getMonth()] ??= { n: 0 }; at.n += n; at.since = starts[i]; });
    }
    const jump = async ({ first, since }) => { const taken = since && await m.past.firstAfter(id, since), to = taken && !(first?.ts < taken.ts) ? taken : first; ctx.go(`chat/${id}/m/${to.id}`); };
    const all = [...years].sort((a, b) => b[0] - a[0]), most = Math.max(...all.flatMap(([, months]) => months.map(x => x?.n ?? 0))), now = new Date();
    const cell = (year, x, i) => {
      const ts = new Date(year, i, 15) / 1000, name = h('span', {}, fmtShortMonth(ts));
      if (!x) return h('li', { class: 'month' }, h('b', {}, '–'), name);
      return h('li', {}, h('button', { type: 'button', class: 'month', vars: { '--much': (x.n / most).toFixed(3) }, 'aria-label': `${fmtMonth(ts)}, ${plural(x.n, 'message', 'messages')}`, onclick: () => jump(x) }, h('b', {}, num(x.n)), name));
    };
    root.replaceChildren(topBar(ctx, conv.group || conv.peers[0] === m.me.pubkey ? conv.name : t('History with {name}', { name: conv.name })), page(
      ahead(), all.map(([year, months]) => h('section', { class: 'year' }, h('h2', {}, String(year), h('span', { class: 'muted small' }, plural(months.reduce((n, x) => n + (x?.n ?? 0), 0), 'message', 'messages'))),
        h('ul', { class: 'months' }, months.slice(0, year === now.getFullYear() ? Math.max(now.getMonth(), months.findLastIndex(Boolean)) + 1 : 12).map((x, i) => cell(year, x, i))))),
      all.length > 0 ? h('p', { class: 'muted small center' }, t('Tap a month to jump there in the chat.')) : h('div', { class: 'empty' }, h('p', {}, t('There are no messages here yet.')))));
  }
  draw();
  const off = live(ctx, ['message', 'conversations'], draw, 1000);
  return () => { token++; off(); };
}
