// Acquaintances: after waving, write only over Bluetooth, exchange accounts only once both want it
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import { Air } from './radio.mjs';
import { known, like, pause, until, user } from './helpers.mjs';

const texts = (m, conv) => (m.byConv.get(conv) ?? []).filter(x => !x.gone).map(x => x.deleted ? '-' : x.text), open = m => [...m.rows.invites.values()].filter(i => i.status === 'open').length;
/** Two who found each other at the fire. */
const found = async ({ names = ['Anna', 'Ben'], net = true } = {}) => {
  const s = await startServer({ port: 0 }), users = await Promise.all(names.map(n => user(s, n))), air = new Air(), [a, b] = users; if (!net) await s.close();
  for (const m of users) { await like(m, 'jazz'); await m.useRadio(air.radio()); await m.lightFire(); }
  const sparks = m => m.fire().people.filter(p => !p.contact); await until(() => users.every(m => sparks(m).length), 'sparks');
  for (const m of users) m.giveHeart(sparks(m)[0].id, true); await until(() => a.near.has(known(a, b)) && b.near.has(known(b, a)), 'found');
  return { s, air, a, b, ben: known(a, b), anna: known(b, a), end: async () => { users.forEach(m => m.stop()); air.close(); if (net) await s.close(); } };
};

describe('Acquaintances', { concurrency: 4 }, () => {
  test('Write, edit, react, file: everything over Bluetooth only, nobody learns an account', async () => {
    const { s, a, b, ben, anna, air, end } = await found(); a.settings.blossom = b.settings.blossom = ['https://nirgends.invalid'];
    assert.notEqual(ben, b.me.pubkey); assert.ok(a.nearOnly(ben) && b.nearOnly(anna)); assert.deepEqual(a.conversation(ben).swap, { mine: false, theirs: false }); assert.equal(a.settings.near, true, 'Bluetooth stays on');
    const m = await a.send(ben, { text: 'Hallo #see' }); await until(() => texts(b, anna).includes('Hallo #see'), 'text'); await until(() => a.message(m.id).status === 'sent', 'arrived'); const here = b.message(m.id); assert.equal(here.from, anna); assert.equal(here.mine, false); assert.equal(a.message(m.id).from, a.me.pubkey);
    await b.react(m.id, '❤️'); await until(() => a.message(m.id).reactions[ben], 'reaction'); await a.edit(m.id, { text: 'Hallo du' }); await until(() => b.message(m.id).text === 'Hallo du', 'edited'); await b.markRead(anna); await until(() => a.message(m.id).got?.[ben] === 2, 'read');
    const bytes = Uint8Array.from({ length: 5000 }, (_, i) => i), f = await a.sendFile(ben, { bytes, mime: 'image/png', name: 'x.png' }); await until(() => b.message(f.id), 'file'); assert.deepEqual(await b.fetchFile(b.message(f.id)), bytes);
    await assert.rejects(a.createGroup([ben, ben, anna])); assert.equal(a.canFind(ben), false); a.typing(ben); await until(() => b.conversation(anna).typing.length, 'typing');
    await pause(500); const kinds = [...s.events.values()].map(x => x.kind); assert.ok(!kinds.includes(1059) || kinds.every(k => [1059, 30078].includes(k))); const addresses = [a, b].map((m, i) => m.contact([ben, anna][i]).keys[0].id); assert.ok(![...s.events.values()].some(x => addresses.some(k => JSON.stringify(x).includes(k)) || JSON.stringify(x).includes(ben) || JSON.stringify(x).includes(anna)), 'nothing on the relay'); assert.equal(s.blobs.size, 0); await until(() => a.outbox.size + b.outbox.size === 0, 'everything confirmed'); assert.ok(a.isContact(ben)); await end();
  });

  test('If only one wants to, everything stays as it is; it can be taken back', async () => {
    const { a, b, ben, anna, end } = await found(); await a.offerSwap(ben); await until(() => b.conversation(anna).swap.theirs, 'asked'); assert.equal(b.conversation(anna).swap.mine, false);
    await a.offerSwap(ben, false); await until(() => !b.conversation(anna).swap.theirs, 'taken back'); await b.offerSwap(anna); await pause(600); assert.ok(a.nearOnly(ben) && b.nearOnly(anna)); assert.equal(a.contact(b.me.pubkey), undefined); assert.equal(open(a) + open(b), 0); await end();
  });

  test('Even a long history moves completely, including what is not in memory right now', async () => {
    const { a, b, ben, anna, end } = await found(); const first = await a.send(ben, { text: 'Nr 0' }), gone = await a.send(ben, { text: 'weg' }); for (let i = 1; i < 260; i++) await a.send(ben, { text: `Nr ${i}` }); await until(() => texts(b, anna).length === 261, 'texts', 20_000); await a.remove(gone.id, { everyone: false }); await b.markRead(anna);
    a.calm = b.calm = true; await until(() => a.hasOlder(ben) && (b.calm = true, b.hasOlder(anna)), 'fallen asleep', 12_000); await a.offerSwap(ben); await b.offerSwap(anna); await until(() => a.contact(b.me.pubkey) && !a.contact(ben) && b.contact(a.me.pubkey) && !b.contact(anna), 'exchanged');
    assert.equal((await a.messages(b.me.pubkey)).length, 260); assert.equal((await b.messages(a.me.pubkey)).length, 261); assert.equal(b.message(first.id).from, a.me.pubkey); assert.ok(a.msgs.get(gone.id).gone);
    for (const [m, id] of [[a, ben], [b, anna]]) { await pause(100); assert.ok(![...m.msgs.values()].some(x => x.conv === id)); assert.ok(![...m.mem.tables.messages.values()].some(x => x.conv === id || x.way.includes(id))); } await end();
  });

  test('Pong also works with an acquaintance, over Bluetooth only', async () => {
    const { a, b, ben, anna, end } = await found(), g = await a.invitePlay(ben, 'pong'); await until(() => b.game(g.id), 'invitation'); const ma = a.openMatch(g.id), mb = b.openMatch(g.id);
    ma.look(true); await until(() => b.awaits(g.id), 'there'); mb.look(true); await until(() => ma.playing && mb.playing, 'start'); ma.quit(); await until(() => mb.phase === 'warten' && mb.note === 'ende', 'aborted');
    await b.playMove(g.id, 'ergebnis 4:7'); await until(() => a.game(g.id).over?.winner === 1, 'result'); assert.equal(open(a) + open(b), 0); await end();
  });

  for (const net of [true, false]) test(`If both want to, they become contacts with an account and the history moves along (${net ? 'with' : 'without'} internet)`, async () => {
    const { a, b, ben, anna, end } = await found({ net }), moved = []; for (const m of [a, b]) m.addEventListener('change', e => { if (e.detail.type === 'moved') moved.push([m.me.name, e.detail.from, e.detail.to]); });
    const one = await a.send(ben, { text: 'eins' }), two = await b.send(anna, { text: 'zwei' }); await until(() => texts(a, ben).length === 2 && texts(b, anna).length === 2, 'texts'); await b.react(one.id, '👍'); await until(() => a.message(one.id).reactions[ben], 'reaction'); await a.renameContact(ben, 'Benni');
    const play = await a.invitePlay(ben, 'ttt'); await until(() => b.game(play.id)?.turn, 'game'); await b.playMove(play.id, b.game(play.id).engine.moves(b.game(play.id).state, 0)[0]); await until(() => a.game(play.id).turn, 'move');
    await a.offerSwap(ben); await until(() => b.conversation(anna).swap.theirs, 'asked'); const t = Date.now(); await b.offerSwap(anna); await until(() => a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey) && !a.contact(ben) && !b.contact(anna), 'exchanged'); assert.ok(Date.now() - t < 3000);
    assert.deepEqual(moved.map(x => x[0]).sort(), ['Anna', 'Ben']); assert.equal(a.movedTo(ben), b.me.pubkey); for (const [m, o] of [[a, b], [b, a]]) assert.ok(m.contact(o.me.pubkey).inPerson, 'the day they met moves along'); assert.equal(a.displayName(b.me.pubkey), 'Benni'); assert.equal(b.displayName(a.me.pubkey), 'Anna'); assert.equal(a.nearOnly(b.me.pubkey), false);
    assert.deepEqual(texts(a, b.me.pubkey).filter(Boolean).sort(), ['eins', 'zwei']); assert.equal(a.message(one.id).reactions[b.me.pubkey], '👍'); assert.equal(b.message(one.id).from, a.me.pubkey); assert.equal(open(a) + open(b), 0); assert.equal(a.conversations().length, 1);
    await a.edit(one.id, { text: 'eins!' }); await until(() => b.message(one.id).text === 'eins!', 'edit an old one'); await b.remove(two.id, { everyone: true }); await until(() => a.message(two.id).deleted, 'delete an old one'); await until(() => a.near.has(b.me.pubkey) && b.near.has(a.me.pubkey), 'Bluetooth');
    await a.playMove(play.id, a.game(play.id).engine.moves(a.game(play.id).state, a.game(play.id).me)[0]); await until(() => b.game(play.id).moves.length === 2, 'game continues');
    if (net) { await Promise.all([a, b].map(async m => { await m.leaveFire(); await m.setSettings({ near: false }); })); assert.equal(a.near, null); const x = await b.send(a.me.pubkey, { text: 'übers Netz' }); await until(() => a.message(x.id), 'without Bluetooth'); await a.send(b.me.pubkey, { text: 'zurück' }); await until(() => texts(b, a.me.pubkey).includes('zurück'), 'back'); }
    await end();
  });

  test('If both press at once and Bluetooth drops at that moment: it still works, exactly once', async () => {
    const { a, b, air, ben, anna, end } = await found({ net: false }); let cut = 0; for (const m of [a, b]) { const send = m.near.sendTo.bind(m.near); m.near.sendTo = async (l, head, body) => { if (head.t === 'w' && cut < 3 && Math.random() < .5) { cut++; air.setDown(true); air.setDown(false); return false; } return send(l, head, body); }; }
    await Promise.all([a.offerSwap(ben), b.offerSwap(anna)]); for (let i = 0; i < 30 && !(a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey) && !b.contact(anna) && !a.contact(ben)); i++) { a.near.hurry(); b.near.hurry(); await pause(300); }
    assert.ok(a.isContact(b.me.pubkey) && b.isContact(a.me.pubkey), `after ${cut} drops`); assert.equal(a.contacts().length, 1); assert.equal(b.contacts().length, 1); assert.equal(open(a) + open(b), 0); await end();
  });

  test('What is written without Bluetooth waits and arrives next time, even after the exchange; a restart midway does no harm', async () => {
    const { a, b, air, ben, anna, end } = await found({ net: false }); air.setDown(true); const m = await a.send(ben, { text: 'später' }); await pause(300); assert.equal(a.message(m.id).status, 'pending'); await a.offerSwap(ben); air.setDown(false); for (let i = 0; i < 20 && !b.message(m.id); i++) { a.near.hurry(); b.near.hurry(); await pause(300); } assert.equal(b.message(m.id)?.text, 'später'); await until(() => a.message(m.id).status === 'sent' && b.conversation(anna).swap.theirs, 'delivered');
    // Move half done: the new contact is already there, the old one still is too
    const { Messenger } = await import('../src/core/messenger.js'), old = { ...a.rows.contacts.get(ben) }, list = await a.store.getAll('messages'); await b.offerSwap(anna); await until(() => a.isContact(b.me.pubkey) && !a.contact(ben), 'exchange'); await pause(200); a.stop(); await a.store.put('contacts', old); for (const x of list) await a.store.put('messages', x);
    const again = await new Messenger({ store: a.store, defaults: a.defaults }).start(); assert.equal(again.contact(ben), undefined); assert.deepEqual(texts(again, b.me.pubkey), ['später']); assert.equal((await again.store.getAll('contacts')).filter(c => c._funk).length, 0); again.stop(); await end();
  });

  test('Removed or blocked before the exchange: nothing arrives after that, and the account stays secret', async () => {
    for (const way of ['removeContact', 'block']) { const { a, b, ben, anna, end } = await found({ net: false }); await b.offerSwap(anna); await until(() => a.conversation(ben).swap.theirs, 'asked'); await a[way](ben); const m = await b.send(anna, { text: 'hallo?' }); for (let i = 0; i < 6; i++) { a.near?.hurry(); b.near.hurry(); await pause(200); } assert.equal(a.message(m.id), null); assert.equal(b.contact(a.me.pubkey), undefined); assert.equal(a.contact(b.me.pubkey), undefined); assert.equal(b.near.has(anna), false); await end(); }
  });
});
