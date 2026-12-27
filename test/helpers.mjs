// Gemeinsames für die Ende-zu-Ende-Tests: mehrere Nutzer an echten lokalen Relays
import { after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../dev/server.mjs';
import * as channel from '../src/core/channel.js';
import { hexToBytes } from '../src/core/bytes.js';
import { Messenger } from '../src/core/messenger.js';
import * as nostr from '../src/core/nostr.js';
import { Relay } from '../src/core/relay.js';
import { MemoryStore } from './memory-store.mjs';
import { Air } from './radio.mjs';

export const until = async (check, what, ms = 6000) => {
  const end = Date.now() + ms;
  for (;;) { const v = await check(); if (v) return v; if (Date.now() > end) assert.fail(`Zeitüberschreitung: ${what}`); await new Promise(r => setTimeout(r, 15)); }
};
export const pause = ms => new Promise(r => setTimeout(r, ms));
const all = [];
after(() => all.forEach(m => m.stop())); // auch nach Fehlschlägen: offene Verbindungen hielten den Testlauf am Leben
export async function user(server, name, { store = new MemoryStore(), nsec, devices = true, relays = [server.relay], ...defaults } = {}) {
  const m = await new Messenger({ store, defaults: { relays, blossom: [server.http], ...defaults } }).start();
  if (nsec) await m.importAccount(nsec); else if (!m.me) { await m.createAccount(name); if (devices) await m.setDevices(true); }
  m.mem = store; all.push(m);
  await until(() => m.relays()[0].connected, `${name} verbunden`);
  return m;
}
export const link = async (m, label = '') => channel.decodeInvite(m.inviteCode(await m.newInvite(label)));
/** b nimmt eine Einladung von a an, a bestätigt */
export async function connect(a, b) {
  await b.join(await link(a)); const toB = b.me.pubkey, toA = a.me.pubkey;
  await until(() => a.contact(toB), 'Anfrage'); await a.acceptConversation(toB);
  await until(() => !b.conversation(toA).waiting, 'angenommen');
}
export async function pair(server) {
  const [a, b] = await Promise.all([user(server, 'Anna'), user(server, 'Ben')]);
  await connect(a, b);
  return [a, b, b.me.pubkey, a.me.pubkey]; // a schreibt an toB, b sieht das Gespräch fromA
}
export const texts = async (m, conv) => (await m.messages(conv)).map(x => x.deleted ? '†' : x.text);
export const got = (m, id, cond = () => true) => until(() => { const x = m.message(id); return x && cond(x) && x; }, `Nachricht ${id.slice(0, 6)}`);
export const secretOf = (m, conv) => hexToBytes(m.contact(conv)?.keys[0].k ?? m.rows.groups.get(conv).key);
export const wrapsTo = (s, K) => [...s.events.values()].filter(e => e.kind === 1059 && e.tags[0][1] === channel.address(K));
/** Am Messenger vorbei in einen Kanal schreiben, wie es eine bösartige App könnte */
export async function inject(server, m, K, ...events) {
  const relay = new Relay(server.relay), sk = nostr.decodeSecret(m.me.nsec);
  for (const e of events) assert.ok((await relay.publish(channel.seal(e.sig ? e : nostr.signEvent(e, sk), K))).ok);
  relay.close();
}

/** Legt je Kategorie ein Lieblingsstück an; daraus ergeben sich die Interessen am Feuer. */
/** So heißt b bei a, solange sie sich nur über Funk kennen: der Wegwerfschlüssel; danach das Konto. */
export const known = (a, b) => a.isContact(b.me.pubkey) ? b.me.pubkey : a.contacts().find(c => c._funk && b.contacts().some(d => d._funk?.me === c.id))?.id;
export const like = async (m, ...ids) => { for (const id of ids) if (!m.topics().some(x => x.id === id)) await m.saveFavorite({ title: `Mein ${id}`, topic: { id, text: id } }); };
/** Zwei Bekanntschaften vom Lagerfeuer */
export const found = async ({ net = true, swap, ...rest } = {}) => {
  const s = await startServer({ port: 0 }), air = new Air(), users = await Promise.all(['Anna', 'Ben'].map(n => user(s, n, rest))), [a, b] = users; if (!net) await s.close();
  for (const m of users) { if (swap) await swap(m); await like(m, 'jazz'); await m.useRadio(air.radio()); await m.lightFire(); }
  const sparks = m => m.fire().people.filter(p => !p.contact); await until(() => users.every(m => sparks(m).length), 'Funken');
  for (const m of users) m.giveHeart(sparks(m)[0].id, true); await until(() => a.near.has(known(a, b)) && b.near.has(known(b, a)), 'gefunden');
  return { s, air, a, b, ben: known(a, b), anna: known(b, a), end: async () => { users.forEach(m => m.stop()); air.close(); if (net) await s.close(); } };
};

/** Ein neues Gerät hat die anderen gefragt, was ihm fehlt, und die Antwort bekommen: Danach geht deswegen nichts mehr hinaus. */
export const caughtUp = (fresh, ...others) => until(() => fresh.sync.view().lines.some(x => x.what === 'frage') && !fresh.sync.view().waiting && [fresh, ...others].every(m => !m.sync.busy && !m.outbox.size), 'Geräte abgeglichen', 15_000);
