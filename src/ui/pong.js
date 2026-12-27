// Pong: das Spielfeld. Regeln in games/pong.js, das Gespräch der beiden Geräte in core/match.js; hier wird gezeichnet, gesteuert und angesagt.
import { BALL, PADDLE, WIDE } from '../games/pong.js';
import { avatar, confirmSheet, gameStatus, h, icon, iconBtn, menuSheet, points, toast } from './dom.js';
import { t } from './lang.js';
import { guard } from './parts.js';

const THUMB = 64, HEAD = 30, KEY = .0013, FRESH = 600; // THUMB: Platz unter dem eigenen Schläger, damit der Daumen ihn nicht verdeckt
const still = matchMedia('(prefers-reduced-motion: reduce)'), touch = matchMedia('(hover: none) and (pointer: coarse)');
let current = null;
/** Läuft hier gerade eine Partie? Dann bleibt die Seite wach. */
export const onField = () => !!current?.playing;

const unplayed = g => g.engine.live && !g.over && !g.moves.length;
/** Partie, in der man sich trifft: die eben erst verabredete, sonst eine neue → id */
export async function meet(m, conv) {
  const open = m.plays().find(g => g.conv === conv && unplayed(g) && (m.awaits(g.id) || Date.now() / 1000 - m.message(g.id).ts < FRESH));
  return open?.id ?? (await m.invitePlay(conv, 'pong')).id;
}

