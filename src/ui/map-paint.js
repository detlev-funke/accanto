// Eine Kachel in Flächen, Linien und Beschriftungen zerlegen und zeichnen. Farben kommen aus css/map.css.
import { lang } from './lang.js';

export const COLORS = ['land', 'built', 'grass', 'wood', 'sand', 'ice', 'water', 'house', 'house-line', 'road', 'edge', 'main', 'main-edge', 'motor', 'motor-edge', 'thin', 'main-thin', 'motor-thin', 'path', 'rail', 'border', 'text', 'soft', 'halo', 'water-text', 'green-text', 'stop', 'grid'];
const NAMES = () => ['class', 'subclass', 'rank', 'name', `name:${lang()}`, 'name:latin'];
/** Was aus einer Kachel gebraucht wird */
export const wanted = () => ({
  landcover: ['class'], landuse: ['class'], park: [...NAMES()], water: ['class'], waterway: NAMES(), aeroway: ['class'], building: ['name'], boundary: ['admin_level', 'maritime'],
  transportation: ['class', 'subclass', 'brunnel', 'service', 'layer', 'level', 'indoor'], transportation_name: [...NAMES(), 'ref'], place: [...NAMES(), 'capital'], water_name: NAMES(), poi: NAMES(), mountain_peak: [...NAMES(), 'ele'], aerodrome_label: NAMES(), housenumber: ['housenumber'],
});

// --- Straßen: Breite in Bildpunkten bei bestimmtem Zoom, dazwischen gleitend ---
const WIDTH = {
  motorway: [[5, .8], [8, 1.7], [11, 3], [14, 6], [16, 14], [18, 32]], trunk: [[6, .7], [9, 1.5], [12, 2.8], [14, 5], [16, 12], [18, 28]], primary: [[8, .8], [11, 1.8], [14, 4.4], [16, 11], [18, 27]],
  secondary: [[9, .7], [12, 1.6], [14, 3.8], [16, 10], [18, 25]], tertiary: [[11, .7], [13, 1.6], [14, 3], [16, 9], [18, 23]], minor: [[12, .6], [14, 2], [16, 7.5], [18, 20]], service: [[14, .8], [16, 3.4], [18, 10]], walk: [[14, .8], [16, 3.4], [18, 10]],
};
const ORDER = ['service', 'walk', 'minor', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'], MAIN = new Set(['primary', 'secondary', 'trunk']);
export function width(stops, zoom) {
  if (zoom < stops[0][0]) return 0;
  const i = stops.findIndex(s => s[0] > zoom);
  if (i < 0) return stops.at(-1)[1] * 2 ** (zoom - stops.at(-1)[0]);
  const [[a, v], [b, w]] = [stops[i - 1], stops[i]];
  return v * (w / v) ** ((zoom - a) / (b - a));
}
const COVER = { grass: 'grass', wood: 'wood', sand: 'sand', ice: 'ice', wetland: 'grass' };
const USE = { residential: 'built', suburb: 'built', neighbourhood: 'built', quarter: 'built', commercial: 'built', retail: 'built', industrial: 'built', railway: 'built', cemetery: 'grass', pitch: 'grass', playground: 'grass', zoo: 'grass', stadium: 'grass', track: 'grass' };

const name = p => { const n = p[`name:${lang()}`] ?? (/^(uk|ru|bg|el|ar|he|fa|ja|ko|zh)/.test(lang()) ? p.name : p['name:latin'] ?? p.name); return typeof n === 'string' ? n.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 60) : ''; };
/** Kleiner ist wichtiger. [ab Zoom, bis Zoom, Schriftgröße, Vorrang] */
const PLACE = { continent: [0, 2.5, 13, 0], country: [2, 7, 13, 1], state: [5.5, 8, 11, 60], province: [6, 8.5, 11, 65], city: [4, 14.5, 14, 5], town: [8, 15.5, 13, 30], village: [10.5, 16.5, 12, 45], hamlet: [13, 17.5, 11.5, 60], borough: [11, 14.5, 12, 48], suburb: [11.3, 15.5, 12, 50], quarter: [13, 16.5, 11.5, 58], neighbourhood: [14.5, 17, 11, 64], island: [11, 17, 11.5, 62] };
const POI = { railway: [13, 20], hospital: [14.5, 25], airport: [11, 15], stadium: [14.5, 40], castle: [14.5, 40], museum: [15.5, 45], theatre: [16, 48], town_hall: [15.8, 46], college: [15.5, 47], attraction: [15.5, 44], zoo: [14.5, 41], park: [15, 50], cemetery: [15.8, 56], library: [16.3, 55], school: [16.3, 58], place_of_worship: [16, 54], swimming: [15.8, 52], campsite: [14.5, 42], music: [16.5, 57], cinema: [16.3, 54], harbor: [14.5, 43], ferry_terminal: [14, 35], bus: [16.6, 59], police: [16.3, 57], pharmacy: [16.8, 60], beer: [16.8, 61], bar: [16.8, 62], restaurant: [17, 63], cafe: [17, 63], grocery: [16.8, 60], lodging: [16.8, 62], fast_food: [17.3, 65], shop: [17.6, 70] };
const STOPS = { station: 13, halt: 13.5, subway: 14.5, tram_stop: 16.3 };

