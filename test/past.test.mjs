// What was taken over from another messenger, in the app: sorted in, findable, never sent, out again in one step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { pack, unpack } from '../src/core/backup.js';
import { step } from '../src/core/takeover.js';
import { caughtUp, connect, got, pair, pause, until, user } from './helpers.mjs';
import { MemoryStore } from './memory-store.mjs';

const fileOf = (name, lines) => new File([lines.join('\n')], name);
const CHAT = ['14.03.24, 09:41 - Anna: Guten Morgen', '14.03.24, 09:42 - Jo: Moin https://beispiel.de', '14.03.24, 09:43 - Anna: IMG-20240314-WA0001.jpg (Datei angehängt)', '15.04.24, 10:00 - Jo: Pfannkuchen'];
async function take(m, conv, file = fileOf('WhatsApp Chat mit Anna.txt', CHAT), { self = 'Jo', who = { Anna: conv } } = {}) {
  const { source, chats: [chat] } = await step({ job: 'open', file }), { n } = await step({ job: 'make', key: chat.key, conv, me: m.me.pubkey, self, who });
  let added = 0; for (let from = 0; from < n; from += 500) added += await m.takeOver(await step({ job: 'next', from, n: 500 })); await m.tookOver(conv, source); return added;
}
const texts = async (m, conv, range = { before: Infinity, n: 100 }) => (await m.past.section(conv, range)).list.map(x => x.text);

test('taken over: there, found, silent, and the same file twice changes nothing', async () => {
  const s = await startServer({ port: 0 }), [a, b, toB, fromA] = await pair(s), sent = s.events.size;
  assert.equal(await take(a, toB), 4); assert.equal(await take(a, toB), 0);
  const c = a.conversation(toB); assert.equal(c.unread, 0); assert.equal(c.last.text, 'Pfannkuchen'); assert.deepEqual(a.past.of(toB).map(x => [x.took, x.n]), [['whatsapp', 4]]);
  assert.deepEqual(await texts(a, toB), ['Guten Morgen', 'Moin https://beispiel.de', '', 'Pfannkuchen']);
  assert.deepEqual((await a.search('pfannkuchen')).messages.map(x => x.text), ['Pfannkuchen']); assert.deepEqual((await a.media({ conv: toB, type: 'link' })).length, 1); assert.deepEqual(await a.media({ conv: toB, type: 'image' }), [], 'the export had no picture');
  a.veiled = id => id === toB; assert.deepEqual([(await a.search('pfannkuchen')).messages, (await a.search('pfannkuchen', { conv: toB })).messages, await a.media({ type: 'link' }), (await a.allTags()).length], [[], [], [], 0], 'the app lock covers them as well'); a.veiled = () => false;
  const msg = await a.send(toB, { text: 'Neu hier' }); await got(b, msg.id); assert.equal(a.conversation(toB).last.id, msg.id);
  assert.deepEqual((await a.messages(toB)).map(x => x.text), ['Neu hier'], 'they have their own path'); await pause(300);
  assert.equal(s.events.size - sent <= 3, true, 'only the one message and its receipt went out'); assert.deepEqual((await b.search('pfannkuchen')).messages, []); assert.equal(b.conversation(fromA).last.id, msg.id);
  await s.close();
});

test('sections: complete, in order, also with many at the same moment', async () => {
  const s = await startServer({ port: 0 }), [a, , toB] = await pair(s), row = i => ({ id: i.toString(16).padStart(64, '0'), conv: toB, from: toB, mine: false, ts: 1e9 + Math.floor(i / 7), kind: 'took', took: i % 3 ? 'whatsapp' : 'threema', type: 'text', text: String(i), file: null, style: null, tags: [], links: [], replyTo: null, reactions: {}, editedAt: null, deleted: false, saved: null, status: null, unread: false });
  for (const took of ['whatsapp', 'threema']) { await a.takeOver(Array.from({ length: 700 }, (_, i) => row(i)).filter(x => x.took === took)); await a.tookOver(toB, took); }
  for (const back of [true, false]) { const seen = []; for (let edge, more = true; more;) { const part = await a.past.section(toB, { [back ? 'before' : 'after']: edge ?? (back ? Infinity : 0), n: 50 }); more = part.more; seen[back ? 'unshift' : 'push'](...part.list); edge = (back ? part.list[0] : part.list.at(-1))?.ts; }
    assert.equal(seen.length, 700); assert.equal(new Set(seen.map(x => x.id)).size, 700); assert.ok(seen.every((x, i) => !i || seen[i - 1].ts <= x.ts)); }
  assert.deepEqual(await a.past.tally(toB, [1e9, 1e9 + 10, 1e9 + 100]), [70, 630]); assert.equal((await a.past.firstAfter(toB, 1e9 + 10)).ts, 1e9 + 10);
  await a.dropTaken(toB, 'threema'); assert.deepEqual(a.past.of(toB).map(x => x.took), ['whatsapp']); await s.close();
});