export function render(root, { id }, ctx) {
  const { m } = ctx, canvas = h('canvas', { class: 'pong-field', 'aria-hidden': 'true' }), pen = canvas.getContext('2d');
  const inks = ['me', 'foe', 'ball', 'line'].map(x => h('i', { class: `ink-${x}`, 'aria-hidden': 'true' }));
  const score = h('div', { class: 'pong-score', 'aria-hidden': 'true' }), said = h('p', { class: 'visually-hidden', role: 'status' }), over = h('div', { class: 'pong-over' });
  const stage = h('div', { class: 'pong-stage', role: 'group', 'aria-label': t('Pong-Spielfeld') }, canvas, over, ...inks), bar = h('div');
  root.append(bar, h('div', { class: 'pong-page' }, score, stage, said));
  let match = null, frame = 0, dead = false, colors = {}, wide = 0, high = 0, shown = '', lastK = -1, trail = [], flash = -1e9, last = 0;
  const keys = new Set(), name = () => m.displayName(m.game(id)?.conv).split(' ')[0];

  // --- Hinein und hinaus ---
  function enter() {
    if (document.hidden) return void match?.look(false);
    match = m.openMatch(id) ?? (match?.phase === 'fertig' ? match : null); current = match;
    match?.look(true); go();
  }
  const leave = () => { match?.look(false); };
  /** Beide sollen wissen, dass es vorbei ist; danach zurück zum Chat */
  const stop = move => guard(async () => {
    const g = m.game(id);
    if (move) await m.playMove(id, move); else match?.quit();
    ctx.go(`chat/${g.conv}`, { replace: true });
  });
  const again = guard(async () => { const g = m.game(id); ctx.go(`game/${await meet(m, g.conv)}`, { replace: true }); });
  const resign = async () => { if (await confirmSheet({ title: t('Partie aufgeben?'), text: t('Damit gewinnt die andere Person.'), ok: t('Aufgeben'), danger: true })) stop('aufgeben')(); };
  function head() {
    const g = m.game(id), title = t('Pong');
    bar.replaceChildren(h('header', { class: 'bar' }, iconBtn('back', t('Zurück'), ctx.back), h('div', { class: 'title' }, h('h1', { class: 'ellipsis' }, title), g && h('div', { class: 'small muted ellipsis' }, t('mit {name}', { name: m.displayName(g.conv) }))),
      g && iconBtn('more', t('Mehr'), () => menuSheet([{ icon: 'reply', label: t('Zum Chat'), run: () => ctx.go(`chat/${g.conv}`) },
        !m.game(id)?.over && (match?.playing ? { icon: 'close', label: t('Aufgeben'), danger: true, run: resign } : { icon: 'close', label: t('Einladung zurückziehen'), danger: true, run: stop('absage') })], { title }))));
  }

  // --- Text über dem Feld ---
  function layer() {
    const g = m.game(id), v = match?.view();
    if (!g) return ['weg', () => [h('p', {}, t('Dieses Spiel gibt es hier nicht mehr.'))]];
    if (!document.hidden) m.markSeen(id);
    const who = name(), mine = g.over ? g.over.score && points(g.over.score, g.me) : v?.phase === 'fertig' && points(v.score, 0), next = m.plays().find(x => x.conv === g.conv && unplayed(x) && x.id !== id && !m.message(x.id).mine);
    if (g.over || v?.phase === 'fertig') return [`fertig ${g.over?.winner} ${mine} ${next?.id}`, () => [
      mine && h('p', { class: 'pong-result' }, mine), h('h2', {}, g.over ? g.over.winner === null ? t(g.over.reason) : g.over.winner === g.me ? t('Du hast gewonnen') : t('{name} hat gewonnen', { name: who }) : v.score[0] > v.score[1] ? t('Du hast gewonnen') : t('{name} hat gewonnen', { name: who })),
      g.over?.reason === 'aufgegeben' && h('p', { class: 'muted' }, t('aufgegeben')),
      next && h('p', { class: 'muted' }, t('{name} möchte noch eine Partie.', { name: who })), h('button', { class: 'btn primary', onclick: again }, next ? t('Mitspielen') : t('Noch eine Partie')), chat(g)]];
    if (g.state.score) return [`offen ${g.turn}`, () => [h('p', { class: 'pong-result' }, points(g.state.score, g.me)), h('p', {}, gameStatus(m, g)),
      g.turn ? h('div', { class: 'pong-ask' }, h('button', { class: 'btn primary', onclick: guard(() => m.playMove(id, `ergebnis ${g.state.score.join(':')}`)) }, t('Stimmt')), h('button', { class: 'btn', onclick: guard(() => m.playMove(id, 'anders')) }, t('Stimmt nicht'))) : chat(g)]];
    if (!v) return ['zu', () => [h('p', {}, t('Spielen könnt ihr, sobald ihr Kontakte seid.'))]];
    if (v.phase === 'woanders') return ['woanders', () => [h('p', {}, t('Du bist gerade mit einem anderen Gerät auf dem Spielfeld.'))]];
    if (v.phase === 'warten') return [`warten ${v.here} ${v.note}`, () => [
      v.note && h('p', {}, v.note === 'ende' ? t('{name} hat die Partie beendet. Sie zählt nicht.', { name: who }) : t('Die Verbindung war zu lange weg. Die Partie zählt nicht.')),
      h('div', { class: 'pong-who' }, place(m.me.pubkey, t('Du'), true), place(g.conv, who, v.here)),
      h('p', { class: 'muted' }, v.here ? t('Gleich geht es los.') : t('Es geht los, sobald ihr beide hier seid.')), !v.here && chat(g), h('p', { class: 'muted small' }, touch.matches ? t('Zieh den Schläger mit dem Finger.') : t('Zieh den Schläger mit der Maus oder nimm die Pfeiltasten.'))]];
    if (v.count) return [`zahl ${v.count}`, () => [h('p', { class: 'pong-count' }, String(v.count))]];
    if (v.paused) return [`pause ${v.left}`, () => [h('h2', {}, t('Angehalten')), h('p', { role: 'none' }, t('{name} ist gerade weg. Noch {n} s, dann endet die Partie ohne Wertung.', { name: who, n: v.left })), h('button', { class: 'btn', onclick: stop() }, t('Beenden, ohne Wertung'))]];
    return ['', () => []];
  }
  const chat = g => h('button', { class: 'btn', onclick: () => ctx.go(`chat/${g.conv}`) }, t('Zum Chat'));
  const place = (who, label, here) => h('div', { class: here ? 'here' : '' }, avatar(who, m.displayName(who)), h('b', { class: 'ellipsis' }, label), h('span', { class: 'small' }, here && icon('check'), here ? t('schon da') : t('noch nicht da')));
  let told = '';
  const tell = text => { if (text !== told) { told = text; said.textContent = text; } };
  function overlay() {
    const v = match?.view(), [sig, build] = layer(), kind = sig.split(' ')[0];
    const sum = v && ['spiel', 'fertig'].includes(v.phase) ? `${v.score}` : '';
    if (score.dataset.sum !== sum) { score.dataset.sum = sum; score.replaceChildren(...sum ? [h('span', { class: 'ellipsis' }, t('Du')), h('b', { class: 'mine' }, v.score[0]), h('i', {}), h('b', { class: 'theirs' }, v.score[1]), h('span', { class: 'ellipsis' }, name())] : []); }
    if (sig === shown) return;
    const before = shown.split(' ')[0]; shown = sig;
    if (kind === 'pause' && before === 'pause') { over.querySelector('p')?.replaceWith(build()[1]); return; } // nur die Sekunden
    over.className = `pong-over ${kind}`; over.replaceChildren(...build().filter(Boolean));
    if (kind !== before) { head(); if (kind === 'pause') tell(t('Angehalten')); else if (['fertig', 'offen', 'warten', 'woanders', 'zu', 'weg'].includes(kind)) tell([...over.querySelectorAll('h2, p')].map(x => x.textContent).join(' ')); }
    if (kind === 'fertig') over.querySelector('button')?.focus({ preventScroll: true });
  }

  // --- Zeichnen ---
  function tune() { colors = Object.fromEntries(inks.map(el => [el.className.slice(4), getComputedStyle(el).color])); }
  function fit() {
    const r = stage.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 3);
    wide = r.width; high = r.height; canvas.width = Math.round(wide * dpr); canvas.height = Math.round(high * dpr); pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    tune(); draw(performance.now());
  }
  const plate = (x, y, color, glow) => { const w = PADDLE / WIDE * wide; pen.fillStyle = color; pen.beginPath(); pen.roundRect(x * wide - w / 2, y - 6 - glow, w, 12 + glow * 2, 6 + glow); pen.fill(); };
  function draw(now) {
    pen.clearRect(0, 0, wide, high);
    const v = match?.view();
    if (!v || !wide) return;
    const low = high - THUMB, r = Math.max(7, BALL / WIDE * wide), y = at => low - 6 - r - at * (low - HEAD - 12 - 2 * r);
    const busy = ['spiel', 'fertig'].includes(v.phase), ball = (x, at, size, alpha) => { pen.globalAlpha = alpha; pen.beginPath(); pen.arc(x * wide, y(at), size, 0, 7); pen.fill(); pen.globalAlpha = 1; };
    if (busy) { pen.strokeStyle = colors.line; pen.lineWidth = 2; pen.lineCap = 'round'; pen.setLineDash([2, 10]); pen.beginPath(); pen.moveTo(12, (low + HEAD) / 2); pen.lineTo(wide - 12, (low + HEAD) / 2); pen.stroke(); pen.setLineDash([]); }
    const lit = !still.matches && now - flash < 160 ? 1 - (now - flash) / 160 : 0;
    if (busy || v.here) plate(v.foe, HEAD, colors.foe, 0);
    plate(v.paddle, low, colors.me, lit * 2);
    pen.fillStyle = colors.ball;
    if (v.ball) {
      if (!still.matches) { trail.push([v.ball.x, v.ball.y]); if (trail.length > 7) trail.shift(); if (!v.ball.waits) trail.forEach(([x, at], i) => ball(x, at, r * (.4 + i * .07), .05 + i * .025)); }
      ball(v.ball.x, v.ball.y, r, 1);
    }
    if (v.ghost) ball(v.ghost.x, v.ghost.y, r, still.matches ? 0 : 1 - v.ghost.fade);
    return v;
  }
  function loop(now) {
    frame = 0;
    if (dead) return;
    const gap = Math.min(50, now - last); last = now;
    if (keys.size && match) match.push(((keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0)) * KEY * gap);
    match?.tick();
    const v = draw(now); overlay();
    if (match?.playing || v?.ghost) go();
  }
  function go() { if (!frame && !dead && !document.hidden) frame = requestAnimationFrame(loop); }

  // --- Steuern ---
  const point = e => { if (!e.isPrimary || e.target.closest?.('button')) return; const r = stage.getBoundingClientRect(); match?.aim((e.clientX - r.left) / r.width); go(); };
  stage.addEventListener('pointerdown', point); stage.addEventListener('pointermove', point);
  const key = e => { const side = { ArrowLeft: 'left', ArrowRight: 'right', a: 'left', d: 'right' }[e.key]; if (!side || document.querySelector('dialog[open]') || e.target.matches?.('input, textarea')) return; e.preventDefault(); e.type === 'keydown' ? keys.add(side) : keys.delete(side); go(); };
  const loose = () => keys.clear();
  document.addEventListener('keydown', key); document.addEventListener('keyup', key); window.addEventListener('blur', loose);

  // --- Ereignisse ---
  function onChange({ detail: { type, id: of, what, message } }) {
    if (type === 'match' && of === id) {
      const v = match?.view(), mineLast = match && match.rally.k !== lastK && match.rally.k % 2 === match.seat; lastK = match?.rally.k ?? -1;
      if (what === 'schlag' && mineLast && match.rally.k) { flash = performance.now(); if (!still.matches) navigator.vibrate?.(8); }
      if (what === 'beginn') { trail = []; tell(t('Es geht los.')); }
      if (what === 'punkt') { trail = []; tell(t('Du {mine}, {name} {theirs}', { mine: v.score[0], theirs: v.score[1], name: name() })); if (mineLast && !still.matches) navigator.vibrate?.(30); }
      go();
    } else if ((type === 'message' && (message.id === id || message.type === 'game')) || ['contacts', 'conversations', 'field'].includes(type)) { if (type === 'message' && !match?.playing && m.game(id)?.moves.length && match?.phase !== 'fertig') { match = null; current = null; } go(); }
  }
  const onSeen = () => enter(), look = new MutationObserver(tune), scheme = matchMedia('(prefers-color-scheme: dark)');
  m.addEventListener('change', onChange); document.addEventListener('visibilitychange', onSeen); window.addEventListener('pagehide', leave); scheme.addEventListener('change', tune);
  look.observe(document.documentElement, { attributes: true });
  const sizes = new ResizeObserver(fit); sizes.observe(stage);
  head(); enter(); overlay();
  return () => {
    dead = true; cancelAnimationFrame(frame); leave(); sizes.disconnect(); look.disconnect(); scheme.removeEventListener('change', tune);
    m.removeEventListener('change', onChange); document.removeEventListener('visibilitychange', onSeen); window.removeEventListener('pagehide', leave);
    document.removeEventListener('keydown', key); document.removeEventListener('keyup', key); window.removeEventListener('blur', loose);
  };
}