/** Gerade genug für Schrift: Stücke, die von ihrer Sehne kaum abweichen. [x0, y0, x1, y1] in Kachelbreiten */
function straight(line, extent) {
  const runs = [], n = line.length / 2, at = i => [line[2 * i], line[2 * i + 1]], slack = extent / 400;
  for (let i = 0; i < n - 1;) {
    let j = i + 1;
    for (; j + 1 < n; j++) {
      const [ax, ay] = at(i), [bx, by] = at(j + 1), len = Math.hypot(bx - ax, by - ay);
      if (len < Math.hypot(at(j)[0] - ax, at(j)[1] - ay)) break;
      let bent = false;
      for (let k = Math.max(i + 1, j - 12); k <= j && !bent; k++) bent = Math.abs((bx - ax) * (ay - at(k)[1]) - (ax - at(k)[0]) * (by - ay)) > slack * len;
      if (bent) break;
    }
    const [ax, ay] = at(i), [bx, by] = at(j);
    if (Math.hypot(bx - ax, by - ay) > extent / 90) runs.push([ax / extent, ay / extent, bx / extent, by / extent]);
    i = j;
  }
  return runs.sort((a, b) => Math.hypot(b[2] - b[0], b[3] - b[1]) - Math.hypot(a[2] - a[0], a[3] - a[1])).slice(0, 6);
}

