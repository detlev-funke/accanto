// Reads a chat that another messenger has written out as text: “Export chat” of WhatsApp (Android, iPhone) and of Threema (Android, iPhone).
// There is no official description. Put together from public ones: github.com/Amberword/whatsapp-export-format, github.com/Pustur/whatsapp-chat-parser, github.com/gesiscss/WhatsR and the sources of both Threema apps.
// Every phone writes date and time the way its language does. So the layout is taken from the file itself, and the order of day and month from the whole history.

const MARKS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, MARK = '[\\u200e\\u200f]';
const ZEROS = [0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0x1040, 0xff10];
const strip = s => s.replace(MARKS, ''), latin = s => s.replace(/[^\x00-\u05ff]/g, c => { const n = c.charCodeAt(0), z = ZEROS.find(z => n >= z && n < z + 10); return z ? String(n - z) : c; });
const word = s => s.toLowerCase().replace(/[\s.’'\u202f\u00a0]/g, '');
const FIRST_YEAR = 2009, DAY = 86400;
const LANGS = ['en', 'de', 'be', 'bg', 'ca', 'cs', 'da', 'el', 'es', 'et', 'fi', 'fr', 'hr', 'hu', 'it', 'lt', 'lv', 'mk', 'nb', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sq', 'sv', 'tr', 'uk', 'ar', 'fa', 'he', 'hi', 'id', 'ja', 'ko', 'sr', 'vi', 'ms', 'bn', 'gu', 'kk', 'kn', 'mr', 'sw', 'ta', 'te', 'zh', 'zh-Hant', 'es-MX'];

// --- Halves of the day and names of the months, as the languages write them ---
let halves, months;
/** word → for 1…12 o’clock: afternoon? (“at night” means both) */
function halfOf(text, hour) {
  if (!halves) {
    halves = new Map();
    for (const lang of LANGS) for (const style of [{ hour12: true }, { hourCycle: 'h12', dayPeriod: 'short' }, { hourCycle: 'h12', dayPeriod: 'long' }]) {
      const f = new Intl.DateTimeFormat(lang, { hour: 'numeric', timeZone: 'UTC', ...style });
      for (let h = 0; h < 24; h++) { const w = word(strip(f.formatToParts(h * 3600_000).find(p => p.type === 'dayPeriod')?.value ?? '')); if (!w) continue; if (!halves.has(w)) halves.set(w, {}); halves.get(w)[h % 12 || 12] ??= h > 11; }
    }
    for (const [am, pm] of [['am', 'pm'], ['a', 'p'], ['vorm', 'nachm'], ['dop', 'odp'], ['de', 'du'], ['öö', 'ös'], ['πμ', 'μμ'], ['дп', 'пп'], ['ap', 'ip'], ['fm', 'em'], ['pd', 'md'], ['prijepodne', 'poslijepodne'], ['ujutro', 'popodne'], ['enne', 'pärast'], ['pg', 'ptg'], ['לפנה׳', 'אח׳']]) for (const [w, late] of [[am, false], [pm, true]]) if (!halves.has(w)) halves.set(w, { all: late });
  }
  const found = halves.get(text); if (!found) return null;
  if (found[hour] !== undefined) return found[hour];
  if ('all' in found) return found.all;
  const all = Object.values(found); return all.filter(Boolean).length * 2 > all.length;
}
function monthsOf(lang) {
  months ??= new Map();
  if (!months.has(lang)) {
    const own = new Map(); months.set(lang, own);
    for (const month of ['long', 'short']) for (const extra of [{}, { day: 'numeric', year: 'numeric' }]) { const f = new Intl.DateTimeFormat(lang, { month, timeZone: 'UTC', ...extra }); for (let m = 0; m < 12; m++) own.set(word(f.formatToParts(Date.UTC(2024, m, 15)).find(p => p.type === 'month').value), m + 1); }
  }
  return months.get(lang);
}

// --- The beginning of a line: when ---
const TIME = /(\d{1,2})(?:[:.]|\s?h\s?)(\d{2})(?:[:.](\d{2}))?(?!\d)/, DATE = /(?<!\d)(\d{1,4})\s?([./-]|年|년)\s?(\d{1,2})\s?(?:[./-]|月|월)\s?(\d{1,4})(?!\d)/g;
/** '14.03.26, 09:41' → { nums, time, half, sig } or null */
function stamp(head) {
  const text = latin(strip(head));
  for (const m of text.matchAll(DATE)) {
    const nums = [m[1], m[3], m[4]], [a, b, c] = nums.map(Number), long = nums.findIndex(x => x.length > 2);
    if (long < 0 ? [a, b, c].filter(x => x > 12).length > 2 : long === 1 || nums[long].length !== 4 || b > 31 || b < 1) continue;
    const rest = `${text.slice(0, m.index)} | ${text.slice(m.index + m[0].length)}`, time = rest.match(TIME); if (!time) continue;
    const left = (rest.slice(0, time.index) + rest.slice(time.index + time[0].length)).replace(/\s*[|,،、]\s*/g, ' ').replace(/(^|\s)[гч]\.?(?=\s|$)/g, ' ').replace(/^[\s.日일]+|[\s.]+$/g, '');
    if (/\d/.test(left) || left.length > 25) continue;
    const at = time.slice(1, 4).map(x => Number(x ?? 0)); if (at[0] > 24 || at[1] > 59 || at[2] > 60) continue;
    return { nums: [a, b, c], time: at, half: word(left), sig: `${m[2]} ${long} ${time.index < rest.indexOf('|')}`, sep: m[2], long };
  }
  return null;
}
/** How a line can begin. rest: everything after it, with its invisible marks */
const LINES = {
  bracket(raw) { const line = raw.replace(/^[\s\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/, ''); if (line[0] !== '[') return null; const end = line.indexOf(']'); if (end < 8 || end > 60) return null; const when = stamp(line.slice(1, end)); return when && { ...when, sig: `[ ${when.sig}`, rest: line.slice(end + 1).replace(/^ /, '') }; },
  dash(raw) { const end = raw.slice(0, 70).search(/\s[-–]\s/); if (end < 8) return null; const when = stamp(raw.slice(0, end)); return when && { ...when, sig: `- ${when.sig}`, rest: raw.slice(end + 3) }; },
};
const SPOKEN = new RegExp('^(>>>|<<<)(?: \\((.{1,80}?)\\))? (.{6,60}?\\d{1,2}[:.]\\d{2}(?:[:.]\\d{2})?.{0,25}?):(?: (.*)|$)');

const real = (y, m, d) => y >= FIRST_YEAR && m >= 1 && m <= 12 && d >= 1 && d <= new Date(y, m, 0).getDate();
const PLACE = { dmy: [2, 1, 0], mdy: [2, 0, 1], ymd: [0, 1, 2] };
function secondsOf({ nums, time: [h, min, s], half }, order) {
  const [y, m, d] = PLACE[order].map(i => nums[i]), year = y < 100 ? 2000 + y : y; if (!real(year, m, d)) return NaN;
  if (half && h <= 12) { const late = halfOf(half, h || 12); if (late !== null) h = h % 12 + (late ? 12 : 0); }
  return new Date(year, m - 1, d, h, min, s).getTime() / 1000;
}
/** Which order fits the whole history? → { order, ask: both possible ones or null } */
export function orderOf(stamps, now = Date.now() / 1000) {
  const [{ long, sep }] = stamps;
  const open = long === 0 ? ['ymd'] : long > 0 ? ['dmy', 'mdy'] : sep === '/' ? ['dmy', 'mdy', 'ymd'] : ['dmy', 'ymd', 'mdy'];
  const score = Object.fromEntries(open.map(order => {
    let bad = 0, last = -Infinity;
    for (const s of stamps) { const ts = secondsOf(s, order); if (Number.isNaN(ts) || ts > now + 2 * DAY) bad += 10; else { if (ts < last - DAY) bad++; last = ts; } }
    return [order, bad];
  }));
  const order = open.reduce((a, b) => score[b] < score[a] ? b : a);
  // With dots the day is always in front, everywhere.
  if (sep === '.' || order === 'ymd' || score.dmy !== score.mdy || !stamps.some(s => s.nums[0] !== s.nums[1])) return { order, ask: null };
  return { order: stamps.some(s => /^(am|pm|)$/.test(s.half) && s.half) ? 'mdy' : 'dmy', ask: ['dmy', 'mdy'] };
}

// --- What a line says ---
const plainWords = s => strip(s).toLowerCase().replace(/[.\s]+$/, '');
const set = s => new Set(s.split('|'));
const EDITED = set('this message was edited|diese nachricht wurde bearbeitet|тази съобщение е редактирано|aquest missatge s\'ha editat|tato zpráva byla upravena|denne besked er blevet redigeret|se editó este mensaje|tätä viestiä muokattiin|ce message a été modifié|ova je poruka uređena|az üzenet szerkesztve lett|questo messaggio è stato modificato|denne meldingen ble endret|dit bericht is bewerkt|ta wiadomość była edytowana|esta mensagem foi editada|mensagem editada|acest mesaj a fost editat|сообщение изменено|táto správa bola upravená|bu mesaj düzenlendi|це повідомлення було відредаговано');
const DELETED = set('this message was deleted|you deleted this message|това съобщение е изтрито|изтрихте това съобщение|aquest missatge s\'ha eliminat|has eliminat aquest missatge|zpráva byla odstraněna|tuto zprávu jste odstranil/a|denne besked er blevet slettet|du har slettet denne besked|diese nachricht wurde gelöscht|du hast diese nachricht gelöscht|αυτό το μήνυμα διαγράφηκε|διαγράψατε αυτό το μήνυμα|se eliminó este mensaje|eliminaste este mensaje|see sõnum kustutati|kustutasid selle sõnumi|tämä viesti poistettiin|poistit tämän viestin|ce message a été supprimé|vous avez supprimé ce message|ova poruka je izbrisana|izbrisali ste ovu poruku|ez az üzenet törlésre került|törölted ezt az üzenetet|questo messaggio è stato eliminato|hai eliminato questo messaggio|ši žinutė buvo ištrinta|jūs ištrynėte šią žinutę|šī ziņa tika izdzēsta|jūs izdzēsāt šo ziņu|оваа порака беше избришана|ја избриша оваа порака|denne meldingen ble slettet|du slettet denne meldingen|dit bericht is verwijderd|je hebt dit bericht verwijderd|ta wiadomość została usunięta|usunąłeś(-ęłaś) tę wiadomość|mensagem apagada|esta mensagem foi eliminada|eliminou esta mensagem|acest mesaj a fost șters|ai șters acest mesaj|данное сообщение удалено|вы удалили данное сообщение|táto správa bola odstránená|túto správu ste odstránili|to sporočilo je bilo izbrisano|to sporočilo ste izbrisali|ky mesazh është fshirë|e fshive këtë mesazh|detta meddelandet raderades|du raderade detta meddelande|bu mesaj silindi|bu mesajı sildiniz|це повідомлення було видалено|ви видалили це повідомлення');
/** iPhone: “image omitted”. What it was, and that it is missing. */
const KINDS = [['video', /v[iíì]d[eé]|wideo|видео|відео|βίντεο|vaizdo|ビデオ|동영상|视频|影片/i], ['image', /gif|image|\bbild|billed|bilde|imagen|immagin|imatge|imagem|obraz|obr[áa]z|slika|kuva|k[ée]p\b|εικόνα|изображ|зображ|фото|foto|photo|afbeelding|resim|görüntü|sti[ck]ker|naljepnic|tarra|画像|이미지|图|圖/i], ['audio', /audio|[àa]udio|sprach|lyd|ljud|zvuk|ääni|ήχος|ses |аудио|аудіо|音|오디오/i], ['file', /./]];
const OMITTED = /omitted|omis|omess|omitid|om[eè]s|weggelassen|ausgelassen|ausgeschlossen|weggelaten|udeladt|utelatt|uteslut|utelämn|vynech|pomini|izostav|propu[sš]t|manquant|absent|retir|kihagy|ei sis|j[äa]te|ei kuvaa|παραλ|διαγρ|отсутств|пропущ|dahil edilmedi|não revelad|含まれて|생략|省略|略去|忽略/i;
const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', mp4: 'video/mp4', mov: 'video/quicktime', '3gp': 'video/3gpp', webm: 'video/webm', opus: 'audio/ogg', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', amr: 'audio/amr', wav: 'audio/wav', pdf: 'application/pdf', vcf: 'text/vcard', txt: 'text/plain' };
const KIND_MIME = { image: 'image/jpeg', video: 'video/mp4', audio: 'audio/mp4', file: 'application/octet-stream' };
export const mimeOf = name => MIME[name?.match(/\.(\w{1,5})$/)?.[1].toLowerCase()] ?? KIND_MIME.file;
const missing = kind => ({ name: null, mime: KIND_MIME[kind] });
const kindOf = text => KINDS.find(([, re]) => re.test(text))[0];
const TAG = new RegExp(`${MARK}*<(?:[^<>:：]{2,40}[:：]\\s?)?([^<>:：/\\\\]{1,200}?\\.\\w{1,5})(?: [^<>.]{2,30})?\\s?>`, 'g'), EDIT_TAG = new RegExp(`\\s*(${MARK}*)<([^<>]{6,60})>$`), OWN_NAME = /^(?:[A-Z]{3}-\d{8}-WA\d{4}|PTT-\d{8}-WA\d{4})\b.*\.\w{1,5}$/;

/** → [{ text, file, edited }] – nothing for what the app itself reported (calls, “changed the group name”) and for deleted messages, which are empty. names: the files in the archive */
export function contentOf(raw, names, iphone) {
  const marked = /^[\u200e\u200f]/.test(raw), out = []; let edited = false, text = raw;
  const end = raw.match(EDIT_TAG); if (end && end.index > 0 && EDITED.has(plainWords(end[2]))) { edited = true; text = raw.slice(0, end.index); }
  const done = (list = out) => list.map(x => ({ text: '', file: null, ...x, ...(edited && x.text && { edited }) }));
  const say = s => { const clean = strip(s).trim(); if (clean) out.push({ text: clean }); };
  if (iphone) {
    let at = 0;
    for (const m of text.matchAll(TAG)) { const file = strip(m[1]).trim(); if (!names.has(file) && !/[\u200e\u200f]/.test(m[0])) continue; say(text.slice(at, m.index)); out.push({ file: { name: file, mime: mimeOf(file) } }); at = m.index + m[0].length; }
    if (at) { say(text.slice(at)); return done(); }
  } else {
    const [line, ...more] = text.split('\n'), m = strip(line).match(/^(.{1,200}?\.\w{1,5}) \(([^()]{3,60})\)$/);
    if (m && (names.has(m[1]) || OWN_NAME.test(m[1]) || marked)) { out.push({ file: { name: m[1], mime: mimeOf(m[1]) } }); say(more.join('\n')); return done(); }
  }
  const clean = strip(text).trim(), single = !clean.includes('\n');
  if (!clean || DELETED.has(plainWords(clean))) return [];
  if (single && /^<[^<>]{5,90}>$/.test(clean) && /[\s\u3000-\u9fff]/.test(clean)) return done([{ file: missing(kindOf(clean) === 'image' ? 'file' : kindOf(clean)) }]);
  if (marked && single && clean.length < 60 && OMITTED.test(clean)) return done([{ file: missing(kindOf(clean)) }]);
  if (iphone && marked && single && !/https?:\/\//.test(clean)) return [];
  say(text); return done();
}
/** Threema names kind, length and file: 'Bild: Text <file>' (Android), 'Bild (file), Bildunterschrift: Text' (iPhone) */
function threemaContent(raw, names, iphone) {
  const text = strip(raw).trim(), m = iphone ? text.match(/^([^()\n]{2,40}) \((?:[\d:]+, ?)?([^()\n]+?\.\w{1,5})\)(?:,? ?[^:\n]{2,40}: ([^]*))?$/) : text.match(/^([^:<>\n]{2,40}?)(?: \([\d:]+\))?: ?([^]*?)\s?<([^<>\n]+)>$/);
  const name = m && (iphone ? m[2] : m[3]).trim(), words = m && (iphone ? m[3] : m[2])?.trim();
  if (m && (names.has(name) || /^[\w-]+\.\w{2,5}$/.test(name)) && !/^[a-z]+:/i.test(name)) return [{ text: '', file: { name, mime: names.has(name) && mimeOf(name) !== KIND_MIME.file || kindOf(m[1]) === 'file' ? mimeOf(name) : KIND_MIME[kindOf(m[1])] } }, ...(words ? [{ text: words, file: null }] : [])];
  return text ? [{ text, file: null }] : [];
}

/** Two clocks, one hour: when summer time ends, the same hour comes twice. In order, only the second one can be meant when time seems to jump back. */
function straighten(list) {
  for (let i = 1; i < list.length; i++) {
    const back = list[i - 1].ts - list[i].ts;
    if (back > 0 && back < 3600 && new Date((list[i].ts + 3600) * 1000).getHours() === new Date(list[i].ts * 1000).getHours()) list[i].ts += 3600;
  }
  const same = new Map(); // the order within one minute stays
  for (const x of list) { const n = same.get(x.ts) ?? 0; same.set(x.ts, n + 1); if (n) x.ts += Math.min(n, 999) / 1000; }
}

/** text: the whole file; names: what else is in the archive. title: the name of the chat, threema: it is from there. → { source, people: [{ name, n }], rows: [{ ts, who, mine, text, file, edited }], known: mine is set, ask: [{ order, ts }] or null, order } or null if this is no such chat */
export function readChat(text, { names = new Set(), order: chosen, now, title = '', threema = false } = {}) {
  const lines = text.replace(/^\ufeff/, '').split(/\r\n|\n|\r/);
  if (lines.slice(0, 40).some(l => SPOKEN.test(l))) return readSpoken(lines, names, title, now);
  const found = lines.map(l => LINES.bracket(l) ?? LINES.dash(l)), tally = new Map();
  for (const f of found) if (f) tally.set(f.sig, (tally.get(f.sig) ?? 0) + 1);
  if (!tally.size) return null;
  const sig = [...tally].reduce((a, b) => b[1] > a[1] ? b : a)[0], iphone = sig[0] === '[', heads = found.filter(f => f?.sig === sig), { order, ask } = orderOf(heads, now), use = ask?.includes(chosen) ? chosen : order, unclear = ask && heads.find(s => s.nums[0] !== s.nums[1]);
  const blocks = [];
  lines.forEach((line, i) => { // a line that looks different belongs to the message above, for example a chat pasted into it
    const f = found[i], ts = f?.sig === sig ? secondsOf(f, use) : NaN;
    if (!Number.isNaN(ts)) blocks.push({ ts, body: f.rest }); else if (blocks.length) blocks.at(-1).body += `\n${line}`;
  });
  const rows = [], people = new Map();
  for (const { ts, body } of blocks) {
    const m = body.match(/^([^\n]{1,100}?):(?: |(?=\n|$))([^]*)$/), who = m && strip(m[1]).replace(/^~\s?/, '').trim();
    if (!who || who.length > 80 || /[„“”"«»]/.test(who)) continue; // without a sender: a notice from the app
    for (const x of threema ? threemaContent(m[2], names, false) : contentOf(m[2], names, iphone)) { rows.push({ ts, who, ...x }); people.set(who, (people.get(who) ?? 0) + 1); }
  }
  straighten(rows);
  return { source: threema ? 'threema' : 'whatsapp', rows, people: list(people), known: false, ask: ask && [order, ...ask.filter(o => o !== order)].map(o => ({ order: o, ts: secondsOf(unclear, o) })), order: use };
}
const list = people => [...people].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n);

/** Threema on the iPhone: '<<< (Name) 1. Februar 2020 um 13:14:15 MEZ: Text' */
function readSpoken(lines, names, title, now = Date.now() / 1000) {
  const blocks = [];
  for (const line of lines) {
    const m = strip(line).match(SPOKEN);
    if (m) blocks.push({ mine: m[1] === '>>>', who: m[2]?.trim() ?? '', head: latin(m[3]), body: m[4] ?? '' }); else if (blocks.length) blocks.at(-1).body += `\n${line}`;
  }
  for (const b of blocks) { const time = b.head.match(TIME); Object.assign(b, { time: time && time.slice(1, 4).map(x => Number(x ?? 0)), date: time ? b.head.slice(0, time.index) : '', tail: time ? b.head.slice(time.index + time[0].length) : '' }); b.words = (b.date.match(/[\p{L}\p{M}]+\.?/gu) ?? []).map(word); b.nums = b.date.match(/\d+/g) ?? []; }
  // The language whose months explain the most lines
  const fits = lang => blocks.filter(b => b.words.some(w => monthsOf(lang).has(w))).length, best = LANGS.map(l => [l, fits(l)]).reduce((a, b) => b[1] > a[1] ? b : a), known = best[1] ? monthsOf(best[0]) : new Map();
  const rows = [], people = new Map();
  for (const b of blocks) {
    const year = Number(b.nums.find(x => x.length === 4)), month = b.words.map(w => known.get(w)).find(Boolean) ?? (b.nums.length === 3 && b.nums[0].length === 4 ? Number(b.nums[1]) : 0), day = Number(b.nums.filter(x => x.length < 3).at(-1));
    if (!b.time || !real(year, month, day)) continue;
    let [h] = b.time; const half = word((`${b.words.find(w => halfOf(w, h || 12) !== null && !known.has(w)) ?? ''}`) || (b.tail.match(/[^\s\d:+-]+/)?.[0] ?? '')), late = h <= 12 && half ? halfOf(half, h || 12) : null; if (late !== null) h = h % 12 + (late ? 12 : 0);
    const ts = new Date(year, month - 1, day, h, b.time[1], b.time[2]).getTime() / 1000; if (ts > now + 2 * DAY) continue;
    const who = b.mine ? '' : b.who || title || '?'; for (const x of threemaContent(b.body, names, true)) { rows.push({ ts, who, mine: b.mine, ...x }); if (who) people.set(who, (people.get(who) ?? 0) + 1); }
  }
  straighten(rows);
  return rows.length ? { source: 'threema', rows, people: list(people), known: true, ask: null, order: null } : null;
}
