// Retention time on the servers, resending and syncing the own devices after a long break
import assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import * as backup from '../src/core/backup.js';
import { connect, got, inject, pair, pause, secretOf, texts, until, user } from './helpers.mjs';
import * as nostr from '../src/core/nostr.js';

const DAY = 86400, wraps = s => [...s.events.values()].filter(e => e.kind === 1059);
const days = e => { const x = e.tags.find(t => t[0] === 'expiration')?.[1]; return x ? (Number(x) - e.created_at) / DAY - 2 : 0; };
/** The device was off for this many days, and there are no old envelopes left on the servers. */
async function away(s, m, n) {
  m.stop(); await pause(50); const g = await m.mem.get('kv', 'geraet'); g.v.at -= n * DAY; await m.mem.put('kv', g);
  for (const kv of await m.mem.getAll('kv')) if (kv.k.startsWith('sync:')) { kv.v.at -= n * DAY; await m.mem.put('kv', kv); }
}
const forget = s => { for (const e of wraps(s)) s.events.delete(e.id); };
const what = m => m.sync.view().lines.map(l => l.what), times = m => what(m).filter(w => w === 'fertig').length, done = (m, ms = 15_000) => { const n = times(m); return until(() => times(m) > n, 'synced', ms); };
const heard = m => { const all = []; m.addEventListener('change', e => { if (e.detail.type === 'sync' && e.detail.what !== 'line') all.push(`${e.detail.what} ${e.detail.n}`); }); return all; };

