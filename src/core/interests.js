// Kategorien für Vorlieben und Sprachen fürs Lagerfeuer. Die ids gehen in den Abgleich mit anderen ein und bleiben deshalb für immer gleich;
// Texte dürfen sich ändern. Freie Einträge haben als id „x:“ und den vereinheitlichten Text.

const GROUPS = {
  'Draußen und unterwegs': {
    hiking: 'Wandern', climbing: 'Klettern', bouldering: 'Bouldern', camping: 'Camping', cycling: 'Radfahren', 'mountain-biking': 'Mountainbiken', 'bike-touring': 'Radreisen',
    canoeing: 'Kanu und Kajak', sailing: 'Segeln', fishing: 'Angeln', stargazing: 'Sterne beobachten', birdwatching: 'Vögel beobachten', geocaching: 'Geocaching', mushrooms: 'Pilze sammeln', forest: 'Wald',
  },
  'Sport und Bewegung': {
    sports: 'Sport', football: 'Fußball', running: 'Laufen', swimming: 'Schwimmen', yoga: 'Yoga', fitness: 'Fitness', basketball: 'Basketball', volleyball: 'Volleyball', handball: 'Handball', 'table-tennis': 'Tischtennis',
    tennis: 'Tennis', badminton: 'Badminton', 'martial-arts': 'Kampfsport', skiing: 'Skifahren', snowboarding: 'Snowboarden', skateboarding: 'Skateboarden', surfing: 'Surfen', 'horse-riding': 'Reiten', motorsport: 'Motorsport',
  },
  'Musik und Tanz': {
    music: 'Musik', 'making-music': 'Musik machen', singing: 'Singen', guitar: 'Gitarre', piano: 'Klavier', drums: 'Schlagzeug', concerts: 'Konzerte', festivals: 'Festivals', dancing: 'Tanzen', vinyl: 'Schallplatten', rock: 'Rock',
    metal: 'Metal', punk: 'Punk', pop: 'Pop', 'hip-hop': 'Hip-Hop', techno: 'Techno', jazz: 'Jazz', classical: 'Klassische Musik', opera: 'Oper', musicals: 'Musicals',
  },
  'Kunst und Handwerk': {
    drawing: 'Zeichnen', painting: 'Malen', photography: 'Fotografie', pottery: 'Töpfern', sewing: 'Nähen', knitting: 'Stricken', crochet: 'Häkeln', woodworking: 'Holzwerken', calligraphy: 'Kalligrafie',
    design: 'Design', architecture: 'Architektur', museums: 'Museen', 'street-art': 'Street-Art', diy: 'Heimwerken', upcycling: 'Upcycling', tattoos: 'Tattoos', fashion: 'Mode',
  },
  'Bücher und Sprache': {
    books: 'Bücher', reading: 'Lesen', writing: 'Schreiben', poetry: 'Gedichte', 'poetry-slam': 'Poetry-Slam', fantasy: 'Fantasy', 'science-fiction': 'Science-Fiction', 'crime-novels': 'Krimis', comics: 'Comics', manga: 'Manga',
    'learning-languages': 'Sprachen lernen', journaling: 'Tagebuch schreiben',
  },
  'Filme, Serien und Bühne': {
    films: 'Filme', cinema: 'Kino', series: 'Serien', documentaries: 'Dokumentarfilme', anime: 'Anime', 'horror-films': 'Horrorfilme', animation: 'Trickfilme', filmmaking: 'Filme machen', theatre: 'Theater', improv: 'Improtheater', cabaret: 'Kabarett',
    'stand-up': 'Stand-up-Comedy', podcasts: 'Podcasts',
  },
  'Spiele und Rätsel': {
    games: 'Spiele', 'board-games': 'Brettspiele', 'card-games': 'Kartenspiele', chess: 'Schach', 'video-games': 'Videospiele', 'retro-games': 'Retrospiele', 'role-playing': 'Pen-and-Paper-Rollenspiele', larp: 'Live-Rollenspiele', 'escape-rooms': 'Escape-Rooms',
    puzzles: 'Puzzles', quiz: 'Quizabende', billiards: 'Billard', darts: 'Darts', 'model-building': 'Modellbau', lego: 'Klemmbausteine', magic: 'Zaubern',
  },
  'Essen und Trinken': {
    food: 'Essen', cooking: 'Kochen', baking: 'Backen', 'bread-baking': 'Brot backen', barbecue: 'Grillen', coffee: 'Kaffee', tea: 'Tee', wine: 'Wein', beer: 'Bier', fermenting: 'Fermentieren', 'street-food': 'Streetfood',
    'eating-out': 'Essen gehen', spicy: 'Scharfes Essen',
  },
  'Natur, Tiere und Garten': {
    gardening: 'Gärtnern', houseplants: 'Zimmerpflanzen', dogs: 'Hunde', cats: 'Katzen', aquariums: 'Aquarien', beekeeping: 'Imkern', wildlife: 'Wildtiere', 'nature-conservation': 'Naturschutz', weather: 'Wetter',
  },
  'Reisen und Orte': {
    places: 'Orte', travelling: 'Reisen', backpacking: 'Backpacking', 'train-travel': 'Zugreisen', 'van-life': 'Reisen im Camper', 'city-trips': 'Städtereisen', 'sea-side': 'Meer', mountains: 'Berge', 'lost-places': 'Verlassene Orte', railways: 'Eisenbahn', aviation: 'Fliegen', cars: 'Autos', motorcycles: 'Motorräder',
  },
  'Wissen und Technik': {
    programming: 'Programmieren', electronics: 'Elektronik', '3d-printing': '3D-Druck', robotics: 'Robotik', 'artificial-intelligence': 'Künstliche Intelligenz', 'open-source': 'Freie Software', astronomy: 'Astronomie', 'space-travel': 'Raumfahrt',
    physics: 'Physik', mathematics: 'Mathematik', biology: 'Biologie', history: 'Geschichte', archaeology: 'Archäologie', psychology: 'Psychologie', philosophy: 'Philosophie', 'amateur-radio': 'Amateurfunk',
  },
  'Leben und Gesellschaft': {
    volunteering: 'Ehrenamt', sustainability: 'Nachhaltigkeit', minimalism: 'Minimalismus', 'flea-markets': 'Flohmärkte', 'shared-living': 'Gemeinschaftliches Wohnen', 'tiny-houses': 'Tiny Houses', 'electric-cars': 'Elektroautos', crypto: 'Kryptowährungen',
    investing: 'Geldanlage', startups: 'Unternehmen gründen', 'four-day-week': 'Vier-Tage-Woche', 'social-media': 'Soziale Medien', 'digital-detox': 'Offline sein', parenting: 'Leben mit Kindern', 'true-crime': 'Wahre Kriminalfälle',
  },
};
/** Grobe Bereiche: Nur sie vergleicht das Lagerfeuer vor dem Winken. Die ids bleiben für immer gleich. */
export const AREAS = Object.freeze(Object.keys(GROUPS).map((text, i) => Object.freeze({ id: ['outdoors', 'sport', 'music', 'arts', 'books', 'screen', 'games', 'food', 'nature', 'travel', 'science', 'life'][i], text })));
export const CATALOG = Object.freeze(Object.values(GROUPS).flatMap((items, i) => Object.entries(items).map(([id, text]) => Object.freeze({ id, text, group: AREAS[i].text, area: AREAS[i].id }))));
const areaOf = new Map(CATALOG.map(c => [c.id, c.area]));
/** Kategorien → ihre Bereiche. Freie Einträge gehören zu keinem, sie bleiben bis zum Winken ganz verborgen. */
export const areasOf = topics => [...new Set(topics.map(x => areaOf.get(x.id)).filter(Boolean))].sort();

