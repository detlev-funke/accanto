// Generates src/data/emoji-<language>.json. Only needed for a new Unicode version or a new language, the result is checked in.
//   npm pack emojibase-data && tar xzf emojibase-data-*.tgz && node dev/build-emoji.mjs package de
// New language: also add it to NAMES (src/ui/emoji-picker.js) and sw.js. The group names stay English, the dictionary translates them.
// Source: emojibase-data (MIT, © Miles Johnson), names and keywords from Unicode CLDR (Unicode License v3, © Unicode, Inc.)
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const MAX_VERSION = 15.1; // many devices still show newer ones as boxes
const GROUPS = { 0: 'Smileys', 1: 'People', 3: 'Animals & nature', 4: 'Food & drink', 5: 'Travel & places', 6: 'Activities', 7: 'Objects', 8: 'Symbols', 9: 'Flags' };

// Obvious search words that are missing from the German CLDR data
const EXTRA_DE = { '2764': 'liebe', '1F44D': 'ok ja gut super like', '1F44E': 'nein schlecht dislike', '1F680': 'start los' };

const source = resolve(process.argv[2] ?? ''), lang = process.argv[3] ?? 'de', EXTRA = lang === 'de' ? EXTRA_DE : {};
const data = JSON.parse(readFileSync(join(source, `${lang}/data.json`), 'utf8')).sort((a, b) => a.order - b.order);

/** First the full name, then only keywords that do not occur in it yet. */
function searchText({ label, tags = [], hexcode }) {
  const clean = s => s.toLowerCase().replace(/[:„“"(),]/g, '').replace(/\s+/g, ' ').trim();
  const name = clean(label);
  const extra = new Set([...tags, EXTRA[hexcode] ?? ''].flatMap(t => clean(t).split(' ')).filter(w => w && !name.includes(w)));
  return [name, ...extra].join(' ');
}

const list = Object.entries(GROUPS).map(([id, g]) => ({
  g, e: data.filter(x => x.group === Number(id) && x.version <= MAX_VERSION).map(x => [x.emoji, searchText(x)]),
}));
const file = new URL(`../src/data/emoji-${lang}.json`, import.meta.url);
writeFileSync(file, `[\n${list.map(x => JSON.stringify(x)).join(',\n')}\n]\n`);
console.log(list.map(x => `${x.g}: ${x.e.length}`).join('\n'));
