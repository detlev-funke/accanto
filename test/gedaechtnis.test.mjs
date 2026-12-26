// Von langen Verläufen liegt nur das Neueste im Arbeitsspeicher. Alles andere muss sich trotzdem verhalten, als wäre es da.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { marksOf, wayOf } from '../src/core/rows.js';
import { MemoryStore } from './memory-store.mjs';
import { pair, pause, until, user } from './helpers.mjs';

const N = 450, id = n => n.toString(16).padStart(64, '0'), old = i => id(1000 + i), done = async (s, ...all) => { all.forEach(m => m.stop()); await s.close(); };
const awake = m => [...m.msgs.values()].filter(x => !x.asleep).length, asleep = (m, x) => m.msgs.get(x)?.asleep === true;
/** Legt i a und b denselben alten Verlauf in die Datenbank und startet beide neu. */
async function history(s, a, b, toB, fromA, change = () => ({})) {
  a.stop(); b.stop(); await pause(30);
  const now = Math.floor(Date.now() / 1000), out = [];
  for (const [m, conv] of [[a, toB], [b, fromA]]) {
    for (let i = 0; i < N; i++) {
      const mine = (i % 2 === 0) === (m === a), from = i % 2 === 0 ? fromA : toB;
      const x = { id: old(i), conv, from, mine, ts: now - 5000 + i, kind: 'text', type: 'text', text: `Satz ${i}`, file: null, style: null, tags: [], replyTo: null, links: [], reactions: {}, editedAt: null, deleted: false, saved: null, status: mine ? 'sent' : null, via: m.contact(conv).keys.map(k => k.id), unread: false, ...(mine ? { got: { [conv]: 2 } } : { told: 2 }), ...change(i, mine) };
      await m.mem.put('messages', { ...x, way: wayOf(x), marks: marksOf(x, !!x.unread) });
    }
    const again = await user(s, '', { store: m.mem }); out.push(again);
  }
  return out;
}
const world = async change => { const s = await startServer({ port: 0 }), [a0, b0, toB, fromA] = await pair(s), [a, b] = await history(s, a0, b0, toB, fromA, change); return { s, a, b, toB, fromA }; };
const text = async (m, conv, x) => (await m.messages(conv)).find(y => y.id === x);

