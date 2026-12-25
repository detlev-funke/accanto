// Einladen (Code zeigen, Link teilen, zurückziehen) und Einladungen annehmen (scannen, einfügen, über den Link).
import { decodeInvite } from '../core/channel.js';
import { avatar, confirmSheet, copyText, fmtDay, h, icon, sheet, toast } from './dom.js';
import { guard, live, page, plural, section, topBar } from './parts.js';

const cardPath = (code, name) => `add/${code}?n=${encodeURIComponent(name || '')}`;
const inviteLink = ({ m, platform }, id) => `${platform.home}#/${cardPath(m.inviteCode(id), m.me.name)}`;

export function render(root, { code }, ctx) { return code ? confirm(root, ctx) : overview(root, ctx); }

function overview(root, ctx) {
  const { m, platform, go } = ctx;
  const check = text => { const invite = decodeInvite(text); go(cardPath(invite.code, invite.name)); };
  const scan = h('button', { class: 'btn primary wide', hidden: true, onclick: () => scanSheet(platform, check) }, icon('qr'), 'Code scannen');
  platform.canScan().then(ok => { scan.hidden = !ok; });
  const link = h('input', { class: 'input', required: true, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'https://…', 'aria-label': 'Einladungslink' });
  const mine = h('div'), others = h('div');
  let shown = null;

  async function draw() {
    if (!m.invites().length) await m.newInvite('');
    const list = m.invites(), current = list.find(i => i.id === shown) ?? list[0], url = inviteLink(ctx, current.id);
    shown = current.id;
    mine.replaceChildren(section(current.label ? `Einladung „${current.label}“` : 'Meine Einladung',
      h('div', { class: 'my-code' }, h('div', { class: 'qr' }, platform.qrSvg(url)),
        h('div', { class: 'stack' }, h('strong', { class: 'code-name' }, m.me.name || 'Ich'), h('p', { class: 'muted small' }, 'Lass den Code scannen oder schick den Link. Nur wer ihn hat, kann dich anschreiben, und du bestätigst jede Person.'),
          h('div', { class: 'actions' },
            platform.share && h('button', { class: 'btn', onclick: () => platform.share(`Schreib mir auf Accanto${m.me.name ? ` – ${m.me.name}` : ''}: ${url}`).catch(e => { if (e.name !== 'AbortError') toast('Teilen hat nicht geklappt'); }) }, icon('share'), 'Teilen'),
            h('button', { class: 'btn', onclick: () => copyText(url, 'Link kopiert') }, icon('copy'), 'Link kopieren'))))));
    others.replaceChildren(section('Offene Einladungen', h('p', { class: 'muted small' }, 'Zieh eine Einladung zurück, wenn der Link in falsche Hände geraten ist. Wer schon verbunden ist, bleibt es.'),
      h('div', { class: 'rows' }, list.map(i => h('div', { class: 'member' },
        h('button', { class: 'row', 'aria-pressed': String(i.id === shown), onclick: () => { shown = i.id; draw(); root.querySelector('.scroll').scrollTo({ top: 0, behavior: 'smooth' }); } }, icon('qr'),
          h('span', { class: 'grow' }, h('span', { class: 'block ellipsis' }, i.label || 'Ohne Namen'), h('span', { class: 'block muted small' }, `${fmtDay(i.created)} · ${i.joined ? plural(i.joined, 'Person', 'Personen') : 'noch niemand'}`))),
        h('button', { class: 'btn small', onclick: guard(async () => {
          if (await confirmSheet({ title: 'Einladung zurückziehen?', text: 'Über diesen Link kann dich dann niemand mehr anschreiben. Wer schon verbunden ist, bleibt es.', ok: 'Zurückziehen', danger: true })) await m.revokeInvite(i.id);
        }) }, 'Zurückziehen'))),
      h('button', { class: 'row', onclick: () => labelSheet(async label => { shown = await m.newInvite(label); await draw(); root.querySelector('.scroll').scrollTo({ top: 0 }); }) }, icon('plus'), h('span', { class: 'grow' }, 'Neue Einladung')))));
  }

  root.append(topBar(ctx, 'Einladen und hinzufügen'), page(mine,
    platform.native && section('Ihr steht nebeneinander?', h('p', { class: 'muted small' }, 'Findet euch über Bluetooth, auch ganz ohne Internet. Öffnet beide diese Suche.'), h('button', { class: 'btn primary wide', onclick: () => nearbySheet(ctx) }, icon('near'), 'In der Nähe suchen')),
    section('Du hast eine Einladung bekommen?', h('div', { class: 'stack' }, scan,
      h('form', { class: 'inline', onsubmit: guard(() => check(link.value)) }, link, h('button', { class: 'btn' }, 'Weiter')))),
    others));
  draw().catch(e => toast(e.message));
  return live(ctx, ['invites', 'contacts'], () => draw().catch(e => toast(e.message)));
}

function labelSheet(create) {
  const field = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', placeholder: 'Zum Beispiel Stammtisch' });
  const s = sheet(h('form', { class: 'stack', onsubmit: guard(async () => { await create(field.value); s.close(); }) },
    h('p', { class: 'muted' }, 'Mit einem eigenen Link je Anlass kannst du ihn später einzeln zurückziehen. Den Namen siehst nur du.'),
    h('label', { class: 'field' }, h('span', {}, 'Wofür ist sie?'), field), h('button', { class: 'btn primary wide' }, 'Einladung erstellen')), { title: 'Neue Einladung' });
}

