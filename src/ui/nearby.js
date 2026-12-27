// Neue Leute in der Nähe, als einklappbare Liste auf dem Startbildschirm: sichtbar werden, Dauer wählen, zuwinken. Kontakte stehen schon in der Liste darunter und fehlen deshalb hier.
// Ohne Bluetooth bleibt der Bereich zu und sagt nur das. Das Lagerfeuer (fire.js) zeigt dasselbe als Bild.
import { h, icon, iconBtn, toast } from './dom.js';
import { areaNames, burning, distance, light, sign, sparkSheet, speaks, timeChips, timeLeft, topicNames, trouble } from './fire.js';
import { capital, t } from './lang.js';
import { every, guard, live } from './parts.js';

export function nearbyPanel(ctx) {
  const { m, platform: { native } } = ctx, rows = new Map();
  const dot = h('span', { class: 'nearby-dot', 'aria-hidden': 'true' }), title = h('span', { class: 'ellipsis' }), count = h('span', { class: 'badge', hidden: true }), status = h('p', { class: 'small muted', role: 'status' });
  const start = h('button', { class: 'btn primary', onclick: guard(async () => { await light(ctx); draw(); }) }, t('Sichtbar werden')), stop = h('button', { class: 'btn', onclick: guard(async () => { await m.leaveFire(); draw(); }) }, t('Beenden'));
  const times = timeChips(ctx, t('Sichtbar für')), problem = h('p', { class: 'nearby-trouble small', role: 'alert', hidden: true });
  const list = h('ul', { class: 'nearby-list', 'aria-label': t('Neue Leute in der Nähe') });
  const none = h('p', { class: 'small muted nearby-text' }, h('strong', { class: 'block' }, t('Noch niemand Neues da')), t('Sobald sich in deiner Nähe jemand sichtbar macht, steht das hier. Das kann ein wenig dauern.'));
  const secret = h('p', { class: 'small muted nearby-text' }, t('Die andere Person erfährt davon nur, wenn sie dir auch zuwinkt.'));
  const tell = h('a', { class: 'small nearby-text nearby-tell', href: '#/favorites' }, t('Sag, wofür du brennst, dann seht ihr, was euch verbindet.'));
  const fireIcon = iconBtn('star', t('Lagerfeuer'), () => ctx.go('fire')); fireIcon.replaceChildren(sign('flame'));
  const asFire = h('a', { class: 'fire-card lit', href: '#/fire' }, h('span', { class: 'fire-card-sign' }, sign('flame')), h('strong', { class: 'grow' }, t('Als Lagerfeuer ansehen')), icon('next'));
  let peek = false; // ohne Bluetooth nur für jetzt aufgeklappt
  const fold = h('button', { type: 'button', class: 'nearby-title', 'aria-controls': 'nearby-body', onclick: () => {
    if (silent()) { peek = !peek; draw(); } else m.setSettings({ nearbyOpen: !m.settings.nearbyOpen }).catch(e => toast(t(e.message)));
  } }, dot, title, count, icon('down'));
  const body = h('div', { id: 'nearby-body' }, times.el, start, problem, list, none, secret, tell, asFire);
  const el = h('section', { class: 'nearby', 'aria-label': t('Neue Leute in der Nähe') }, h('div', { class: 'nearby-head' }, h('div', { class: 'grow' }, h('h2', {}, fold), status), fireIcon, stop), body);
  const silent = () => ['off', 'denied'].includes(native.radio.state);

  function row(p) {
    const name = h('strong', { class: 'block nearby-name' }), sub = h('span', { class: 'block muted small' }), word = h('span');
    const wave = h('button', { class: 'chip nearby-wave', onclick: guard(async () => {
      const on = !m.fire().people.find(q => q.id === p.id)?.heart;
      if (on) { m.lookAtSpark(p.id); m.lookAtSpark(null); } // gleich verbinden, nicht erst beim nächsten Treffen
      await m.giveHeart(p.id, on);
    }) }, sign('hand'), word);
    return { el: h('li', {}, h('button', { class: 'row', onclick: () => sparkSheet(ctx, p.id, true) }, h('span', { class: 'avatar small plain' }, icon('user')), h('span', { class: 'grow' }, name, sub), icon('next')), wave), draw(q) {
        const both = q.topics.filter(x => x.both), others = q.topics.filter(x => !x.both); // Genaues schlägt Grobes
        set(name, both.length ? topicNames(both, 4) : q.areas.map(a => areaNames([a])).join(' · ') || t('Jemand in der Nähe'));
        set(sub, [distance(q.heat), others.length > 0 && (both.length ? t('brennt auch für {topics}', { topics: topicNames(others, 3, ', ') }) : t('brennt für {topics}', { topics: topicNames(others, 3, ', ') })), capital(speaks(q.languages))].filter(Boolean).join(' · '));
        set(word, q.heart ? t('Zugewunken') : t('Zuwinken')); wave.setAttribute('aria-pressed', String(!!q.heart));
      } };
  }
  function draw() {
    const fire = m.fire(), on = burning(fire), people = on ? fire.people.filter(p => !p.contact) : [], why = on && trouble(native), mute = silent(), open = mute ? peek : m.settings.nearbyOpen;
    if (!mute) peek = false;
    el.hidden = native.radio.state === 'unsupported';
    el.classList.toggle('on', on && !mute); el.classList.toggle('folded', !open);
    fold.setAttribute('aria-expanded', String(open)); body.hidden = !open;
    set(title, on && !mute ? t('Du bist sichtbar') : t('Neue Leute in der Nähe'));
    count.hidden = open || !people.length; set(count, String(people.length));
    set(status, mute ? native.radio.state === 'off' ? t('Bluetooth ist aus') : t('Bluetooth ist nicht erlaubt') : on ? t('Noch {time}', { time: timeLeft(fire) }) : open ? t('Fremde sehen deinen Namen nicht.') : ''); status.hidden = !status.textContent;
    const focus = [start, stop].includes(document.activeElement); start.hidden = on; stop.hidden = !on || !open; if (focus && open) (on ? stop : start).focus();
    times.draw();
    problem.hidden = !why; if (why) set(problem, why);
    for (const [id, r] of rows) if (!people.some(p => p.id === id)) { r.el.remove(); rows.delete(id); }
    people.forEach((p, i) => {
      let r = rows.get(p.id);
      if (!r) { r = row(p); rows.set(p.id, r); }
      r.draw(p);
      if (list.children[i] !== r.el && !list.contains(document.activeElement)) list.insertBefore(r.el, list.children[i] ?? null); // nicht unter dem Finger umsortieren
      else if (!r.el.isConnected) list.append(r.el);
    });
    fireIcon.hidden = on || !open; asFire.hidden = !on;
    none.hidden = !on || people.length > 0; secret.hidden = !people.length; tell.hidden = !on || m.topics().length > 0;
  }
  draw();
  document.addEventListener('radio', draw);
  const off = live(ctx, ['fire', 'contacts', 'settings'], draw), halt = every(5000, draw);
  return { el, destroy() { off(); halt(); document.removeEventListener('radio', draw); } };
}
const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };
