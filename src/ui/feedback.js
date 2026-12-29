// „Rückmeldung geben“: ein Formular, zwei Wege. Die Fragen sind dieselben wie in .github/ISSUE_TEMPLATE, damit aus jeder Meldung etwas zu bauen ist.
import { h, icon, toast } from './dom.js';
import { lang, t, tk } from './lang.js';
import { guard, page, topBar } from './parts.js';
import { version } from './about.js';
import { decodeInvite } from '../core/channel.js';
import { PROJECT, describe, issueUrl } from '../core/project.js';

const PLACES = [tk('Chats'), tk('Groups'), tk('Search and gallery'), tk('Fonts and appearance'), tk('Nearby and Bluetooth'), tk('Contacts and invitations'), tk('What I love'), tk('Games'), tk('To-dos and diary'), tk('Notifications'), tk('Settings'), tk('A completely new area'), tk('I don’t know')];
// id: Feld im GitHub-Formular; head: Überschrift in der Meldung
const KINDS = {
  wunsch: { label: tk('I have a wish'), short: tk('Wish'),
    pick: { id: 'art', head: tk('Type'), ask: tk('What is it about?'), options: [tk('Something new'), tk('Change something'), tk('Remove something')] },
    what: { ask: [tk('What would you like to be able to do?'), tk('What should be different, and how?'), tk('What should go?')], hint: tk('For example: I want to pin a message to the top.') },
    more: [
      { id: 'warum', head: tk('Why'), ask: tk('What do you need it for?'), hint: tk('Tell us about a situation where you missed it or it bothered you.') },
      { id: 'heute', head: tk('So far'), ask: tk('How do you do it today?'), hint: tk('Which workaround do you use, and what is annoying about it?') },
      { id: 'bleibt', head: tk('Should stay'), ask: tk('What should stay the way it is?'), hint: tk('Or what must not happen at all?') }] },
  fehler: { label: tk('Something isn’t working'), short: tk('Bug'),
    pick: { id: 'oft', head: tk('How often'), ask: tk('How often does it happen?'), options: [tk('Every time'), tk('Sometimes'), tk('Once so far')] },
    what: { ask: [tk('What happened?')], hint: tk('If there is a message on the screen, include it.') },
    more: [
      { id: 'schritte', head: tk('Before that'), ask: tk('What did you do before that?'), hint: tk('Step by step is best, so we can try it ourselves.') },
      { id: 'erwartet', head: tk('Expected'), ask: tk('What would you have expected?') }] },
};
const fresh = () => ({ kind: 'wunsch', pick: 0, place: '', values: {}, device: true });
/** Hat jemand angefangen zu schreiben? */
export const begun = () => Object.values(draft.values).some(x => x.trim());
let draft = fresh(); // überlebt einen Abstecher in die App, zum Beispiel um etwas nachzusehen

/** Was über Fassung und Gerät mitgeht; steht so auch im Formular. */
function device(ctx) {
  const { native } = ctx.platform, { system, browser } = describe(navigator.userAgent);
  return [native ? `Accanto ${native.version ?? ''}`.trim() : 'Accanto (web)', !native && version(ctx), system, !native && browser, lang()].filter(Boolean).join(' · ');
}

