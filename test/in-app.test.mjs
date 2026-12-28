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
    assert.equal(new URL(x.url).href, new URL(link).href); assert.equal(x.package, 'org.accanto.app'); assert.match(x['S.browser_fallback_url'], /^https:\/\/github\.com\/detlev-funke\/accanto\/releases/);
  }
});
test('Ausweis der Seite passt zu App und Manifest', () => {
  const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'), [{ target }] = JSON.parse(read('android/links/.well-known/assetlinks.json')), manifest = read('android/AndroidManifest.xml');
  assert.ok(manifest.includes(`package="${target.package_name}"`)); assert.match(target.sha256_cert_fingerprints[0], /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  assert.match(manifest, /autoVerify="true">\s*<action android:name="android.intent.action.VIEW"/);
});
