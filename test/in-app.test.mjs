// From the browser into the app: in the end Android must have exactly the invite link again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appLink } from '../src/ui/in-app.js';

/** How Android reads the address (Intent.parseUri): the last “#” splits it, after that come details separated by “;” */
function parse(uri) {
  const i = uri.lastIndexOf('#'); assert.ok(uri.startsWith('#Intent;', i) && uri.endsWith(';end'));
  const parts = Object.fromEntries(uri.slice(i + 8, -4).split(';').map(x => { const at = x.indexOf('='); return [x.slice(0, at), decodeURIComponent(x.slice(at + 1))]; }));
  return { url: `${parts.scheme}:${uri.slice(7, i)}`, ...parts };
}
test('Link arrives unchanged, even with special characters in the name', () => {
  for (const name of ['Ben', 'O\'Neil & Söhne #1; (neu)', '100 % ;end']) {
    const link = `https://detlev-funke.github.io/accanto/#/add/AeWk2b-_x?n=${encodeURIComponent(name)}`, x = parse(new URL(appLink(link)).href);
    assert.equal(new URL(x.url).href, new URL(link).href); assert.equal(x.package, 'org.accanto.app'); const back = new URL(x['S.browser_fallback_url']); assert.equal(back.search, '?app=fehlt'); back.search = ''; assert.equal(back.href, new URL(link).href); // without the app: back, with the invite
  }
});
test('Manifest accepts the links the dialog points to', () => {
  const manifest = readFileSync(new URL('../android/AndroidManifest.xml', import.meta.url), 'utf8');
  assert.match(manifest, /package="org\.accanto\.app"/); const link = manifest.match(/<intent-filter>(?:(?!<\/intent-filter>)[^])*?android:host="detlev-funke\.github\.io"[^]*?<\/intent-filter>/)[0];
  assert.match(link, /android:scheme="https"/); assert.deepEqual([...link.matchAll(/android:path\w*="[^"]*"/g)].map(m => m[0]), ['android:path="/accanto/"', 'android:path="/accanto/index.html"'], 'the app itself, but not the posters');
});