/** Gelesene Kachel → { paths: { schlüssel: Path2D }, labels } */
export function prepare(tile) {
  const paths = {}, labels = [], layer = id => tile[id]?.features ?? [];
  const add = (key, f, extent) => {
    const path = paths[key] ??= new Path2D(), s = 1 / extent;
    for (const l of f.lines) {
      if (l.length < 4) continue;
      path.moveTo(l[0] * s, l[1] * s);
      for (let i = 2; i < l.length; i += 2) path.lineTo(l[i] * s, l[i + 1] * s);
      if (f.type === 3) path.closePath();
    }
  };
  const all = (id, pick) => { for (const f of layer(id)) { const key = pick(f); if (key) add(key, f, tile[id].extent); } };
  all('landcover', f => f.type === 3 && COVER[f.props.class]); all('landuse', f => f.type === 3 && USE[f.props.class] && (USE[f.props.class] === 'built' ? 'built' : 'green'));
  all('water', f => f.type === 3 && f.props.class !== 'swimming_pool' && 'water'); all('waterway', f => f.type === 2 && (['river', 'canal'].includes(f.props.class) ? 'river' : 'stream'));
  all('building', f => f.type === 3 && 'house'); all('aeroway', f => f.type === 3 ? 'apron' : f.type === 2 && (f.props.class === 'runway' ? 'runway' : 'taxiway'));
  all('boundary', f => f.type === 2 && !f.props.maritime && (f.props.admin_level <= 2 ? 'country' : f.props.admin_level <= 4 && 'state'));
  all('transportation', ({ type, props: { class: c = '', subclass: s, brunnel: b, service, layer: deep, level, indoor } }) => {
    const inside = indoor || deep < 0 || /^-/.test(level) || b === 'tunnel'; // Passagen und Bahnsteige unter der Erde
    if (type === 3) return !inside && (s === 'pedestrian' || s === 'platform' || c === 'pier') && 'square';
    if (type !== 2 || c.endsWith('_construction') || s === 'corridor') return null;
    if (c === 'rail' || c === 'transit') return b === 'tunnel' ? null : s === 'tram' ? 'tram' : service ? 'siding' : 'rail';
    if (c === 'path' && s !== 'pedestrian' || c === 'track' || c === 'pier') return !inside && (s === 'steps' ? 'steps' : 'path');
    if (c === 'ferry') return 'ferry';
    const road = c === 'path' ? 'walk' : c === 'busway' || c === 'raceway' ? 'service' : c;
    return WIDTH[road] && `${road} ${b === 'tunnel' ? 'tunnel' : b === 'bridge' ? 'bridge' : ''}`.trim();
  });

  const spot = (id, use) => { const e = tile[id]?.extent; for (const f of layer(id)) if (f.type === 1) { const l = use(f.props, name(f.props)); if (l?.text) labels.push({ x: f.lines[0][0] / e, y: f.lines[0][1] / e, ...l }); } };
  const along = (id, use) => { const e = tile[id]?.extent; for (const f of layer(id)) if (f.type === 2) { const l = use(f.props, name(f.props)); if (l?.text) for (const line of f.lines) for (const run of straight(line, e)) labels.push({ run, ...l }); } };
  spot('place', (p, text) => { const k = PLACE[p.class]; if (!k) return; const r = Math.min(p.rank ?? 20, 25), big = p.class === 'city';
    return { text, kind: 'place', from: big ? Math.max(3, 2 + r * .45) : p.class === 'country' ? 2 + r * .35 : p.class === 'town' ? k[0] + Math.max(0, r - 8) * .12 : k[0], to: k[1], size: k[2] + (big ? Math.max(0, 6 - r) : 0), rank: k[3] + r / 3, strong: ['city', 'town', 'country'].includes(p.class), caps: ['state', 'province', 'borough', 'suburb', 'quarter', 'neighbourhood'].includes(p.class) }; });
  spot('water_name', (p, text) => ({ text, kind: 'water', from: p.class === 'ocean' ? 0 : p.class === 'sea' ? 4 : 12.5, to: 24, size: 12, rank: p.class === 'lake' ? 62 : 40 }));
  spot('park', (p, text) => ({ text, kind: 'green', from: 11.5, to: 14.5, size: 11, rank: 68 + (p.rank ?? 9) / 4 }));
  spot('mountain_peak', (p, text) => ({ text: p.ele ? `${text} ${Math.round(p.ele)}\u00a0m`.trim() : text, kind: 'soft', from: 12.5, to: 24, size: 11, rank: 55 + (p.rank ?? 9) / 3, dot: 'soft' }));
  spot('aerodrome_label', (p, text) => ({ text, kind: 'stop', from: p.class === 'international' ? 9.5 : 12, to: 24, size: 11.5, rank: 22, dot: 'stop' }));
  spot('poi', (p, text) => { const k = p.class === 'hospital' && p.subclass !== 'hospital' ? POI.pharmacy : POI[p.class]; if (!k) return; const train = p.class === 'railway', green = ['park', 'cemetery', 'zoo'].includes(p.class);
    const from = train ? STOPS[p.subclass] : k[0] + (k[1] > 44 ? Math.min(1.2, Math.max(0, (p.rank ?? 9) - 4) * .05) : 0);
    return from && { text, kind: train || p.class === 'airport' ? 'stop' : green ? 'green' : 'soft', from, to: 24, size: 11, rank: k[1] + Math.min(p.rank ?? 9, 60) / 10 + (p.subclass === 'station' ? -5 : 0), dot: train ? 'stop' : green ? 'green-text' : 'soft' }; });
  spot('housenumber', p => ({ text: String(p.housenumber ?? '').slice(0, 8), kind: 'soft', from: 17.4, to: 24, size: 10, rank: 95 }));
  along('waterway', (p, text) => ({ text, kind: 'water', from: p.class === 'river' ? 11 : 14, to: 24, size: 11.5, rank: p.class === 'river' ? 51 : 72 }));
  along('transportation_name', (p, text) => { const i = ORDER.indexOf(p.class === 'path' || p.class === 'track' ? 'walk' : p.class); if (i >= 0) return { text, kind: 'street', from: i > 3 ? 14 : i > 1 ? 14.7 : 15.8, to: 24, size: i > 3 ? 12 : 11.5, rank: 49 - i + (i < 2 ? 12 : 0) }; });
  // Nummern der großen Straßen, waagerecht auf einem Schild
  for (const f of layer('transportation_name')) if (f.type === 2 && ['motorway', 'trunk'].includes(f.props.class) && /^[^;]{1,7}$/.test(f.props.ref ?? '')) {
    const l = f.lines[0], i = 2 * Math.floor(l.length / 4), e = tile.transportation_name.extent;
    labels.push({ x: l[i] / e, y: l[i + 1] / e, text: f.props.ref, kind: 'sign', from: 8, to: 16, size: 10.5, rank: 33, motor: f.props.class === 'motorway' });
  }
  return { paths, labels };
}

