// Vorlieben: anlegen, abgleichen, Kontakten zeigen
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { MemoryStore } from './memory-store.mjs';
import { connect, like, pair, pause, until, user } from './helpers.mjs';

const book = { id: 'fantasy', text: 'Fantasy' }, jazz = { id: 'jazz', text: 'Jazz' };

describe('Dafür brenne ich', { concurrency: 4 }, () => {
  test('Anlegen, ändern, löschen; Kategorien nach Häufigkeit', async () => {
    const s = await startServer({ port: 0 }), store = new MemoryStore(), a = await user(s, 'Anna', { store }); assert.deepEqual([a.favorites(), a.topics()], [[], []]);
    await assert.rejects(a.saveFavorite({ title: ' ', topic: book }), /Name/); await assert.rejects(a.saveFavorite({ title: 'Der Hobbit' }), /Kategorie/);
    const x = await a.saveFavorite({ title: ' So What ', topic: jazz }), y = await a.saveFavorite({ title: 'Der Hobbit', why: 'Zweites Frühstück', topic: book }); await a.saveFavorite({ title: 'Momo', topic: book });
    assert.deepEqual(a.topics(), [{ ...book, n: 2 }, { ...jazz, n: 1 }]); assert.equal(a.favorites().find(f => f.id === x).title, 'So What');
    await a.saveFavorite({ id: y, title: 'Der Hobbit', why: '', topic: jazz }); assert.equal(a.favorites().length, 3); assert.deepEqual(a.topics().map(t => [t.id, t.n]), [['jazz', 2], ['fantasy', 1]]);
    await a.removeFavorite(y); assert.deepEqual(a.topics().map(t => t.n), [1, 1]); a.stop();
    const again = await user(s, 'Anna', { store }); assert.equal(again.favorites().length, 2, 'nach dem Neustart'); again.stop(); await s.close();
  });

  test('Zwei Geräte legen gleichzeitig etwas an: Beides bleibt, Gelöschtes kommt nicht zurück; das Relay sieht nichts davon', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), b = await user(s, 'Anna', { nsec: a.me.nsec }); await Promise.all([a.saveFavorite({ title: 'Kind of Blue', topic: jazz }), b.saveFavorite({ title: 'Momo', topic: book })]);
    await until(() => a.favorites().length === 2 && b.favorites().length === 2, 'abgeglichen'); const momo = a.favorites().find(f => f.title === 'Momo'); await a.removeFavorite(momo.id); await until(() => b.favorites().length === 1, 'gelöscht');
    assert.ok(!/Kind of Blue|"(Momo|jazz|fantasy)/i.test(JSON.stringify([...s.events.values()]))); a.stop(); b.stop(); await s.close();
  });

  test('Was ich liebe, fordert mich nicht mehr heraus', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'); await a.setSettings({ doubts: [jazz, { id: 'opera', text: 'Oper' }] }); await like(a, 'jazz'); assert.deepEqual(a.settings.doubts.map(d => d.id), ['opera']); a.stop(); await s.close();
  });

  test('Kontakte sehen die Liste, auch was dazukommt und wegfällt; ein Zweitgerät auch; nach dem Entfernen ist sie weg', async () => {
    const s = await startServer({ port: 0 }), [a, b] = await Promise.all([user(s, 'Anna'), user(s, 'Ben')]); await a.saveFavorite({ title: 'Kind of Blue', why: 'Dieser Bass', topic: jazz }); await b.saveFavorite({ title: 'Momo', topic: book }); await connect(a, b);
    const [A, B] = [a.me.pubkey, b.me.pubkey], titles = (m, p) => m.theirFavorites(p).map(f => f.title); await until(() => titles(a, B).length && titles(b, A).length, 'beide Listen'); assert.deepEqual(b.theirFavorites(A), [{ title: 'Kind of Blue', why: 'Dieser Bass', topic: jazz }]);
    const id = await a.saveFavorite({ title: 'Klettern im Elbsandstein', topic: { id: 'climbing', text: 'Klettern' } }); await until(() => titles(b, A).length === 2, 'Neues'); await a.removeFavorite(id); await until(() => titles(b, A).length === 1, 'weg');
    const b2 = await user(s, 'Ben', { nsec: b.me.nsec }); await until(() => titles(b2, A).length === 1, 'Zweitgerät'); assert.ok(!/Klettern|"(Momo|jazz)/i.test(JSON.stringify([...s.events.values()])));
    await b.removeContact(A); await until(() => !b2.contact(A), 'entfernt'); assert.deepEqual([b.theirFavorites(A), b2.theirFavorites(A)], [[], []]); await until(() => !b2.rows.likes.get(A).items.length, 'auch dort gelöscht'); await a.saveFavorite({ title: 'Neu', topic: jazz }); await pause(2600); assert.deepEqual(b.theirFavorites(A), []); await s.close();
  });

  test('Eine Gruppe erfährt nichts davon; Unfug in der Liste fällt weg; zu lang geht nicht', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, toA] = await pair(s), c = await user(s, 'Clara'); await connect(a, c); const g = await a.createGroup([toB, c.me.pubkey], 'Runde'); await until(() => c.conversation(g), 'Gruppe'); await like(b, 'jazz'); await until(() => a.theirFavorites(toB).length, 'Anna sieht es'); assert.deepEqual(c.theirFavorites(toB), []); assert.ok(!JSON.stringify([...c.rows.groups.values()]).includes('jazz'));
    const bad = [null, 7, { title: 'x' }, { title: '', topic: jazz }, { title: 'Gut\u202E', why: 9, topic: { ...jazz, extra: 1 } }, { title: 'y'.repeat(500), topic: jazz }]; b.favorites = () => bad.map(x => ({ ...(x ?? {}), created: 0 })); b.topics = () => []; await b.setName('Benno'); await until(() => a.theirName(toB) === 'Benno', 'Name');
    assert.deepEqual(a.theirFavorites(toB).map(x => [x.title.length, x.why, Object.keys(x.topic).join()]), [[3, '', 'id,text'], [80, '', 'id,text']]);
    let n = 0; await assert.rejects(async () => { for (; n < 300; n++) await a.saveFavorite({ title: 't'.repeat(80), why: 'ü'.repeat(300), topic: jazz }); }, /passt nicht/); assert.ok(n > 20); await until(() => b.theirFavorites(toA).length === n, 'volle Liste kommt an', 9000); await s.close();
  });
});