test('one deleted stays deleted, all of them go in one step, with the chat as well', async () => {
  const s = await startServer({ port: 0 }), [a, , toB] = await pair(s); await take(a, toB);
  const [first] = (await a.past.section(toB, { before: Infinity, n: 10 })).list; await a.remove(first.id, { everyone: true });
  assert.equal(await a.recall(first.id), null); assert.equal(await take(a, toB), 0, 'the same file does not bring it back'); assert.equal(a.past.of(toB)[0].n, 3);
  await a.dropTaken(toB, 'whatsapp'); assert.deepEqual(a.past.of(toB), []); assert.deepEqual([...await a.store.ways()].filter(w => w.includes('~')), []);
  assert.equal(await take(a, toB), 4, 'after removing everything it starts from scratch'); await a.deleteConversation(toB); assert.deepEqual(a.past.of(toB), []);
  await take(a, toB); await a.removeContact(toB); assert.deepEqual(a.past.of(toB), []); assert.equal((await a.search('pfannkuchen')).messages.length, 0);
  await assert.rejects(take(a, toB), /no longer exists/); await s.close();
});

test('group: people not known here only have a name, and leaving cleans up', async () => {
  const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), c = await user(s, 'Cem'); await connect(a, c); const g = await a.createGroup([toB, c.me.pubkey], 'Runde'); await until(() => b.conversation(g), 'group');
  await take(a, g, fileOf('WhatsApp Chat mit Runde.txt', ['14.03.24, 09:41 - Anna: A', '14.03.24, 09:42 - Zoe: Z', '14.03.24, 09:43 - Jo: J']), { who: { Anna: toB } });
  const { list } = await a.past.section(g, { before: Infinity, n: 9 }); assert.deepEqual(list.map(x => [x.mine, a.author(x)]), [[false, a.displayName(toB)], [false, 'Zoe'], [true, a.me.name]]); assert.equal(list[1].who, 'Zoe');
  await a.deleteConversation(g); assert.deepEqual(a.past.of(g), []); await s.close();
});

test('after a restart only the last one is read, and the backup brings all of it along', async () => {
  const s = await startServer({ port: 0 }), [a, , toB] = await pair(s); await take(a, toB); const { list } = await a.past.section(toB, { before: Infinity, n: 9 }); await a.remove(list[0].id, { everyone: false }); await a.setMedium(list[2].id, 'IMG-1.jpg', { w: 4, h: 3, size: 9 });
  a.stop(); const again = await user(s, null, { store: a.mem }); assert.equal(again.past.of(toB)[0].n, 3); assert.equal(again.past.last(toB).text, 'Pfannkuchen'); assert.equal(again.message(list[2].id), null, 'not in memory'); assert.equal((await again.recall(list[2].id)).saved, 'IMG-1.jpg');
  const store = new MemoryStore(); await unpack(store, await pack(a.mem, 'ein langes Kennwort'), 'ein langes Kennwort'); const back = await user(s, null, { store });
  assert.equal(back.past.of(toB)[0].n, 3); const pic = (await back.media({ conv: toB, type: 'image' }))[0]; assert.deepEqual([pic.saved, pic.moved, pic.file.w], ['IMG-1.jpg', true, 4]); assert.equal(await back.past.add([list[0]]), 0, 'the tombstone came along');
  await s.close();
});

test('own devices do not get them, and a foreign device cannot plant any', async () => {
  const s = await startServer({ port: 0 }), [a, , toB] = await pair(s); await take(a, toB); await a.send(toB, { text: 'Neu hier' });
  const two = await user(s, null, { nsec: a.me.nsec }); await caughtUp(two, a); assert.deepEqual(two.past.of(toB), []); assert.equal((await two.search('pfannkuchen')).messages.length, 0); await s.close();
});

test('first without media, later with: the picture finds its place', async () => {
  const s = await startServer({ port: 0 }), [a, , toB] = await pair(s), lines = x => fileOf('WhatsApp Chat mit Anna.txt', [`14.03.24, 09:43 - Anna: ${x}`, '14.03.24, 09:44 - Jo: Schön']);
  assert.equal(await take(a, toB, lines('<Medien ausgeschlossen>')), 2); assert.equal(await take(a, toB, lines('IMG-20240314-WA0001.jpg (Datei angehängt)')), 0);
  const [pic] = (await a.past.section(toB, { before: Infinity, n: 9 })).list; assert.equal(pic.type, 'file'); await a.setMedium(pic.id, 'x.jpg', { name: 'IMG-20240314-WA0001.jpg', mime: 'image/jpeg', size: 3 });
  assert.deepEqual((await a.media({ conv: toB, type: 'image' })).map(x => [x.file.name, x.saved]), [['IMG-20240314-WA0001.jpg', 'x.jpg']]); await s.close();
});
