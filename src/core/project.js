// Wohin Rückmeldungen gehen: öffentlich auf GitHub oder verschlüsselt an das Konto des Projekts.
// Die Einladung ist absichtlich öffentlich. Sie erlaubt nur, dem Projekt zu schreiben; lesen kann es nur, wer den Schlüssel des Kontos hat.
export const REPO = 'https://github.com/detlev-funke/accanto';
export const PROJECT = { name: 'Accanto-Projekt', pubkey: '33e6d793a95f0a5659a1094e776b79c042db7bf555ff4975b1f2c46e67fca42f', code: 'ATPm15OpXwpWWaEJTndrecBC23v1Vf9JdbHyxG5n_KQvY2k8nJJhBxu3pHlJp1WM4Q' };

const MAX_URL = 7500; // darüber antwortet GitHub nur noch mit einem Fehler
/** Adresse des vorausgefüllten Formulars; die Namen der Felder sind die ids in .github/ISSUE_TEMPLATE. null: zu lang */
export function issueUrl(kind, title, fields) {
  const url = new URL(`${REPO}/issues/new`), q = url.searchParams;
  q.set('template', `${kind}.yml`); q.set('title', title);
  for (const [id, value] of Object.entries(fields)) if (value) q.set(id, value);
  return url.href.length <= MAX_URL ? url.href : null;
}
/** Betriebssystem, Gerät und Browser aus der Kennung des Browsers, so knapp wie möglich */
export function describe(ua) {
  const android = ua.match(/Android ([\d.]+)(?:; ([^;)]+?))?(?: Build\/[^;)]*)?[;)]/), ios = ua.match(/(iPhone|iPad).*? OS (\d+)[_\d]*/);
  const model = android?.[2] && !/^(K|wv|Mobile|Tablet)$/.test(android[2]) ? android[2] : '';
  const system = android ? `Android ${android[1]}` : ios ? `iOS ${ios[2]}` : ua.match(/Windows|Mac OS X|CrOS|Linux/)?.[0].replace('Mac OS X', 'macOS').replace('CrOS', 'ChromeOS') ?? '';
  const [, browser, version] = ua.match(/(Edg|OPR|Firefox|FxiOS|CriOS)[A-Za-z]*\/(\d+)/) ?? ua.match(/(Chrome)\/(\d+)/) ?? ua.match(/(Safari)\/(\d+)/)?.with(2, ua.match(/Version\/(\d+)/)?.[1] ?? '') ?? [];
  const names = { Edg: 'Edge', OPR: 'Opera', FxiOS: 'Firefox', CriOS: 'Chrome' };
  return { system: [system, model || (ios?.[1] ?? '')].filter(Boolean).join(', '), browser: browser ? `${names[browser] ?? browser} ${version}`.trim() : '' };
}
