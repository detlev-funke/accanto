// Calls (src/core/call.js): states, simultaneous calls, several devices, losses, repeated and planted messages. Clock, path and connection are simulated here.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { iceUrl, limits, Phone, RING } from '../src/core/call.js';
import { fakeTrack, Net } from './phones.mjs';

const media = (video = true) => ({ audio: fakeTrack('audio'), video: video ? fakeTrack('video') : null });
const why = d => d.phone.view()?.why, at = d => d.phone.view()?.state;

describe('Calls', () => {
  test('Ring, accept, connect, hang up; microphone and camera turn off', async () => {
    const net = new Net(), a = net.device('A'), b = net.device('B'), mine = media(), theirs = media();
    await a.phone.start('B', mine); await net.run(300);
    assert.equal(at(a), 'call'); assert.equal(a.phone.view().there, true); assert.equal(at(b), 'ring'); assert.equal(net.pcs.length, 0, 'nobody learns an address before accepting');
    b.phone.accept(theirs); const from = net.time; await net.until(() => at(a) === 'on' && at(b) === 'on');
    assert.ok(net.time - from < 1500, `${net.time - from} ms`); assert.equal(net.pcs.length, 2);
    assert.equal(a.phone.view().people[0].tracks.video, theirs.video); assert.equal(b.phone.view().people[0].tracks.audio, mine.audio);
    await net.run(65_000); b.phone.hangup(); await net.run(1000);
    assert.equal(at(a), 'over'); assert.equal(why(a), 'end'); assert.ok(Math.abs(b.phone.view().secs - 65) <= 1);
    for (const t of [...Object.values(mine), ...Object.values(theirs)]) assert.equal(t.readyState, 'ended'); assert.ok(net.pcs.every(p => p.connectionState === 'closed')); assert.deepEqual(net.notes.map(n => `${n.who} ${n.x.s}`), ['B on', 'B end']);
    a.phone.clear(); assert.equal(a.phone.view(), null);
  });

  test('Decline, cancel while ringing, no answer', async () => {
    const net = new Net(), a = net.device('A'), b = net.device('B');
    await a.phone.start('B', media()); await net.run(300); b.phone.hangup(); await net.run(300); assert.deepEqual([why(a), why(b)], ['no', 'no']);
    await a.phone.start('B', media()); await net.run(300); assert.equal(at(b), 'ring'); a.phone.hangup(); await net.run(300); assert.deepEqual([why(a), why(b)], ['end', 'missed']);
    const m = media(); await a.phone.start('B', m); await net.run((RING + 3) * 1000); assert.equal(at(b), 'over'); assert.equal(why(b), 'missed'); await net.run(3000); assert.equal(why(a), 'none'); assert.equal(m.audio.readyState, 'ended');
  });

  test('Hang up before the invitation is out', async () => {
    const net = new Net(), a = net.device('A'), b = net.device('B'), m = media(), going = a.phone.start('B', m); a.phone.hangup(); await going; await net.run(1000);
    assert.equal(at(a), 'over'); assert.equal(at(b), 'over'); assert.equal(m.video.readyState, 'ended'); assert.ok(net.notes.some(n => n.x.s === 'end'));
  });

  test('Both call at the same time: one call, the same on both sides', async () => {
    for (const ids of [['1', '2'], ['2', '1']]) for (const lag of [[50, 50], [30, 400], [400, 30]]) {
      const net = new Net({ ids: [...ids] }), a = net.device('A'), b = net.device('B'); net.lag = (from, to) => to === 'A' ? lag[0] : lag[1];
      const both = [a.phone.start('B', media()), b.phone.start('A', media())]; await Promise.all(both);
      await net.until(() => at(a) === 'on' && at(b) === 'on'); await net.run(5000);
      assert.equal(a.phone.view().id, b.phone.view().id); assert.equal(net.pcs.length, 2); assert.equal(net.notes.filter(n => n.x.s === 'same').length, 1);
    }
  });

  test('Two own devices: both ring, one accepts, the other stops; even if both accept at the same moment', async () => {
    const net = new Net(), a = net.device('A'), b1 = net.device('B'), b2 = net.device('B');
    await a.phone.start('B', media()); await net.run(300); assert.deepEqual([at(b1), at(b2)], ['ring', 'ring']);
    b1.phone.accept(media()); await net.until(() => at(a) === 'on'); await net.run(300); assert.equal(why(b2), 'other'); assert.equal(at(b1), 'on');
    a.phone.hangup(); await net.run(500); assert.equal(at(b1), 'over');
    net.slowNotes = 5000; await a.phone.start('B', media()); await net.run(300); const second = media(); b1.phone.accept(media()); b2.phone.accept(second);
    await net.until(() => at(a) === 'on'); await net.run(8000);
    assert.equal([b1, b2].filter(b => at(b) === 'on').length, 1); assert.equal([b1, b2].filter(b => why(b) === 'other').length, 1); assert.equal(at(a), 'on');
  });

  test('Busy: the third person is told, the ongoing call notices nothing', async () => {
    const net = new Net(), a = net.device('A'), b = net.device('B'), c = net.device('C');
    await a.phone.start('B', media()); await net.run(200); b.phone.accept(media()); await net.until(() => at(b) === 'on');
    await c.phone.start('B', media()); await net.run(500); assert.equal(why(c), 'busy'); assert.equal(at(b), 'on'); assert.equal(b.phone.view().conv, 'A'); assert.deepEqual(net.notes.filter(n => n.x.s === 'busy').map(n => n.who), ['B']);
    await assert.rejects(a.phone.start('C', media()), /already/);
  });

  test('Old, future and repeated invitations do not ring', async () => {
    const net = new Net(), b = net.device('B'), s = 'f000000000000001', ts = net.time / 1000, x = { conv: 'A', from: 'A', video: true, s };
    b.phone.invited({ ...x, id: 'alt', ts: ts - RING - 1 }); assert.equal(b.phone.view(), null);
    b.phone.invited({ ...x, id: 'morgen', ts: ts + 3600 }); assert.equal(b.phone.view(), null);
    b.phone.invited({ ...x, id: 'kaputt', ts, s: 'x' }); assert.equal(b.phone.view(), null);
    b.phone.invited({ ...x, id: 'neu', ts: ts - 20 }); assert.equal(at(b), 'ring'); await net.run((RING - 20) * 1000 + 100); assert.equal(why(b), 'missed', 'rings only for what is left of the time limit');
    b.phone.clear(); b.phone.invited({ ...x, id: 'neu', ts: net.time / 1000 }); assert.equal(b.phone.view(), null);
  });

  test('Lost messages are repeated: even if more than half disappear, the connection is established', async () => {
    let worst = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const net = new Net(), a = net.device('A'), b = net.device('B'); let r = seed; net.drop = () => (r = (r * 16807) % 2147483647) / 2147483647 < .5;
      await a.phone.start('B', media()); await net.run(200); b.phone.accept(media()); const from = net.time; await net.until(() => at(a) === 'on' && at(b) === 'on', 24_000); worst = Math.max(worst, net.time - from);
    }
    assert.ok(worst < 24_000, `${worst} ms`);
    // Each kind on its own: the first one always gets lost
    for (const y of ['desc', 'here', 'ack', 'cand', 'ring', 'bye']) {
      const net = new Net(), a = net.device('A'), b = net.device('B'); let lost = 0; net.drop = m => m.y === y && lost++ < 2;
      await a.phone.start('B', media()); await net.run(200); b.phone.accept(media()); await net.until(() => at(a) === 'on' && at(b) === 'on', 6000); a.phone.hangup(); await net.run(4000); assert.equal(at(b), 'over', y);
    }
  });

  test('Paths found late are passed on later, even if they overtake the description', async () => {
    const net = new Net({ late: 900 }), a = net.device('A'), b = net.device('B'); net.lag = (f, t, m) => m?.y === 'desc' ? 2500 : 40;
    await a.phone.start('B', media()); await net.run(3000); b.phone.accept(media()); await net.until(() => at(a) === 'on' && at(b) === 'on', 9000);
  });

  test('Nobody can plant a connection: wrong call, wrong session, wrong role, repeats, different fingerprint', async () => {
    const net = new Net(), a = net.device('A'), b = net.device('B'), seen = []; net.watch = m => seen.push(m);
    await a.phone.start('B', media()); await net.run(200); b.phone.accept(media()); await net.until(() => at(a) === 'on' && at(b) === 'on');
    const good = seen.find(m => m.x.y === 'desc' && m.to === 'A').x, descs = () => net.pcs.map(p => `${p.localDescription?.sdp} ${p.remoteDescription?.sdp}`), before = descs(), evil = (x, n = 9999) => a.phone.heard('B', 'B', { ...good, n, ...x });
    const other = good.d.sdp.replace(/fingerprint:.*/, 'fingerprint:sha-256 EE:EE');
    evil({}, good.n); evil({ c: 'x' }); evil({ t: 'f000000000000000' }); evil({ s: '0123456789abcdef' }, 1); evil({ g: 2, d: { type: 'offer', sdp: other } }, 10_001); evil({ g: 2, d: { type: 'answer', sdp: good.d.sdp } }, 10_002); evil({ d: { type: 'offer', sdp: 'v=0' }, g: 3 }, 10_003); evil({ d: null }, 10_004); evil({ g: 'x' }, 10_005);
    a.phone.heard('C', 'C', { ...good, n: 10_006 }); a.phone.heard('B', 'B', null); await net.run(3000);
    assert.deepEqual(descs(), before); assert.deepEqual([at(a), at(b)], ['on', 'on']);
    // A second “device” in the middle of the call is turned away and cannot hang up.
    a.phone.heard('B', 'B', { c: good.c, s: '0123456789abcdef', t: good.t, n: 5, y: 'bye', why: 'end' }); await net.run(100); assert.equal(at(a), 'on');
    a.phone.hangup(); await net.run(1000); evil({}, 10_010); await net.run(1000); assert.equal(at(a), 'over');
  });

  test('Dropped connection: new paths without a new call; if nothing more arrives, it ends', async () => {
    for (const down of ['disconnected', 'failed']) {
      const net = new Net(), a = net.device('A'), b = net.device('B'); await a.phone.start('B', media()); await net.run(200); b.phone.accept(media()); await net.until(() => at(a) === 'on' && at(b) === 'on');
      net.pcs.forEach(p => p.become(down)); assert.equal(a.phone.view().people[0].up, false); assert.equal(at(a), 'on'); await net.until(() => a.phone.view().people[0].up && b.phone.view().people[0].up, 12_000); assert.equal(net.pcs.length, 2); await net.run(40_000); assert.equal(at(a), 'on');
      net.cut = true; net.pcs.forEach(p => p.become('disconnected')); await net.run(33_000); assert.deepEqual([why(a), why(b)], ['lost', 'lost']);
    }
  });

  test('No path to each other: an honest answer after a while', async () => {
    const net = new Net(), a = net.device('A'), b = net.device('B'), m = media(); net.cut = true;
    await a.phone.start('B', m); await net.run(200); b.phone.accept(media()); await net.run(27_000); assert.deepEqual([why(a), why(b)], ['path', 'path'], 'both learn what the reason was'); assert.equal(at(a), 'over'); assert.equal(at(b), 'over'); assert.equal(m.audio.readyState, 'ended');
  });

  test('Muted, camera off and on again, without renegotiating', async () => {
    const net = new Net(), a = net.device('A'), b = net.device('B'), mine = media(); await a.phone.start('B', mine); await net.run(200); b.phone.accept(media(false)); await net.until(() => at(a) === 'on' && at(b) === 'on'); await net.run(100);
    assert.deepEqual([b.phone.view().people[0].a, b.phone.view().people[0].v, a.phone.view().people[0].v], [true, true, false]); const n = net.offers;
    a.phone.mute(true); a.phone.use('video', null); await net.run(100); assert.equal(mine.video.readyState, 'ended'); assert.deepEqual([b.phone.view().people[0].a, b.phone.view().people[0].v], [false, false]);
    const cam = fakeTrack('video'); b.phone.use('video', cam); await net.run(100); assert.equal(a.phone.view().people[0].v, true); assert.equal(net.offers, n);
    const mic = fakeTrack('audio'); a.phone.use('audio', mic); assert.equal(mic.enabled, false, 'a new microphone stays muted'); a.phone.close(); assert.equal(mic.readyState, 'ended');
  });

  test('Resolution and compression of my own picture: alone as chosen, with several people never above the group limit', async () => {
    const hd = { width: 1280, height: 720 }, full = { width: 1080, height: 1920 };
    assert.deepEqual(limits(1, {}, hd), { bits: undefined, rate: undefined, scale: 1 }, 'automatic leaves it to the browser');
    assert.equal(limits(1, { lines: 360 }, hd).scale, 2); assert.equal(limits(1, { lines: 1080 }, hd).scale, 1, 'never enlarged'); const most = limits(1, { lines: 2160 }, { width: 3840, height: 2160 }); assert.equal(most.scale, 1); assert.ok(most.bits > 9e6 && most.bits < 13e6, 'enough for the full picture'); assert.equal(limits(1, { lines: 2160 }, hd).bits, 1_800_000, 'a small camera needs less'); assert.equal(limits(3, { lines: 2160 }, hd).scale, 2); assert.equal(limits(1, { lines: 360 }, full).scale, 3, 'the shorter side counts');
    const of = squeeze => limits(1, { squeeze }, hd).bits; assert.ok(of('high') < of('medium') && of('medium') < of('low')); assert.ok(limits(1, { lines: 360, squeeze: 'low' }, hd).bits < of('low'), 'a smaller picture needs less');
    assert.deepEqual(limits(4, { lines: 1080 }, full), { bits: 350_000, rate: 20, scale: 4 }); assert.equal(limits(2, { lines: 360 }, hd).scale, 2); assert.equal(limits(2, { squeeze: 'high' }, hd).bits, 405_000);
    const net = new Net(), a = net.device('A'), b = net.device('B'), wish = {}; a.phone.io.wish = () => wish;
    await a.phone.start('B', media()); await net.run(200); b.phone.accept(media()); await net.until(() => at(a) === 'on' && at(b) === 'on'); await net.run(100);
    const sent = d => net.pcs.find(p => p.owner === d).kinds.find(t => t.receiver.track.kind === 'video').sender.p.encodings[0], n = net.offers; assert.equal(sent(a).maxBitrate, undefined);
    Object.assign(wish, { lines: 360, squeeze: 'high' }); a.phone.refit(); await net.run(100); assert.equal(sent(a).scaleResolutionDownBy, 2); assert.ok(sent(a).maxBitrate > 200_000 && sent(a).maxBitrate < 300_000); assert.equal(sent(b).maxBitrate, undefined, 'only my own picture');
    a.phone.use('video', null); a.phone.use('video', fakeTrack('video')); await net.run(100); assert.equal(sent(a).scaleResolutionDownBy, 2, 'also after switching the camera');
    Object.assign(wish, { lines: 0, squeeze: '' }); a.phone.refit(); await net.run(100); assert.equal(sent(a).maxBitrate, undefined); assert.equal(sent(a).scaleResolutionDownBy, 1); assert.equal(net.offers, n, 'nothing renegotiated'); a.phone.close();
  });

  test('Limits for a shared screen: sharp rather than smooth, and the choice for the camera does not count', () => {
    const hd = { width: 1920, height: 1080 }; assert.deepEqual(limits(1, { screen: true, lines: 360, squeeze: 'high' }, hd), { bits: 2_500_000, rate: 15, scale: 1 });
    assert.deepEqual(limits(4, { screen: true }, hd), { bits: 800_000, rate: 8, scale: 1.2 });
  });

  for (const [who, sharer] of [['the caller', 0], ['the one called', 1]]) test(`${who} shares the screen: it travels next to the camera, without relays and without an interruption`, async () => {
    const net = new Net(), both = [net.device('A'), net.device('B')], [a, b] = both, me = both[sharer], other = both[1 - sharer]; await a.phone.start('B', media()); await net.run(200); b.phone.accept(media()); await net.until(() => at(a) === 'on' && at(b) === 'on'); await net.run(3000);
    const parts = d => net.pcs.find(p => p.owner === d).kinds.map(t => t.sender), seen = () => other.phone.view().people[0], camera = me.phone.view().media.video, letters = []; net.watch = m => letters.push(m.y); let gone = 0; const n = net.offers;
    assert.equal(parts(me).length, 2, 'only negotiated once it is needed');
    const screen = fakeTrack('video'); me.phone.use('screen', screen); assert.equal(me.phone.view().scr, true); for (let i = 0; i < 20; i++) { await net.run(100); gone += !seen().up; }
    assert.deepEqual([seen().v, seen().scr], [true, true]); assert.equal(seen().tracks.screen, screen); assert.equal(seen().tracks.video, camera); assert.equal(camera.readyState, 'live');
    assert.deepEqual(letters, []); assert.equal(gone, 0); assert.equal(net.offers, n + 1); assert.equal(parts(me)[2].p.encodings[0].maxFramerate, 15); assert.equal(parts(me)[1].p.encodings[0].maxBitrate, 900_000, 'next to it the camera gets less');
    me.phone.use('video', null); await net.run(200); assert.deepEqual([seen().v, seen().scr], [false, true], 'the camera can be turned off on its own');
    me.phone.ended(screen); await net.run(200); assert.deepEqual([seen().v, seen().scr], [false, false]); assert.equal(parts(me)[2].track, null);
    const mine = fakeTrack('video'); other.phone.use('screen', mine); await net.run(200); assert.equal(me.phone.view().people[0].scr, true); assert.equal(parts(other)[2].track, mine); assert.equal(net.offers, n + 1, 'the way stays open for both');
    net.crash({ who: 'none' }); a.phone.refresh(); await net.run(3000); assert.equal(at(a), 'on'); assert.equal(parts(other)[2].track, mine, 'also after looking for a new path'); a.phone.close(); assert.equal(mine.readyState === 'ended', other === a);
  });

  test('Someone with an older version sees the shared screen in place of the camera', async () => {
    const net = new Net(), a = net.device('A'), b = net.device('B'); await a.phone.start('B', media()); await net.run(200); b.phone.accept(media()); await net.until(() => at(a) === 'on' && at(b) === 'on'); await net.run(1000);
    const [pa, pb] = [a, b].map(d => net.pcs.find(p => p.owner === d)), camera = a.phone.view().media.video, n = net.offers; pa.line.onmessage({ data: JSON.stringify({ a: true, v: true }) }); // without “two”
    const screen = fakeTrack('video'); a.phone.use('screen', screen); await net.run(500); assert.equal(pa.kinds.length, 2); assert.equal(pa.kinds[1].sender.track, screen); assert.equal(pa.kinds[1].sender.p.encodings[0].maxFramerate, 15); assert.equal(net.offers, n); assert.ok(pb);
    a.phone.use('screen', null); await net.run(200); assert.equal(pa.kinds[1].sender.track, camera); assert.equal(pa.kinds[1].sender.p.encodings[0].maxFramerate, undefined); a.phone.close();
  });

  test('If someone calls again after a crash, it rings again', async () => {
    const net = new Net(), a = net.device('A'), b = net.device('B'); await a.phone.start('B', media()); await net.run(200); assert.equal(at(b), 'ring'); a.gone = true;
    const again = net.device('A'); await again.phone.start('B', media()); await net.run(200); assert.equal(at(b), 'ring'); assert.equal(b.phone.view().id, again.phone.view().id);
  });

  test('Server addresses', () => {
    assert.equal(iceUrl(' stun.example.org:3478 ', 'stun'), 'stun:stun.example.org:3478'); assert.equal(iceUrl('turns:turn.example.org:443?transport=tcp', 'turn'), 'turns:turn.example.org:443?transport=tcp'); assert.equal(iceUrl('turn:[2001:db8::1]:3478', 'turn'), 'turn:[2001:db8::1]:3478');
    for (const x of ['', 'https://example.org', 'turn:example.org', 'stun:a b', 'stun:example.org:99999', 'stun:example.org?transport=udp', 'stun:user@example.org', null]) assert.equal(iceUrl(x, 'stun'), null, String(x));
  });
});
