// Voice messages move to the earpiece and back without losing their place (src/platform/player.js)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlayer } from '../src/platform/player.js';

const settle = () => new Promise(r => setTimeout(r, 5));
class Sound extends EventTarget {
  paused = true; currentTime = 0; duration = 20; playbackRate = 1; src = '';
  async play() { if (this.paused) { this.paused = false; queueMicrotask(() => this.dispatchEvent(new Event('play'))); } }
  pause() { if (!this.paused) { this.paused = true; queueMicrotask(() => this.dispatchEvent(new Event('pause'))); } }
}
function setup({ heard = 2, fail } = {}) {
  const calls = [], on = {}, sound = new Sound(), told = [];
  const ear = { on: (type, fn) => { on[type] = fn; }, watch: async x => { calls.push(['watch', x]); }, start: async (job, speed) => { if (fail) throw new Error('busy'); calls.push(['start', speed]); ear.job = job; },
    feed: async (job, data, last) => { calls.push(['feed', atob(data).length / 2, last]); }, stop: async () => { calls.push(['stop']); return { at: heard }; } };
  const player = createPlayer(ear, sound, async () => new Float32Array(20 * 16000));
  for (const type of ['play', 'pause', 'ended']) player.addEventListener(type, () => told.push(type));
  player.src = 'blob:x'; player.bytes = async () => new ArrayBuffer(8);
  return { calls, on, sound, player, told, ear };
}

test('In the browser it is simply an audio element', () => { const sound = new Sound(); assert.equal(createPlayer(undefined, sound), sound); });

test('To the ear and back: quiet at once, hands over from the right place, carries on where the earpiece stopped', async () => {
  const { calls, on, sound, player, told } = setup();
  await player.play(); await settle(); assert.deepEqual(calls, [['watch', true]]);
  sound.currentTime = 10.7; on.near({ on: true });
  assert.ok(sound.paused, 'loudspeaker is quiet'); assert.ok(!player.paused, 'but it is still playing');
  await settle();
  assert.deepEqual(calls.slice(1), [['start', 1], ['feed', 48000, false], ['feed', 48000, false], ['feed', 48000, false], ['feed', 16000, true]], 'ten of twenty seconds are left');
  assert.ok(Math.abs(player.currentTime - 10) < .2, String(player.currentTime));
  on.near({ on: false }); await settle();
  assert.ok(!sound.paused); assert.equal(Math.round(sound.currentTime * 10), 120); assert.deepEqual(told, ['play', 'play']);
});

test('Played to the end at the ear; a call pauses it; pausing and another message stop the earpiece', async () => {
  for (const [name, act, check] of [
    ['end', ({ on, ear }) => on.ear({ job: ear.job, played: true, at: 99 }), ({ player, told }) => { assert.ok(player.paused); assert.equal(told.at(-1), 'ended'); }],
    ['call', ({ on, ear }) => on.ear({ job: ear.job, played: false, at: 3 }), ({ player, sound, told }) => { assert.ok(player.paused); assert.equal(sound.currentTime, 8); assert.equal(told.at(-1), 'pause'); }],
    ['pause', ({ player }) => player.pause(), ({ player, calls, told }) => { assert.ok(player.paused); assert.ok(calls.some(c => c[0] === 'stop')); assert.equal(told.at(-1), 'pause'); }],
    ['other', ({ player }) => { player.src = 'blob:y'; }, ({ player, calls }) => { assert.ok(player.paused); assert.ok(calls.some(c => c[0] === 'stop')); }],
  ]) {
    const s = setup(); await s.player.play(); await settle(); s.sound.currentTime = 5.7; s.on.near({ on: true }); await settle();
    act(s); await settle(); check(s); assert.deepEqual(s.calls.filter(c => c[0] === 'watch').at(-1), ['watch', false], name);
    s.on.near({ on: true }); await settle(); assert.ok(s.player.paused, `${name}: nothing starts by itself`);
  }
});

test('Paused messages stay quiet at the ear; if the earpiece does not work it goes on aloud; quickly down and up again ends at the ear', async () => {
  const a = setup(); await a.player.play(); await settle(); a.player.pause(); await settle(); a.on.near({ on: true }); await settle();
  assert.ok(!a.calls.some(c => c[0] === 'start'));
  const b = setup({ fail: true }); const { warn } = console; console.warn = () => {}; await b.player.play(); await settle(); b.on.near({ on: true }); await settle(); b.on.near({ on: false }); await settle(); console.warn = warn;
  assert.ok(!b.sound.paused);
  const c = setup(); await c.player.play(); await settle(); c.on.near({ on: true }); await settle(); c.on.near({ on: false }); c.on.near({ on: true }); await settle();
  assert.ok(c.sound.paused); assert.ok(!c.player.paused); assert.equal(c.calls.filter(x => x[0] === 'start').length, 2);
});
