// To-dos und Tagebuch: nur für mich, auf allen eigenen Geräten, und nichts Geschriebenes geht verloren
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { cleanEntry, cleanTodo, dayOf, ENTRY_BYTES, fits, lost, noonOf, TODO_MAX } from '../src/core/jots.js';
import { MemoryStore } from './memory-store.mjs';
import { pair, pause, until, user } from './helpers.mjs';

const loaded = m => [...m.relayMap.values()].every(r => [...r.desks?.values() ?? []].length === 2 && [...r.desks.values()].every(d => d.loaded));
const two = async s => { const a = await user(s, 'Anna'), b = await user(s, '', { nsec: a.me.nsec }); await until(() => loaded(a) && loaded(b), 'abgeglichen'); return [a, b]; };
const again = async (s, m) => { const n = await user(s, '', { store: m.mem }); await until(() => loaded(n), 'abgeglichen'); return n; };
const list = m => m.todos().map(x => `${x.done ? '✓' : ''}${x.text}`), pages = m => m.diary().map(x => `${x.day} ${x.text}`).sort();
const same = (f, ...ms) => until(() => ms.every(m => JSON.stringify(f(m)) === JSON.stringify(f(ms[0]))), 'gleich');

describe('Regeln', () => {
  test('Texte und Tage werden geprüft', () => {
    assert.equal(cleanTodo('  Milch\u202E \n Brot '), 'Milch \n Brot'); assert.equal(cleanTodo('x'.repeat(900)).length, TODO_MAX); assert.equal(cleanTodo(null), '');
    assert.equal(cleanEntry({ day: '2026-13-01', text: 'a' }).day, dayOf()); assert.equal(cleanEntry({ day: '2026-03-09', text: 'a', style: { id: 'quatsch' } }).style, null); assert.equal(dayOf(noonOf('2026-03-09')), '2026-03-09');
    assert.ok(fits('ä'.repeat(ENTRY_BYTES / 2 - 1))); assert.ok(!fits('\n'.repeat(ENTRY_BYTES / 2)));
  });
  test('Verloren geht nur, was die Gegenseite nicht kannte', () => {
    const v = (at, text, ...past) => ({ at: { entry: at }, entry: { ...(text && { text }), past } });
    const old = v(5, 'eins'), next = v(9, 'zwei', 5), other = v(8, 'drei', 5), gone = v(12, '', 5);
    assert.equal(lost(old, next, next), null); assert.equal(lost(next, old, next), null);
    assert.equal(lost(next, other, next).text, 'drei'); assert.equal(lost(other, next, next).text, 'drei');
    assert.equal(lost(next, gone, gone).text, 'zwei', 'dort gelöscht, hier weitergeschrieben'); assert.equal(lost(v(20, 'neu', 5), gone, v(20, 'neu', 5)), null);
    assert.equal(lost(v(9, 'a', 5), v(9, 'b', 5), v(9, 'b', 5)) !== null, true, 'in derselben Sekunde');
  });
});

