// To-dos and diary: only for me, on all my own devices, and nothing written gets lost
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { cleanEntry, cleanTodo, dayOf, ENTRY_BYTES, fits, lost, noonOf, TODO_MAX } from '../src/core/jots.js';
import { MemoryStore } from './memory-store.mjs';
import { pair, pause, until, user } from './helpers.mjs';

const loaded = m => [...m.relayMap.values()].every(r => [...r.desks?.values() ?? []].length === 2 && [...r.desks.values()].every(d => d.loaded));
const two = async s => { const a = await user(s, 'Anna'), b = await user(s, '', { nsec: a.me.nsec }); await until(() => loaded(a) && loaded(b), 'synced'); return [a, b]; };
const again = async (s, m) => { const n = await user(s, '', { store: m.mem }); await until(() => loaded(n), 'synced'); return n; };
const list = m => m.todos().map(x => `${x.done ? '✓' : ''}${x.text}`), pages = m => m.diary().map(x => `${x.day} ${x.text}`).sort();
const same = (f, ...ms) => until(() => ms.every(m => JSON.stringify(f(m)) === JSON.stringify(f(ms[0]))), 'equal');

describe('Rules', () => {
  test('Texts and days are validated', () => {
    assert.equal(cleanTodo('  Milch\u202E \n Brot '), 'Milch \n Brot'); assert.equal(cleanTodo('x'.repeat(900)).length, TODO_MAX); assert.equal(cleanTodo(null), '');
    assert.equal(cleanEntry({ day: '2026-13-01', text: 'a' }).day, dayOf()); assert.equal(cleanEntry({ day: '2026-03-09', text: 'a', style: { id: 'quatsch' } }).style, null); assert.equal(dayOf(noonOf('2026-03-09')), '2026-03-09');
    assert.ok(fits('ä'.repeat(ENTRY_BYTES / 2 - 1))); assert.ok(!fits('\n'.repeat(ENTRY_BYTES / 2)));
  });
  test('Only what the other side did not know gets lost', () => {
    const v = (at, text, ...past) => ({ at: { entry: at }, entry: { ...(text && { text }), past } });
    const old = v(5, 'eins'), next = v(9, 'zwei', 5), other = v(8, 'drei', 5), gone = v(12, '', 5);
    assert.equal(lost(old, next, next), null); assert.equal(lost(next, old, next), null);
    assert.equal(lost(next, other, next).text, 'drei'); assert.equal(lost(other, next, next).text, 'drei');
    assert.equal(lost(next, gone, gone).text, 'zwei', 'deleted there, edited further here'); assert.equal(lost(v(20, 'neu', 5), gone, v(20, 'neu', 5)), null);
    assert.equal(lost(v(9, 'a', 5), v(9, 'b', 5), v(9, 'b', 5)) !== null, true, 'in the same second');
  });
});

