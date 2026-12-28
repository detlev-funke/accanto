// Zeiträume für die Suche, nach dem Kalender des Geräts. Tage zählen über den Kalender und nicht in 24 Stunden, sonst stimmten sie bei der Zeitumstellung nicht.
export const SPANS = ['today', 'yesterday', 'week', 'lastweek', 'month', 'lastmonth', 'year'];
const read = day => /^\d{4}-\d\d-\d\d$/.test(day ?? '') ? day.split('-').map(Number) : null;

/**
 * span: eins aus SPANS oder { from, to } als „2026-03-09“, beide eingeschlossen, eins darf leer sein; null: jederzeit.
 * firstDay: womit die Woche beginnt, 1 Montag … 7 Sonntag. → { from, to } in Sekunden, to gehört nicht mehr dazu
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
  if (a && b && span.from > span.to) [a, b] = [b, a]; // verkehrt herum eingegeben
  return { from: a ? at(a[0], a[1] - 1, a[2]) : -Infinity, to: b ? at(b[0], b[1] - 1, b[2] + 1) : Infinity };
}