describe('To-dos', () => {
  test('Anlegen, abhaken, ändern, nach oben, löschen; alles auf beiden Geräten, nichts bei Kontakten und nichts im Klartext', async () => {
    const s = await startServer({ port: 0 }), [a, b] = await two(s);
    const milk = await a.addTodo({ text: 'Milch' }), post = await a.addTodo({ text: 'Zur Post' }); await a.addTodo({ text: 'Anrufen' });
    assert.deepEqual(list(a), ['Anrufen', 'Zur Post', 'Milch']); await until(() => list(b).length === 3, 'da');
    await b.tickTodo(post, true); await b.raiseTodo(milk); await b.saveTodo(milk, 'Milch und Brot'); await until(() => list(a).join() === 'Milch und Brot,Anrufen,✓Zur Post', 'geändert'); await same(list, a, b);
    await a.tickTodo(post, false); await until(() => list(b).join() === 'Milch und Brot,Anrufen,Zur Post', 'wieder offen'); await a.tickTodo(post, true); await a.clearDone(); await a.removeTodo(milk);
    await until(() => list(b).join() === 'Anrufen', 'gelöscht'); assert.ok(!JSON.stringify([...b.rows.todos.values()]).includes('Milch'), 'Inhalt ist geleert');
    await assert.rejects(a.addTodo({ text: '  ' }), /needs doing/); await assert.rejects(a.saveTodo(milk, ''), /needs doing/);
    assert.ok(![...s.events.values()].some(e => /Anrufen|todos|diary/.test(JSON.stringify(e)))); await s.close();
  });
  test('Zur selben Zeit an zwei Geräten: Text und Haken bleiben beide; ein späterer Text holt Gelöschtes zurück, ein späterer Haken nicht', async () => {
    const s = await startServer({ port: 0 }); let [a, b] = await two(s); const x = await a.addTodo({ text: 'eins' }), y = await a.addTodo({ text: 'zwei' }), z = await a.addTodo({ text: 'drei' }); await until(() => list(b).length === 3, 'da');
    a.stop(); b.stop(); await a.saveTodo(x, 'eins neu'); await a.removeTodo(y); await a.removeTodo(z); await pause(1100); await b.tickTodo(x, true); await b.saveTodo(y, 'zwei doch'); await b.tickTodo(z, true);
    a = await again(s, a); b = await again(s, b); await until(() => list(a).join() === 'zwei doch,✓eins neu', 'zusammen'); await same(list, a, b); await s.close();
  });
  test('Auch aus Bild, Ton und Datei: Der Verweis führt nach einem Neustart zur Nachricht', async () => {
    const s = await startServer({ port: 0 }), [a, , toB] = await pair(s), ids = [];
    for (const [kind, mime, name] of [['image', 'image/jpeg', 'zettel.jpg'], ['audio', 'audio/webm', 'ton.webm'], ['file', 'application/pdf', 'Rechnung.pdf']]) { const msg = await a.sendFile(toB, { bytes: new Uint8Array(50).fill(7), mime, name, kind }); ids.push(msg.id); await a.addTodo({ text: name, from: { conv: toB, id: msg.id } }); }
    const c = await again(s, a); assert.deepEqual(await Promise.all(c.todos().toReversed().map(async x => (await c.recall(x.from.id)).type)), ['image', 'audio', 'file']); assert.equal(await c.recall('f'.repeat(64)), null); c.stop(); await s.close();
  });
  test('Weitergeleitet: Text und Bild tragen die Markierung, aber nichts über das Original', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), text = await a.send(toB, { text: 'Weitersagen #kino', forwarded: true }), plain = await a.send(toB, { text: 'eigenes' });
    const pic = await a.sendFile(toB, { bytes: new Uint8Array(50).fill(7), mime: 'image/jpeg', name: 'a.jpg', forwarded: true }); await until(() => b.message(pic.id) && b.message(text.id) && b.message(plain.id), 'da');
    assert.deepEqual([text, pic, plain].map(x => b.message(x.id).forwarded), [true, true, undefined]); assert.deepEqual(b.message(text.id).tags, ['kino']); await s.close();
  });
  test('Aus einer Nachricht: mit Verweis, nur einmal, und Löschen der Nachricht lässt das To-do stehen', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), msg = await a.send(toB, { text: 'Bring bitte Salat mit' }), from = { conv: toB, id: msg.id };
    const id = await a.addTodo({ text: msg.text, from }); assert.equal(await a.addTodo({ text: msg.text, from }), id); assert.deepEqual(a.todos()[0].from, from);
    await a.tickTodo(id, true); assert.notEqual(await a.addTodo({ text: msg.text, from }), id, 'erledigt zählt nicht mehr'); await a.remove(msg.id, { everyone: true }); assert.equal(a.todos().length, 2); await pause(200); assert.equal(b.todos().length, 0); await s.close();
  });
});

describe('Tagebuch', () => {
  test('Schreiben, mit Stil, auf einen anderen Tag, ändern, löschen, suchen; ein neues Gerät hat alles', async () => {
    const s = await startServer({ port: 0 }), [a, b] = await two(s);
    const one = await a.saveDiary({ day: '2026-03-09', text: 'Im Kindergarten gewesen', style: { id: 'suetterlin' } }), late = await a.saveDiary({ day: '2026-03-10', text: 'Regen' }), first = await a.saveDiary({ day: '2025-12-31', text: 'Feuerwerk' });
    assert.deepEqual(a.diary().map(x => x.id), [late.id, one.id, first.id]); assert.equal(one.style.id, 'suetterlin'); await same(pages, a, b); assert.equal(b.diary()[1].style.id, 'suetterlin');
    const now = await b.saveDiary({ ...one, text: 'Im Kindergarten gewesen. Schön!' }); assert.equal(now.created, one.created); assert.notEqual(now.version, one.version); await same(pages, a, b); assert.equal(a.diary().length, 3);
    const v = b.rows.diary.get(one.id).v; await b.saveDiary(now); assert.equal(b.rows.diary.get(one.id).v, v, 'nichts geändert, nichts verschickt');
    await a.removeDiary(late.id); await until(() => b.diary().length === 2, 'gelöscht'); assert.ok(!JSON.stringify([...b.rows.diary.values()]).includes('Regen'));
    await a.addTodo({ text: 'Garten gießen' }); await a.send(a.me.pubkey, { text: 'Gartenschere' }); const hits = await a.search('garten'); assert.deepEqual([hits.todos.length, hits.diary.length, hits.messages.length], [1, 1, 1]);
    const inChat = await a.search('garten', { conv: 'f'.repeat(64) }); assert.deepEqual([inChat.todos.length, inChat.diary.length], [0, 0]);
    await assert.rejects(a.saveDiary({ text: ' ' }), /To remove/); await assert.rejects(a.saveDiary({ text: 'ö'.repeat(ENTRY_BYTES) }), /No more fits/);
    const c = await user(s, '', { nsec: a.me.nsec }); await until(() => c.diary().length === 2 && c.todos().length === 1, 'neues Gerät'); await same(pages, a, b, c); await s.close();
  });
  test('An zwei Geräten zugleich geschrieben: Beide Texte bleiben, überall dieselben, auch nach dem Aufräumen', async () => {
    const s = await startServer({ port: 0 }); let [a, b] = await two(s); const x = await a.saveDiary({ day: '2026-01-02', text: 'Anfang' }), y = await a.saveDiary({ day: '2026-01-03', text: 'Bleibt?' }); await until(() => b.diary().length === 2, 'da');
    a.stop(); b.stop(); await a.saveDiary({ ...x, text: 'Anfang vom Handy' }); await b.saveDiary({ ...x, text: 'Anfang vom Laptop' }); await b.saveDiary({ ...y, text: 'Bleibt!' }); await pause(1100); await a.removeDiary(y.id);
    a = await again(s, a); b = await again(s, b); await until(() => a.diary().length === 3 && b.diary().length === 3, 'beide'); await same(pages, a, b); assert.deepEqual(pages(a), ['2026-01-02 Anfang vom Handy', '2026-01-02 Anfang vom Laptop', '2026-01-03 Bleibt!']);
    await a.removeDiary(a.diary().find(e => e.text === 'Bleibt!').id); await until(() => b.diary().length === 2, 'gelöscht'); a.stop(); b.stop(); a = await again(s, a); b = await again(s, b); await pause(500); assert.equal(a.diary().length, 2, 'kommt nicht wieder'); await same(pages, a, b); await s.close();
  });
  test('Kommt beim Schreiben eine andere Fassung herein, überschreibt Speichern sie nicht', async () => {
    const s = await startServer({ port: 0 }), [a, b] = await two(s), x = await a.saveDiary({ text: 'eins' }); await until(() => b.diary().length, 'da'); const open = b.diary()[0];
    await a.saveDiary({ ...x, text: 'eins und zwei' }); await until(() => b.diary()[0].text === 'eins und zwei', 'kam an'); let mine = await b.saveDiary({ ...open, text: 'eins und drei' }); assert.equal(b.diary().length, 2);
    mine = await b.saveDiary({ ...mine, text: 'eins und drei und vier' }); assert.equal(b.diary().length, 2, 'eigene Fassungen folgen aufeinander'); await until(() => a.diary().length === 2 && a.diary().some(e => e.text === mine.text), 'beide'); await same(pages, a, b); await s.close();
  });
});