/** Beide suchen, vergleichen den Code und bestätigen. */
async function nearbySheet(ctx) {
  const { m, platform: { native: { radio } } } = ctx, was = m.settings.near;
  try { if (!await radio.permit()) return toast('Dafür braucht Accanto Bluetooth. Schalte es ein und erlaube es.'); if (!was) await m.setSettings({ near: true }); } catch (e) { return toast(e.message); }
  let paired = false;
  const list = h('div', { class: 'stack' });
  const draw = () => {
    const found = m.nearby();
    list.replaceChildren(...found.map(p => h('div', { class: 'near-card' }, h('strong', {}, p.name || 'Ohne Namen'), h('span', { class: 'near-code' }, `${p.code.slice(0, 3)} ${p.code.slice(3)}`),
      p.mine ? h('p', { class: 'muted small' }, p.theirs ? 'Ihr werdet verbunden …' : 'Warte auf die Bestätigung auf dem anderen Handy …')
        : h('button', { class: 'btn primary wide', onclick: guard(() => m.confirmNearby(p.link)) }, 'Der Code stimmt überein'))),
    ...(m.crowded ? [h('p', { class: 'danger small', role: 'alert' }, 'Hier versuchen sehr viele Geräte, sich zu verbinden. Vielleicht stört jemand absichtlich. Schließ die Suche und versucht es woanders noch einmal.')]
      : found.length ? [] : [h('p', { class: 'muted searching', role: 'status' }, 'Suche läuft …')]));
  };
  const change = ({ detail: { type, conv } }) => { if (type === 'nearby') draw(); if (type === 'paired') { paired = true; s.close(); ctx.go(`chat/${conv}`, { replace: true }); toast(`${m.displayName(conv)} ist jetzt dein Kontakt${was ? '' : '. Chatten über Bluetooth ist jetzt an.'}`); } };
  const s = sheet(h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Lies den Code auf beiden Handys vor. Nur wenn er gleich ist, seid ihr direkt miteinander verbunden.'), list),
    { title: 'In der Nähe', onclose: () => { m.removeEventListener('change', change); m.searchNearby(false); if (!was && !paired) m.setSettings({ near: false }).catch(() => {}); } });
  m.addEventListener('change', change); m.searchNearby(true); draw();
}

function scanSheet(platform, found) {
  const abort = new AbortController(), video = h('video', { class: 'scanner', 'aria-label': 'Kamerabild' }), hint = h('p', { class: 'muted small' }, 'Halte die Kamera auf den Code.');
  const s = sheet(h('div', { class: 'stack' }, video, hint), { title: 'Code scannen', onclose: () => abort.abort() });
  (async () => {
    while (!abort.signal.aborted) {
      try { const text = await platform.scan(video, abort.signal); found(text); s.close(); return; } catch (e) {
        if (abort.signal.aborted) return;
        hint.textContent = e.message;
        if (e.cause) return; // Kamera nicht verfügbar; sonst war es nur ein fremder Code
        await new Promise(r => setTimeout(r, 1500));
      }
    }
  })();
}

/** Der Name im Link ist nicht bestätigt: erst zeigen, dann annehmen. */
function confirm(root, ctx) {
  const { m, go } = ctx;
  const say = (title, text, ...actions) => root.append(topBar(ctx, 'Einladung'), page(h('div', { class: 'empty' }, h('h2', {}, title), h('p', {}, text), actions)));
  let invite;
  try { invite = decodeInvite(location.hash); } catch (e) { return void say('Diese Einladung passt nicht', e.message, h('a', { class: 'btn', href: '#/add' }, 'Anders hinzufügen')); }
  const { pubkey } = invite, name = invite.name.trim().slice(0, 60), status = m.contact(pubkey)?.status;
  if (pubkey === m.me.pubkey) return void say('Das ist deine eigene Einladung', 'Schick den Link jemand anderem. Wer ihn öffnet, kann dir schreiben.', h('a', { class: 'btn', href: '#/add' }, 'Meine Einladung zeigen'));
  const field = h('input', { class: 'input', maxLength: 60, autocomplete: 'off', value: m.contact(pubkey)?.name ?? '', placeholder: name || 'Name' });
  root.append(topBar(ctx, 'Einladung'), page(h('form', { class: 'stack person', onsubmit: guard(async () => { await m.join(invite, field.value); go(`chat/${pubkey}`, { replace: true }); }) },
    avatar(pubkey, name || '?'), h('h2', {}, status === 'contact' ? `${m.displayName(pubkey)} ist schon dabei` : `Einladung von ${name || 'jemandem'} annehmen?`),
    status === 'blocked' && h('p', { class: 'danger small' }, 'Du hast diese Person blockiert. Annehmen hebt das auf.'),
    status === 'contact' && h('p', { class: 'muted small' }, 'Ihr könnt euch schon schreiben. Hat die Person dich entfernt oder neu angefangen, verbindet euch diese Einladung wieder.'),
    h('label', { class: 'field' }, h('span', {}, 'Name bei dir (freiwillig)'), field),
    h('button', { class: 'btn primary wide' }, status === 'contact' ? 'Neu verbinden' : 'Annehmen und schreiben'),
    status === 'contact' && h('button', { type: 'button', class: 'btn wide', onclick: () => go(`chat/${pubkey}`, { replace: true }) }, 'Nur zum Chat'),
    h('p', { class: 'muted small' }, 'Die Person erfährt dabei deinen Namen. Nimm nur Einladungen an, die du direkt von ihr hast.'))));
}
