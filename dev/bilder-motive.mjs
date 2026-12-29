// Gezeichnete Motive für dev/bilder.mjs: Fotos, Gesichter und Kamerabilder der erfundenen Leute. Alles SVG, nichts davon zeigt echte Menschen oder Orte.
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice">${body}</svg>`;
const grad = (id, ...stops) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops.map(([at, c]) => `<stop offset="${at}" stop-color="${c}"/>`).join('')}</linearGradient>`;
const fir = (x, y, s, c) => `<path fill="${c}" d="M${x} ${y - 150 * s}l${34 * s} ${58 * s}h${-14 * s}l${30 * s} ${46 * s}h${-16 * s}l${32 * s} ${46 * s}h${-132 * s}l${32 * s} ${-46 * s}h${-16 * s}l${30 * s} ${-46 * s}h${-14 * s}z"/>`;
const firs = (list, c) => list.map(([x, y, s]) => fir(x, y, s, c)).join('');

export const PHOTOS = {
  see: svg(1200, 900, `<defs>${grad('a', [0, '#2f3f78'], [.45, '#c9667a'], [.75, '#f6a95f'], [1, '#ffd98a'])}${grad('b', [0, '#f2a765'], [.35, '#a85d78'], [1, '#27305f'])}</defs>
    <rect width="1200" height="520" fill="url(#a)"/><circle cx="780" cy="440" r="62" fill="#fff1c4"/>
    <path fill="#5d4470" d="M0 430l170-130 130 90 170-170 190 190 130-90 170 130 240-110v180H0z"/><path fill="#3b2f58" d="M0 480l240-90 260 70 300-80 400 90v70H0z"/>
    <rect y="515" width="1200" height="385" fill="url(#b)"/><g fill="#ffe2a0" opacity=".75"><rect x="690" y="530" width="180" height="7" rx="3"/><rect x="715" y="556" width="130" height="6" rx="3"/><rect x="675" y="586" width="200" height="7" rx="3"/><rect x="735" y="622" width="110" height="6" rx="3"/><rect x="700" y="664" width="150" height="7" rx="3"/></g>
    <path fill="#2a1d33" d="M170 900l190-300h90l-60 300z"/><path stroke="#4a3550" stroke-width="7" d="M215 835h190M245 785h170M275 735h150M302 690h132M326 650h114M348 617h100"/>
    <g fill="#1c2146">${firs([[60, 560, 1.5], [1130, 570, 1.7], [1030, 550, 1.1]], '#1c2146')}</g>`),
  huette: svg(1200, 900, `<defs>${grad('a', [0, '#7cc0ea'], [1, '#e3f3f8'])}</defs><rect width="1200" height="900" fill="url(#a)"/>
    <path fill="#8fa6bd" d="M0 520l260-330 180 210 210-290 260 330 130-120 160 170v410H0z"/><path fill="#fff" d="M260 190l-70 90 40-10 30 30 34-26 40 12zM650 110l-86 118 44-14 40 34 44-30 48 20z"/>
    <path fill="#6d9b57" d="M0 600q300-110 640-30t560-40v370H0z"/><path fill="#86b566" d="M0 720q400-90 1200 0v180H0z"/>${firs([[110, 660, 1.4], [215, 690, 1], [1090, 650, 1.6], [980, 670, 1.05]], '#2f5d3a')}
    <path fill="#8a5a3a" d="M440 520h330v220H440z"/><path stroke="#6f452b" stroke-width="6" d="M440 560h330M440 600h330M440 640h330M440 680h330"/><path fill="#5a3324" d="M400 535l205-150 205 150z"/><path fill="#4a2a1e" d="M690 390h42v90h-42z"/>
    <path fill="#ffd98a" d="M480 580h80v70h-80zM652 580h80v70h-80z"/><path stroke="#5a3324" stroke-width="7" d="M520 580v70M480 615h80M692 580v70M652 615h80"/><path fill="#5a3324" d="M578 620h58v120h-58z"/>
    <path fill="#d9c49a" d="M570 740h74q-10 90 120 160H500q90-60 70-160z"/><g fill="#fff">${[[180, 800], [300, 760], [860, 790], [960, 830], [1080, 780], [380, 850]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9"/>`).join('')}</g>`),
  kuchen: svg(1200, 900, `<rect width="1200" height="900" fill="#e9d9c4"/><path fill="#d8c1a4" d="M0 0h1200v90H0zM0 300h1200v12H0zM0 600h1200v12H0z"/><ellipse cx="600" cy="520" rx="450" ry="300" fill="#c9b08f" opacity=".6"/>
    <ellipse cx="600" cy="490" rx="430" ry="290" fill="#fdfaf5"/><ellipse cx="600" cy="490" rx="350" ry="230" fill="#efe7db"/><ellipse cx="600" cy="490" rx="315" ry="205" fill="#b97a3f"/><ellipse cx="600" cy="465" rx="300" ry="185" fill="#e4a95c"/><ellipse cx="600" cy="460" rx="255" ry="152" fill="#8b1f3c"/>
    <g fill="#c2325a">${Array.from({ length: 34 }, (_, i) => { const a = i * 2.4, r = Math.sqrt(i / 34); return `<circle cx="${600 + Math.cos(a) * r * 225}" cy="${458 + Math.sin(a) * r * 128}" r="21"/>`; }).join('')}</g><g fill="#f08aa4">${Array.from({ length: 34 }, (_, i) => { const a = i * 2.4, r = Math.sqrt(i / 34); return `<circle cx="${594 + Math.cos(a) * r * 225}" cy="${451 + Math.sin(a) * r * 128}" r="6"/>`; }).join('')}</g>
    <path fill="#8aa7b5" d="M1080 200h26v240h-26zM1060 180h12v110h-12zM1087 180h12v110h-12zM1114 180h12v110h-12zM1060 280h66v26h-66z"/>`),
  katze: svg(900, 1200, `<defs>${grad('a', [0, '#bfe0ee'], [1, '#f7ead2'])}</defs><rect width="900" height="1200" fill="#d9b7a0"/><rect x="110" y="70" width="680" height="800" rx="8" fill="#fff"/><rect x="150" y="110" width="600" height="720" fill="url(#a)"/><path fill="#9cc48a" d="M150 700q160-90 330-30t270-30v190H150z"/><path fill="#fff" d="M437 110h26v720h-26z"/>
    <rect x="50" y="850" width="800" height="60" fill="#f7efe6"/><path fill="#3d3440" d="M290 860q-20-230 110-300 100-50 190 10 110 80 90 290z"/><path fill="#3d3440" d="M370 440l20-130 90 66h60l90-66 20 130q10 150-140 150T370 440z"/><path fill="#d98d95" d="M404 350l8 60 40-30zM616 350l-8 60-40-30z"/>
    <ellipse cx="450" cy="460" rx="24" ry="28" fill="#e9c84a"/><ellipse cx="570" cy="460" rx="24" ry="28" fill="#e9c84a"/><ellipse cx="450" cy="460" rx="8" ry="24" fill="#1d171f"/><ellipse cx="570" cy="460" rx="8" ry="24" fill="#1d171f"/><path fill="#d98d95" d="M496 505h28l-14 16z"/><path stroke="#1d171f" stroke-width="5" fill="none" d="M510 520v14q-20 20-36 4M510 534q20 20 36 4"/><path stroke="#f7efe6" stroke-width="4" d="M420 510l-110-14M420 526l-110 14M600 510l110-14M600 526l110 14"/>
    <path fill="none" stroke="#3d3440" stroke-width="46" stroke-linecap="round" d="M660 830q120 20 110 150-8 90 40 100"/><path fill="#b4492d" d="M120 720h120l-16 130h-88z"/><path fill="none" stroke="#2f5d3a" stroke-width="14" stroke-linecap="round" d="M180 720q-10-110-70-150M180 720q0-140 20-200M180 720q20-90 80-120"/>`),
};

/** Kopf und Schultern in 400 × 400. hair: [Farbe, Form] */
const bust = ({ skin, hair: [tint, cut], shirt, glasses, beard }) => {
  const back = { lang: `<path fill="${tint}" d="M104 170q0-104 96-104t96 104v150q-40 20-96 20t-96-20z"/>`, dutt: `<circle cx="200" cy="58" r="38" fill="${tint}"/>`, locken: `<g fill="${tint}">${[[120, 130], [140, 88], [185, 68], [230, 72], [268, 100], [284, 146], [112, 176], [290, 190]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="38"/>`).join('')}</g>` }[cut] ?? '';
  const front = { kurz: `<path fill="${tint}" d="M124 168q-12-92 76-94 90 0 78 96-12-40-34-50-50 18-96-4-20 14-24 52z"/>`, locken: `<g fill="${tint}">${[[150, 104], [186, 94], [222, 96], [254, 114]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="26"/>`).join('')}</g>` }[cut] ?? `<path fill="${tint}" d="M124 180q-8-104 76-106 84 2 76 106-8-52-48-66-44 40-104 66z"/>`;
  return `${back}<path fill="${shirt}" d="M40 420q6-122 100-134h120q94 12 100 134z"/><path fill="${skin}" d="M170 240h60v52q-30 30-60 0z"/><path d="M170 262q30 24 60 0v12q-30 24-60 0z" opacity=".14"/><ellipse cx="200" cy="184" rx="74" ry="86" fill="${skin}"/>
    ${beard ? `<path fill="${tint}" d="M127 196q6 78 73 78t73-78q-10 34-40 30-33-12-66 0-30 4-40-30z"/>` : ''}<g fill="#2a1d25"><circle cx="172" cy="182" r="7.5"/><circle cx="228" cy="182" r="7.5"/></g><path d="M158 164q14-9 27-2M215 162q14-7 27 2" fill="none" stroke="${tint}" stroke-width="6" stroke-linecap="round"/>
    <path fill="#fff" stroke="#7d2f38" stroke-width="5" stroke-linejoin="round" d="M176 218q24 8 48 0-6 24-24 24t-24-24z"/><g fill="#e0535f" opacity=".22"><circle cx="150" cy="212" r="14"/><circle cx="250" cy="212" r="14"/></g>
    ${glasses ? '<g fill="none" stroke="#33262f" stroke-width="5"><circle cx="170" cy="183" r="24"/><circle cx="230" cy="183" r="24"/><path d="M194 181h12"/></g>' : ''}${front}`;
};
const PEOPLE = {
  nele: { skin: '#f3c9a8', hair: ['#a2542c', 'lang'], shirt: '#2e6f78', ground: '#f3d9a4' },
  jonas: { skin: '#e9b48e', hair: ['#4b3225', 'kurz'], shirt: '#c65a3a', beard: true, ground: '#bcd8e6' },
  mira: { skin: '#b97a50', hair: ['#2a1a1c', 'locken'], shirt: '#e0a92e', ground: '#d9c2e4' },
  tarek: { skin: '#cf9a6d', hair: ['#1f1a20', 'kurz'], shirt: '#3d5a94', glasses: true, ground: '#c9dfb8' },
  hilde: { skin: '#f4d2bb', hair: ['#d9d5da', 'dutt'], shirt: '#8a4a78', glasses: true, ground: '#f0c4c4' },
};
export const face = id => svg(400, 400, `<rect width="400" height="400" fill="${PEOPLE[id].ground}"/>${bust(PEOPLE[id])}`);
/** Hochkant wie eine Handykamera */
export const camera = id => svg(720, 1280, id === 'mira'
  ? `<rect width="720" height="1280" fill="#d7c3b2"/><rect x="60" y="120" width="270" height="380" fill="#fff"/><rect x="82" y="142" width="226" height="336" fill="#a9d3e6"/><path fill="#8dbb78" d="M82 400q110-70 226-10v88H82z"/><path fill="#a98a72" d="M420 300h260v22H420zM420 520h260v22H420z"/><path fill="#b4492d" d="M450 210h30v90h-30zM620 420h34v100h-34z"/><path fill="#2f5d3a" d="M486 190h34v110h-34z"/><path fill="#e9a93a" d="M526 220h26v80h-26zM450 440h40v80h-40z"/><circle cx="560" cy="470" r="46" fill="#5d8f5a"/><g transform="translate(-40 470) scale(2)">${bust(PEOPLE.mira)}</g>`
  : `<rect width="720" height="1280" fill="#9dc6dc"/><path fill="#7fa56b" d="M0 700q200-90 420-30t300-40v650H0z"/>${firs([[90, 760, 2.2], [650, 770, 2.6]], '#3f6d49')}<g transform="translate(-40 470) scale(2)">${bust(PEOPLE[id])}</g>`);
