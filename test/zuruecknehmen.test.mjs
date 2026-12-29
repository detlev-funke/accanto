// Taking back: the message disappears everywhere, without “Message deleted”
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import * as channel from '../src/core/channel.js';
import { got, inject, pair, secretOf, pause, texts, until, user } from './helpers.mjs';

const gone = (m, id) => until(() => !m.message(id), 'gone');
describe('Taking back', { concurrency: 4 }, () => {
  test('Without a trace for both, on the second device and after a restart', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s); await a.setDevices(true); const a2 = await user(s, '', { nsec: a.me.nsec });
    await a.send(toB, { text: 'davor' }); const m = await a.send(toB, { text: 'Tippfehler #urlaub' }); await got(b, m.id); await got(a2, m.id); await b.react(m.id, '😂'); await got(a, m.id, x => x.reactions[toB]);
    const reply = await b.send(fromA, { text: 'Hä?', replyTo: m.id }); await got(a, reply.id); const seen = []; b.addEventListener('change', e => e.detail.type === 'message' && seen.push(e.detail.message));
    await a.remove(m.id, { everyone: true, trace: false });
    for (const [x, at] of [[a, toB], [b, fromA], [a2, toB]]) { await gone(x, m.id); assert.deepEqual(await texts(x, at), ['davor', 'Hä?']); assert.deepEqual((await x.search('tippfehler')).messages, []); }
    assert.ok(seen.some(x => x.id === m.id && x.gone)); assert.ok(!seen.some(x => x.id === m.id && x.deleted));
    await until(() => !a.outbox.size && !b.outbox.size, 'delivered'); b.stop();
    const again = await user(s, '', { store: b.mem }); await until(() => again.conversations().length, 'there'); assert.deepEqual(await texts(again, fromA), ['davor', 'Hä?']);
    // A new device gets the message and its take-back together, in any order
    const a3 = await user(s, '', { nsec: a.me.nsec }); await got(a3, reply.id); await pause(500); assert.ok(!(await texts(a3, toB)).some(x => !x || /Tippfehler/.test(x)));
    for (const x of [a, a2, a3, again]) x.stop(); await s.close();
  });

  test('The take-back arrives before the message', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s); await a.setDevices(true); const m = await a.send(toB, { text: 'zu früh' }); await got(b, m.id); await a.remove(m.id, { everyone: true, trace: false }); await gone(b, m.id); await until(() => !a.outbox.size, 'delivered');
    const K = secretOf(a, toB), all = [...s.events.values()], kind = e => { try { return e.tags[0][1] === channel.address(K) && channel.open(e, K).kind; } catch { return 0; } };
    const fresh = await startServer({ port: 0 }); for (const e of [...all].sort((x, y) => (kind(y) === 5) - (kind(x) === 5))) fresh.events.set(e.id, e);
    const late = await user(fresh, '', { nsec: a.me.nsec }); await until(() => late.isContact(toB), 'vault'); const marke = await late.send(toB, { text: 'Marke' }); await got(late, marke.id); await pause(300);
    assert.ok(!late.message(m.id)); assert.deepEqual(await texts(late, toB), ['Marke']); for (const x of [a, b, late]) x.stop(); await s.close(); await fresh.close();
  });

  test('Deleted messages can be taken back afterwards, deleting alone leaves the note in place', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), m = await a.send(toB, { text: 'weg' }); await got(b, m.id);
    await a.remove(m.id, { everyone: true }); await got(b, m.id, x => x.deleted); assert.ok(a.message(m.id).deleted);
    await a.remove(m.id, { everyone: true, trace: false }); await gone(b, m.id); assert.equal(a.message(m.id), null); a.stop(); b.stop(); await s.close();
  });

  test('Only own ones: a forged take-back has no effect', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), m = await a.send(toB, { text: 'Bleibt' }); await got(b, m.id);
    await assert.rejects(b.remove(m.id, { everyone: true, trace: false }));
    await inject(s, b, secretOf(b, fromA), { kind: 5, content: '', tags: [['p', fromA], ['e', m.id], ['recall', '1']] });
    const last = await b.send(fromA, { text: 'Marke' }); await got(a, last.id); assert.equal(a.message(m.id).text, 'Bleibt'); assert.equal(b.message(m.id).text, 'Bleibt');
    a.stop(); b.stop(); await s.close();
  });
});
