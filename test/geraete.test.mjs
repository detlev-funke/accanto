// „Mehrere Geräte“: Nur eingeschaltet kommt etwas aus der eigenen Ablage und aus den Notizen auf Server.
import assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import * as backup from '../src/core/backup.js';
import { connect, got, pair, pause, texts, until, user } from './helpers.mjs';

const vault = s => [...s.events.values()].filter(e => e.kind === 30078), wraps = s => [...s.events.values()].filter(e => e.kind === 1059).length;
const swept = m => until(() => !m.leftovers.length && m.waking() !== 'Ablage wird gelöscht', 'aufgeräumt');
const PNG = { bytes: new Uint8Array(3000).fill(7), mime: 'image/png', w: 10, h: 10 }, TON = { bytes: new Uint8Array(2000).fill(3), mime: 'audio/mp4', duration: 2 };

suite('Multiple devices', { concurrency: true }, () => {
  test('Neues Konto: nichts davon verlässt das Gerät, auch keine Notiz und keine Datei darin', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna', { devices: false }), b = await user(s, 'Ben', { devices: false }), me = a.me.pubkey;
    assert.equal(a.devices, false); await connect(a, b); const before = wraps(s), files = s.blobs.size;
    const note = await a.send(me, { text: 'Geschenk für Ben' }), shot = await a.sendFile(me, PNG), ton = await a.sendFile(me, TON);
    await a.addTodo({ text: 'Milch' }); await a.saveDiary({ text: 'Ein guter Tag' }); await a.react(note.id, '👍'); await a.edit(note.id, { text: 'Geschenk: Buch' });
    await pause(400);
    assert.equal(vault(s).length, 0, 'keine Ablage'); assert.equal(wraps(s), before, 'keine Umschläge'); assert.equal(s.blobs.size, files, 'keine Dateien');
    for (const m of [note, shot, ton]) assert.equal(a.message(m.id).status, 'sent');
    assert.deepEqual([...await a.fetchFile(a.message(ton.id))], [...TON.bytes]); await until(() => a.waking() === '', 'Ruhe'); const w = await a.watch(); assert.equal(w.slow, null); assert.equal(w.minutes, 360);
    // Die Datei bleibt, so lange die Notiz bleibt, auch nach Wochen
    for (const x of a.blobs) x.ts -= 60 * 86400; a.tidied = 0; await a.mem.put('kv', { k: 'blobs', v: a.blobs }); a.stop();
    const again = await user(s, '', { store: a.mem }); assert.equal(again.devices, false); await pause(200);
    assert.deepEqual([...await again.fetchFile(await got(again, shot.id))], [...PNG.bytes]); assert.equal(again.message(note.id).text, 'Geschenk: Buch'); assert.equal(vault(s).length, 0);
    await again.remove(ton.id, { everyone: true }); await until(() => again.blobs.length === 1, 'Datei weg');
    await again.send(b.me.pubkey, { text: 'Chats gehen wie immer' }); await until(async () => (await texts(b, me)).includes('Chats gehen wie immer'), 'Nachricht'); await s.close();
  });

  test('Einschalten bringt alles auf das zweite Gerät, auch frühere Notizen samt Dateien', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna', { devices: false }), b = await user(s, 'Ben'), me = a.me.pubkey, toB = b.me.pubkey; await connect(a, b);
    const note = await a.send(me, { text: 'alt' }), gone = await a.send(me, { text: 'weg' }), ton = await a.sendFile(me, TON); await a.remove(gone.id, { everyone: true }); await a.addTodo({ text: 'Milch' });
    // Erst anmelden, dann drüben einschalten: Es kommt nach.
    const a2 = await user(s, '', { nsec: a.me.nsec }); assert.equal(a2.me.name, ''); assert.equal(a2.devices, true); await a.setDevices(true);
    await until(() => a2.isContact(toB) && a2.me.name === 'Anna' && a2.todos().length === 1, 'Ablage'); await got(a2, note.id); await got(a2, ton.id);
    await until(() => s.blobs.size, 'Datei hochgeladen'); assert.deepEqual([...await a2.fetchFile(a2.message(ton.id))], [...TON.bytes]); assert.ok(!(await texts(a2, me)).includes('weg'));
    const back = await a2.send(me, { text: 'zurück' }); await got(a, back.id); await s.close();
  });

  test('Ausschalten löscht die Ablage auf den Servern, gilt für alle eigenen Geräte und lässt jedem seinen Stand', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), a2 = await user(s, '', { nsec: a.me.nsec }), late = await user(s, '', { nsec: a.me.nsec });
    for (let i = 0; i < 130; i++) await a.addTodo({ text: `Punkt ${i}` });
    await until(() => [a2, late].every(m => m.isContact(toB) && m.todos().length === 130), 'abgeglichen', 15_000); late.stop();
    const others = vault(s).length; assert.ok(others > 130);
    await a.setDevices(false); await swept(a); await until(() => !a2.devices, 'zweites Gerät weiß es'); await swept(a2);
    const mine = new Set([...a.relayMap.values()][0].desks.keys().map(v => v.pubkey)), left = () => vault(s).filter(e => mine.has(e.pubkey)); assert.equal(left().length, 1, 'nur der Hinweis bleibt');
    await a2.addTodo({ text: 'nur hier' }); await a.addTodo({ text: 'nur da' }); await pause(200); assert.equal(left().length, 1); assert.equal(a.todos().length, 131); assert.equal(a2.todos().length, 131); assert.ok(a2.isContact(toB));
    // Ein Gerät, das lange aus war, legt nichts wieder ab.
    const old = await user(s, '', { store: late.mem }); await until(() => !old.devices, 'altes Gerät'); await swept(old); assert.equal(left().length, 1); assert.equal(old.todos().length, 130);
    // Wieder einschalten: auf jedem Gerät für sich, dann kommt beides zusammen.
    await a.setDevices(true); await until(() => left().length > 131, 'wieder da', 15_000); assert.equal(a2.devices, false); await a2.setDevices(true);
    await until(() => [a, a2].every(m => m.todos().length === 132), 'zusammen', 15_000); await pause(200); assert.ok(a.devices && a2.devices);
    a.stop(); const fresh = await user(s, '', { nsec: a.me.nsec }); await until(() => fresh.todos().length === 132 && fresh.isContact(toB), 'neues Gerät', 15_000); await s.close();
  });

  test('Ist ein Server gerade nicht da, wird er später aufgeräumt', async () => {
    const s = await startServer({ port: 0 }), t = await startServer({ port: 0 }), a = await user(s, 'Anna', { relays: [s.relay, t.relay] });
    await until(() => vault(t).length && vault(s).length, 'beide'); t.reject = true; await a.setDevices(false);
    await until(() => a.leftovers.join() === t.relay && a.waking() !== 'Ablage wird gelöscht', 'einer fehlt'); assert.ok(vault(t).length > 1); a.stop(); t.reject = false;
    const again = await user(s, '', { store: a.mem, relays: [s.relay, t.relay] }); await swept(again); assert.equal(vault(t).length, 1); await s.close(); await t.close();
  });

  test('Lange weg heißt nicht verloren: nach 40 Tagen kommt alles nach, was auf den Servern liegt', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), a2 = await user(s, '', { nsec: a.me.nsec }); await until(() => a2.isContact(toB), 'da'); await a2.addTodo({ text: 'davor' }); await until(() => a.todos().length === 1, 'auch hier'); a2.stop();
    const now = Math.floor(Date.now() / 1000), key = `ablage:${s.relay}`, sync = `sync:${s.relay}`;
    await a2.mem.put('kv', { k: key, v: { at: now - 40 * 86400, full: now - 40 * 86400 } }); await a2.mem.put('kv', { k: sync, v: { ...(await a2.mem.get('kv', sync)).v, at: now - 40 * 86400 } });
    const m = await b.send(fromA, { text: 'Hallo' }); await a.addTodo({ text: 'währenddessen' }); const n = await a.send(toB, { text: 'Hey' });
    for (const e of s.events.values()) if (e.kind === 1059) e.created_at -= 30 * 86400; // die Umschläge sind Wochen alt
    const back = await user(s, '', { store: a2.mem }); await got(back, m.id); await got(back, n.id); await until(() => back.todos().length === 2, 'To-do'); await s.close();
  });

  test('Sicherung merkt sich den Schalter; ältere ohne Angabe gelten als eingeschaltet', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna', { devices: false }); await a.addTodo({ text: 'Milch' }); const file = await a.backup('zehn Zeichen!'); a.stop();
    const { MemoryStore } = await import('./memory-store.mjs'), store = new MemoryStore(); await backup.unpack(store, file, 'zehn Zeichen!'); const b = await user(s, '', { store }); assert.equal(b.devices, false); assert.equal(b.todos().length, 1); await pause(150); assert.equal(vault(s).length, 0); b.stop();
    const { v } = await store.get('kv', 'account'); delete v.devices; await store.put('kv', { k: 'account', v }); const c = await user(s, '', { store }); assert.equal(c.devices, true); await until(() => vault(s).length > 1, 'Ablage'); await s.close();
  });
});
