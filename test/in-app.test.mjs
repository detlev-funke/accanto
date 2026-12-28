// Aus dem Browser in die App: Android muss am Ende wieder genau den Einladungslink haben.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appLink } from '../src/ui/in-app.js';

/** So liest Android die Adresse (Intent.parseUri): das letzte „#“ trennt, dahinter stehen Angaben mit „;“ dazwischen */
function parse(uri) {
  const i = uri.lastIndexOf('#'); assert.ok(uri.startsWith('#Intent;', i) && uri.endsWith(';end'));
  const parts = Object.fromEntries(uri.slice(i + 8, -4).split(';').map(x => { const at = x.indexOf('='); return [x.slice(0, at), decodeURIComponent(x.slice(at + 1))]; }));
  return { url: `${parts.scheme}:${uri.slice(7, i)}`, ...parts };
}
test('Link kommt unverändert an, auch mit Sonderzeichen im Namen', () => {
  for (const name of ['Ben', 'O\'Neil & Söhne #1; (neu)', '100 % ;end']) {
    const link = `https://detlev-funke.github.io/accanto/#/add/AeWk2b-_x?n=${encodeURIComponent(name)}`, x = parse(new URL(appLink(link)).href);
    assert.equal(new URL(x.url).href, new URL(link).href); assert.equal(x.package, 'org.accanto.app'); const back = new URL(x['S.browser_fallback_url']); assert.equal(back.search, '?app=fehlt'); back.search = ''; assert.equal(back.href, new URL(link).href); // ohne App: zurück, mit Einladung
  }
});
test('Manifest nimmt die Links an, auf die der Dialog zeigt', () => {
  const manifest = readFileSync(new URL('../android/AndroidManifest.xml', import.meta.url), 'utf8');
  assert.match(manifest, /package="org\.accanto\.app"/); assert.match(manifest, /android:scheme="https" android:host="detlev-funke\.github\.io" android:pathPrefix="\/accanto\/"/);
});
