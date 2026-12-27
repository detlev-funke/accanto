// Verschlossene Schlüssel (src/core/sealed.js): Umzug, Ausfall des Schlüsselbunds, Rettung. Das Wichtigste: Ein Konto geht nie verloren.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { startServer } from '../dev/server.mjs';
import { pack, secretOf } from '../src/core/backup.js';
import { bytesToHex, hexToBytes } from '../src/core/bytes.js';
import { generateKey, getPublicKey } from '../src/core/nostr.js';
import { Locked, SealedStore } from '../src/core/sealed.js';
import { connect, until, user } from './helpers.mjs';
import { MemoryStore } from './memory-store.mjs';

/** Schlüsselbund im Arbeitsspeicher. trouble(was) darf werfen oder warten. */
function keychain() {
  let key = null; const held = new Map();
  const safe = {
    failed: false, calls: [], trouble: null,
    async seal(text) { safe.calls.push('seal'); await safe.trouble?.('seal'); key ??= bytesToHex(randomBytes(8)); const s = bytesToHex(randomBytes(8)); held.set(s, [key, text]); return s; },
    async open(s) { safe.calls.push('open'); await safe.trouble?.('open'); const x = held.get(s); if (!x || x[0] !== key) throw Object.assign(new Error('weg'), { code: 'gone' }); return x[1]; },
    async forget() { safe.calls.push('forget'); await safe.trouble?.('forget'); key = null; },
    lose() { key = null; },
  };
  return safe;
}
const quick = { pauses: [1, 1], patience: 40 }, PASS = 'Drei blaue Birnen';
const account = () => { const sk = generateKey(); return { sk, since: 5 }; };
const raw = async mem => (await mem.get('kv', 'account'))?.v;
/** Steht dieser Schlüssel irgendwo im Speicher? */
const leaks = (mem, sk) => { const hex = bytesToHex(sk), seen = JSON.stringify(Object.values(mem.tables).map(t => [...t.values()]), (_, x) => x instanceof Uint8Array ? bytesToHex(x) : x); return seen.includes(hex); };
const quiet = fn => async () => { const { warn } = console; console.warn = () => {}; try { await fn(); } finally { console.warn = warn; } };

