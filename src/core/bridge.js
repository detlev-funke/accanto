// A bridge is a member that belongs to a machine: it keeps shared tasks in step with awork or Jira and knows from calendars and Personio when someone is busy.
// It runs on a server of one's own (server/bruecke.mjs) and speaks the same protocol as everyone else. What it tells: which projects there are, which group belongs to which, and to each person only their own busy times.
export const SERVICES = ['awork', 'jira', 'calendar', 'personio'], KINDS = ['meeting', 'away', 'vacation'];
const MOST = 300, PROJECTS = 500, PROJECT = /^(awork|jira):[\w.-]{1,80}$/;
const word = (x, n) => typeof x === 'string' ? x.replace(/[\p{Cc}\p{Bidi_Control}\s]+/gu, ' ').trim().slice(0, n) : '';
export const cleanMail = x => { const mail = word(x, 200).toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? mail : ''; };
/** Address of a calendar; webcal is just another name for https */
export function cleanFeed(x) { try { const u = new URL(word(x, 2000).replace(/^webcals?:/i, 'https:')); return u.protocol === 'https:' && !u.username ? u.href : ''; } catch { return ''; } }
export function cleanProject(x) { const name = word(x?.name, 120), url = cleanFeed(x?.url); return PROJECT.test(x?.id) && name ? { id: x.id, name, ...(url && { url }) } : null; }
/** Sorted, only what makes sense: [[from, to, kind]] in seconds */
export const cleanBusy = list => (Array.isArray(list) ? list : []).filter(x => Array.isArray(x) && [x[0], x[1]].every(n => Number.isSafeInteger(n) && n > 0 && n < 1e11) && x[1] > x[0] && KINDS.includes(x[2])).map(([a, b, kind]) => [a, b, kind]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, MOST);
/** What a bridge says about itself and about me: { services, projects, mail, feed: does it have my calendar?, trouble: services that do not answer } */
export function cleanCard(x) {
  const list = (all, ok) => (Array.isArray(all) ? all : []).filter(ok), services = SERVICES.filter(s => list(x?.services, () => true).includes(s)); if (!services.length) return null;
  return { services, projects: list(x.projects, () => true).slice(0, PROJECTS).map(cleanProject).filter(Boolean), mail: cleanMail(x.mail), feed: x.feed === true, taken: x.taken === true, trouble: SERVICES.filter(s => list(x.trouble, () => true).includes(s)) };
}
/** What matters most wins; what follows directly counts as well. → { s, until, next: when something changes } */
export function busyNow(list, now = Date.now() / 1000) {
  const next = Math.min(...list.flatMap(([a, b]) => [a, b]).filter(ts => ts > now));
  for (const kind of ['vacation', 'away', 'meeting']) {
    const mine = list.filter(x => x[2] === kind); let until = now;
    for (const [a, b] of mine) if (a <= until + 60 && b > until && (a <= now || until > now)) until = b;
    if (until > now) return { s: kind, until, next };
  }
  return { s: '', until: 0, next };
}