export const LANGUAGES = Object.freeze(Object.entries({
  de: 'Deutsch', en: 'Englisch', gsg: 'Deutsche Gebärdensprache', tr: 'Türkisch', ar: 'Arabisch', ru: 'Russisch', uk: 'Ukrainisch', pl: 'Polnisch', fr: 'Französisch', es: 'Spanisch', it: 'Italienisch', pt: 'Portugiesisch',
  ro: 'Rumänisch', nl: 'Niederländisch', el: 'Griechisch', hr: 'Kroatisch', sr: 'Serbisch', bs: 'Bosnisch', sq: 'Albanisch', ku: 'Kurdisch', fa: 'Persisch', bg: 'Bulgarisch', hu: 'Ungarisch', cs: 'Tschechisch',
  sk: 'Slowakisch', da: 'Dänisch', sv: 'Schwedisch', no: 'Norwegisch', fi: 'Finnisch', vi: 'Vietnamesisch', zh: 'Chinesisch', ja: 'Japanisch', ko: 'Koreanisch', hi: 'Hindi', nds: 'Plattdeutsch', eo: 'Esperanto',
}).map(([id, text]) => Object.freeze({ id, text })));

const MAX = 40;
const tidy = text => [...String(text ?? '').normalize('NFC').replace(/\p{Cf}/gu, '').replace(/[\s\p{Cc}]+/gu, ' ').trim()].slice(0, MAX).join('').trim();
/** Schreibweisen zusammenführen: Groß und klein, Leerraum, Bindestriche, ß. Umlaute bleiben, sonst träfen sich „drücken“ und „drucken“. */
const fold = text => tidy(text).normalize('NFKC').replace(/[İı]/g, 'i').toLowerCase().replace(/ß/g, 'ss').replace(/[\s\p{Pd}]+/gu, ' ').trim();
const byText = new Map(CATALOG.map(c => [fold(c.text), c]));

/**
 * Eingetippter Text → { id, text }, aus dem Katalog, falls er dort steht; leer → null.
 * list: Katalog in der eigenen Sprache. Er führt auf dieselben ids, damit „Hiking“ und „Wandern“ zusammenfinden; Deutsch gilt daneben immer.
 */
export function toInterest(text, list = CATALOG) {
  const key = fold(text), known = (list !== CATALOG && list.find(c => fold(c.text) === key)) || byText.get(key);
  return known ? { id: known.id, text: known.text } : key ? { id: `x:${key}`, text: tidy(text) } : null;
}

/** Vorschläge beim Tippen: erst Treffer am Anfang, dann am Anfang eines Wortes, dann mittendrin. taken = gewählte Einträge oder ids. */
export function suggest(query, taken = [], limit = 8, list = CATALOG) {
  const q = fold(query), skip = new Set([...taken].map(t => t.id ?? t));
  if (!q) return [];
  const rank = text => { const at = text.indexOf(q); return at <= 0 ? at : text.includes(` ${q}`) ? 1 : 2; };
  return list.filter(c => !skip.has(c.id)).map(c => [rank(fold(c.text)), c]).filter(([r]) => r >= 0).sort((a, b) => a[0] - b[0]).slice(0, limit).map(([, c]) => c);
}

/** Kategorien, die im Namen einer Vorliebe stehen: „Schach im Park“ → Schach. Dahinter die allgemeinen, für alles andere. */
const BASIC = ['books', 'music', 'places', 'sports', 'films', 'food', 'travelling', 'games'];
export function guess(title, list = CATALOG) {
  const text = ` ${fold(title).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return [...list.filter(c => text.includes(` ${fold(c.text)} `)).sort((a, b) => b.text.length - a.text.length).slice(0, 2), ...BASIC.map(id => list.find(c => c.id === id))];
}
