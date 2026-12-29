// Makes the README pictures of the campfire: seven invented people in seven browsers with the simulated radio from test/radio.mjs instead of the Android shell.
// Usage: node dev/bilder-naehe.mjs [--en] (needs Playwright with Chromium). Result: docs/bilder/{lagerfeuer,funke,gefunden}.webp, with --en in docs/bilder/en/
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Air } from '../test/radio.mjs';
import { startServer } from './server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright'), EN = process.argv.includes('--en'), OUT = new URL(EN ? '../docs/bilder/en/' : '../docs/bilder/', import.meta.url);
const SIZE = { width: 390, height: 780 }, L = (de, en) => EN ? en : de;
mkdirSync(OUT, { recursive: true });
const server = await startServer({ port: Number(process.env.PORT ?? 0) }), browser = await chromium.launch(), air = new Air({ every: 300 });
air.rssi = -62;

/** One phone: the page believes it runs in the Android shell, its Bluetooth is the simulated air. */
async function open(name, topics, languages) {
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: L('de-DE', 'en-GB'), timezoneId: 'Europe/Berlin' });
  context.setDefaultTimeout(15_000);
  const page = await context.newPage(), radio = air.radio();
  let chain = Promise.resolve();
  const tell = e => { chain = chain.then(() => page.evaluate(x => globalThis.accantoEvent?.(x), JSON.stringify(e))).catch(() => {}); };
  radio.onevent = e => tell(e.data ? { ...e, data: Buffer.from(e.data).toString('base64') } : e);
  const shell = {
    ready: () => ({ version: '1', sdk: 35, radio: 'ready' }), 'radio.permit': () => ({ radio: 'ready' }), quiet: () => ({ quiet: false }),
    'radio.start': a => { tell({ t: 'radio', state: 'running' }); return radio.start(a.id); }, 'radio.rotate': a => radio.rotate(a.id), 'radio.stop': () => radio.stop(),
    'radio.connect': async a => ({ link: await radio.connect(a.id) }), 'radio.send': a => radio.send(a.link, Buffer.from(a.data, 'base64')), 'radio.close': a => radio.close(a.link),
  };
  await page.exposeFunction('shellCall', async (id, method, json) => {
    let r; try { r = { t: 'result', id, ok: true, value: await shell[method]?.(JSON.parse(json)) ?? null }; } catch (e) { r = { t: 'result', id, ok: false, error: e.message }; }
    tell(r);
  });
  await context.addInitScript(() => {
    globalThis.accantoNative = { call: (...a) => { globalThis.shellCall(...a); } };
    localStorage.setItem('accanto-einfuehrung', '1'); localStorage.setItem('accanto-ansicht', 'light');
  });
  await page.route('**/src/ui/app.js', async route => { const r = await route.fetch(); route.fulfill({ response: r, body: `${await r.text()}\nglobalThis.accanto = ctx;` }); });
  page.on('pageerror', e => console.warn(name, e.message));
  await page.goto(`${server.http}/`); await page.waitForFunction(() => globalThis.accanto?.m);
  await page.evaluate(async ([name, topics, languages]) => {
    const { m } = globalThis.accanto, { CATALOG } = await import('/src/core/interests.js');
    await m.createAccount(name); await m.setSettings({ languages, openTopics: true });
    for (const id of topics) await m.saveFavorite({ title: id, topic: CATALOG.find(c => c.id === id) });
    await m.lightFire();
  }, [name, topics, languages]);
  return page;
}
const go = (page, path) => page.evaluate(x => { location.hash = `#/${x}`; }, path);

/** Rounded corners and a fine border, transparent outside, like in bilder.mjs */
async function frame(name, page) {
  await page.evaluate(() => { const s = new CSSStyleSheet(); s.replaceSync('#toasts { visibility: hidden; }'); document.adoptedStyleSheets = [s]; return document.fonts.ready.then(() => {}); });
  await new Promise(r => setTimeout(r, 1200));
  const shot = (await page.screenshot()).toString('base64'), maker = await browser.newPage({ viewport: SIZE, deviceScaleFactor: 2 });
  await maker.setContent(`<style>body{margin:0;background:none}div{box-sizing:border-box;overflow:hidden;width:390px;height:780px;border:1.5px solid #8a7f90;border-radius:30px}img{display:block;width:100%}</style><div><img src="data:image/png;base64,${shot}"></div>`);
  await maker.waitForFunction(() => document.images[0].complete);
  const png = (await maker.screenshot({ omitBackground: true })).toString('base64');
  const webp = await maker.evaluate(async src => { const image = new Image(); image.src = `data:image/png;base64,${src}`; await image.decode(); const c = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }); c.getContext('2d').drawImage(image, 0, 0); return c.toDataURL('image/webp', .84).split(',')[1]; }, png);
  await maker.close(); writeFileSync(new URL(`${name}.webp`, OUT), Buffer.from(webp, 'base64')); console.log(`${name}.webp`);
}

try {
  const [nele, kim] = await Promise.all([
    open('Nele', ['climbing', 'guitar', 'cats', 'travelling', 'cooking', 'chess'], ['de', 'en']), open('Kim', ['climbing', 'guitar', 'cats', 'train-travel', 'photography'], ['de', 'en', 'it']),
    open('Alex', ['chess', 'baking', 'concerts'], ['de']), open('Sam', ['mountains', 'dogs'], ['en', 'fr']), open('Robin', ['jazz', 'cooking', 'city-trips', 'board-games', 'gardening'], ['de', 'en']),
    open('Toni', ['fermenting'], ['de', 'tr']), open('Luca', ['astronomy', 'robotics'], ['en']),
  ]);
  await go(nele, 'fire');
  await nele.waitForFunction(() => { const p = globalThis.accanto.m.fire().people; return p.length === 6 && p.filter(x => x.areas.length).length >= 5; });
  await frame('lagerfeuer', nele);
  const wave = L('Zuwinken', 'Wave'), id = await nele.evaluate(() => { const p = globalThis.accanto.m.fire().people; return p.toSorted((a, b) => b.topics.filter(x => x.both).length - a.topics.filter(x => x.both).length)[0].id; });
  const at = await nele.evaluate(x => globalThis.accanto.m.fire().people.findIndex(p => p.id === x), id);
  console.log('index', at, await nele.evaluate(() => [...document.querySelectorAll('main button, #main button')].map(b => b.getAttribute('aria-label') ?? b.textContent)));
  await nele.locator('button', { has: nele.locator('.spark-flame') }).or(nele.locator('button.spark')).first().waitFor();
  const label = await nele.evaluate(x => { const p = globalThis.accanto.m.fire().people.find(y => y.id === x); return p.areas.length; }, id);
  await nele.getByRole('button', { name: new RegExp(L(`${label} gemeinsame`, `${label} areas`)) }).first().click({ force: true });
  await nele.locator('dialog').getByRole('button', { name: wave }).waitFor();
  await frame('funke', nele);
  await nele.locator('dialog').getByRole('button', { name: wave }).click();
  await kim.evaluate(async () => { const { m } = globalThis.accanto, p = m.fire().people.toSorted((a, b) => b.topics.filter(x => x.both).length - a.topics.filter(x => x.both).length)[0]; await m.giveHeart(p.id, true); });
  await nele.getByText(L('Ihr habt euch gefunden', 'You found each other')).first().waitFor();
  await frame('gefunden', nele);
} finally { await browser.close(); air.close(); await server.close(); }
process.exit();