describe('To-dos', () => {
  test('Create, tick off, edit, move to top, delete; everything on both devices, nothing with contacts and nothing in plain text', async () => {
    const s = await startServer({ port: 0 }), [a, b] = await two(s);
    const milk = await a.addTodo({ text: 'Milch' }), post = await a.addTodo({ text: 'Zur Post' }); await a.addTodo({ text: 'Anrufen' });
    assert.deepEqual(list(a), ['Anrufen', 'Zur Post', 'Milch']); await until(() => list(b).length === 3, 'there');
    await b.tickTodo(post, true); await b.raiseTodo(milk); await b.saveTodo(milk, 'Milch und Brot'); await until(() => list(a).join() === 'Milch und Brot,Anrufen,✓Zur Post', 'changed'); await same(list, a, b);
    await a.tickTodo(post, false); await until(() => list(b).join() === 'Milch und Brot,Anrufen,Zur Post', 'open again'); await a.tickTodo(post, true); await a.clearDone(); await a.removeTodo(milk);
    await until(() => list(b).join() === 'Anrufen', 'deleted'); assert.ok(!JSON.stringify([...b.rows.todos.values()]).includes('Milch'), 'content is cleared');
    await assert.rejects(a.addTodo({ text: '  ' }), /needs doing/); await assert.rejects(a.saveTodo(milk, ''), /needs doing/);
    assert.ok(![...s.events.values()].some(e => /Anrufen|todos|diary/.test(JSON.stringify(e)))); await s.close();
  });
  test('At the same time on two devices: text and tick both stay; a later text brings back something deleted, a later tick does not', async () => {
    const s = await startServer({ port: 0 }); let [a, b] = await two(s); const x = await a.addTodo({ text: 'eins' }), y = await a.addTodo({ text: 'zwei' }), z = await a.addTodo({ text: 'drei' }); await until(() => list(b).length === 3, 'there');
    a.stop(); b.stop(); await a.saveTodo(x, 'eins neu'); await a.removeTodo(y); await a.removeTodo(z); await pause(1100); await b.tickTodo(x, true); await b.saveTodo(y, 'zwei doch'); await b.tickTodo(z, true);
    a = await again(s, a); b = await again(s, b); await until(() => list(a).join() === 'zwei doch,✓eins neu', 'merged'); await same(list, a, b); await s.close();
  });
  test('From picture, audio and file too: the reference leads to the message after a restart', async () => {
    const s = await startServer({ port: 0 }), [a, , toB] = await pair(s), ids = [];
    for (const [kind, mime, name] of [['image', 'image/jpeg', 'zettel.jpg'], ['audio', 'audio/webm', 'ton.webm'], ['file', 'application/pdf', 'Rechnung.pdf']]) { const msg = await a.sendFile(toB, { bytes: new Uint8Array(50).fill(7), mime, name, kind }); ids.push(msg.id); await a.addTodo({ text: name, from: { conv: toB, id: msg.id } }); }
    const c = await again(s, a); assert.deepEqual(await Promise.all(c.todos().toReversed().map(async x => (await c.recall(x.from.id)).type)), ['image', 'audio', 'file']); assert.equal(await c.recall('f'.repeat(64)), null); c.stop(); await s.close();
  });
  test('Forwarded: text and picture carry the mark, but nothing about the original', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), text = await a.send(toB, { text: 'Weitersagen #kino', forwarded: true }), plain = await a.send(toB, { text: 'eigenes' });
    const pic = await a.sendFile(toB, { bytes: new Uint8Array(50).fill(7), mime: 'image/jpeg', name: 'a.jpg', forwarded: true }); await until(() => b.message(pic.id) && b.message(text.id) && b.message(plain.id), 'there');
    assert.deepEqual([text, pic, plain].map(x => b.message(x.id).forwarded), [true, true, undefined]); assert.deepEqual(b.message(text.id).tags, ['kino']); await s.close();
  });
  test('From a message: with a reference, only once, and deleting the message leaves the to-do in place', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), msg = await a.send(toB, { text: 'Bring bitte Salat mit' }), from = { conv: toB, id: msg.id };
    const id = await a.addTodo({ text: msg.text, from }); assert.equal(await a.addTodo({ text: msg.text, from }), id); assert.deepEqual(a.todos()[0].from, from);
    await a.tickTodo(id, true); assert.notEqual(await a.addTodo({ text: msg.text, from }), id, 'done no longer counts'); await a.remove(msg.id, { everyone: true }); assert.equal(a.todos().length, 2); await pause(200); assert.equal(b.todos().length, 0); await s.close();
  });
});

describe('Diary', () => {
  test('Write, with style, on another day, edit, delete, search; a new device has everything', async () => {
    const s = await startServer({ port: 0 }), [a, b] = await two(s);
    const one = await a.saveDiary({ day: '2026-03-09', text: 'Im Kindergarten gewesen', style: { id: 'suetterlin' } }), late = await a.saveDiary({ day: '2026-03-10', text: 'Regen' }), first = await a.saveDiary({ day: '2025-12-31', text: 'Feuerwerk' });
    assert.deepEqual(a.diary().map(x => x.id), [late.id, one.id, first.id]); assert.equal(one.style.id, 'suetterlin'); await same(pages, a, b); assert.equal(b.diary()[1].style.id, 'suetterlin');
    const now = await b.saveDiary({ ...one, text: 'Im Kindergarten gewesen. Schön!' }); assert.equal(now.created, one.created); assert.notEqual(now.version, one.version); await same(pages, a, b); assert.equal(a.diary().length, 3);
    const v = b.rows.diary.get(one.id).v; await b.saveDiary(now); assert.equal(b.rows.diary.get(one.id).v, v, 'nothing changed, nothing sent');
    await a.removeDiary(late.id); await until(() => b.diary().length === 2, 'deleted'); assert.ok(!JSON.stringify([...b.rows.diary.values()]).includes('Regen'));
    await a.addTodo({ text: 'Garten gießen' }); await a.send(a.me.pubkey, { text: 'Gartenschere' }); const hits = await a.search('garten'); assert.deepEqual([hits.todos.length, hits.diary.length, hits.messages.length], [1, 1, 1]);
    const inChat = await a.search('garten', { conv: 'f'.repeat(64) }); assert.deepEqual([inChat.todos.length, inChat.diary.length], [0, 0]);
    await assert.rejects(a.saveDiary({ text: ' ' }), /To remove/); await assert.rejects(a.saveDiary({ text: 'ö'.repeat(ENTRY_BYTES) }), /No more fits/);
    const c = await user(s, '', { nsec: a.me.nsec }); await until(() => c.diary().length === 2 && c.todos().length === 1, 'new device'); await same(pages, a, b, c); await s.close();
  });
  test('Written on two devices at once: both texts stay, the same everywhere, even after tidying up', async () => {
    const s = await startServer({ port: 0 }); let [a, b] = await two(s); const x = await a.saveDiary({ day: '2026-01-02', text: 'Anfang' }), y = await a.saveDiary({ day: '2026-01-03', text: 'Bleibt?' }); await until(() => b.diary().length === 2, 'there');
    a.stop(); b.stop(); await a.saveDiary({ ...x, text: 'Anfang vom Handy' }); await b.saveDiary({ ...x, text: 'Anfang vom Laptop' }); await b.saveDiary({ ...y, text: 'Bleibt!' }); await pause(1100); await a.removeDiary(y.id);
    a = await again(s, a); b = await again(s, b); await until(() => a.diary().length === 3 && b.diary().length === 3, 'both'); await same(pages, a, b); assert.deepEqual(pages(a), ['2026-01-02 Anfang vom Handy', '2026-01-02 Anfang vom Laptop', '2026-01-03 Bleibt!']);
    await a.removeDiary(a.diary().find(e => e.text === 'Bleibt!').id); await until(() => b.diary().length === 2, 'deleted'); a.stop(); b.stop(); a = await again(s, a); b = await again(s, b); await pause(500); assert.equal(a.diary().length, 2, 'does not come back'); await same(pages, a, b); await s.close();
  });
  test('If another version comes in while writing, saving does not overwrite it', async () => {
    const s = await startServer({ port: 0 }), [a, b] = await two(s), x = await a.saveDiary({ text: 'eins' }); await until(() => b.diary().length, 'there'); const open = b.diary()[0];
    await a.saveDiary({ ...x, text: 'eins und zwei' }); await until(() => b.diary()[0].text === 'eins und zwei', 'arrived'); let mine = await b.saveDiary({ ...open, text: 'eins und drei' }); assert.equal(b.diary().length, 2);
    mine = await b.saveDiary({ ...mine, text: 'eins und drei und vier' }); assert.equal(b.diary().length, 2, 'own versions follow one another'); await until(() => a.diary().length === 2 && a.diary().some(e => e.text === mine.text), 'both'); await same(pages, a, b); await s.close();
  });
});

