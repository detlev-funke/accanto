// Sleeping in the background: what the page hands to the native shell, and whether the shell (Java, android/) hears everything new with it.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { startServer } from '../dev/server.mjs';
import { Air } from './radio.mjs';
import { got, pair, pause, until } from './helpers.mjs';

const ready = async m => { let w; await until(async () => (w = await m.watch()), 'ready to sleep'); return w; };

describe('Sleep', () => {
  let out;
  const java = spawnSync('javac', ['-version']).status === 0, ROOT = new URL('../android/', import.meta.url).pathname;
  before(() => {
    if (!java) return;
    out = mkdtempSync(join(tmpdir(), 'accanto-'));
    const files = ['java', 'test'].flatMap(d => readdirSync(`${ROOT}${d}/org/accanto/link`).map(f => `${ROOT}${d}/org/accanto/link/${f}`));
    const r = spawnSync('javac', ['--release', '17', '-encoding', 'UTF-8', '-d', out, ...files]); assert.equal(r.status, 0, String(r.stderr));
  });
  after(() => out && rmSync(out, { recursive: true }));
  /** The shell as it listens in on the phone */
  const shell = (relays, watch) => {
    const p = spawn('java', ['-cp', out, 'org.accanto.link.EarsTest', relays.join(), watch.filters[0], watch.slow], { stdio: ['pipe', 'pipe', 'ignore'] }), lines = [];
    createInterface({ input: p.stdout }).on('line', l => lines.push(l));
    return { lines, say: x => p.stdin.write(`${x}\n`), heard: (x, ms = 6000) => until(() => lines.includes(x), `${x} in ${lines}`, ms), end: () => p.kill() };
  };

  test('The shell only gets addresses, and only when nothing is running any more', async () => {
    const s = await startServer({ port: 0 }), [a, b, toB] = await pair(s), w = await ready(a);
    assert.deepEqual(w.relays, [s.relay]); assert.equal(w.minutes, 360);
    const text = JSON.stringify(w); for (const secret of [a.me.nsec, a.me.pubkey, b.me.pubkey]) assert.ok(!text.includes(secret));
    for (const row of [...a.rows.contacts.values()].flatMap(c => c.keys ?? [])) assert.ok(!text.includes(row.k));
    const air = new Air(); await a.useRadio(air.radio()); await a.lightFire(); assert.equal(await a.watch(), null, 'at the campfire');
    await a.leaveFire(); await ready(a); s.reject = true; await a.send(toB, { text: 'wartet' }).catch(() => {}); assert.equal(await a.watch(), null, 'message on its way');
    a.stop(); b.stop(); air.close(); await s.close(); assert.equal(await a.watch(), null, 'ended');
  });

  test('A read receipt still on its way comes first, otherwise the shell would hear it as something new', async () => {
    const s = await startServer({ port: 0 }), [a, b, , conv] = await pair(s); await ready(a); // devices are in sync, nothing else keeps it awake
    const { id } = await b.send(conv, { text: 'eben gelesen' }); await got(a, id); assert.equal(await a.watch(), null, 'receipt on its way');
    const w = await ready(a), before = s.events.size; assert.ok(w.filters.length); await got(b, id, x => x.got?.[a.me.pubkey] >= 1); await pause(2000); assert.equal(s.events.size, before, 'nothing after that');
    // Without a connection it can wait: the phone does not stay awake for it
    const next = await b.send(conv, { text: 'noch eins' }); await got(a, next.id); await s.close(); await until(() => [...a.relayMap.values()].every(r => !r.connected), 'offline'); await ready(a);
    a.stop(); b.stop();
  });

  test('New things wake, known things do not, not even after a lost connection; what came in the gap does', { skip: !java && 'ohne Java' }, async () => {
    let s = await startServer({ port: 0 }); const { port } = s, [a, b, , conv] = await pair(s);
    const { id: read } = await b.send(conv, { text: 'schon gelesen' }); await got(a, read); // ready() then also waits for the receipt, which would otherwise be heard later as something new
    const w = await ready(a), e = shell(w.relays, w); await e.heard('bereit 1');
    a.stop(); // the page is gone
    e.say('ping'); await pause(300); assert.ok(!e.lines.some(l => l.startsWith('neu')), String(e.lines));
    await b.send(conv, { text: 'aufwachen' }); await e.heard('neu 1');
    await pause(300); const n = e.lines.length; e.say('netz'); await until(() => s.clients.size >= 2, 'back again'); await pause(1500); assert.equal(e.lines.length, n, String(e.lines));
    // Relay gone, something arrives behind it, relay back again
    const old = [...s.events.values()]; b.stop(); await s.close(); await pause(300); s = await startServer({ port }); for (const x of old) s.events.set(x.id, x);
    const wrap = old.find(x => x.kind === 1059), id = 'f'.repeat(64); s.events.set(id, { ...wrap, id }); e.say('netz'); await e.heard('neu 2', 9000);
    e.say('zu'); await e.heard('zu'); e.end(); await s.close();
  });

  test('On mobile data only one relay holds the connection; the others are polled and step in', { skip: !java && 'ohne Java' }, async () => {
    const s = [await startServer({ port: 0 }), await startServer({ port: 0 }), await startServer({ port: 0 })], to = 'a'.repeat(64), on = () => s.map(x => x.clients.size), open = () => on().reduce((a, b) => a + b);
    const w = { filters: [`{"kinds":[1059],"#p":["${to}"]}`], slow: `{"kinds":[30078],"authors":["${'b'.repeat(64)}"]}` }, e = shell(s.map(x => x.relay), w);
    // Past the checks of the test relay: envelopes that are only on one of them
    let n = 0; const put = x => { const id = (++n).toString(16).padEnd(64, '0'); x.events.set(id, { id, kind: 1059, pubkey: 'c'.repeat(64), created_at: Math.floor(Date.now() / 1000), tags: [['p', to]], content: '', sig: '' }); };
    await e.heard('bereit 3'); assert.equal(open(), 3); e.say('sparsam'); await until(() => open() === 1, 'only one left'); await pause(500); assert.equal(open(), 1);
    const keeper = on().indexOf(1), rest = s.filter((_, i) => i !== keeper);
    e.say('runde'); await pause(1200); assert.equal(open(), 1, String(on())); assert.ok(!e.lines.some(l => l.startsWith('neu')));
    put(rest[0]); e.say('runde'); await e.heard('neu 1'); await until(() => open() === 1, 'only one again afterwards');
    // The connected one fails: another takes over, and what was there is heard
    put(rest[1]); await s[keeper].close(); await e.heard('neu 2'); await until(() => rest.reduce((a, x) => a + x.clients.size, 0) === 1, 'one takes over', 8000);
    e.say('alle'); await until(() => rest.every(x => x.clients.size === 1), 'all again on Wi-Fi', 8000); e.say('zu'); await e.heard('zu'); e.end(); for (const x of rest) await x.close();
  });

  test('On Wi-Fi two relays stay connected; if one fails, the third steps in', { skip: !java && 'ohne Java' }, async () => {
    const s = [await startServer({ port: 0 }), await startServer({ port: 0 }), await startServer({ port: 0 })], on = () => s.map(x => x.clients.size), open = () => on().reduce((a, b) => a + b);
    const e = shell(s.map(x => x.relay), { filters: [`{"kinds":[1059],"#p":["${'a'.repeat(64)}"]}`], slow: `{"kinds":[30078],"authors":["${'b'.repeat(64)}"]}` });
    await e.heard('bereit 3'); e.say('zwei'); await until(() => open() === 2, 'still two'); e.say('runde'); await pause(1000); assert.equal(open(), 2, String(on()));
    const parked = on().indexOf(0), gone = on().indexOf(1); await s[gone].close(); await until(() => s[parked].clients.size === 1, 'the third steps in', 8000);
    e.say('sparsam'); await until(() => open() === 1, 'only one on the move', 8000); e.say('alle'); await until(() => s.every((x, i) => i === gone || x.clients.size === 1), 'all again', 8000);
    e.say('zu'); await e.heard('zu'); e.end(); for (const [i, x] of s.entries()) if (i !== gone) await x.close();
  });

  test('If the relay requires authentication or there is none, the shell says so', { skip: !java && 'ohne Java' }, async () => {
    const s = await startServer({ port: 0, requireAuth: true }), w = { filters: [`{"kinds":[1059],"#p":["${'a'.repeat(64)}"]}`], slow: `{"kinds":[30078],"authors":["${'b'.repeat(64)}"]}` };
    const e = shell([s.relay], w), f = shell(['ws://localhost:1/relay'], w); await Promise.all([e.heard('bereit 0'), f.heard('bereit 0')]); e.end(); f.end(); await s.close();
  });
});
