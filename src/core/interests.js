// Categories for interests and languages for the campfire. The ids go into the comparison with others and therefore stay the same forever;
// texts may change. Custom entries have “x:” plus the normalised text as their id.

const GROUPS = {
  'Outdoors': {
    hiking: 'Hiking', climbing: 'Climbing', bouldering: 'Bouldering', camping: 'Camping', cycling: 'Cycling', 'mountain-biking': 'Mountain biking', 'bike-touring': 'Bike touring',
    canoeing: 'Canoeing and kayaking', sailing: 'Sailing', fishing: 'Fishing', stargazing: 'Stargazing', birdwatching: 'Birdwatching', geocaching: 'Geocaching', mushrooms: 'Mushroom picking', forest: 'Forests',
  },
  'Sports and fitness': {
    sports: 'Sports', football: 'Football', running: 'Running', swimming: 'Swimming', yoga: 'Yoga', fitness: 'Working out', basketball: 'Basketball', volleyball: 'Volleyball', handball: 'Handball', 'table-tennis': 'Table tennis',
    tennis: 'Tennis', badminton: 'Badminton', 'martial-arts': 'Martial arts', skiing: 'Skiing', snowboarding: 'Snowboarding', skateboarding: 'Skateboarding', surfing: 'Surfing', 'horse-riding': 'Horse riding', motorsport: 'Motorsport',
  },
  'Music and dance': {
    music: 'Music', 'making-music': 'Making music', singing: 'Singing', guitar: 'Guitar', piano: 'Piano', drums: 'Drums', concerts: 'Concerts', festivals: 'Festivals', dancing: 'Dancing', vinyl: 'Vinyl records', rock: 'Rock',
    metal: 'Metal', punk: 'Punk', pop: 'Pop', 'hip-hop': 'Hip-hop', techno: 'Techno', jazz: 'Jazz', classical: 'Classical music', opera: 'Opera', musicals: 'Musicals',
  },
  'Arts and crafts': {
    drawing: 'Drawing', painting: 'Painting', photography: 'Photography', pottery: 'Pottery', sewing: 'Sewing', knitting: 'Knitting', crochet: 'Crochet', woodworking: 'Woodworking', calligraphy: 'Calligraphy',
    design: 'Design', architecture: 'Architecture', museums: 'Museums', 'street-art': 'Street art', diy: 'DIY', upcycling: 'Upcycling', tattoos: 'Tattoos', fashion: 'Fashion',
  },
  'Books and language': {
    books: 'Books', reading: 'Reading', writing: 'Writing', poetry: 'Poetry', 'poetry-slam': 'Poetry slams', fantasy: 'Fantasy', 'science-fiction': 'Science fiction', 'crime-novels': 'Crime novels', comics: 'Comics', manga: 'Manga',
    'learning-languages': 'Learning languages', journaling: 'Journaling',
  },
  'Film, TV and stage': {
    films: 'Films', cinema: 'Movies', series: 'TV series', documentaries: 'Documentaries', anime: 'Anime', 'horror-films': 'Horror films', animation: 'Animation', filmmaking: 'Filmmaking', theatre: 'Theater', improv: 'Improv', cabaret: 'Cabaret',
    'stand-up': 'Stand-up comedy', podcasts: 'Podcasts',
  },
  'Games and puzzles': {
    games: 'Games', 'board-games': 'Board games', 'card-games': 'Card games', chess: 'Chess', 'video-games': 'Video games', 'retro-games': 'Retro games', 'role-playing': 'Tabletop role-playing', larp: 'LARP', 'escape-rooms': 'Escape rooms',
    puzzles: 'Jigsaw puzzles', quiz: 'Quiz nights', billiards: 'Pool and billiards', darts: 'Darts', 'model-building': 'Model building', lego: 'Building bricks', magic: 'Magic tricks',
  },
  'Food and drink': {
    food: 'Food', cooking: 'Cooking', baking: 'Baking', 'bread-baking': 'Bread baking', barbecue: 'Barbecue', coffee: 'Coffee', tea: 'Tea', wine: 'Wine', beer: 'Beer', fermenting: 'Fermenting', 'street-food': 'Street food',
    'eating-out': 'Eating out', spicy: 'Spicy food',
  },
  'Nature, animals and gardens': {
    gardening: 'Gardening', houseplants: 'Houseplants', dogs: 'Dogs', cats: 'Cats', aquariums: 'Aquariums', beekeeping: 'Beekeeping', wildlife: 'Wildlife', 'nature-conservation': 'Nature conservation', weather: 'Weather',
  },
  'Travel and places': {
    places: 'Places', travelling: 'Travel', backpacking: 'Backpacking', 'train-travel': 'Train travel', 'van-life': 'Van life', 'city-trips': 'City trips', 'sea-side': 'The sea', mountains: 'Mountains', 'lost-places': 'Abandoned places', railways: 'Railways', aviation: 'Aviation', cars: 'Cars', motorcycles: 'Motorcycles',
  },
  'Science and tech': {
    programming: 'Programming', electronics: 'Electronics', '3d-printing': '3D printing', robotics: 'Robotics', 'artificial-intelligence': 'Artificial intelligence', 'open-source': 'Open source', astronomy: 'Astronomy', 'space-travel': 'Space travel',
    physics: 'Physics', mathematics: 'Mathematics', biology: 'Biology', history: 'History|Subject', archaeology: 'Archaeology', psychology: 'Psychology', philosophy: 'Philosophy', 'amateur-radio': 'Amateur radio',
  },
  'Life and society': {
    volunteering: 'Volunteering', sustainability: 'Sustainability', minimalism: 'Minimalism', 'flea-markets': 'Flea markets', 'shared-living': 'Shared living', 'tiny-houses': 'Tiny houses', 'electric-cars': 'Electric cars', crypto: 'Crypto',
    investing: 'Investing', startups: 'Startups', 'four-day-week': 'Four-day week', 'social-media': 'Social media', 'digital-detox': 'Digital detox', parenting: 'Parenting', 'true-crime': 'True crime',
  },
  // For profiles at work. No broad area of its own: at the campfire it counts as “Life and society”.
  'Work': {
    'project-management': 'Project management', 'product-management': 'Product management', 'software-development': 'Software development', 'it-support': 'IT support', 'data-analysis': 'Data analysis', sales: 'Sales', marketing: 'Marketing',
    'customer-service': 'Customer service', purchasing: 'Purchasing', accounting: 'Accounting', 'human-resources': 'Human resources', law: 'Law', training: 'Training and teaching', negotiating: 'Negotiating',
  },
};
/** Broad areas: the campfire compares only these before the wave. The ids stay the same forever. */
export const AREAS = Object.freeze(Object.keys(GROUPS).filter(text => text !== 'Work').map((text, i) => Object.freeze({ id: ['outdoors', 'sport', 'music', 'arts', 'books', 'screen', 'games', 'food', 'nature', 'travel', 'science', 'life'][i], text })));
export const CATALOG = Object.freeze(Object.values(GROUPS).flatMap((items, i) => Object.entries(items).map(([id, text]) => Object.freeze({ id, text, group: Object.keys(GROUPS)[i], area: AREAS[i]?.id ?? 'life' }))));
const areaOf = new Map(CATALOG.map(c => [c.id, c.area]));
/** Categories → their areas. Custom entries belong to none, they stay completely hidden until the wave. */
export const areasOf = topics => [...new Set(topics.map(x => areaOf.get(x.id)).filter(Boolean))].sort();