/** Zeichnet Flächen und Linien; ctx rechnet schon in Kachelbreiten, unit: Bildpunkte je Kachelbreite. */
export function paint(ctx, { paths }, zoom, unit, c) {
  const fill = (key, color) => { if (paths[key]) { ctx.fillStyle = c[color]; ctx.fill(paths[key]); } };
  const line = (key, color, px, dash) => { if (!paths[key] || !(px > 0)) return; ctx.strokeStyle = c[color]; ctx.lineWidth = px / unit; ctx.setLineDash(dash ? dash.map(d => d / unit) : []); ctx.stroke(paths[key]); };
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  fill('built', 'built'); fill('grass', 'grass'); fill('green', 'grass'); fill('wood', 'wood'); fill('sand', 'sand'); fill('ice', 'ice');
  line('stream', 'water', zoom < 12 ? 0 : Math.min(6, .7 * 1.6 ** (zoom - 13))); line('river', 'water', zoom < 7 ? .6 : Math.min(18, .8 * 1.35 ** (zoom - 8))); fill('water', 'water');
  fill('apron', 'built'); line('runway', 'edge', 2 * 2 ** (zoom - 12)); line('taxiway', 'edge', zoom < 12 ? 0 : .6 * 2 ** (zoom - 12)); fill('square', 'road');
  if (zoom >= 13.5) { fill('house', 'house'); if (zoom >= 15) line('house', 'house-line', .8); }
  line('ferry', 'water-text', zoom < 8 ? 0 : 1, [2, 5]);
  ctx.lineCap = 'butt';
  if (zoom >= 13.5) line('path', 'path', Math.min(2.4, .8 * 1.3 ** (zoom - 14)), zoom < 16 ? [3, 2.5] : [5, 3]);
  if (zoom >= 15) line('steps', 'path', Math.min(8, 2 * 1.5 ** (zoom - 15)), [1.5, 1.5]);
  const roads = level => {
    ctx.lineCap = level ? 'butt' : 'round';
    const list = ORDER.map(r => [`${r}${level}`, r, width(WIDTH[r], zoom)]).filter(([key, , w]) => paths[key] && w > 0), motor = r => r === 'motorway' ? 'motor' : MAIN.has(r) ? 'main' : null;
    for (const [key, r, w] of list) if (w > 1.6) line(key, motor(r) ? `${motor(r)}-edge` : 'edge', w + (level === ' bridge' ? 3 : 1.6), level === ' tunnel' && [4, 3]);
    ctx.lineCap = 'round';
    for (const [key, r, w] of list) line(key, level === ' tunnel' ? 'land' : w > 1.6 ? motor(r) ?? 'road' : motor(r) ? `${motor(r)}-thin` : 'thin', w);
  };
  roads(' tunnel'); roads('');
  ctx.lineCap = 'butt';
  if (zoom >= 10) { const w = Math.min(3, 1 + (zoom - 10) * .22); line('rail', 'rail', w); if (zoom >= 14) { line('siding', 'rail', .8); line('tram', 'rail', .9); line('rail', 'land', w * .5, [6, 6]); } }
  roads(' bridge');
  line('state', 'border', zoom < 5 ? 0 : 1, [4, 3]); line('country', 'border', Math.min(3, 1 + zoom * .15));
  ctx.setLineDash([]);
}

