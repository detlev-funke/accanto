// The app lock: what it covers, the PIN and its brake, when it locks again, what goes with a chat or a profile, and that overviews leave out what is locked.
import assert from 'node:assert/strict';
import { after, before, suite, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import { check } from '../src/core/backup.js';
import { cleanLock, DIARY, HEALTH, KEYS, Lock, roomOf, stale } from '../src/core/lock.js';
import { FIRST, Profiles } from '../src/core/profiles.js';
import { pair, until } from './helpers.mjs';
import { MemoryStore } from './memory-store.mjs';

const WORK = '0123abcd', ann = 'a'.repeat(64), ben = 'b'.repeat(64);
const fresh = async (store = new MemoryStore(), clock = { t: 1e12 }) => Object.assign(await new Lock(store, { now: () => clock.t, rounds: 1000 }).load(), { clock });
const again = lock => fresh(lock.store, lock.clock);

suite('App lock', () => {
  test('Off until someone turns it on, and only with a way to open it', async () => {
    const lock = await fresh(); assert.equal(lock.on, false); assert.equal(lock.open, true); lock.close(); assert.equal(lock.open, true);
    await lock.turn(true); assert.equal(lock.on, false, 'neither the phone nor a PIN could open it');
    await lock.setPin('1234'); await lock.turn(true); assert.equal(lock.on, true); assert.equal(lock.open, true, 'whoever turns it on is inside');
    const next = await again(lock); assert.equal(next.open, false, 'after a start it is locked'); assert.equal(next.shuts(FIRST), true); assert.equal(next.hides(FIRST, null), true);
    await next.turn(false); assert.equal(next.hides(FIRST, ann), false); assert.equal(next.state.pin, null);
  });

  test('The PIN is only stored as a salted check value', async () => {
    const store = new MemoryStore(), lock = await new Lock(store).load(); await lock.setPin('2580'); const { pin } = (await store.get('kv', 'lock')).v;
    assert.equal(pin.rounds, 600_000); assert.match(pin.salt, /^[0-9a-f]{32}$/); assert.match(pin.hash, /^[0-9a-f]{64}$/); assert.doesNotMatch(JSON.stringify([...store.tables.kv]), /2580"/);
    await lock.setPin('2580'); assert.notEqual(lock.state.pin.hash, pin.hash, 'a new salt every time');
    for (const bad of ['', '123', '1234567890123', '12a4', ' 1234', '١٢٣٤']) await assert.rejects(lock.setPin(bad), /4 to 12 digits/);
    lock.close(); await lock.turn(true); lock.close(); assert.equal(await lock.tryPin('2581'), false); assert.equal(lock.open, false); assert.equal(await lock.tryPin('2580'), true); assert.equal(lock.open, true); assert.equal(lock.state.tries, 0);
  });

  test('Wrong tries: five are free, then waiting, also after a restart and with a turned clock', async () => {
    let lock = await fresh(); await lock.setPin('1234'); await lock.turn(true); lock.close();
    for (let i = 0; i < 4; i++) { assert.equal(await lock.tryPin('0000'), false); assert.equal(lock.wait, 0); }
    await lock.tryPin('0000'); assert.equal(lock.wait, 30_000); assert.equal(await lock.tryPin('1234'), false, 'not even the right one now'); assert.equal(lock.state.tries, 5, 'and it does not count');
    lock = await again(lock); assert.equal(lock.wait, 30_000); lock.clock.t -= 1e9; assert.equal(lock.wait, 30_000, 'a clock that was turned back does not lock anyone out'); lock.clock.t += 1e9;
    const waits = []; for (let i = 0; i < 6; i++) { lock.clock.t += lock.wait; await lock.tryPin('0000'); waits.push(lock.wait / 1000); } assert.deepEqual(waits, [60, 300, 900, 3600, 3600, 3600]);
    lock.clock.t += lock.wait; assert.equal(await lock.tryPin('1234'), true); assert.equal(lock.wait, 0); assert.equal((await again(lock)).state.tries, 0);
  });

  test('Counted before checking', async () => {
    const lock = await fresh(); await lock.setPin('1234'); await lock.turn(true); lock.close(); const trying = lock.tryPin('0000'); assert.equal(lock.state.tries, 1); assert.equal((await again(lock)).state.tries, 1); await trying;
  });

  test('Locks again: at once, after the chosen time, and if nobody knows since when', () => {
    assert.equal(stale(1000, 0, 1000), true); assert.equal(stale(1000, 60, 60_999), false); assert.equal(stale(1000, 60, 61_000), true); assert.equal(stale(null, 3600, 5), true); assert.equal(stale(5000, 3600, 4000), true, 'clock turned back');
  });

  test('Only what was chosen: profiles, chats, diary', async () => {
    const lock = await fresh(); await lock.setPin('1234'); await lock.turn(true); await lock.set({ whole: false }); await lock.choose(FIRST, ann, true); await lock.choose(FIRST, DIARY, true); await lock.chooseProfile(WORK, true);
    assert.deepEqual([ann, ben, DIARY, HEALTH].map(x => lock.hides(FIRST, x)), [false, false, false, false], 'open'); assert.equal(lock.secret(FIRST, ann), true, 'but never in notifications'); assert.equal(lock.secret(WORK, ben), true);
    lock.close(); assert.deepEqual([ann, ben, DIARY, HEALTH, KEYS, null].map(x => lock.hides(FIRST, x)), [true, false, true, false, true, false]); assert.equal(lock.hides(WORK, null), true); assert.equal(lock.gaps(FIRST), true); assert.equal(lock.gaps(WORK), false);
    assert.deepEqual(lock.keepers([FIRST, WORK, 'deadbeef']), [FIRST, WORK]);
    await lock.set({ whole: true }); assert.equal(lock.secret(FIRST, ann), false, 'for the whole app the setting for texts in notifications decides'); assert.equal(lock.hides('deadbeef', null), true); await lock.set({ whole: false });
    await lock.choose(FIRST, ann, false); await lock.choose(FIRST, DIARY, false); assert.equal(lock.hides(FIRST, KEYS), false, 'nothing in here is locked');
  });

  test('Several changes at once do not undo each other', async () => {
    const lock = await fresh(); await lock.setPin('1234'); await Promise.all([lock.turn(true), lock.set({ whole: false }), lock.choose(FIRST, ann, true), lock.choose(FIRST, ben, true), lock.set({ after: 300 })]);
    const { state } = await again(lock); assert.deepEqual([state.on, state.whole, state.after, state.rooms], [true, false, 300, { [FIRST]: [ann, ben] }]);
  });

  test('What an address shows', () => {
    const conv = id => ({ g1: ann })[id];
    for (const [path, room] of [[`chat/${ann}`, ann], [`chat/${ann}/t/x`, ann], [`chat/${ann}/m/1`, ann], [`info/${ann}`, ann], [`months/${ann}`, ann], [`pins/${ann}`, ann], [`tasks/${ann}`, ann], [`find/${ann}`, ann], [`media/image/${ann}`, ann], ['game/g1', ann], ['poll/g1', ann], ['meetup/g1', ann], ['expense/g1', ann], [`expenses/${ann}`, ann], ['diary', DIARY], ['diary/neu', DIARY], ['health/x', HEALTH], ['settings/keys', KEYS], ['rescue', KEYS], [`rescue/for/${ann}`, KEYS], ['rescue/abc-def', KEYS],
      ['', null], ['pins', null], ['tasks', null], ['media/image', null], ['settings', null], ['settings/privacy', null], [`contact/${ann}`, null], ['game/g2', null], ['games', null], ['search', null]]) assert.equal(roomOf(path, conv), room, path);
  });

  test('Cleans up: moved, removed, signed out', async () => {
    const lock = await fresh(); await lock.setPin('1234'); await lock.turn(true); await lock.set({ whole: false }); for (const x of [ann, ben, HEALTH]) await lock.choose(FIRST, x, true); await lock.choose(WORK, ann, true); await lock.chooseProfile(WORK, true);
    await lock.move(FIRST, ann, 'c'.repeat(64)); assert.equal(lock.chosen(FIRST, ann), false); assert.equal(lock.chosen(FIRST, 'c'.repeat(64)), true);
    await lock.tidy(FIRST, x => x !== ben); assert.deepEqual(lock.state.rooms[FIRST], ['c'.repeat(64), HEALTH]);
    await lock.drop(WORK); assert.deepEqual([lock.state.profiles, Object.keys(lock.state.rooms)], [[], [FIRST]]); assert.equal((await again(lock)).on, true);
    await lock.drop(FIRST, true); assert.equal(await lock.store.get('kv', 'lock'), undefined); assert.equal((await again(lock)).on, false);
  });

  test('Broken values never lock anyone out', () => {
    for (const x of [null, 5, 'x', { on: true }, { on: true, pin: { salt: 'x', hash: 'y', rounds: 1 } }, { on: true, device: 'yes' }]) assert.equal(cleanLock(x).on, false);
    const x = cleanLock({ on: true, device: true, after: 7, profiles: ['../x', FIRST, FIRST], rooms: { [FIRST]: [ann, 5, ann], 'a/b': [ann], z: 'x' }, tries: -1, until: 'x' }); assert.deepEqual([x.on, x.after, x.profiles, x.rooms, x.tries, x.until], [true, 0, [FIRST], { [FIRST]: [ann] }, 0, 0]);
  });

  test('Lives next to the list of profiles, in no backup and no sync', async () => {
    const store = new MemoryStore(), lock = await fresh(store); await lock.setPin('1234'); await (await new Profiles(store).load()).add({ name: 'x' }); assert.equal((await again(lock)).state.pin.hash, lock.state.pin.hash);
    assert.equal(check('lock', { ...lock.state }), null);
  });

  suite('In the messenger', () => {
    let server; before(async () => { server = await startServer({ port: 0 }); }); after(() => server.close());
    test('Overviews and the search leave out what is locked, and messages still arrive', async () => {
      const [a, b, toB, fromA] = await pair(server); await a.send(toB, { text: 'Geheimplan #boot https://a.example/' }); await until(() => b.byConv.get(fromA)?.length, 'arrived');
      await b.invitePlay(fromA, 'ttt'); await b.addSharedTask(fromA, { title: 'Geheimplan malen' }); await b.suggestMeetup(fromA, { title: 'Geheimplan feiern', when: [{ at: Math.floor(Date.now() / 1000) + 86400 }] }); await b.pin(b.byConv.get(fromA)[0].id, 'pin'); await b.saveDiary({ day: '2026-01-02', text: 'Geheimplan gefasst' });
      const seen = async () => { const s = await b.search('geheimplan'); return [s.messages.length > 0, s.diary.length, (await b.media({ type: 'link' })).length, (await b.allTags()).length, (await b.usedTags(b.me.pubkey)).length, b.plays().length, b.tasks().length, b.meetups().length, (await b.pinned()).length]; };
      assert.deepEqual(await seen(), [true, 1, 1, 1, 1, 1, 1, 1, 1]);
      let hidden = [fromA]; b.veiled = id => hidden.includes(id); assert.deepEqual(await seen(), [false, 1, 0, 0, 0, 0, 0, 0, 0]); assert.equal((await b.search('geheimplan', { conv: fromA })).messages.length, 0);
      hidden = [DIARY]; assert.deepEqual(await seen(), [true, 0, 1, 1, 1, 1, 1, 1, 1]); hidden = [fromA];
      const before = b.byConv.get(fromA).length; await a.send(toB, { text: 'kommt trotzdem an' }); await until(() => b.byConv.get(fromA).length > before, 'received while locked');
    });
  });
});