export const LANGUAGES = Object.freeze(Object.entries({
  de: 'German', en: 'English', gsg: 'German Sign Language', tr: 'Turkish', ar: 'Arabic', ru: 'Russian', uk: 'Ukrainian', pl: 'Polish', fr: 'French', es: 'Spanish', it: 'Italian', pt: 'Portuguese',
  ro: 'Romanian', nl: 'Dutch', el: 'Greek', hr: 'Croatian', sr: 'Serbian', bs: 'Bosnian', sq: 'Albanian', ku: 'Kurdish', fa: 'Persian', bg: 'Bulgarian', hu: 'Hungarian', cs: 'Czech',
  sk: 'Slovak', da: 'Danish', sv: 'Swedish', no: 'Norwegian', fi: 'Finnish', vi: 'Vietnamese', zh: 'Chinese', ja: 'Japanese', ko: 'Korean', hi: 'Hindi', nds: 'Low German', eo: 'Esperanto',
}).map(([id, text]) => Object.freeze({ id, text })));

const MAX = 40;
const tidy = text => [...String(text ?? '').normalize('NFC').replace(/\p{Cf}/gu, '').replace(/[\s\p{Cc}]+/gu, ' ').trim()].slice(0, MAX).join('').trim();
/** Unify spellings: upper and lower case, whitespace, hyphens, ß. Umlauts stay, otherwise “drücken” and “drucken” would match. */
const fold = text => tidy(text).normalize('NFKC').replace(/[İı]/g, 'i').toLowerCase().replace(/ß/g, 'ss').replace(/[\s\p{Pd}]+/gu, ' ').trim();
const byText = new Map(CATALOG.map(c => [fold(c.text), c]));

/**
 * Typed text → { id, text }, from the catalogue if it is listed there; empty → null.
 * list: catalogue in the user's own language. It leads to the same ids, so that “Hiking” and “Wandern” find each other; English always works as well.
 */
export function toInterest(text, list = CATALOG) {
  const key = fold(text), known = (list !== CATALOG && list.find(c => fold(c.text) === key)) || byText.get(key);
  return known ? { id: known.id, text: known.text } : key ? { id: `x:${key}`, text: tidy(text) } : null;
}

/** Suggestions while typing: first matches at the start, then at the start of a word, then in the middle. taken = chosen entries or ids. */
export function suggest(query, taken = [], limit = 8, list = CATALOG) {
  const q = fold(query), skip = new Set([...taken].map(t => t.id ?? t));
  if (!q) return [];
  const rank = text => { const at = text.indexOf(q); return at <= 0 ? at : text.includes(` ${q}`) ? 1 : 2; };
  return list.filter(c => !skip.has(c.id)).map(c => [rank(fold(c.text)), c]).filter(([r]) => r >= 0).sort((a, b) => a[0] - b[0]).slice(0, limit).map(([, c]) => c);
}

/** Categories contained in the name of an interest: “Schach im Park” → Schach. After them the general ones, for everything else. */
const BASIC = ['books', 'music', 'places', 'sports', 'films', 'food', 'travelling', 'games'];
export function guess(title, list = CATALOG) {
  const text = ` ${fold(title).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return [...list.filter(c => text.includes(` ${fold(c.text)} `)).sort((a, b) => b.text.length - a.text.length).slice(0, 2), ...BASIC.map(id => list.find(c => c.id === id))];
}
