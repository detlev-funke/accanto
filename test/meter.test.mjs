// Measurements of a call (src/core/meter.js): the total must be right, whatever the browser's counters do.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { bins, ceiling, Meter } from '../src/core/meter.js';
import { fakeTrack, Net } from './phones.mjs';

/** Connection with adjustable counters: pairs = { id: [sent, received] } */
const line = (id, pairs = {}) => ({ id, up: true, pc: { pairs, rtt: .04, relay: false, async getStats() {
  const ids = Object.keys(this.pairs), pick = ids.at(-1);
  return new Map([['T', { id: 'T', type: 'transport', selectedCandidatePairId: pick }], ['L', { id: 'L', type: 'local-candidate', candidateType: this.relay ? 'relay' : 'host' }], ['V', { id: 'V', type: 'inbound-rtp', kind: 'video', frameWidth: 640, frameHeight: 480 }],
    ...ids.map(p => [p, { id: p, type: 'candidate-pair', bytesSent: this.pairs[p][0], bytesReceived: this.pairs[p][1], currentRoundTripTime: p === pick ? this.rtt : 9, localCandidateId: 'L' }])]);
} } });
const meter = () => { const clock = { at: 1e12 }, m = new Meter({ now: () => clock.at, later: () => () => {} }); return [m, async (links, ms = 1000) => { clock.at += ms; await m.take(links); return m.points.at(-1); }]; };

describe('Measurements', () => {
  test('Rates from differences, round-trip time of the chosen path', async () => {
    const [m, take] = meter(), a = line('A', { alt: [0, 0], neu: [1000, 5000] });
    let p = await take([a]); assert.deepEqual([p.up, p.down, p.rtt], [null, null, 40], 'a rate needs two measurements'); assert.deepEqual(m.total, { up: 1000, down: 5000 });
    a.pc.pairs.neu = [2000, 17_500]; p = await take([a]); assert.deepEqual([p.up, p.down], [8000, 100_000]);
    assert.deepEqual(m.people.get('A'), { rtt: 40, relay: false, width: 640, height: 480 }); a.pc.relay = true; await take([a]); assert.equal(m.people.get('A').relay, true);
  });

  test('ICE restart: paths disappear, jump back or are added, the total loses nothing', async () => {
    const [m, take] = meter(), a = line('A', { x: [1000, 2000] });
    await take([a]); a.pc.pairs = { x: [1500, 2500], y: [100, 100] }; await take([a]); assert.deepEqual(m.total, { up: 1600, down: 2600 });
    a.pc.pairs = { y: [300, 400] }; const p = await take([a]); assert.deepEqual(m.total, { up: 1800, down: 2900 }); assert.equal(p.up, 1600, 'not negative');
    a.pc.pairs = { y: [50, 60] }; await take([a]); assert.deepEqual(m.total, { up: 1850, down: 2960 }, 'counted from the start');
    a.pc.pairs = {}; await take([a]); a.pc.pairs = { y: [80, 90] }; await take([a]); assert.deepEqual(m.total, { up: 1880, down: 2990 }, 'briefly gone is not new');
  });

  test('Several people, a new connection to the same one, some leaving and some joining', async () => {
    const [m, take] = meter(), a = line('A', { x: [100, 100] }), b = line('B', { x: [10, 20] }); b.pc.rtt = .12;
    let p = await take([a, b]); assert.equal(p.rtt, 120, 'the highest value'); assert.deepEqual(m.total, { up: 110, down: 120 });
    b.pc.pairs.x = [30, 40]; await m.read(b); p = await take([a]); assert.deepEqual(m.total, { up: 130, down: 140 }, 'the last remainder counts too'); assert.equal(p.rtt, 40); assert.deepEqual([...m.people.keys()], ['A']);
    const again = line('B', { x: [5, 5] }); p = await take([a, again]); assert.deepEqual(m.total, { up: 135, down: 145 }); assert.ok(p.up >= 0);
  });

  test('No measurement is a gap, not a zero', async () => {
    const [m, take] = meter(), a = line('A', { x: [0, 0] });
    await take([a]); a.pc.pairs.x = [1000, 1000]; await take([a]);
    const stats = a.pc.getStats; a.pc.getStats = async () => { throw new Error('zu'); }; let p = await take([a]); assert.deepEqual([p.rtt, p.up, p.down], [null, null, null]);
    a.pc.getStats = stats; a.pc.pairs.x = [3000, 3000]; p = await take([a]); assert.equal(p.up, 8000, 'averaged over two seconds');
    a.up = false; p = await take([a]); assert.equal(p.rtt, null); assert.equal(p.up, 0); a.up = true;
    a.pc.pairs.x = [90_000, 3000]; p = await take([a], 20_000); assert.equal(p.up, null, 'the page was asleep'); assert.equal(m.total.up, 90_000);
    assert.ok(bins(m.points, 'up').includes(null));
    for (let i = 0; i < 80; i++) await take([a]); assert.ok(m.points.length <= 61);
  });

  test('Reports do not overtake each other', async () => {
    const [m] = meter(), a = line('A', { x: [100, 100] }), slow = []; a.pc.getStats = () => new Promise(ok => { const v = a.pc.pairs.x; slow.push(() => ok(new Map([['x', { id: 'x', type: 'candidate-pair', bytesSent: v[0], bytesReceived: v[1] }]]))); });
    const one = m.read(a), two = m.read(a); await new Promise(setImmediate); assert.equal(slow.length, 1); a.pc.pairs.x = [200, 200]; slow[0](); await one; await new Promise(setImmediate); slow[1](); await two; assert.deepEqual(m.total, { up: 200, down: 200 });
  });

  test('Bars: fixed slots, mean of the rates, highest round-trip time, gaps stay empty', () => {
    const p = (at, up, rtt = null) => ({ at, up, rtt }), list = [p(1000, 9), p(56_000, 10, 20), p(57_000, 30, 80), p(58_000, null), p(60_500, 0, 5)];
    assert.deepEqual(bins(list, 'up', 60_000, 30).slice(-4), [null, 20, null, 0]); assert.deepEqual(bins(list, 'rtt', 60_000, 30).slice(-4), [null, 80, null, 5]);
    assert.equal(bins(list, 'up', 60_000, 30).filter(x => x !== null).length, 2, 'anything older than a minute drops out'); assert.deepEqual(bins([], 'up', 60_000, 2), [null, null]);
  });
  test('Axes', () => { assert.deepEqual([ceiling(0, 50), ceiling(51, 50), ceiling(180, 50), ceiling(1_200_000, 1e5)], [50, 100, 200, 2_000_000]); });

  test('In a call: measuring happens by itself, the whole amount is on the message at the end', async () => {
    const net = new Net(), a = net.device('A'), b = net.device('B'), media = () => ({ audio: fakeTrack('audio'), video: null });
    await a.phone.start('B', media()); await net.run(300); b.phone.accept(media()); await net.until(() => a.phone.view().state === 'on'); assert.ok(a.phone.view().meter);
    const start = net.time; await net.run(10_400); const seen = a.phone.view().meter.total.up; assert.ok(seen > 9000); a.phone.hangup(); await net.run(1000);
    const bill = net.bills.filter(x => x.who === 'A'), sum = bill.reduce((s, x) => s + x.up, 0); assert.ok(sum >= seen && sum > 10_300 && sum < 12_000, `${sum}`); assert.equal(new Set(bill.map(x => x.id)).size, 1); assert.ok(net.time > start);
    const points = a.phone.call.meter.points.length; await net.run(5000); assert.equal(a.phone.call.meter.points.length, points, 'quiet afterwards');
  });
});
