import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_UUID, SERVICE_UUID, decodeCard, encodeCard } from '../src/core/ble-profile.js';
import { bluetooth } from '../src/platform/bluetooth.js';

const ME = { pubkey: 'a1'.repeat(32), name: 'Zoë 🙂' }, YOU = { pubkey: '0b'.repeat(32), name: 'Björn' };

test('Karte übersteht Hin- und Rückweg', () => {
  assert.deepEqual(decodeCard(encodeCard(ME)), ME);
  assert.deepEqual(decodeCard(encodeCard({ pubkey: ME.pubkey })), { pubkey: ME.pubkey, name: '' });
});

test('lange Namen werden zwischen ganzen Zeichen gekürzt', () => {
  const family = '👨‍👩‍👧';
  const bytes = encodeCard({ pubkey: ME.pubkey, name: family.repeat(100) });
  assert.ok(bytes.length <= 512 && bytes.length > 480);
  const { name } = decodeCard(bytes);
  assert.equal(name, family.repeat(name.length / family.length));
});

test('ungültige Eingaben fallen durch', () => {
  assert.throws(() => encodeCard({ pubkey: 'npub1x', name: '' }));
  assert.throws(() => encodeCard({ pubkey: 'A1'.repeat(32), name: '' }));
  const good = encodeCard(ME);
  assert.throws(() => decodeCard(good.subarray(0, 32)));
  assert.throws(() => decodeCard(Uint8Array.of(2, ...good.subarray(1))), /Version/);
  assert.throws(() => decodeCard(Uint8Array.of(...good.subarray(0, 33), 0xff)));
  assert.throws(() => decodeCard(new Uint8Array(513).fill(1)));
  assert.throws(() => decodeCard('text'));
  assert.equal(decodeCard(encodeCard({ pubkey: ME.pubkey, name: 'a\n\u202eb' })).name, 'a b');
});

/** Nachgebautes Web Bluetooth mit einer Gegenstelle, die sich ans Profil hält. */
function fake({ card = encodeCard(YOU), pick, connect, available = true } = {}) {
  const log = { written: null, disconnected: 0, options: null };
  const characteristic = {
    // Mit Versatz im Puffer, wie es bei echten Implementierungen vorkommt
    readValue: async () => new DataView(Uint8Array.of(9, 9, ...card).buffer, 2),
    writeValueWithResponse: async v => { log.written = v; },
  };
  const gatt = {
    disconnect: () => { log.disconnected++; },
    connect: connect ?? (async () => ({
      getPrimaryService: async s => { assert.equal(s, SERVICE_UUID); return { getCharacteristic: async c => { assert.equal(c, CARD_UUID); return characteristic; } }; },
    })),
  };
  const bt = {
    getAvailability: async () => available,
    requestDevice: async o => { log.options = o; if (pick) throw pick; return { gatt }; },
  };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { bluetooth: bt } });
  return log;
}
const domError = name => new DOMException('…', name);

test('tauscht Karten und trennt danach', async () => {
  const log = fake();
  assert.deepEqual(await bluetooth.exchange(ME), YOU);
  assert.deepEqual(decodeCard(log.written), ME);
  assert.deepEqual(log.options, { filters: [{ services: [SERVICE_UUID] }] });
  assert.equal(log.disconnected, 1);
});

test('Abbruch im Dialog liefert null, fehlender Adapter und Verbot einen Fehler', async () => {
  fake({ pick: domError('NotFoundError') });
  assert.equal(await bluetooth.exchange(ME), null);
  fake({ pick: domError('NotFoundError'), available: false });
  await assert.rejects(bluetooth.exchange(ME), /ausgeschaltet/);
  fake({ pick: domError('SecurityError') });
  await assert.rejects(bluetooth.exchange(ME), /darf Bluetooth nicht/);
});

test('trennt auch bei Fehlern', async () => {
  let log = fake({ connect: async () => { throw domError('NetworkError'); } });
  await assert.rejects(bluetooth.exchange(ME), /abgebrochen/);
  assert.equal(log.disconnected, 1);
  log = fake({ card: Uint8Array.of(1, 2, 3) });
  await assert.rejects(bluetooth.exchange(ME), /Ungültige Visitenkarte/);
  assert.equal(log.disconnected, 1);
});

test('gibt nach 15 Sekunden auf', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const log = fake({ connect: () => new Promise(() => {}) });
  const result = assert.rejects(bluetooth.exchange(ME), /antwortet nicht/);
  await new Promise(resolve => setImmediate(resolve));
  mock.timers.tick(15_000);
  await result;
  assert.equal(log.disconnected, 1);
  mock.timers.reset();
});

test('available() ist ohne Web Bluetooth false', async () => {
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  assert.equal(await bluetooth.available(), false);
  await assert.rejects(bluetooth.exchange(ME), /kein Bluetooth/);
});