// --- Beschriftung ---
const sizes = new Map(), measure = (ctx, font, text) => { const key = font + text; if (!sizes.has(key)) { if (sizes.size > 4000) sizes.clear(); sizes.set(key, ctx.measureText(text).width); } return sizes.get(key); };
function rows(ctx, font, text, most) {
  const out = []; let now = '';
  for (const w of text.split(/[ \t\n]+/)) { const next = now ? `${now} ${w}` : w; if (now && measure(ctx, font, next) > most) { out.push(now); now = w; } else now = next; }
  return [...out, now].slice(0, 3);
}
/** list: [{ label, x, y, run }] in Bildpunkten, pins: [[x, y]], unter denen nichts stehen soll. Wichtiges zuerst, was sich überdecken würde, bleibt weg. */
export function write(ctx, list, { width, height, family, colors: c, zoom, pins = [] }) {
  const taken = pins.map(([x, y]) => ({ x0: x - 17, x1: x + 17, y0: y - 17, y1: y + 17 })), names = new Map(), free = b => b.x1 > 0 && b.y1 > 0 && b.x0 < width && b.y0 < height && !taken.some(o => o.x0 < b.x1 && b.x0 < o.x1 && o.y0 < b.y1 && b.y0 < o.y1);
  const again = (key, x, y, apart) => { const seen = names.get(key) ?? []; if (seen.some(p => Math.hypot(p[0] - x, p[1] - y) < apart)) return true; seen.push([x, y]); names.set(key, seen); return false; };
  const ink = { place: 'text', water: 'water-text', green: 'green-text', soft: 'soft', stop: 'stop', street: 'text' };
  const put = (text, x, y) => { ctx.strokeText(text, x, y); ctx.fillText(text, x, y); };
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  list.sort((a, b) => a.label.rank - b.label.rank || (a.label.text < b.label.text ? -1 : 1) || a.x - b.x);
  for (const { label: l, x, y, run } of list) {
    if (zoom < l.from || zoom > l.to) continue;
    const size = l.size + (l.strong ? Math.min(3, Math.max(0, zoom - l.from) * .5) : 0), font = `${l.kind === 'water' ? 'italic ' : ''}${l.strong || l.kind === 'sign' ? 700 : l.kind === 'street' || l.kind === 'soft' ? 500 : 600} ${size}px ${family}`, text = l.caps ? l.text.toLocaleUpperCase(lang()) : l.text;
    ctx.font = font; ctx.fillStyle = c[ink[l.kind]]; ctx.strokeStyle = c.halo; ctx.lineWidth = 3;
    if (run) {
      const len = Math.hypot(run[2] - run[0], run[3] - run[1]), w = measure(ctx, font, text);
      if (len < w + 8) continue;
      let turn = Math.atan2(run[3] - run[1], run[2] - run[0]); if (turn > Math.PI / 2) turn -= Math.PI; if (turn <= -Math.PI / 2) turn += Math.PI;
      const n = Math.max(1, Math.floor(len / 340)), cos = Math.cos(turn), sin = Math.sin(turn), parts = Math.max(1, Math.round(w / size));
      for (let i = 0; i < Math.min(n, 40); i++) {
        const f = (i + .5) / n, px = run[0] + (run[2] - run[0]) * f, py = run[1] + (run[3] - run[1]) * f, half = w / 2;
        if (px < -half || py < -half || px > width + half || py > height + half) continue;
        const boxes = Array.from({ length: parts }, (_, k) => { const d = ((k + .5) / parts - .5) * w, bx = px + d * cos, by = py + d * sin, r = size * .62; return { x0: bx - r, x1: bx + r, y0: by - r, y1: by + r }; });
        if (boxes.some(b => taken.some(o => o.x0 < b.x1 && b.x0 < o.x1 && o.y0 < b.y1 && b.y0 < o.y1)) || again(l.kind + text, px, py, 230)) continue;
        taken.push(...boxes);
        ctx.save(); ctx.translate(px, py); ctx.rotate(turn); put(text, 0, 0); ctx.restore();
      }
      continue;
    }
    if (l.kind === 'sign') {
      const w = measure(ctx, font, text) + 9, b = { x0: x - w / 2 - 3, x1: x + w / 2 + 3, y0: y - 11, y1: y + 11 };
      if (!free(b) || again(`sign${text}`, x, y, 260)) continue;
      taken.push(b); ctx.beginPath(); ctx.roundRect(x - w / 2, y - 8, w, 16, 4); ctx.fillStyle = c[l.motor ? 'motor' : 'main']; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = c[l.motor ? 'motor-edge' : 'main-edge']; ctx.stroke(); ctx.fillStyle = c.text; ctx.fillText(text, x, y + .5);
      continue;
    }
    const all = rows(ctx, font, text, l.dot ? 110 : 130), w = Math.max(...all.map(r => measure(ctx, font, r))), high = size * 1.15, tall = all.length * high;
    // Ist der beste Platz besetzt, darüber oder darunter
    const boxes = (l.dot ? [y + 7, y - 7 - tall] : [y - tall / 2, y + 20, y - 20 - tall]).map(top => ({ top, x0: x - w / 2 - 4, x1: x + w / 2 + 4, y0: (l.dot ? Math.min(y - 6, top) : top) - 2, y1: Math.max(l.dot ? y + 5 : 0, top + tall) + 2 }));
    const b = boxes.slice(0, l.dot || l.rank < 50 ? 3 : 1).find(free), top = b?.top;
    if (!b || again(l.kind + text, x, y, l.dot ? 90 : 160)) continue;
    taken.push(b);
    if (l.dot) { ctx.beginPath(); ctx.arc(x, y, l.dot === 'stop' ? 4 : 3, 0, 7); ctx.fillStyle = c[l.dot]; ctx.lineWidth = 3; ctx.stroke(); ctx.fill(); ctx.fillStyle = c[ink[l.kind]]; }
    all.forEach((r, i) => put(r, x, top + (i + .5) * high));
  }
}
