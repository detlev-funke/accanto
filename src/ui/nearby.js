// Menschen in der Nähe, als Liste auf dem Startbildschirm: sichtbar werden, Dauer wählen, zuwinken. Das Lagerfeuer (fire.js) zeigt dasselbe als Bild.
import { avatar, h, icon, iconBtn } from './dom.js';
import { areaNames, burning, distance, light, sign, sparkSheet, speaks, timeChips, timeLeft, topicNames, trouble } from './fire.js';
import { capital, t } from './lang.js';
import { guard, live } from './parts.js';

const FRESH = 86_400; // so lange gilt ein Kontakt als gerade gefunden

export function nearbyPanel(ctx) {
  const { m, platform: { native } } = ctx, rows = new Map();
  const dot = h('span', { class: 'nearby-dot', 'aria-hidden': 'true' }), title = h('h2'), status = h('p', { class: 'small muted', role: 'status' });
  const start = h('button', { class: 'btn primary', onclick: guard(async () => { await light(ctx); draw(); }) }, t('Sichtbar werden')), stop = h('button', { class: 'btn', onclick: guard(async () => { await m.leaveFire(); draw(); }) }, t('Beenden'));
  const times = timeChips(ctx, t('Sichtbar für')), problem = h('p', { class: 'nearby-trouble small', role: 'alert', hidden: true });
  const list = h('ul', { class: 'nearby-list', 'aria-label': t('Menschen in der Nähe') });
  const none = h('p', { class: 'small muted nearby-text' }, h('strong', { class: 'block' }, t('Noch niemand da')), t('Sobald sich in deiner Nähe jemand sichtbar macht, steht das hier. Das kann ein wenig dauern.'));
  const secret = h('p', { class: 'small muted nearby-text' }, t('Die andere Person erfährt davon nur, wenn sie dir auch zuwinkt.'));
  const tell = h('a', { class: 'small nearby-text nearby-tell', href: '#/favorites' }, t('Sag, wofür du brennst, dann seht ihr, was euch verbindet.'));
  const fireIcon = iconBtn('star', t('Lagerfeuer'), () => ctx.go('fire')); fireIcon.replaceChildren(sign('flame'));
  const asFire = h('a', { class: 'fire-card lit', href: '#/fire' }, h('span', { class: 'fire-card-sign' }, sign('flame')), h('strong', { class: 'grow' }, t('Als Lagerfeuer ansehen')), icon('next'));
  const el = h('section', { class: 'nearby', 'aria-label': t('Menschen in der Nähe') },
    h('div', { class: 'nearby-head' }, h('div', { class: 'grow' }, h('div', { class: 'nearby-title' }, dot, title), status), fireIcon, stop),
    times.el, start, problem, list, none, secret, tell, asFire);

  function row(p) {
    if (p.contact) {
      const sub = h('span', { class: 'block muted small' });
      const a = h('a', { class: 'row', href: `#/chat/${p.id}` }, avatar(p.id, p.name), h('span', { class: 'grow' }, h('strong', { class: 'block ellipsis' }, p.name), sub), icon('next'));
      return { el: h('li', {}, a), contact: true, draw(q) { const found = m.contact(q.id)?.spark?.at > Date.now() / 1000 - FRESH; set(sub, [found ? t('Gerade gefunden') : m.nearOnly(q.id) ? t('Nur über Bluetooth') : t('Dein Kontakt'), distance(q.heat)].join(' · ')); } };
    }
    const name = h('strong', { class: 'block nearby-name' }), sub = h('span', { class: 'block muted small' }), word = h('span');
    const wave = h('button', { class: 'chip nearby-wave', onclick: guard(async () => {
      const on = !m.fire().people.find(q => q.id === p.id)?.heart;
      if (on) { m.lookAtSpark(p.id); m.lookAtSpark(null); } // gleich verbinden, nicht erst beim nächsten Treffen
      await m.giveHeart(p.id, on);
    }) }, sign('hand'), word);
    return { el: h('li', {}, h('button', { class: 'row', onclick: () => sparkSheet(ctx, p.id, true) }, h('span', { class: 'avatar small plain' }, icon('user')), h('span', { class: 'grow' }, name, sub), icon('next')), wave),
      contact: false, draw(q) {
        const both = q.topics.filter(x => x.both), others = q.topics.filter(x => !x.both); // Genaues schlägt Grobes
        set(name, both.length ? topicNames(both, 4) : q.areas.map(a => areaNames([a])).join(' · ') || t('Jemand in der Nähe'));
        set(sub, [distance(q.heat), others.length > 0 && (both.length ? t('brennt auch für {topics}', { topics: topicNames(others, 3, ', ') }) : t('brennt für {topics}', { topics: topicNames(others, 3, ', ') })), capital(speaks(q.languages))].filter(Boolean).join(' · '));
        set(word, q.heart ? t('Zugewunken') : t('Zuwinken')); wave.setAttribute('aria-pressed', String(!!q.heart));
      } };
  }
  function draw() {
    const fire = m.fire(), on = burning(fire), people = on ? fire.people : [], why = on && trouble(native);
    el.classList.toggle('on', on);
    set(title, on ? t('Du bist sichtbar') : t('Menschen in der Nähe'));
    set(status, on ? t('Noch {time}', { time: timeLeft(fire) }) : t('Fremde sehen deinen Namen nicht.'));
    const focus = [start, stop].includes(document.activeElement); start.hidden = on; stop.hidden = !on; if (focus) (on ? stop : start).focus();
    times.draw();
    problem.hidden = !why; if (why) set(problem, why);
    for (const [id, r] of rows) if (people.find(p => p.id === id)?.contact !== r.contact) { r.el.remove(); rows.delete(id); }
    people.forEach((p, i) => {
      let r = rows.get(p.id);
      if (!r) { r = row(p); rows.set(p.id, r); }
      r.draw(p);
      if (list.children[i] !== r.el && !list.contains(document.activeElement)) list.insertBefore(r.el, list.children[i] ?? null); // nicht unter dem Finger umsortieren
      else if (!r.el.isConnected) list.append(r.el);
    });
    fireIcon.hidden = on; asFire.hidden = !on;
    none.hidden = !on || people.length > 0; secret.hidden = !people.some(p => !p.contact); tell.hidden = !on || m.topics().length > 0;
  }
  draw();
  const off = live(ctx, ['fire', 'contacts', 'settings'], draw), timer = setInterval(draw, 5000);
  return { el, destroy() { off(); clearInterval(timer); } };
}
const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };
