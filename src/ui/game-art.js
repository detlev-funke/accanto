// Small pictures of the games for cards and lists, drawn by hand. Colours are in css/game.css: a main colour, b gold, c light, d lines, s shadow.
const SVG = 'http://www.w3.org/2000/svg';
const round = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const box = (x, y, w, h) => `M${x} ${y}h${w}v${h}h${-w}z`;
const board = Array.from({ length: 16 }, (_, i) => (i % 8 + (i >> 3)) % 2 ? '' : box((i % 8) * 15, 42 + (i >> 3) * 15, 15, 15)).join('');
/** A piece seen from above at an angle */
const stone = (cls, x, y) => [[`${cls} dim`, `M${x - 15} ${y}v7a15 7 0 0 0 30 0v-7z`], [cls, `M${x - 15} ${y}a15 7 0 1 0 30 0a15 7 0 1 0 -30 0z`], ['line', `M${x - 9} ${y}a9 4 0 1 0 18 0a9 4 0 1 0 -18 0z`]];

/** Board with holes: the circles run the other way round and therefore stay clear. */
const holes = (x, y, n) => Array.from({ length: n }, (_, i) => round(x + (i % 6) * 18, y + Math.floor(i / 6) * 18, 7)).join('');

const ART = {
  talk: [['a', 'M22 10h46a8 8 0 0 1 8 8v20a8 8 0 0 1-8 8H42L30 56V46h-8a8 8 0 0 1-8-8V18a8 8 0 0 1 8-8z'], ['b', 'M82 24h16a8 8 0 0 1 8 8v18a8 8 0 0 1-8 8h-4v9L83 58H60a8 8 0 0 1-8-8h16a14 14 0 0 0 14-14z'], ['c mark', `${round(45, 39, 2.6)}M36 23a9 9 0 1 1 12.500 8.300c-1.200.6-1.500 1.100-1.500 2.700h-4c0-3.300 1-5 3.600-6.200A5 5 0 1 0 40 23z`]],
  pong: [['d', 'M60 8v8M60 22v8M60 36v8M60 50v8M60 64v4'], ['a', 'M12 16h4a3 3 0 0 1 3 3v20a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3V19a3 3 0 0 1 3-3z'], ['b', 'M104 32h4a3 3 0 0 1 3 3v20a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3V35a3 3 0 0 1 3-3z'],
    ['c faint', round(38, 27, 3.5)], ['c dim', round(52, 32, 4.5)], ['c', round(70, 38, 6.5)]],
  chess: [['c dim', box(0, 42, 120, 30)], ['a dim', board], ['a', 'M27 58c0-13 11-15 11-26l-11 7-7-8L36 12l2-7 6 6c15 3 21 20 19 43l2 4v5H23v-5z'], ['b', 'M88 23a8 8 0 0 1 5 14.500c4 3 6 9 7 15.500h4v8H72v-8h4c1-6.500 3-12.500 7-15.500A8 8 0 0 1 88 23z']],
  dame: [['c dim', box(0, 42, 120, 30)], ['a dim', board], ...stone('a', 36, 50), ...stone('a', 36, 42), ...stone('b', 84, 52)],
  ships: [['d', 'M88 10v22M77 21h22'], ['d', round(88, 21, 8)], ['a', 'M16 46h64l-9 14H26z'], ['a dim', 'M30 45V34h12V22h10v12h14v11z'], ['b', 'M52 22v-9h11v5H54v4z'], ['wave', 'M0 60c8-6 14-6 20 0s14 6 20 0 14-6 20 0 14 6 20 0 14-6 20 0 14 6 20 0v12H0z'], ['wave', 'M0 66c8-5 14-5 20 0s14 5 20 0 14-5 20 0 14 5 20 0 14-5 20 0 14 5 20 0v6H0z']],
  vier: [['b', round(69, 7, 7)], ['a dim', `M10 18h100a5 5 0 0 1 5 5v49H5V23a5 5 0 0 1 5-5z${holes(15, 28, 18)}`], ['a', [[33, 46], [51, 46], [87, 46], [15, 64], [69, 64]].map(([x, y]) => round(x, y, 7)).join('')], ['b', [[51, 28], [69, 46], [33, 64], [51, 64], [87, 64]].map(([x, y]) => round(x, y, 7)).join('')],
    ['line', [[33, 46], [51, 46], [87, 46], [15, 64], [69, 64]].map(([x, y]) => round(x, y, 3.5)).join('')]],
  ttt: [['d', 'M50 8v56M70 8v56M32 27h56M32 45h56'], ['b line3', 'M36 12l9 9M45 12l-9 9M55.500 31.500l9 9M64.500 31.500l-9 9M75 50l9 9M84 50l-9 9'], ['a line3', `${round(80, 17, 5)}${round(41, 54, 5)}`]],
};
export function gameArt(id) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 120 72'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('preserveAspectRatio', id === 'pong' ? 'xMidYMid meet' : 'xMidYMid slice');
  for (const [cls, d] of ART[id] ?? []) { const p = document.createElementNS(SVG, 'path'); p.setAttribute('class', cls); p.setAttribute('d', d); svg.append(p); }
  return svg;
}
