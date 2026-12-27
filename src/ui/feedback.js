// „Rückmeldung geben“: ein Formular, zwei Wege. Die Fragen sind dieselben wie in .github/ISSUE_TEMPLATE, damit aus jeder Meldung etwas zu bauen ist.
import { h, icon, toast } from './dom.js';
import { lang, t, tk } from './lang.js';
import { guard, page, topBar } from './parts.js';
import { version } from './about.js';
import { decodeInvite } from '../core/channel.js';
import { PROJECT, describe, issueUrl } from '../core/project.js';

const PLACES = [tk('Chats'), tk('Gruppen'), tk('Suche und Galerie'), tk('Schrift und Aussehen'), tk('In der Nähe und Bluetooth'), tk('Kontakte und Einladungen'), tk('Dafür brenne ich'), tk('Spiele'), tk('To-dos und Tagebuch'), tk('Benachrichtigungen'), tk('Einstellungen'), tk('Ganz neuer Bereich'), tk('Weiß ich nicht')];
// id: Feld im GitHub-Formular; head: Überschrift in der Meldung
const KINDS = {
  wunsch: { label: tk('Ich wünsche mir etwas'), short: tk('Wunsch'),
    pick: { id: 'art', head: tk('Art'), ask: tk('Worum geht es?'), options: [tk('Etwas Neues'), tk('Etwas ändern'), tk('Etwas entfernen')] },
    what: { ask: [tk('Was möchtest du tun können?'), tk('Was soll anders werden, und wie?'), tk('Was soll weg?')], hint: tk('Zum Beispiel: Ich möchte eine Nachricht oben anheften.') },
    more: [
      { id: 'warum', head: tk('Warum'), ask: tk('Wofür brauchst du das?'), hint: tk('Erzähl von einer Situation, in der es dir gefehlt oder dich gestört hat.') },
      { id: 'heute', head: tk('Bisher'), ask: tk('Wie machst du es bisher?'), hint: tk('Welchen Umweg nimmst du, und was nervt daran?') },
      { id: 'bleibt', head: tk('Soll so bleiben'), ask: tk('Was soll dabei so bleiben, wie es ist?'), hint: tk('Oder was sollte auf keinen Fall passieren?') }] },
  fehler: { label: tk('Etwas klappt nicht'), short: tk('Fehler'),
    pick: { id: 'oft', head: tk('Wie oft'), ask: tk('Wie oft passiert es?'), options: [tk('Jedes Mal'), tk('Manchmal'), tk('Bisher einmal')] },
    what: { ask: [tk('Was ist passiert?')], hint: tk('Steht eine Meldung auf dem Bildschirm, schreib sie dazu.') },
    more: [
      { id: 'schritte', head: tk('Davor'), ask: tk('Was hast du davor getan?'), hint: tk('Am besten Schritt für Schritt, damit wir es nachmachen können.') },
      { id: 'erwartet', head: tk('Erwartet'), ask: tk('Was hättest du erwartet?') }] },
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
    for (const el of body.querySelectorAll('[required]')) if (!el.value.trim()) { toast(t('Bitte fülle „{field}“ noch aus', { field: el.getAttribute('aria-label') })); el.focus(); return false; }
    return true;
  };
  const toGitHub = () => {
    if (!complete()) return;
    const v = values(), first = v.was.split('\n')[0], url = issueUrl(draft.kind, `${t(KINDS[draft.kind].short)}: ${first.length > 70 ? `${first.slice(0, 69).trimEnd()}…` : first}`, v);
    if (!url) return toast(t('Für GitHub ist der Text zu lang. Kürze ihn etwas oder schick ihn über Accanto.'), 5000);
    h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }).click();
  };
  const toProject = guard(async () => {
    if (!complete()) return;
    const cfg = KINDS[draft.kind], v = values();
    const lines = [[cfg.pick.head, v[cfg.pick.id]], [tk('Was'), v.was], [tk('Wo'), v.wo], ...cfg.more.map(f => [f.head, v[f.id]]), [tk('Gerät'), v.umgebung]];
    const text = [t(cfg.short), ...lines.filter(([, value]) => value).map(([head, value]) => `${t(head)}: ${value}`)].join('\n\n');
    if (m.contact(PROJECT.pubkey)?.status !== 'contact') await m.join({ ...decodeInvite(PROJECT.code), name: PROJECT.name }, '');
    await m.send(PROJECT.pubkey, { text });
    draft = fresh();
    go(`chat/${PROJECT.pubkey}`, { replace: true });
    toast(t('Danke! Bildschirmfotos kannst du hier gleich dazulegen.'), 5000);
  });

  const chips = (name, options, chosen, pick) => h('div', { class: 'tags', role: 'group', 'aria-label': t(name) }, options.map(([id, label]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(id === chosen), onclick: () => { pick(id); draw(); } }, t(label))));
  const area = ({ id, ask, hint }, required) => {
    const el = h('textarea', { class: 'input', rows: 3, maxLength: 3000, required, 'aria-label': t(ask), placeholder: hint ? t(hint) : '' }); el.value = draft.values[id] ?? '';
    el.addEventListener('input', () => { draft.values[id] = el.value; });
    return h('label', { class: 'field' }, h('span', {}, required ? t(ask) : t('{question} (freiwillig)', { question: t(ask) })), el);
  };
  function draw() {
    const cfg = KINDS[draft.kind], asks = cfg.what.ask;
    const place = h('select', { class: 'input', required: true, 'aria-label': t('Wo in der App?'), onchange: () => { draft.place = place.value; } }, h('option', { value: '' }, t('Bitte auswählen')), PLACES.map(p => h('option', { value: p }, t(p)))); place.value = draft.place;
    const spot = h('input', { class: 'input', maxLength: 200, autocomplete: 'off', 'aria-label': t('An welcher Stelle genau?'), placeholder: t('An welcher Stelle genau?'), oninput: () => { draft.values.stelle = spot.value; } }); spot.value = draft.values.stelle ?? '';
    const send = h('input', { type: 'checkbox', checked: draft.device, onchange: () => { draft.device = send.checked; } });
    body.replaceChildren(
      chips(tk('Rückmeldung geben'), Object.entries(KINDS).map(([id, k]) => [id, k.label]), draft.kind, id => { draft.kind = id; draft.pick = id === 'wunsch' ? 0 : null; }),
      h('div', { class: 'field' }, h('span', {}, t(cfg.pick.ask)), chips(cfg.pick.ask, cfg.pick.options.map((o, i) => [i, o]), draft.pick, i => { draft.pick = i; })),
      area({ id: 'was', ask: asks[draft.pick] ?? asks[0], hint: cfg.what.hint }, true),
      h('div', { class: 'field' }, h('span', {}, t('Wo in der App?')), place, spot),
      ...cfg.more.map(f => area(f, false)),
      h('label', { class: 'check-row' }, send, h('span', { class: 'grow' }, t('Version und Gerät mitschicken'), h('span', { class: 'block muted small' }, env))),
      ...own ? [] : [h('button', { type: 'button', class: 'btn primary wide', onclick: toProject }, icon('send'), t('Über Accanto schicken')), h('p', { class: 'muted small' }, t('Verschlüsselt an das Projekt, ohne weiteres Konto. Es sieht deinen Namen in Accanto und kann dir antworten.'))],
      h('button', { type: 'button', class: 'btn wide', onclick: toGitHub }, icon('globe'), t('Auf GitHub melden')), h('p', { class: 'muted small' }, t('Öffentlich, dafür können andere mitreden und abstimmen. Du brauchst dort ein Konto und siehst alles noch einmal, bevor du es abschickst.')));
  }
  draw();
  root.append(topBar(ctx, t('Rückmeldung geben')), page(body));
}
