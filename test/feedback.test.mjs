import { describe as group, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startServer } from '../dev/server.mjs';
import { decodeInvite } from '../src/core/channel.js';
import { PROJECT, REPO, describe, issueUrl } from '../src/core/project.js';
import { pause, user } from './helpers.mjs';

const template = kind => readFileSync(new URL(`../.github/ISSUE_TEMPLATE/${kind}.yml`, import.meta.url), 'utf8');
group('Feedback', () => {
  test('The form in the app and the templates on GitHub have the same fields', () => {
    const src = readFileSync(new URL('../src/ui/feedback.js', import.meta.url), 'utf8'), [, wunsch, fehler] = src.match(/ {2}wunsch: (.*?)\n {2}fehler: (.*?)\n\};/s);
    for (const [kind, part] of Object.entries({ wunsch, fehler })) assert.deepEqual([...template(kind).matchAll(/^ {4}id: (\w+)/gm)].map(x => x[1]).sort(), [...[...part.matchAll(/\bid: '(\w+)'/g)].map(x => x[1]), 'was', 'wo', 'umgebung'].sort(), kind);
  });
  test('The invite belongs to the project account; the same one is on GitHub', () => {
    assert.equal(decodeInvite(PROJECT.code).pubkey, PROJECT.pubkey);
    const link = readFileSync(new URL('../.github/ISSUE_TEMPLATE/config.yml', import.meta.url), 'utf8').match(/url: "(.*)"/)[1]; assert.deepEqual([decodeInvite(link).code, decodeInvite(link).name], [PROJECT.code, PROJECT.name]);
  });
  test('Address: special characters stay intact, empty values are left out, too long does not work', () => {
    const url = new URL(issueUrl('fehler', 'Fehler: a & b', { was: 'Zeile 1\n#2 & 100 % 🙂', wo: '' }));
    assert.equal(url.origin + url.pathname, `${REPO}/issues/new`); assert.deepEqual([...url.searchParams], [['template', 'fehler.yml'], ['title', 'Fehler: a & b'], ['was', 'Zeile 1\n#2 & 100 % 🙂']]);
    assert.equal(issueUrl('wunsch', 'x', { was: 'ü'.repeat(3000) }), null);
  });
  test('Device from the browser user agent', () => {
    assert.deepEqual(describe('Mozilla/5.0 (Linux; Android 14; SM-S921B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36'), { system: 'Android 14, SM-S921B', browser: 'Chrome 140' });
    assert.deepEqual(describe('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'), { system: 'Android 10', browser: 'Chrome 140' });
    assert.deepEqual(describe('Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'), { system: 'iOS 18, iPhone', browser: 'Safari 18' });
    assert.deepEqual(describe('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0'), { system: 'Windows', browser: 'Edge 140' });
    assert.deepEqual(describe('Mozilla/5.0 (X11; Linux x86_64; rv:143.0) Gecko/20100101 Firefox/143.0'), { system: 'Linux', browser: 'Firefox 143' });
    assert.deepEqual(describe(''), { system: '', browser: '' });
  });
  test('The project learns the name, but not what I love', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), cards = () => [...a.outbox.values()].filter(e => e.conv === PROJECT.pubkey && [1011, 1030].includes(e.event.kind)).map(e => JSON.parse(e.event.content));
    await a.saveFavorite({ title: 'Geheime Liebe', why: '', topic: { id: 'jazz', text: 'Jazz' } });
    for (const r of a.relayMap.values()) r.publish = async () => ({ ok: false }); // leave it there so that the outbox can be inspected
    await a.join({ ...decodeInvite(PROJECT.code), name: PROJECT.name }, ''); await a.saveFavorite({ title: 'Noch eine', why: '', topic: { id: 'jazz', text: 'Jazz' } }); await pause(300);
    assert.ok(cards().length); for (const c of cards()) { assert.equal(c.name, 'Anna'); assert.ok(!('likes' in c)); }
    assert.equal(a.displayName(PROJECT.pubkey), PROJECT.name); await s.close();
  });
});