describe('Langer Verlauf', () => {
  test('Nach dem Start liegen nur die neuesten im Speicher; gelesen wird trotzdem alles, in der richtigen Reihenfolge, und danach schläft es wieder ein', async () => {
    const { s, a, b, toB } = await world(); assert.ok(awake(a) <= 210, `${awake(a)} wach`); assert.ok(a.hasOlder(toB)); assert.equal(a.message(old(3)), null); assert.equal(a.conversation(toB).last.text, `Satz ${N - 1}`);
    assert.equal((await a.messages(toB, { now: true })).length, 200); const all = await a.messages(toB); assert.deepEqual(all.map(m => m.text), Array.from({ length: N }, (_, i) => `Satz ${i}`)); assert.ok(!a.hasOlder(toB)); assert.equal(a.message(old(3)).text, 'Satz 3');
    const release = a.hold(toB); a.calm = true; await pause(3300); assert.equal(awake(a), N, 'offen bleibt alles da'); release(); await until(() => awake(a) <= 210, 'eingeschlafen'); assert.equal((await a.messages(toB)).length, N); await done(s, a, b);
  });

  test('Alte Nachrichten bearbeiten, löschen, beantworten, darauf reagieren und nur hier entfernen', async () => {
    const { s, a, b, toB, fromA } = await world();
    await a.edit(old(0), { text: 'geändert' }); await a.react(old(1), '🎉'); await a.remove(old(2), { everyone: true }); await a.remove(old(4), { everyone: false }); await a.send(toB, { text: 'dazu', replyTo: old(5) });
    await until(async () => (await text(b, fromA, old(0))).text === 'geändert' && (await text(b, fromA, old(1))).reactions[fromA] === '🎉' && (await text(b, fromA, old(2))).deleted, 'bei Ben angekommen');
    await until(async () => (await b.messages(fromA)).at(-1).text === 'dazu', 'Antwort'); const reply = (await b.messages(fromA)).at(-1); assert.equal(b.message(reply.replyTo).text, 'Satz 5'); assert.equal((await b.messages(fromA)).length, N + 1);
    const mine = await a.messages(toB); assert.equal(mine.length, N); assert.ok(!mine.some(m => m.id === old(4))); assert.ok(mine.find(m => m.id === old(2)).deleted);
    await done(s, a, b); const s2 = await startServer({ port: 0 }), a2 = await user(s2, '', { store: a.mem }); assert.ok(asleep(a2, old(0)) && a2.msgs.get(old(4)).gone);
    assert.equal((await text(a2, toB, old(0))).text, 'geändert'); assert.equal((await a2.messages(toB)).length, N); await done(s2, a2);
  });

  test('Suche, Übersichten und Threads finden Altes; Bilder ohne Galerie werden nachgeholt, ohne alles zu laden', async () => {
    const pic = i => ({ type: 'image', kind: 'file', text: '', file: { url: 'https://example.org/x', mime: 'image/png', name: `Foto${i}.png` } });
    const { s, a, b, toB, fromA } = await world(i => i === 7 ? { text: 'Heuhaufen mit Nadel https://example.org', links: ['https://example.org'], tags: ['alt'] } : i === 9 || i === 10 ? pic(i) : {});
    const open = await a.unsaved(); assert.deepEqual(open.map(m => m.file.name), ['Foto9.png']); assert.ok(awake(a) <= 210); await a.setSaved(old(9), 'content://1'); assert.deepEqual(await a.unsaved(), []);
    assert.deepEqual((await a.search('hauf nad')).messages.map(m => m.id), [old(7)]); assert.deepEqual((await b.search('foto', { conv: fromA })).messages.map(m => m.id), [old(10), old(9)]);
    assert.equal((await b.media({ type: 'link' })).length, 1); assert.equal((await a.media({ conv: toB, type: 'image' })).find(m => m.id === old(9)).saved, 'content://1'); assert.deepEqual((await a.messages(toB)).filter(m => m.tags.includes('alt')).map(m => m.id), [old(7)]); await done(s, a, b);
  });

  test('Ungelesenes und fällige Quittungen bleiben wach, egal wie alt', async () => {
    const { s, a, b, toB } = await world((i, mine) => i < 20 && !mine ? { unread: true, told: 1 } : i < 20 && mine ? { got: undefined } : {});
    assert.equal(a.conversation(toB).unread, 10); await a.markRead(toB); assert.equal(a.conversation(toB).unread, 0);
    await until(async () => (await b.messages(a.me.pubkey)).filter(m => m.mine).every(m => m.got?.[a.me.pubkey] === 2), 'gelesen gemeldet'); a.calm = true; await until(() => awake(a) <= 210, 'eingeschlafen');
    a.stop(); const a2 = await user(s, '', { store: a.mem }); assert.equal(a2.conversation(toB).unread, 0); assert.ok(awake(a2) <= 210); await done(s, a2, b);
  });

  test('Chat löschen und Kontakt entfernen erreichen auch, was schläft', async () => {
    const { s, a, b, toB, fromA } = await world(); await a.deleteConversation(toB); assert.equal((await a.messages(toB)).length, 0); assert.equal([...a.mem.tables.messages.values()].filter(m => !m.gone).length, 0);
    await b.removeContact(fromA); assert.equal(b.mem.tables.messages.size, 0); assert.equal(b.msgs.size, 0); await done(s, a, b);
  });

  test('Ein neues Gerät holt einen langen Verlauf und behält nur das Neueste im Speicher; Doppeltes kommt nicht zweimal', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s); for (let i = 0; i < 330; i++) await a.send(toB, { text: `Nr ${i}` }); const [first] = await a.messages(toB); await a.edit(first.id, { text: 'Nr 0 neu' }); await until(async () => (await b.messages(fromA)).length === 330, 'bei Ben', 20_000);
    const a2 = await user(s, '', { nsec: a.me.nsec, store: new MemoryStore() }); await until(() => a2.msgs.size === 330, 'geholt', 20_000); await pause(300); a2.calm = true; await until(() => awake(a2) <= 210, 'eingeschlafen', 9000);
    a2.mem.tables.seen.clear(); a2.stop(); for (const k of [...a2.mem.tables.kv.keys()]) if (k.startsWith('sync:')) a2.mem.tables.kv.delete(k); const a3 = await user(s, '', { store: a2.mem }); await pause(1500);
    const all = await a3.messages(toB); assert.equal(all.length, 330); assert.equal(all.find(m => m.id === first.id).text, 'Nr 0 neu'); assert.equal(new Set(all.map(m => m.text)).size, 330); await done(s, a, b, a3);
  });
});
