// Periods for the search, by the device's calendar. Days are counted by the calendar and not in 24 hours, otherwise they would be wrong when the clocks change.
export const SPANS = ['today', 'yesterday', 'week', 'lastweek', 'month', 'lastmonth', 'year'];
const read = day => /^\d{4}-\d\d-\d\d$/.test(day ?? '') ? day.split('-').map(Number) : null;

/**
 * span: one of SPANS or { from, to } as “2026-03-09”, both inclusive, one may be empty; null: any time.
 * firstDay: what the week starts with, 1 Monday … 7 Sunday. → { from, to } in seconds, to is no longer included
 */
export function bounds(span, { now = new Date(), firstDay = 1 } = {}) {
  const at = (y, m, d) => new Date(y, m, d).getTime() / 1000, y = now.getFullYear(), m = now.getMonth(), d = now.getDate(), monday = d - (now.getDay() - firstDay + 7) % 7;
  switch (span) {
    case 'today': return { from: at(y, m, d), to: at(y, m, d + 1) };
    case 'yesterday': return { from: at(y, m, d - 1), to: at(y, m, d) };
    case 'week': return { from: at(y, m, monday), to: at(y, m, monday + 7) };
    case 'lastweek': return { from: at(y, m, monday - 7), to: at(y, m, monday) };
    case 'month': return { from: at(y, m, 1), to: at(y, m + 1, 1) };
    case 'lastmonth': return { from: at(y, m - 1, 1), to: at(y, m, 1) };
    case 'year': return { from: at(y, 0, 1), to: at(y + 1, 0, 1) };
  }
  let a = read(span?.from), b = read(span?.to);
  if (a && b && span.from > span.to) [a, b] = [b, a]; // entered the wrong way round
  return { from: a ? at(a[0], a[1] - 1, a[2]) : -Infinity, to: b ? at(b[0], b[1] - 1, b[2] + 1) : Infinity };
}