suite('Vorhaltezeit und Abgleich', { concurrency: true }, () => {
  test('Every envelope carries an expiry date that does not reveal when it was sent; basics last longer, the vault for ever', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s); await until(() => !a.outbox.size && !b.outbox.size, 'quiet');
    assert.deepEqual([...new Set(wraps(s).map(days))].sort((x, y) => x - y).filter(x => ![14, 90].includes(x)), []); assert.ok(wraps(s).some(e => days(e) === 90), 'introduction');
    for (const e of s.events.values()) if (e.kind === 30078) assert.equal(days(e), 0);
    const now = nostr.now(), before = new Set(wraps(s).map(e => e.id)), fresh = () => wraps(s).filter(e => !before.has(e.id));
    const x = await a.send(toB, { text: 'eins' }); await got(b, x.id); await until(() => fresh().length >= 1, 'there'); for (const e of fresh()) { assert.equal(days(e), 14); assert.ok(Number(e.tags.find(t => t[0] === 'expiration')[1]) >= now + 14 * DAY, 'at least that long'); before.add(e.id); }
    await a.setSettings({ keep: 30 }); await until(() => !a.outbox.size, 'quiet'); await pause(200); for (const e of wraps(s)) before.add(e.id); const y = await a.send(toB, { text: 'zwei' }); await until(() => fresh().some(e => days(e) === 30), 'one month'); await got(b, y.id);
    await a.setSettings({ keep: 0 }); const z = await a.send(toB, { text: 'drei' }); await until(() => fresh().some(e => days(e) === 0), 'no limit'); await got(b, z.id);
    await a.setSettings({ keep: 13 }); assert.equal(a.settings.keep, 0, 'unknown values change nothing');
    const a2 = await user(s, '', { nsec: a.me.nsec }); assert.equal(a2.settings.keep, 0, 'applies on all devices'); await s.close();
  });

  test('If the other side was not there until shortly before expiry, the same thing goes out again, otherwise not', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), first = await a.send(toB, { text: 'kommt an' }); await got(b, first.id); await until(() => a.message(first.id).got, 'receipt received'); await until(() => ![...a.held.keys()].includes(first.id), 'collected');
    b.stop(); const late = await a.send(toB, { text: 'lange her' }), typo = await a.send(toB, { text: 'falsch' }); await a.edit(typo.id, { text: 'richtig' }); const gone = await a.send(toB, { text: 'weg' }); await a.remove(gone.id, { everyone: true });
    await until(() => !a.outbox.size, 'is on the server'); assert.equal(a.held.has(gone.id), false); assert.equal((await a.mem.getAll('held')).length, a.held.size);
    a.stop(); for (const x of await a.mem.getAll('held')) { x.at -= 13.5 * DAY; await a.mem.put('held', x); } forget(s);
    const again = await user(s, '', { store: a.mem }); await until(() => wraps(s).length >= 4, 'once more'); await until(() => !again.outbox.size, 'sent out'); assert.equal(again.message(late.id).status, 'sent');
    const n = wraps(s).length; again.retry(); again.stop(); const third = await user(s, '', { store: a.mem }); await pause(600); assert.equal(wraps(s).length, n, 'only once');
    const b2 = await user(s, '', { store: b.mem }); await got(b2, late.id); await until(async () => (await texts(b2, fromA)).includes('richtig'), 'edit'); assert.ok(!(await texts(b2, fromA)).includes('weg'));
    await until(() => third.held.size <= 1, 'collected'); await s.close();
  });

  test('After three weeks: the other device sends exactly what is missing, including edits, deletions and read states', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), a2 = await user(s, '', { nsec: a.me.nsec }); await until(() => a2.isContact(toB), 'contact'); await until(() => a2.sync.view().waiting === 0 && !a2.sync.busy, 'first sync', 15_000);
    const old = await b.send(fromA, { text: 'kennen beide' }), change = await a.send(toB, { text: 'alte Fassung' }), drop = await a.send(toB, { text: 'verschwindet' }); for (const x of [old, change, drop]) await got(a2, x.id); await pause(300);
    await away(s, a2, 21);
    const x = await b.send(fromA, { text: 'verpasst' }), y = await a.send(toB, { text: 'meine Antwort' }), note = await a.send(a.me.pubkey, { text: 'Notiz' }); await got(a, x.id); await a.react(x.id, '🎉'); await a.edit(change.id, { text: 'neue Fassung' }); await a.remove(drop.id, { everyone: true }); await a.markRead(toB);
    await until(() => b.message(y.id) && !a.outbox.size && !b.outbox.size, 'delivered'); await until(() => a.message(y.id).got, 'receipt received'); await pause(300); forget(s);
    const files = s.blobs.size, back = await user(s, '', { store: a2.mem }), said = heard(back); assert.ok(!back.message(x.id));
    await done(back); await pause(100);
    assert.deepEqual((await texts(back, toB)).sort(), ['meine Antwort', 'neue Fassung', 'kennen beide', 'verpasst', '†'].sort()); assert.deepEqual(await texts(back, a.me.pubkey), ['Notiz']);
    assert.deepEqual(back.message(x.id).reactions, { [a.me.pubkey]: '🎉' }); assert.equal(back.message(x.id).unread, false); assert.equal(back.message(old.id).unread, false, 'read state comes along'); assert.equal(back.conversation(toB).unread, 0); assert.ok(back.message(y.id).got[toB]);
    assert.deepEqual(said, ['start 3', 'done 3']); assert.deepEqual(what(back).slice(0, 4), ['fertig', 'beginn', 'frage', 'weg']); assert.equal(back.sync.view().waiting, 0); await until(() => what(a)[0] === 'gegeben', 'log on the other side'); assert.equal(a.sync.view().lines[0].n, 3); assert.equal(s.blobs.size, files, 'small things need no file');
    // Afterwards it is quiet again, even after a restart
    back.stop(); const n = wraps(s).length; const once = await user(s, '', { store: a2.mem }); await until(() => !once.sync.busy, 'quiet'); await pause(1500); assert.equal(wraps(s).length, n); await s.close();
  });

  test('New device gets the whole history as an encrypted file, which then disappears; of two devices one answers', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s); let last; for (let i = 0; i < 260; i++) last = await a.send(toB, { text: `Nachricht ${i} ${nostr.now()} ${Array.from({ length: 6 }, Math.random).join('')}` });
    await got(b, last.id); await until(() => !a.outbox.size, 'delivered', 20_000); const a2 = await user(s, '', { nsec: a.me.nsec }); await until(async () => (await texts(a2, toB)).length === 260, 'second device', 20_000); await until(() => !a2.sync.view().waiting && !a2.sync.busy, 'done', 20_000);
    await until(() => !a.outbox.size && !a2.outbox.size, 'quiet'); await pause(500); forget(s); const files = s.blobs.size; let most = files; const eye = setInterval(() => { most = Math.max(most, s.blobs.size); }, 5);
    a.sync.dice = () => 0; a2.sync.dice = () => .99; // otherwise both may happen to draw the same wait and both answer, which is harmless but not what is tested here
    const a3 = await user(s, '', { nsec: a.me.nsec }); await done(a3, 25_000); clearInterval(eye); assert.equal((await texts(a3, toB)).length, 260); assert.ok(most > files, 'went via the file server'); await until(() => s.blobs.size === files, 'cleaned up');
    await pause(500); assert.equal([a, a2].filter(m => what(m)[0] === 'gegeben' && m.sync.view().lines[0].n === 260).length, 1, 'only one has answered'); await s.close();
  });

  test('If no other device is there, the question waits; if one comes later, it continues', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), a2 = await user(s, '', { nsec: a.me.nsec }); await until(() => a2.isContact(toB) && !a2.sync.busy && !a2.sync.view().waiting, 'ready', 15_000); await away(s, a2, 30);
    const x = await a.send(toB, { text: 'nur auf dem ersten' }); await got(b, x.id); await until(() => !a.outbox.size, 'gone out'); a.stop(); forget(s);
    const back = await user(s, '', { store: a2.mem }), said = heard(back); await until(() => what(back)[0] === 'frage', 'asked', 10_000); await pause(1500); assert.ok(back.sync.view().waiting); assert.deepEqual(said, []); assert.equal(back.waking(), '', 'may sleep');
    const again = await user(s, '', { store: a.mem }); await done(back); assert.ok((await texts(back, toB)).includes('nur auf dem ersten')); again.stop(); await s.close();
  });

  test('When turned off nobody asks; nor after short breaks; acquaintances over Bluetooth and broken data stay out', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna', { devices: false }), b = await user(s, 'Ben'); await connect(a, b); const me = a.me.pubkey;
    await until(() => !a.sync.busy && !a.outbox.size, 'quiet'); await away(s, a, 40); const n = wraps(s).length, again = await user(s, '', { store: a.mem }); await pause(1800); assert.deepEqual(what(again), []); assert.equal(wraps(s).length, n);
    await until(() => !b.sync.busy && !b.outbox.size, 'quiet'); await away(s, b, 4); const b2 = await user(s, '', { store: b.mem }); await pause(1800); assert.deepEqual(what(b2), []);
    // A contact can neither ask nor answer, not even in the shared channel
    const K = secretOf(b2, me), sent = wraps(s).length; for (const kind of [1032, 1033]) await inject(s, again, K, { kind, content: JSON.stringify({ q: 'a'.repeat(16), d: 'b'.repeat(16), w: 'web', from: 0, n: 1, i: 0, of: 1, full: true, have: { z: false, b: '' }, pack: { z: false, b: '' } }), tags: [['p', b2.me.pubkey]], created_at: nostr.now() });
    await pause(1500); assert.deepEqual(what(b2), []); assert.equal(wraps(s).length, sent + 2);
    assert.equal(backup.check('messages', { id: 'x' }), null); await s.close();
  });
});