describe('Zweite Ablage', () => {
  const vault = m => { const [d] = [...m.relayMap.values()][0].desks.keys().filter(v => v.late); return d; };
  const count = (s, m) => [...s.events.values()].filter(e => e.pubkey === vault(m).pubkey).length;
  test('Nach dem ersten Mal wird nur Neues geholt, und was ein Gerät spät nachreicht, kommt trotzdem an', async () => {
    const s = await startServer({ port: 0 }); let [a, b] = await two(s); const now = Math.floor(Date.now() / 1000), old = now - 40 * 86400;
    const row = (id, at, text) => ({ id: id.toString(16).padStart(16, '0'), v: at, at: { entry: at }, entry: { day: dayOf(at), text, style: null, created: at, past: [] } });
    a.stop(); b.stop(); for (let i = 0; i < 30; i++) await a.mem.put('diary', row(i, old + i, `Alt ${i}`)); await a.mem.delete('kv', `ablage:${s.relay}`);
    a = await again(s, a); await until(() => count(s, a) === 30, 'hochgeladen'); b = await again(s, b); await until(() => b.diary().length === 30, 'spät Nachgereichtes ist da');
    // Lange her: Die Einträge sind auf dem Relay alt, der Merkzettel ist von heute
    for (const e of s.events.values()) if (e.pubkey === vault(a).pubkey) e.created_at = old; b.stop(); b = await user(s, '', { store: b.mem });
    await until(() => loaded(b), 'abgeglichen'); const { at } = [...b.relayMap.values()][0].desks.get(vault(b)); assert.equal(at.size, 0, 'nichts noch einmal geholt'); assert.equal(count(s, b), 30); assert.equal(b.diary().length, 30);
    // Nach einer Woche einmal ganz: Was dem Relay fehlt, kommt zurück
    b.stop(); await b.mem.put('kv', { k: `ablage:${s.relay}`, v: { at: now, full: now - 8 * 86400 } }); for (const [id, e] of s.events) if (e.pubkey === vault(b).pubkey && Math.random() < .5) s.events.delete(id);
    b = await again(s, b); await until(() => count(s, b) === 30, 'aufgefüllt'); await s.close();
  });
  test('Ohne Netz Geschriebenes geht beim nächsten Verbinden raus', async () => {
    const s = await startServer({ port: 0 }); let [a, b] = await two(s); a.stop(); await a.addTodo({ text: 'unterwegs notiert' }); await a.saveDiary({ text: 'im Zug' }); a = await again(s, a);
    await until(() => b.todos().length === 1 && b.diary().length === 1, 'da'); await s.close();
  });
  test('Abmelden lässt nichts zurück', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna', { store: new MemoryStore() }); await a.addTodo({ text: 'x' }); await a.saveDiary({ text: 'y' }); await a.logout();
    assert.deepEqual([a.todos().length, a.diary().length, (await a.mem.getAll('todos')).length, (await a.mem.getAll('diary')).length], [0, 0, 0, 0]); await s.close();
  });
});
