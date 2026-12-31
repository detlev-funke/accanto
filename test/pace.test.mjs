import test from 'node:test';
import assert from 'node:assert/strict';
import { Pace } from '../src/core/pace.js';

test('Rate and time left from the last seconds', () => {
  let at = 0; const p = new Pace(() => at), run = (seconds, rate) => { for (let i = 0; i < seconds * 10; i++) { at += 100; p.add(done += rate / 10); } }; let done = 0;
  assert.equal(p.rate, null); p.add(0); assert.equal(p.rate, null, 'too early'); assert.equal(p.left(100), null);
  run(5, 1e6); assert.equal(Math.round(p.rate), 1e6); assert.equal(p.left(15e6), 10);
  run(10, 3e6); assert.equal(Math.round(p.rate / 1e5), 30, 'the slow start is forgotten');
  assert.equal(p.left(done), null, 'all through');
  at += 3000; assert.ok(p.rate < 2e6 && p.rate > 0, 'sinks while nothing arrives'); at += 10_000; assert.equal(p.rate, 0); assert.equal(p.left(1e9), null);
  p.add(1000); assert.equal(p.rate, null, 'the next server starts over');
});