describe('Second vault', () => {
  const vault = m => { const [d] = [...m.relayMap.values()][0].desks.keys().filter(v => v.late); return d; };
  const count = (s, m) => [...s.events.values()].filter(e => e.pubkey === vault(m).pubkey).length;
  test('After the first time only new things are fetched, and what a device delivers late still arrives', async () => {
    const s = await startServer({ port: 0 }); let [a, b] = await two(s); const now = Math.floor(Date.now() / 1000), old = now - 40 * 86400;
    const row = (id, at, text) => ({ id: id.toString(16).padStart(16, '0'), v: at, at: { entry: at }, entry: { day: dayOf(at), text, style: null, created: at, past: [] } });
    a.stop(); b.stop(); for (let i = 0; i < 30; i++) await a.mem.put('diary', row(i, old + i, `Alt ${i}`)); await a.mem.delete('kv', `ablage:${s.relay}`);
    a = await again(s, a); await until(() => count(s, a) === 30, 'uploaded'); b = await again(s, b); await until(() => b.diary().length === 30, 'late delivery is there');
    // Long ago: the entries on the relay are old, the note is from today
    for (const e of s.events.values()) if (e.pubkey === vault(a).pubkey) e.created_at = old; b.stop(); b = await user(s, '', { store: b.mem });
    await until(() => loaded(b), 'synced'); const { at } = [...b.relayMap.values()][0].desks.get(vault(b)); assert.equal(at.size, 0, 'nothing fetched again'); assert.equal(count(s, b), 30); assert.equal(b.diary().length, 30);
    // Once in full after a week: what the relay is missing comes back
    b.stop(); await b.mem.put('kv', { k: `ablage:${s.relay}`, v: { at: now, full: now - 8 * 86400 } }); for (const [id, e] of s.events) if (e.pubkey === vault(b).pubkey && Math.random() < .5) s.events.delete(id);
    b = await again(s, b); await until(() => count(s, b) === 30, 'filled up'); await s.close();
  });
  test('What was written offline goes out on the next connection', async () => {
    const s = await startServer({ port: 0 }); let [a, b] = await two(s); a.stop(); await a.addTodo({ text: 'unterwegs notiert' }); await a.saveDiary({ text: 'im Zug' }); a = await again(s, a);
    await until(() => b.todos().length === 1 && b.diary().length === 1, 'there'); await s.close();
  });
  test('Signing out leaves nothing behind', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna', { store: new MemoryStore() }); await a.addTodo({ text: 'x' }); await a.saveDiary({ text: 'y' }); await a.logout();
    assert.deepEqual([a.todos().length, a.diary().length, (await a.mem.getAll('todos')).length, (await a.mem.getAll('diary')).length], [0, 0, 0, 0]); await s.close();
  });
});