describe('Verschlossene Schlüssel', { concurrency: false }, () => {
  test('Neues Konto: Der Schlüssel berührt die Datenbank nie offen', async () => {
    const mem = new MemoryStore(), safe = keychain(), s = new SealedStore(mem, safe, quick), a = account(), put = mem.put; let open = false;
    mem.put = async (t, v) => { await put.call(mem, t, v); open ||= leaks(mem, a.sk); };
    await s.unlock(); assert.equal(await s.get('kv', 'account'), undefined);
    await s.put('kv', { k: 'account', v: a });
    assert.equal(open, false); assert.deepEqual(Object.keys(await raw(mem)).sort(), ['pub', 'sealed', 'since']);
    assert.deepEqual((await s.get('kv', 'account')).v, a);
    const next = new SealedStore(mem, safe, quick); await next.unlock(); assert.deepEqual((await next.get('kv', 'account')).v, a);
  });

  test('Umzug aus dem Klartext: An jeder Stelle darf die App ausgehen', async () => {
    const steps = [];
    for (let stop = 0; stop < 8; stop++) {
      const mem = new MemoryStore(), safe = keychain(), a = account(); let n = 0;
      await mem.put('kv', { k: 'account', v: a }); await mem.put('contacts', { id: 'c1', v: 1, keys: [{ id: 'x', k: bytesToHex(a.sk) }], name: 'Ben' });
      const dead = new Promise(() => {}), cut = fn => async (...args) => n++ >= stop ? dead : fn(...args);
      const dying = Object.assign(Object.create(mem), { put: cut(mem.put.bind(mem)), get: cut(mem.get.bind(mem)) }), dyingSafe = { ...safe, seal: cut(safe.seal), open: cut(safe.open) };
      const first = new SealedStore(dying, dyingSafe, { pauses: [], patience: 1e6 }), done = await Promise.race([first.unlock().then(() => true), new Promise(r => setTimeout(r, 15, false))]);
      steps.push(done);
      const second = new SealedStore(mem, safe, quick); await second.unlock();
      assert.deepEqual((await second.get('kv', 'account')).v, a, `Abbruch nach ${stop}`); assert.equal((await raw(mem)).sk, undefined);
      assert.deepEqual((await second.getAll('contacts'))[0].keys, [{ id: 'x', k: bytesToHex(a.sk) }]); assert.equal(leaks(mem, a.sk), false);
    }
    assert.ok(steps.includes(false) && steps.at(-1), 'einmal ganz durch');
  });

  test('Gibt der Schlüsselbund Falsches zurück oder gar nichts, bleibt der Klartext', quiet(async () => {
    for (const trouble of [{ open: async () => 'ab'.repeat(32) }, { open: async () => { throw new Error('kaputt'); } }, { seal: async () => { throw new Error('kaputt'); } }, { seal: () => new Promise(() => {}) }]) {
      const mem = new MemoryStore(), safe = { ...keychain(), ...trouble }, a = account(); await mem.put('kv', { k: 'account', v: a });
      const s = new SealedStore(mem, safe, quick); await s.unlock();
      assert.deepEqual(await raw(mem), a); assert.deepEqual((await s.get('kv', 'account')).v, a); assert.equal(safe.failed, true);
      const again = new SealedStore(mem, keychain(), quick); await again.unlock(); assert.ok((await raw(mem)).sealed, 'beim nächsten Start klappt es');
    }
  }));

  test('Vorübergehender Ausfall: wiederholen, sonst Locked, und nichts ändert sich', async () => {
    const mem = new MemoryStore(), safe = keychain(), a = account(), s = new SealedStore(mem, safe, quick); await s.put('kv', { k: 'account', v: a });
    await s.put('contacts', { id: 'c1', v: 1, name: 'Ben', keys: [1] });
    const before = JSON.stringify([...mem.tables.kv, ...mem.tables.contacts]);
    let bad = 2; safe.trouble = what => { if (what === 'open' && bad-- > 0) throw new Error('gleich wieder'); };
    const b = new SealedStore(mem, safe, quick); await b.unlock(); assert.deepEqual((await b.get('kv', 'account')).v, a);
    bad = Infinity; const c = new SealedStore(mem, safe, quick); await assert.rejects(c.unlock(), e => e instanceof Locked && !e.gone);
    safe.trouble = what => what === 'open' && new Promise(() => {}); await assert.rejects(new SealedStore(mem, safe, quick).unlock(), Locked);
    safe.trouble = null; safe.calls = []; safe.lose(); await assert.rejects(new SealedStore(mem, safe, quick).unlock(), e => e instanceof Locked && e.gone);
    assert.deepEqual(safe.calls, ['open'], 'nichts angelegt, nichts vergessen, bei „weg“ nicht noch einmal'); assert.equal(JSON.stringify([...mem.tables.kv, ...mem.tables.contacts]), before);
  });

  test('Schlüssel eingeben: nur der eigene, dann ist alles wieder da', async () => {
    const mem = new MemoryStore(), safe = keychain(), a = account(), s = new SealedStore(mem, safe, quick); await s.put('kv', { k: 'account', v: a });
    const row = { id: 'c1', v: 1, name: 'Ben', keys: [{ id: 'k', k: 'v' }], _funk: { me: 'm', sk: generateKey() }, _once: [{ id: 'o', sk: generateKey() }] }; await s.put('contacts', row); await s.fill('groups', [{ id: 'g', v: 1, key: 'geheim', name: 'G' }]);
    assert.equal(leaks(mem, row._funk.sk), false); assert.deepEqual(Object.keys(await mem.get('contacts', 'c1')).sort(), ['_zu', 'id', 'name', 'v']); assert.equal((await mem.get('groups', 'g')).key, undefined);
    safe.lose(); const b = new SealedStore(mem, safe, quick); await assert.rejects(b.unlock(), Locked);
    await assert.rejects(b.rescue(generateKey()), /anderer Schlüssel/); assert.equal((await raw(mem)).pub, getPublicKey(a.sk));
    await b.rescue(a.sk); assert.equal(leaks(mem, a.sk), false);
    const c = new SealedStore(mem, safe, quick); await c.unlock(); assert.deepEqual((await c.get('kv', 'account')).v, a);
    assert.deepEqual(await c.get('contacts', 'c1'), row); assert.deepEqual(await c.part('contacts', undefined, 5), [row]); assert.equal((await c.getAll('groups'))[0].key, 'geheim');
  });

  test('Abmelden vergisst auch den Schlüssel im Schlüsselbund; eine Zeile ohne Schlüssel hält den Start nicht auf', quiet(async () => {
    const mem = new MemoryStore(), safe = keychain(), s = new SealedStore(mem, safe, quick); await s.put('kv', { k: 'account', v: account() });
    await s.put('contacts', { id: 'c1', v: 1, name: 'Ben', keys: [] }); const rest = await mem.get('contacts', 'c1'); safe.calls = [];
    await s.clear(); assert.deepEqual(safe.calls, ['forget']); assert.equal(await s.get('kv', 'account'), undefined);
    await mem.put('contacts', rest); assert.deepEqual(await s.getAll('contacts'), [{ id: 'c1', v: 1, name: 'Ben' }]);
    await s.put('kv', { k: 'account', v: account() }); assert.deepEqual(await s.getAll('contacts'), [{ id: 'c1', v: 1, name: 'Ben' }]);
  }));

  test('Die ganze App darauf: schreiben, neu starten, sichern, anderswo einspielen', async () => {
    const server = await startServer({ port: 0 }), mem = new MemoryStore(), safe = keychain(), open = async (m = mem, x = safe) => { const s = new SealedStore(m, x, quick); await s.unlock(); return s; };
    const a = await user(server, 'Anna', { store: await open() }), b = await user(server, 'Ben'); await connect(a, b);
    await a.send(b.me.pubkey, { text: 'Hallo Ben' }); await until(async () => (await b.messages(a.me.pubkey)).length, 'angekommen');
    const sk = (await a.store.get('kv', 'account')).v.sk, keys = a.contact(b.me.pubkey) && (await a.store.get('contacts', b.me.pubkey)).keys; assert.ok(keys.length);
    assert.equal(leaks(mem, sk), false); assert.equal(leaks(mem, hexToBytes(keys[0].k)), false);
    const { nsec } = a.me; a.stop();
    const again = await user(server, 'x', { store: await open() }); assert.equal(again.me.nsec, nsec); assert.ok(again.isContact(b.me.pubkey));
    const file = await again.backup(PASS); assert.deepEqual(await secretOf(file, PASS), sk); await assert.rejects(secretOf(file, 'ganz falsches Wort'), /Kennwort/); again.stop();
    const other = new MemoryStore(), safe2 = keychain(), c = await new (await import('../src/core/messenger.js')).Messenger({ store: await open(other, safe2), defaults: { relays: [server.relay], blossom: [] } }).start();
    let bare = false; const fill = other.fill; other.fill = async (t, r) => { await fill.call(other, t, r); bare ||= leaks(other, hexToBytes(keys[0].k)); };
    await c.restore(file, PASS); assert.equal(c.me.nsec, nsec); assert.equal(bare, false, 'auch beim Einspielen nichts offen'); assert.equal(leaks(other, sk), false);
    assert.deepEqual((await c.store.get('contacts', b.me.pubkey)).keys.map(k => k.k), keys.map(k => k.k)); c.stop();
    const later = await open(other, safe2); assert.deepEqual((await later.get('kv', 'account')).v.sk, sk);
    assert.ok((await pack(later, PASS)).length > 100);
  });
});