export function render(root, _params, ctx) {
  const { m, go } = ctx, own = m.me.pubkey === PROJECT.pubkey, body = h('div', { class: 'stack' });
  const env = device(ctx);
  const values = () => {
    const cfg = KINDS[draft.kind], v = id => (draft.values[id] ?? '').trim(), pick = cfg.pick.options[draft.pick];
    return { [cfg.pick.id]: pick ? t(pick) : '', was: v('was'), wo: [draft.place && t(draft.place), v('stelle')].filter(Boolean).join(': '), ...Object.fromEntries(cfg.more.map(f => [f.id, v(f.id)])), umgebung: draft.device ? env : '' };
  };
  /** Erst fragen, was unbedingt dazugehört */
  const complete = () => {
    for (const el of body.querySelectorAll('[required]')) if (!el.value.trim()) { toast(t('Please fill in “{field}”', { field: el.getAttribute('aria-label') })); el.focus(); return false; }
    return true;
  };
  const toGitHub = () => {
    if (!complete()) return;
    const v = values(), first = v.was.split('\n')[0], url = issueUrl(draft.kind, `${t(KINDS[draft.kind].short)}: ${first.length > 70 ? `${first.slice(0, 69).trimEnd()}…` : first}`, v);
    if (!url) return toast(t('The text is too long for GitHub. Shorten it a little or send it via Accanto.'), 5000);
    h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }).click();
  };
  const toProject = guard(async () => {
    if (!complete()) return;
    const cfg = KINDS[draft.kind], v = values();
    const lines = [[cfg.pick.head, v[cfg.pick.id]], [tk('What'), v.was], [tk('Where'), v.wo], ...cfg.more.map(f => [f.head, v[f.id]]), [tk('Device'), v.umgebung]];
    const text = [t(cfg.short), ...lines.filter(([, value]) => value).map(([head, value]) => `${t(head)}: ${value}`)].join('\n\n');
    if (m.contact(PROJECT.pubkey)?.status !== 'contact') await m.join({ ...decodeInvite(PROJECT.code), name: PROJECT.name }, '');
    await m.send(PROJECT.pubkey, { text });
    draft = fresh();
    go(`chat/${PROJECT.pubkey}`, { replace: true });
    toast(t('Thank you! You can add screenshots right here.'), 5000);
  });

  const chips = (name, options, chosen, pick) => h('div', { class: 'tags', role: 'group', 'aria-label': t(name) }, options.map(([id, label]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(id === chosen), onclick: () => { pick(id); draw(); } }, t(label))));
  const area = ({ id, ask, hint }, required) => {
    const el = h('textarea', { class: 'input', rows: 3, maxLength: 3000, required, 'aria-label': t(ask), placeholder: hint ? t(hint) : '' }); el.value = draft.values[id] ?? '';
    el.addEventListener('input', () => { draft.values[id] = el.value; });
    return h('label', { class: 'field' }, h('span', {}, required ? t(ask) : t('{question} (optional)', { question: t(ask) })), el);
  };
  function draw() {
    const cfg = KINDS[draft.kind], asks = cfg.what.ask;
    const place = h('select', { class: 'input', required: true, 'aria-label': t('Where in the app?'), onchange: () => { draft.place = place.value; } }, h('option', { value: '' }, t('Please choose')), PLACES.map(p => h('option', { value: p }, t(p)))); place.value = draft.place;
    const spot = h('input', { class: 'input', maxLength: 200, autocomplete: 'off', 'aria-label': t('Where exactly?'), placeholder: t('Where exactly?'), oninput: () => { draft.values.stelle = spot.value; } }); spot.value = draft.values.stelle ?? '';
    const send = h('input', { type: 'checkbox', checked: draft.device, onchange: () => { draft.device = send.checked; } });
    body.replaceChildren(
      chips(tk('Give feedback'), Object.entries(KINDS).map(([id, k]) => [id, k.label]), draft.kind, id => { draft.kind = id; draft.pick = id === 'wunsch' ? 0 : null; }),
      h('div', { class: 'field' }, h('span', {}, t(cfg.pick.ask)), chips(cfg.pick.ask, cfg.pick.options.map((o, i) => [i, o]), draft.pick, i => { draft.pick = i; })),
      area({ id: 'was', ask: asks[draft.pick] ?? asks[0], hint: cfg.what.hint }, true),
      h('div', { class: 'field' }, h('span', {}, t('Where in the app?')), place, spot),
      ...cfg.more.map(f => area(f, false)),
      h('label', { class: 'check-row' }, send, h('span', { class: 'grow' }, t('Include version and device'), h('span', { class: 'block muted small' }, env))),
      ...own ? [] : [h('button', { type: 'button', class: 'btn primary wide', onclick: toProject }, icon('send'), t('Send via Accanto')), h('p', { class: 'muted small' }, t('Encrypted to the project, no sign-up at all. It sees your name in Accanto and can reply to you.'))],
      h('button', { type: 'button', class: 'btn wide', onclick: toGitHub }, icon('globe'), t('Report on GitHub')), h('p', { class: 'muted small' }, t('Public, so others can join in and vote. You need an account there and see everything once more before you send it.')));
  }
  draw();
  root.append(topBar(ctx, t('Give feedback')), page(body));
}
