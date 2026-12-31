// Calendars as iCalendar files (RFC 5545), the format behind the secret address of a Google calendar. Only one thing is read from them: from when to when someone is busy. Titles, places and guests are never kept.
const DAY = 86400, MOST = 400, ROUNDS = 40_000, DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** Lines → { VEVENT: [{ NAME: [{ value, params }] }] }; folded lines are joined */
function* events(text) {
  let at = null, depth = 0;
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    const cut = line.match(/^([A-Za-z0-9-]+)((?:;[^=;:]+=(?:"[^"]*"|[^;:]*))*):(.*)$/); if (!cut) continue;
    const name = cut[1].toUpperCase(), value = cut[3];
    if (name === 'BEGIN') { if (value === 'VEVENT') { at = {}; depth = 0; } else if (at) depth++; continue; }
    if (name === 'END') { if (value === 'VEVENT') { if (at) yield at; at = null; } else if (at) depth--; continue; }
    if (at && !depth) (at[name] ??= []).push({ value, params: Object.fromEntries([...cut[2].matchAll(/;([^=;:]+)=("[^"]*"|[^;:]*)/g)].map(m => [m[1].toUpperCase(), m[2].replace(/^"|"$/g, '')])) });
  }
}

// --- Time: on the clock of a zone as if it were UTC (wall), and as a real moment, both in seconds ---
const zones = new Map();
/** How far the clocks of a zone are ahead of UTC at a moment */
function ahead(zone, ts) {
  let f = zones.get(zone);
  if (!f) zones.set(zone, f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  const p = Object.fromEntries(f.formatToParts(ts * 1000).map(x => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - Math.floor(ts);
}
export function moment(wall, zone) { if (zone === 'UTC') return wall; const first = wall - ahead(zone, wall), second = wall - ahead(zone, first); return second; }
const known = (zone, fallback) => { if (!zone) return fallback; try { ahead(zone, 0); return zone; } catch { return WINDOWS[zone] ?? fallback; } };
// Outlook names zones in its own way
const WINDOWS = { 'W. Europe Standard Time': 'Europe/Berlin', 'Central Europe Standard Time': 'Europe/Budapest', 'Central European Standard Time': 'Europe/Warsaw', 'Romance Standard Time': 'Europe/Paris', 'GMT Standard Time': 'Europe/London', 'E. Europe Standard Time': 'Europe/Chisinau', 'FLE Standard Time': 'Europe/Kyiv', 'GTB Standard Time': 'Europe/Bucharest', 'Turkey Standard Time': 'Europe/Istanbul', 'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver', 'Pacific Standard Time': 'America/Los_Angeles', 'India Standard Time': 'Asia/Kolkata', 'China Standard Time': 'Asia/Shanghai', 'Tokyo Standard Time': 'Asia/Tokyo' };
/** { wall, zone, day: whole day } or null */
function when({ value, params }, home) {
  const m = value.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/); if (!m) return null;
  const [y, mo, d, h = 0, mi = 0, s = 0] = m.slice(1, 7).map(x => x === undefined ? undefined : +x), wall = Date.UTC(y, mo - 1, d, h, mi, s) / 1000;
  return Number.isNaN(wall) ? null : { wall, zone: m[7] ? 'UTC' : known(params.TZID, home), day: m[4] === undefined };
}
function span(value) { const m = value.match(/^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/); return m ? (+(m[1] ?? 0) * 7 + +(m[2] ?? 0)) * DAY + +(m[3] ?? 0) * 3600 + +(m[4] ?? 0) * 60 + +(m[5] ?? 0) : 0; }

// --- Repeating ---
const ymd = wall => { const d = new Date(wall * 1000); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCDay()]; };
const lastOf = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
/** Days of a month that a rule means, as numbers from 1 */
function inMonth(y, m, rule, first) {
  const last = lastOf(y, m), out = new Set();
  if (rule.BYMONTHDAY) for (const x of rule.BYMONTHDAY) { const d = +x < 0 ? last + 1 + +x : +x; if (d >= 1 && d <= last && (!rule.BYDAY || rule.BYDAY.some(b => DAYS.indexOf(b.slice(-2)) === new Date(Date.UTC(y, m, d)).getUTCDay()))) out.add(d); }
  else if (rule.BYDAY) for (const x of rule.BYDAY) {
    const nth = parseInt(x, 10) || 0, all = Array.from({ length: last }, (_, i) => i + 1).filter(d => new Date(Date.UTC(y, m, d)).getUTCDay() === DAYS.indexOf(x.slice(-2)));
    for (const d of nth ? [all.at(nth > 0 ? nth - 1 : nth)] : all) if (d) out.add(d);
  } else if (first <= last) out.add(first);
  return [...out].sort((a, b) => a - b);
}
/** The starts on the clock, beginning with the first, until one is past the end. Whatever cannot be understood counts once. */
function* repeats(start, text, zone, end) {
  const rule = Object.fromEntries(text.split(';').map(p => p.split('=')).filter(p => p[1]).map(([k, v]) => [k.toUpperCase(), v.toUpperCase().split(',')])), every = Math.max(1, +rule.INTERVAL?.[0] || 1), freq = rule.FREQ?.[0];
  let left = +rule.COUNT?.[0] || Infinity; const until = rule.UNTIL && when({ value: rule.UNTIL[0], params: {} }, zone), over = until ? until.day ? until.wall + DAY - 1 : until.zone === 'UTC' ? until.wall + ahead(zone, until.wall) : until.wall : Infinity;
  const [y, m, d, w] = ymd(start), clock = start % DAY, midnight = start - clock, months = rule.BYMONTH?.map(x => +x - 1), pick = list => rule.BYSETPOS ? rule.BYSETPOS.map(p => list.at(+p > 0 ? +p - 1 : +p)).filter(x => x !== undefined).sort((a, b) => a - b) : list;
  const week = (w - Math.max(0, DAYS.indexOf(rule.WKST?.[0] ?? 'MO')) + 7) % 7; // days since the week began
  let given = false;
  for (let n = 0; n < ROUNDS; n++) {
    let days = [];
    if (freq === 'DAILY') { const at = midnight + n * every * DAY, [, mo, , wd] = ymd(at); if ((!months || months.includes(mo)) && (!rule.BYDAY || rule.BYDAY.some(b => DAYS.indexOf(b.slice(-2)) === wd))) days = [at]; }
    else if (freq === 'WEEKLY') { const from = midnight - week * DAY + n * every * 7 * DAY; days = pick(rule.BYDAY ? Array.from({ length: 7 }, (_, i) => from + i * DAY).filter(at => rule.BYDAY.some(b => DAYS.indexOf(b.slice(-2)) === ymd(at)[3])) : [from + week * DAY]).filter(at => !months || months.includes(ymd(at)[1])); }
    else if (freq === 'MONTHLY') { const mo = m + n * every, yy = y + Math.floor(mo / 12), mm = mo % 12; if (!months || months.includes(mm)) days = pick(inMonth(yy, mm, rule, d).map(x => Date.UTC(yy, mm, x) / 1000)); }
    else if (freq === 'YEARLY') { const yy = y + n * every; days = pick((months ?? [m]).flatMap(mm => inMonth(yy, mm, rule, d).map(x => Date.UTC(yy, mm, x) / 1000))); }
    else { yield start; return; }
    for (const at of days) {
      const wall = at + clock; if (wall < start) continue;
      if (!given && wall !== start) { yield start; left--; } // the first one always counts, even if the rule does not mean it
      given = true;
      if (left-- <= 0 || wall > over) return;
      yield wall; if (wall > end) return;
    }
    if (!given && n > 800) return void (yield start);
  }
}

/** Is this one free time, cancelled, or did I say no? */
const counts = (e, mail) => e.STATUS?.[0].value !== 'CANCELLED' && !(e['X-MICROSOFT-CDO-BUSYSTATUS'] ? ['FREE', 'WORKINGELSEWHERE'].includes(e['X-MICROSOFT-CDO-BUSYSTATUS'][0].value) : e.TRANSP?.[0].value === 'TRANSPARENT')
  && !(mail && e.ATTENDEE?.some(a => a.value.toLowerCase() === `mailto:${mail}` && a.params.PARTSTAT === 'DECLINED'));

/** text: an iCalendar file; from, to: seconds; zone: for times that name none; mail: whose calendar it is → [[start, end, 'meeting' | 'away']], away: busy all day */
export function busyFrom(text, from, to, { zone = 'UTC', mail = '' } = {}) {
  if (!/BEGIN:VCALENDAR/i.test(text.slice(0, 2000))) throw new Error('This isn’t a calendar');
  const all = [...events(text)].filter(e => e.DTSTART), moved = new Map(), out = [];
  for (const e of all) { const id = e['RECURRENCE-ID'] && when(e['RECURRENCE-ID'][0], zone); if (id) { const uid = e.UID?.[0].value; if (!moved.has(uid)) moved.set(uid, new Set()); moved.get(uid).add(moment(id.wall, id.zone)); } }
  for (const e of all) {
    const start = when(e.DTSTART[0], zone), stop = e.DTEND && when(e.DTEND[0], zone); if (!start || !counts(e, mail)) continue;
    const single = !!e['RECURRENCE-ID'], where = start.day ? zone : start.zone, length = stop ? start.day ? stop.wall - start.wall : moment(stop.wall, stop.zone) - moment(start.wall, start.zone) : e.DURATION ? span(e.DURATION[0].value) : start.day ? DAY : 0; if (length <= 0) continue;
    const skip = new Set((e.EXDATE ?? []).flatMap(x => x.value.split(',').map(value => when({ value, params: x.params }, zone))).filter(Boolean).map(x => moment(x.wall, x.day ? zone : x.zone)));
    const extra = (e.RDATE ?? []).flatMap(x => x.value.split(',').map(value => when({ value: value.split('/')[0], params: x.params }, zone)?.wall)).filter(x => x !== undefined);
    const put = wall => { const a = moment(wall, where), b = start.day ? moment(wall + length, where) : a + length; if (b > from && a < to && !skip.has(a) && (single || !moved.get(e.UID?.[0].value)?.has(a))) out.push([a, b, start.day ? 'away' : 'meeting']); };
    if (e.RRULE && !single) for (const wall of repeats(start.wall, e.RRULE[0].value, where, to + 2 * DAY)) put(wall); else put(start.wall);
    extra.forEach(put);
  }
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, MOST);
}
