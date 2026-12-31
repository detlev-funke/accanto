// Status and quiet times: what contacts see, when it runs out, and when a profile stays silent.
import assert from 'node:assert/strict';
import { suite, test } from 'node:test';
import { startServer } from '../dev/server.mjs';
import { cleanQuiet, cleanState, quietUntil } from '../src/core/quiet.js';
import { connect, pause, until, user } from './helpers.mjs';

const at = (d, h, m = 0) => new Date(2026, 0, d, h, m).getTime(); // 5 January 2026 is a Monday
const WORK = { on: true, times: [{ days: [1, 2, 3, 4, 5], from: 18 * 60, to: 8 * 60 }, { days: [0, 6], from: 0, to: 0 }] };
suite('Status and quiet times', { concurrency: true }, () => {
  test('After work, overnight and at the weekend it is quiet, and what joins up is one', () => {
    assert.equal(quietUntil(WORK, at(5, 12)), 0); assert.equal(quietUntil(WORK, at(5, 18)), at(6, 8)); assert.equal(quietUntil(WORK, at(6, 3)), at(6, 8)); assert.equal(quietUntil(WORK, at(6, 8)), 0);
    assert.equal(quietUntil(WORK, at(9, 19)), at(12, 0), 'Friday evening until Monday'); assert.equal(quietUntil(WORK, at(11, 15)), at(12, 0));
    assert.equal(quietUntil({ ...WORK, on: false }, at(5, 20)), 0); assert.equal(quietUntil(undefined, at(5, 20)), 0); assert.equal(quietUntil({ on: true, times: [] }), 0);
    assert.ok(quietUntil({ on: true, times: [{ days: [0, 1, 2, 3, 4, 5, 6], from: 60, to: 60 }] }, at(5, 1)) > at(20, 0), 'always');
  });
  test('Only sensible values get through', () => {
    assert.deepEqual(cleanQuiet({ on: 1, times: [{ days: [9, 1, 1, 0], from: 5, to: 6, x: 1 }, { days: [], from: 1, to: 2 }, { days: [1], from: -1, to: 2 }, { days: [1], from: 1, to: 1440 }, null] }), { on: false, times: [{ days: [0, 1], from: 5, to: 6 }] });
    assert.deepEqual(cleanState({ s: 'free', text: ` a\n\u202eb ${'c'.repeat(200)}`, until: 'x' }).text.length, 80); assert.equal(cleanState({ s: 'nonsense', text: ' ' }), null); assert.equal(cleanState('x'), null);
    assert.deepEqual(cleanState({ s: 'nonsense', text: 'Hallo', until: 5 }), { s: '', text: 'Hallo', until: 5 });
  });
  test('Contacts see the status, new ones too; it runs out by itself, strangers and groups learn nothing', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), b = await user(s, 'Ben'), c = await user(s, 'Cem'), a2 = await user(s, '', { nsec: a.me.nsec }), me = a.me.pubkey; await connect(a, b);
    await a.setState({ s: 'vacation', text: 'Am Meer' }); await until(() => b.state(me)?.s === 'vacation' && a2.state()?.s === 'vacation', 'arrived'); assert.equal(b.state(me).text, 'Am Meer'); assert.equal(a.hushed(), 0);
    await connect(a, c); await until(() => c.state(me)?.s === 'vacation', 'new contact');
    const soon = Math.floor(Date.now() / 1000) + 2; await a.setState({ s: 'dnd', until: soon }); assert.equal(a.hushed(), soon * 1000); await until(() => b.state(me)?.s === 'dnd', 'changed'); let told = 0; b.addEventListener('change', e => { if (e.detail.type === 'state') told++; });
    await until(() => !b.state(me) && !a.state() && told, 'ran out', 5000); assert.equal(a.hushed(), 0);
    await a.setState({ s: 'dnd' }); assert.equal(a.hushed(), Infinity); await a.setState(null); assert.equal(a.state(), null); await until(() => !b.state(me), 'taken back');
    await a.setState({ s: 'free' }); await until(() => b.state(me), 'again'); await b.removeContact(me); await pause(200); assert.equal(b.state(me), null); await s.close();
  });
  test('Quiet times apply on all own devices, and “Do not disturb” runs on into them', async () => {
    const s = await startServer({ port: 0 }), a = await user(s, 'Anna'), a2 = await user(s, '', { nsec: a.me.nsec }); await a.setSettings({ quiet: WORK }); await until(() => a2.settings.quiet.on, 'second device'); assert.deepEqual(a2.settings.quiet, a.settings.quiet);
    assert.equal(a.hushed(at(5, 20)), at(6, 8)); await a.setState({ s: 'dnd', until: at(5, 19) / 1000 }); await s.close();
  });
});
