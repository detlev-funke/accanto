// Funk in der Nähe: verschlüsselte Verbindungen zu Geräten, die einander als Kontakte wiedererkennen. Kennt weder Bluetooth noch Nachrichten.
//
// In der Luft ist nur eine zufällige Kennung, die etwa alle 15 Minuten wechselt. Wer dahintersteckt, klärt sich erst in der verschlüsselten Verbindung:
// Beide schicken gleich viele Marken, je Kontakt eine aus dem gemeinsamen Geheimnis und dieser Verbindung, der Rest ist Zufall. Nur wer dasselbe
// Geheimnis hat, erkennt seine wieder. Fremde und Blockierte lernen nichts, auch nicht, dass sie nicht erkannt wurden.
//
// radio: { start(id), rotate(id), stop(), connect(id) → link, send(link, bytes), close(link), onevent }
//   Ereignisse: { t: 'seen', id } | { t: 'link', link, id, out } | { t: 'data', link, data } | { t: 'closed', link, silent } – silent: nur ich weiß davon, drüben gilt die Verbindung noch
import { log, who } from './trace.js';
import { chacha20poly1305 } from '../../vendor/noble/ciphers/chacha.js';
import { schnorr } from '../../vendor/noble/curves/secp256k1.js';
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { hmac } from '../../vendor/noble/hashes/hmac.js';
import { bytesToHex, bytesToUtf8, concatBytes, hexToBytes, randomBytes, utf8ToBytes } from './bytes.js';
import { deriveKey, generateKey, getPublicKey, isPoint, sharedSecret } from './nostr.js';

const ROTATE = 15 * 60_000, HANDSHAKE = 15_000, ESCALATE = 8000, STRANGER = 2000, OFFER = 8000, SLOTS = 128, TAG = 16;
const MAX_DIALS = 2, ALL_DIALS = 4, SILENT = 3000, DIALS_PER_MINUTE = 20, CALLS_PER_MINUTE = 60, MAX_IDS = 300, EXTRA = 3000, STEADY = 60_000, MAX_REVEALS = 20;
const QUICK = 1000, FAREWELL = 200, SOON = 20_000; // nach einem Abschied und am Feuer springt die andere Seite früher ein
const NAPPING = 3000, RECENT = 60_000, AROUND = 30_000; // Schläft die andere Seite, wählt sie nicht: nicht zu lange auf sie warten; so lange gilt eine Verbindung nach dem letzten Austausch als benutzt; so lange nach dem letzten Signal ist jemand noch da
const RHYTHM = 30_000, HELD = 25_000, DU = 2500, TWINS = 3000, VERDICT = 2500;
/** Pause vor dem n-ten neuen Versuch: zweimal schnell, dann immer länger. Ganz ohne Pause ist Bluetooth noch mit dem Trennen beschäftigt. */
const pauseBefore = (n, slow = 500) => n <= 1 ? 250 : n === 2 ? 750 : slow * 2 ** (n - 1);
const label = utf8ToBytes('accanto/funk1');
const digest = (...parts) => sha256(concatBytes(label, ...parts));

/** Eine verschlüsselte Verbindung. out: Ich habe angewählt. */
class Session {
  #sk = generateKey(); #codeKey; #seal; #unseal; #sent = 0; #got = 0; #commit = null;
  constructor(out) { this.out = out; this.pub = hexToBytes(getPublicKey(this.#sk)); }
  /** Der Anwählende legt sich zuerst fest. */
  hello() { return this.out ? digest(this.pub) : null; }
  /** Liefert, was als Nächstes zu senden ist; danach ist ready gesetzt. */
  shake(data) {
    if (data.length !== 32) throw new Error('Handschlag');
    if (!this.out && !this.#commit) { this.#commit = data; return this.pub; }
    if (!this.out && bytesToHex(digest(data)) !== bytesToHex(this.#commit)) throw new Error('Handschlag');
    const peer = bytesToHex(data);
    if (!isPoint(peer)) throw new Error('Handschlag');
    this.id = digest(...(this.out ? [this.pub, data] : [data, this.pub]));
    const root = hmac(sha256, this.id, sharedSecret(this.#sk, peer)), keys = [deriveKey(root, 'hin'), deriveKey(root, 'zurück')];
    [this.#seal, this.#unseal] = this.out ? keys : keys.reverse();
    this.#codeKey = deriveKey(root, 'code');
    this.#sk = null; this.ready = true;
    return this.out ? this.pub : null;
  }
  #nonce(n) { const nonce = new Uint8Array(12); new DataView(nonce.buffer).setBigUint64(4, BigInt(n)); return nonce; }
  seal(head, body = new Uint8Array()) {
    const text = utf8ToBytes(JSON.stringify(head)), size = new Uint8Array(4);
    new DataView(size.buffer).setUint32(0, text.length);
    return chacha20poly1305(this.#seal, this.#nonce(this.#sent++)).encrypt(concatBytes(size, text, body));
  }
  open(data) {
    const plain = chacha20poly1305(this.#unseal, this.#nonce(this.#got++)).decrypt(data), size = new DataView(plain.buffer, plain.byteOffset).getUint32(0);
    const head = JSON.parse(bytesToUtf8(plain.subarray(4, 4 + size)));
    if (!head || typeof head !== 'object') throw new Error('Rahmen');
    return { head, body: plain.subarray(4 + size) };
  }
  /** Marke für ein Geheimnis, wie sie das Konto from als Anwählender (out) oder Angewählter schickt. Ohne from hielten sich zwei Geräte desselben Kontos für den gemeinsamen Kontakt. */
  tag(K, out, from) { return hmac(sha256, deriveKey(K, 'accanto/funk'), concatBytes(this.id, Uint8Array.of(out ? 1 : 0), utf8ToBytes(from))).subarray(0, TAG); }
  /** Was eine Seite unterschreibt, um in der Umgebungssuche dieselbe wie in einer anderen Verbindung zu sein. */
  proof(out) { return digest(this.id, Uint8Array.of(out ? 1 : 0)); }
  code(mine, theirs) { return String(new DataView(hmac(sha256, this.#codeKey, concatBytes(...(this.out ? [mine, theirs] : [theirs, mine]))).buffer).getUint32(0) % 1_000_000).padStart(6, '0'); }
}

export class Near {
  #links = new Map(); #ids = new Map(); #timers = new Set(); #flaps = new Map(); #known = ''; #dials = 0; #left = 0; #dialed = []; #called = []; #pairing = null;
  /**
   * Zeilen aus contacts() dürfen außerdem haben: me/them (statt der Konten in den Marken), send: false (nur erkennen, nicht selbst melden),
   * still (erkennen, aber wie Fremde behandeln und nicht ans Feuer lassen), spark ('funke' am Lagerfeuer, 'kontakt' = schon Kontakt, aber die andere Seite weiß es vielleicht noch nicht: bald wieder versuchen). fire: Fire oder null.
   * calm(): Niemand sieht hin. wants(conv): Für diesen Kontakt, ohne conv für irgendwen, wartet etwas. onaround(conv): Ein schlafender Kontakt ist nicht mehr in der Nähe.
   * me: mein Konto; contacts() → [{ conv: Konto, keys: [K] }]; onpeer(conv, da, link) je Gerät des Kontakts; onmessage(conv | null, head, body, link); onpair() bei Änderungen in der Umgebungssuche; onagreed(link, card, out), wenn beide den Code bestätigt haben.
   */
  constructor({ radio, me, contacts, onpeer, onmessage, onpair, onagreed, onaround = () => {}, calm = () => false, wants = () => true }) { Object.assign(this, { radio, me, contacts, onpeer, onmessage, onpair, onagreed, onaround, calm, wants }); this.on = false; this.fire = null; this.dev = bytesToHex(randomBytes(8)); }

  #later(fn, ms) { const t = setTimeout(() => { this.#timers.delete(t); fn(); }, ms); this.#timers.add(t); t.unref?.(); return t; }
  async start() {
    if (this.on) return;
    this.on = true; this.id = bytesToHex(randomBytes(6)); this.#known = this.#fingerprint();
    this.radio.onevent = e => { try { this.#event(e); } catch (err) { console.error('Funk', err); } };
    this.turning = this.#later(() => this.#rotate(), ROTATE);
    try { await this.radio.start(this.id); } catch (e) { this.stop(); throw e; }
  }
  stop() {
    if (!this.on) return;
    this.on = false; this.#pairing = null;
    for (const t of this.#timers) clearTimeout(t);
    this.#timers.clear();
    for (const l of [...this.#links.values()]) this.#close(l);
    this.#ids.clear(); this.#flaps.clear(); this.#dials = 0;
    Promise.resolve(this.radio.stop()).catch(() => {});
  }
  #rotate() {
    if (!this.on) return;
    clearTimeout(this.turning);
    this.id = bytesToHex(randomBytes(6));
    this.#again(); // sonst merkte ein Sender mit fester Kennung, wer ihn schon kennt
    Promise.resolve(this.radio.rotate(this.id)).catch(e => console.warn('Funk', e.message));
    for (const l of this.#links.values()) if (l.conv || l.pair) this.#send(l, { t: 'hi', id: this.id, dev: l.conv && this.#devFor(l) }); // wer mich kennt, muss nicht neu wählen
    this.turning = this.#later(() => this.#rotate(), ROTATE);
  }

  // --- Wer ist da? ---
  peers() { return [...this.#links.values()].filter(l => l.conv && !l.spark).map(({ link, conv, K, id }) => ({ link, conv, K, id })); }
  /** Hier läuft noch etwas. Eine Verbindung, über die gerade niemand etwas schickt, zählt nicht: Sie allein soll das Handy nicht wach halten. */
  busy() { const now = Date.now(); return !!(this.#dials || this.#pairing || [...this.#links.values()].some(l => !l.conv || l.spark || now - Math.max(l.used ?? 0, l.since) < RECENT)); }
  /** Bevor die App schlafen geht: Bescheid sagen und auflegen. Die anderen wählen dann nur neu, wenn sie etwas für mich haben. */
  async farewell() {
    const mine = [...this.#links.values()].filter(l => l.conv && !l.spark);
    await Promise.race([Promise.all(mine.map(l => this.#send(l, { t: 'schlaf' }))), new Promise(r => this.#later(r, 1000))]);
    for (const l of mine) this.#close(l);
  }
  /** Verbunden oder schlafend in Funkweite */
  around(conv) { const now = Date.now(); return this.has(conv) || [...this.#ids.values()].some(x => x.asleep && x.owner === conv && now - x.at < AROUND); }
  /** Es gibt etwas für schlafende Kontakte: which(conv) sagt, für welche */
  rouse(which) { for (const [id, x] of [...this.#ids]) if (x.asleep && which(x.owner) && !this.has(x.owner)) { x.asleep = false; x.first = x.next = 0; if (Date.now() - x.at < AROUND) this.#dial(id, x); } }
  #slept(l) {
    const x = this.#ids.get(l.id), now = Date.now();
    if (!x) return;
    Object.assign(x, { asleep: true, owner: l.conv, first: now, next: 0, tries: 0 });
    const look = () => { if (!x.asleep || this.#ids.get(l.id) !== x) return; if (Date.now() - x.at < AROUND) this.#later(look, AROUND / 3); else this.onaround(x.owner); };
    this.#later(look, AROUND / 3);
  }
  has(conv) { return this.peers().some(l => l.conv === conv); }
  /** true, sobald es drüben angekommen ist. */
  async sendTo(link, head, body) { const l = this.#links.get(link); if (l) l.used = Date.now(); return !!l && this.#send(l, head, body); }
  // --- Für das Lagerfeuer ---
  /** Neu angezündet oder erloschen: Wer schon als fremd abgehakt war, könnte jetzt jemand sein. */
  gather(fire) {
    this.fire = fire; this.radio.eager?.(!!fire);
    for (const l of [...this.#links.values()]) if (l.spark || (l.stranger && !l.pair)) this.#close(l);
    this.#rotate(); // auch die anderen haben mich vielleicht schon abgehakt
  }
  prove(link, sk) { const l = this.#links.get(link); return l && bytesToHex(schnorr.sign(l.session.proof(l.out), sk)); }
  proven(link, p, s) { const l = this.#links.get(link); return !!l && typeof s === 'string' && /^[0-9a-f]{128}$/.test(s) && schnorr.verify(hexToBytes(s), l.session.proof(!l.out), hexToBytes(p)); }
  /** Ein Fremder nennt seine Funkkennung, damit ich sein Signal zuordnen kann. Sie zählt nur dafür: Er könnte auch die eines anderen nennen. */
  called(link, id) { const l = this.#links.get(link); if (!l || !/^[0-9a-f]{12}$/.test(id)) return false; l.radio = id; return true; }
  idOf(link) { const l = this.#links.get(link); return l?.conv ? l.id : l?.radio ?? l?.id; }
  /** Aus einem Fremden ist ein Funke geworden, die Verbindung bleibt. */
  adopt(link, conv, K) {
    const l = this.#links.get(link);
    if (!l || l.conv) return;
    const x = this.#ids.get(l.id); if (x) Object.assign(x, { stranger: false, torn: 0, tries: 0 }, l.dialed === l.id && { owner: conv });
    Object.assign(l, { conv, K, spark: 'funke', stranger: false, meeting: 0, since: Date.now() });
    this.#send(l, { t: 'hi', id: this.id, dev: this.#devFor(l) });
  }
  /** Sofort anwählen, ohne den Takt abzuwarten */
  call(id) { const x = this.#ids.get(id); if (x) { x.first = x.next = 0; this.#dial(id, x); } }
  signal(id) { return this.#ids.get(id); }
  /** Trennt alle Verbindungen zu diesem Kontakt oder Funken. */
  part(conv) { for (const l of [...this.#links.values()]) if (l.conv === conv) this.#close(l); }
  /** Derselbe Mensch unter neuem Namen: Aus der Bekanntschaft über Funk ist ein Kontakt mit Konto geworden. Die Verbindung bleibt. */
  rename(from, to) { for (const l of this.#links.values()) if (l.conv === from) l.conv = to; for (const x of this.#ids.values()) if (x.owner === from) x.owner = to; }
  /** Wie rest, sagt aber Bescheid: Sonst hielte die andere Seite es für einen Abriss und wählte gleich wieder. */
  pause(link) { const l = this.#links.get(link); if (l && !l.pair) this.#send(l, { t: 'ruhe' }).then(() => this.rest(link, true)); }
  /** Das Treffen ist vorbei, das nächste kommt im festen Takt. */
  rest(link, close) { const l = this.#links.get(link); if (!l) return; if (l.pair) return; l.rested = true; if (close) this.#close(l); }
  /** Nächstes Treffen schon nach ms statt im festen Takt */
  soon(link, ms) { const l = this.#links.get(link); if (l) l.soon = ms; }
  /** Für Tests: Takt und Kennungswechsel sofort */
  hurry() { for (const x of this.#ids.values()) x.first = x.next = 0; this.#dialed.length = 0; }
  turn() { this.#rotate(); }
  #devFor(l) { return l.spark ? 'funke' : this.dev; }

  #fingerprint() { return this.contacts().filter(c => !c.spark).map(c => [c.conv, c.still, ...c.keys.map(bytesToHex)].join()).sort().join(' '); }
  /** Nach jeder Änderung an den Kontakten: Wer keiner mehr ist, fliegt raus; Fremde könnten jetzt welche sein. */
  refresh() {
    if (!this.on) return;
    const now = this.#fingerprint();
    if (now === this.#known) return;
    this.#known = now;
    const valid = new Set(this.contacts().filter(c => !c.still).flatMap(c => c.keys.map(K => c.conv + bytesToHex(K))));
    for (const l of [...this.#links.values()]) if (l.conv && !valid.has(l.conv + bytesToHex(l.K))) this.#close(l);
    this.#again();
  }
  #again() { for (const [id, x] of this.#ids) if (x.stranger || x.resting) this.#ids.delete(id); }

  // --- Verbinden ---
  #event(e) {
    if (!this.on) return;
    if (e.t === 'seen') return this.#seen(e.id, e.rssi);
    if (e.t === 'link') return this.#opened(e);
    const link = this.#links.get(e.link);
    if (!link) return;
    if (e.t === 'closed') return this.#gone(link, e.silent, e.bye);
    if (e.t === 'data') try { this.#data(link, e.data); } catch (err) { console.warn('Funk: Verbindung verworfen', err.message); this.#close(link); }
  }
  #seen(id, rssi) {
    if (id === this.id) return;
    if (!this.#ids.has(id)) log('Nähe', () => `neue Kennung ${id.slice(0, 4)}, ${this.id < id ? 'ich wähle' : 'die andere Seite wählt'}`);
    const now = Date.now(), x = this.#ids.get(id) ?? { first: now, tries: 0, next: 0 };
    x.at = now;
    if (Number.isFinite(rssi)) x.rssi = x.rssi === undefined ? rssi : x.rssi * .7 + rssi * .3; // geglättet: Funk schwankt stark
    this.#ids.delete(id); this.#ids.set(id, x); // zuletzt Gesehene stehen hinten
    if (this.#ids.size > MAX_IDS) this.#ids.delete(this.#ids.keys().next().value);
    this.#dial(id, x);
  }
  #dial(id, x) {
    const now = Date.now();
    if (x.busy || x.stranger || x.next > now || this.#full(now) || x.at < x.quiet) return; // quiet: verabschiedet, erst ein neues Signal zählt
    if (x.asleep ? !this.wants(x.owner) : this.calm() && !this.fire && !this.#pairing && !this.wants()) return; // nur zum Nachsehen niemanden wecken und selbst keinen Strom ausgeben
    // Ein Funke kann auch die Kennung eines anderen nennen. Ihm glaube ich erst, wenn ich ihn darunter selbst erreicht habe.
    if ([...this.#links.values()].some(l => l.id === id && (!l.spark || l.dialed === id || x.owner === l.conv))) return;
    // Einer wählt: die kleinere Kennung. Klappt das nicht, irgendwann auch die andere.
    // Ruft mich jemand ohne Pause an, kommen andere nicht mehr durch. Dann wähle ich selbst.
    const besieged = this.#called.length >= CALLS_PER_MINUTE && now - this.#called[0] <= 60_000;
    const patience = this.#patience(id, x), left = x.first + patience - now;
    if (this.id > id && !this.#pairing && !besieged && left > 0) {
      if (patience < ESCALATE && left <= patience && !x.due) { x.due = true; this.#later(() => { x.due = false; if (this.on && this.#ids.get(id) === x) this.#dial(id, x); }, left + 5); }
      return;
    }
    if (!this.#within(this.#dialed, DIALS_PER_MINUTE)) return; // ein Gerät mit ständig neuer Kennung soll keinen Akku kosten
    x.busy = true; this.#dials++; log('Nähe', () => `wähle ${id.slice(0, 4)}${x.owner ? ` (${who(x.owner)})` : ''}, Versuch ${x.tries + 1}`);
    const turn = this.id, done = (ok, unseen) => { this.#dials = Math.max(0, this.#dials - 1); x.busy = false; this.#later(() => this.#next(), 5); if (unseen) x.next = now + 1000; else if (!ok) { this.#retry(id, x, Math.min(pauseBefore(++x.tries, 3000), 60_000)); } };
    this.radio.connect(id).then(link => { if (this.on) { this.#opened({ link, id, out: true }); done(true); } else this.radio.close(link); }, e => { log('Nähe', `Anwahl ${id.slice(0, 4)} gescheitert: ${e?.message}`); if (this.on && turn) done(false, e?.code === 'unseen'); });
  }
  /** Wer schon länger schweigt, belegt keinen Platz: Nach Aus und An ist die alte Kennung tot, und die neue soll nicht auf sie warten. */
  #full(now) { return this.#dials >= ALL_DIALS || [...this.#ids.values()].filter(x => x.busy && now - x.at < SILENT).length >= MAX_DIALS; }
  /** So lange überlasse ich der kleineren Kennung das Anwählen. Kurz, wenn gerade ein Kontakt gegangen ist (Aus und An: neue Kennung) oder nur wenige am Feuer sitzen. */
  #patience(id, x) {
    if ([...this.#links.values()].some(l => l.radio === id || l.id === id || !l.out && !l.id && !l.radio)) return ESCALATE; // steht vermutlich schon, von drüben angewählt
    const now = Date.now(), back = x.first >= this.#left && now - this.#left < SOON;
    return back || this.fire && [...this.#ids.values()].filter(i => now - i.at < 10_000).length <= 6 ? QUICK : this.calm() ? ESCALATE : NAPPING;
  }
  /** Ein Platz ist frei: Wer eben noch gesendet hat, muss nicht auf sein nächstes Signal warten. */
  #next() { const now = Date.now(); for (const [id, x] of [...this.#ids].reverse()) if (now - x.at < SILENT && !this.#full(now)) this.#dial(id, x); }
  /** Neu anwählen, sobald die Pause um ist, ohne auf das nächste Signal zu warten */
  #retry(id, x, ms) {
    x.next = Date.now() + ms;
    this.#later(() => { if (this.on && this.#ids.get(id) === x && x.at && Date.now() - x.at < 15_000) this.#dial(id, x); }, ms + 5);
  }
  #within(times, limit) {
    const now = Date.now();
    while (times.length && now - times[0] > 60_000) times.shift();
    if (times.length < limit) return !!times.push(now);
    // Aufgebraucht: ab und zu trotzdem, sonst könnte ein Störer die Kontakte ganz aussperren
    if (now - (times.extra ?? 0) < EXTRA || Math.random() > .3) return false;
    times.extra = now;
    return true;
  }
  #opened({ link, id, out }) {
    if (this.#links.has(link)) return;
    if (!out && !this.#within(this.#called, CALLS_PER_MINUTE)) return void Promise.resolve(this.radio.close(link)).catch(() => {});
    const l = { link, at: Date.now(), id: id ?? null, dialed: out ? id : null, out, session: new Session(out) };
    this.#links.set(link, l); log('Nähe', () => `Verbindung ${link} ${out ? `an ${id.slice(0, 4)}` : 'angenommen'}`);
    l.timer = this.#later(() => { if (!l.known) this.#close(l); }, HANDSHAKE);
    if (out) this.#raw(l, l.session.hello());
  }
  #raw(l, bytes) { return Promise.resolve(this.radio.send(l.link, bytes)).then(() => true, () => { this.#close(l); return false; }); }
  #send(l, head, body) { return this.#raw(l, l.session.seal(head, body)); }
  #close(l) { if (!this.#links.has(l.link)) return; Promise.resolve(this.radio.close(l.link)).catch(() => {}); this.#gone(l); }
  /** bye: Die andere Seite hat aufgelegt, statt dass es abgerissen ist */
  #gone(l, silent, bye) {
    this.#links.delete(l.link); clearTimeout(l.timer);
    log('Nähe', () => `Verbindung ${l.link} weg: ${l.conv ? who(l.conv) : 'fremd'}${l.spark ? ', Funke' : ''}, ${l.double ? 'doppelt' : silent ? 'verstummt' : bye ? 'drüben aufgelegt' : 'zu oder abgerissen'}${l.conv && this.has(l.conv) ? ', eine andere steht noch' : ''}`);
    if (bye && l.conv && !l.spark && !l.double && !this.has(l.conv)) { this.#left = Date.now(); const x = this.#ids.get(l.id); if (x) x.quiet = this.#left + FAREWELL; }
    else if (bye && !l.known && this.#ids.has(l.id)) this.#ids.get(l.id).quiet = Date.now() + FAREWELL; // mitten in der Begrüßung gegangen: auch dann zählt erst ein neues Signal
    if (silent && this.#ids.has(l.id)) this.#ids.get(l.id).first = 0; // drüben merkt es niemand, also wähle ich, egal wer die kleinere Kennung hat
    const now = Date.now(), flaps = l.conv && !l.spark && !l.double ? now - l.since > STEADY ? 0 : (this.#flaps.get(l.conv) ?? 0) + 1 : 0; // reißt es ständig ab, werden die Pausen länger
    if (l.conv && !l.spark && !l.double) this.#flaps.set(l.conv, flaps);
    if (l.asleep) this.#slept(l);
    else if (l.id && l.meeting && !l.rested && !l.double) { // Fremde am Feuer: War das ein Abriss, gleich noch einmal. Wer kein Feuer hat, legt erst nach zwei Sekunden auf.
      const x = this.#ids.get(l.id), torn = l.fire || now - l.meeting < STRANGER - 300;
      if (x) { x.torn = (x.torn ?? 0) + 1; if (torn) this.#retry(l.id, x, Math.min(pauseBefore(x.torn), RHYTHM)); else x.stranger = true; }
    } else if (l.id && l.spark && !l.rested && !l.double && l.soon === undefined && l.spark !== 'kontakt') { const x = this.#ids.get(l.id); if (x) this.#retry(l.id, x, Math.min(pauseBefore(++x.tries), RHYTHM)); }
    else if (l.id && (l.rested || l.spark) && !l.double && l.spark !== 'kontakt') { const x = this.#ids.get(l.id), next = now + (l.soon ?? RHYTHM * Math.max(1, (this.fire?.size ?? 0) / 10)); if (x) Object.assign(x, { stranger: false, resting: true, tries: 0, first: next, next }); }
    else if (l.id && !l.stranger && !l.double) { const x = this.#ids.get(l.id); if (x) { if (!l.conv || l.spark) x.tries++; if (l.conv && !silent) x.first = now; this.#retry(l.id, x, silent && flaps < 3 ? 50 : Math.min(pauseBefore(l.conv && !l.spark ? flaps : x.tries, l.conv && !l.spark ? 500 : 750), 60_000)); } }
    if (l.conv && !l.spark) this.onpeer(l.conv, false, l.link);
    this.fire?.lost(l.link);
    if (l.pair) { this.#ids.delete(l.id); this.onpair(); }
  }

  #data(l, data) {
    const s = l.session;
    if (!s.ready) {
      const answer = s.shake(data);
      if (answer) this.#raw(l, answer);
      if (s.ready) this.#probe(l);
      return;
    }
    const { head, body } = s.open(data);
    if (!l.known) { if (head.t !== 'probe') throw new Error('Reihenfolge'); return this.#recognize(l, body); }
    if (head.t === 'hi' && l.conv) { if (/^[0-9a-f]{12}$/.test(head.id)) l.id = head.id; l.dev = String(head.dev).slice(0, 16); return this.#single(l, x => x.conv === l.conv && (l.spark ? x.spark : x.dev === l.dev)); }
    if (head.t === 'du') return l.conv && !l.spark ? undefined : this.#du(l, head);
    if (l.spark && head.t === 'ruhe') { l.rested = true; return; }
    if (l.conv && !l.spark && head.t === 'schlaf') { l.asleep = true; return; }
    if (l.spark) return this.#atFire(l, head, body);
    if (l.conv) { l.used = Date.now(); return this.onmessage(l.conv, head, body, l.link); }
    return this.#stranger(l, head, body);
  }
  #probe(l) {
    const tags = this.contacts().filter(c => c.send !== false).flatMap(c => c.keys.map(K => l.session.tag(K, l.out, c.me ?? this.me)));
    let slots = SLOTS;
    while (slots < tags.length) slots *= 2;
    while (tags.length < slots) tags.push(randomBytes(TAG));
    // Reihenfolge verrät sonst, wie viele echt sind
    for (let i = tags.length - 1; i > 0; i--) { const j = new DataView(randomBytes(4).buffer).getUint32(0) % (i + 1); [tags[i], tags[j]] = [tags[j], tags[i]]; }
    this.#send(l, { t: 'probe' }, concatBytes(...tags));
  }
  #recognize(l, body) {
    if (!body.length || body.length % TAG || body.length > TAG * SLOTS * 64) throw new Error('Marken');
    const theirs = new Set(Array.from({ length: body.length / TAG }, (_, i) => bytesToHex(body.subarray(i * TAG, (i + 1) * TAG))));
    l.known = true; clearTimeout(l.timer);
    for (const { conv, keys, them, spark, still } of this.contacts()) for (const K of spark && this.#pairing ? [] : keys) if (theirs.has(bytesToHex(l.session.tag(K, !l.out, them ?? conv)))) {
      if (!l.conv && !l.still) Object.assign(l, still ? { still } : { conv, K, spark });
      else if (spark && l.conv && !l.spark) this.fire?.done(conv, l.conv); // der Funke ist jemand, den ich inzwischen kenne
    }
    log('Nähe', () => `Verbindung ${l.link} ist ${l.conv ? who(l.conv) : 'fremd'}${l.spark ? ', Funke' : ''}, nach ${Date.now() - l.at} ms`);
    if (l.conv) {
      l.since = Date.now(); if (l.out || !l.spark) (l.out ? this.#dialed : this.#called).pop(); // Kontakte zählen nicht gegen die Grenze
      const x = this.#ids.get(l.dialed); if (x) { x.owner = l.conv; x.torn = 0; x.asleep = false; }
      if (l.spark) { this.#single(l, x => x.conv === l.conv && x.spark); if (!this.#links.has(l.link)) return; } // ein Funke, ein Platz
      this.#send(l, { t: 'hi', id: this.id, dev: this.#devFor(l) });
      return l.spark ? this.fire?.meet({ link: l.link, out: l.out, conv: l.conv }) : this.onpeer(l.conv, true, l.link);
    }
    l.stranger = true;
    const fire = !l.still && !this.#pairing && this.fire; // während der Suche nach Kontakten ruht das Feuer
    if (!fire && l.id && this.#ids.has(l.id)) this.#ids.get(l.id).stranger = true;
    if (this.#pairing) this.#offer(l);
    if (fire) l.meeting = Date.now();
    if (fire) fire.meet({ link: l.link, out: l.out });
    // Wer nicht am Feuer sitzt, legt nach zwei Sekunden selbst auf
    this.#later(() => { if (!l.conv && !l.pair?.code && !l.fire) this.#close(l); }, this.#pairing || fire ? OFFER : STRANGER);
    if (fire) this.#later(() => { if (!l.pair?.code && !l.conv) this.#close(l); }, HELD);
  }
  /** Haben sich beide gleichzeitig angewählt, bleibt auf beiden Seiten dieselbe Verbindung. Kommt später eine zweite, ist die erste drüben schon tot: dann gilt die neue. */
  #single(l, same) {
    const agreed = x => x.pair?.mine || x.pair?.theirs ? 0 : 1, twins = [...this.#links.values()].filter(x => x.known && same(x)), last = Math.max(...twins.map(x => x.at)), old = x => last - x.at > TWINS ? 1 : 0;
    const all = twins.sort((a, b) => agreed(a) - agreed(b) || old(a) - old(b) || (bytesToHex(a.session.id) < bytesToHex(b.session.id) ? -1 : 1));
    if (all.length < 2) return;
    for (const x of all.slice(1)) { x.double = true; this.#close(x); }
    if (l.conv && !l.spark) this.onpeer(l.conv, true, all[0].link); // was in der anderen steckte, noch einmal abgleichen
  }

  // --- Neue Kontakte in der Nähe: Beide haben die Suche offen und vergleichen den Code auf beiden Bildschirmen ---
  // In den Code geht von beiden Seiten eine Zufallszahl ein, auf die sie sich vorher festlegen. Jedes Aufdecken zählt: Wer dazwischensteht, hat je Suche nur wenige Versuche.
  pair(card) {
    this.#pairing = card && { ...card, sk: generateKey(), reveals: 0 }; this.crowded = false;
    for (const l of [...this.#links.values()]) if (l.stranger || l.spark) this.#close(l);
    this.#again();
    this.onpair();
  }
  #offer(l) {
    const { sk, name } = this.#pairing;
    l.nonce = randomBytes(16);
    this.#send(l, { t: 'pair', id: this.id, name, p: getPublicKey(sk), s: bytesToHex(schnorr.sign(l.session.proof(l.out), sk)), c: bytesToHex(digest(l.nonce)) });
  }
  /** [{ link, name, code, mine: Ich habe bestätigt, theirs: die andere Seite }] */
  found() { return [...this.#links.values()].filter(l => l.pair?.shown).map(l => ({ link: l.link, name: l.pair.name, code: l.pair.code, mine: !!l.pair.mine, theirs: !!l.pair.theirs })); }
  async confirm(link, card) { const l = this.#links.get(link); if (!l?.pair?.shown || l.pair.mine) return; l.pair.mine = true; this.onpair(); const sent = this.#send(l, { t: 'ok', ...card }); this.#agreed(l); await sent; }
  #atFire(l, head, body) {
    if (!this.fire || l.still) return;
    if (!this.#pairing) l.fire = true;
    this.fire.message(l.link, head, body).then(mine => { if (!mine && l.spark) return this.onmessage(null, head, body, l.link); })
      .catch(e => { console.warn('Feuer: Verbindung verworfen', e.message); this.#close(l); });
  }
  #stranger(l, head, body) {
    if (['feuer', 'offen', 'antwort', 'glut'].includes(head.t)) return this.#atFire(l, head, body);
    if (!this.#pairing || !l.nonce) return;
    const hex = (v, n) => typeof v === 'string' && v.length === n && /^[0-9a-f]+$/.test(v);
    if (head.t === 'pair' && !l.pair) {
      if (typeof head.name !== 'string' || !hex(head.id, 12) || !hex(head.p, 64) || !hex(head.s, 128) || !hex(head.c, 64)) throw new Error('Vorstellung');
      if (head.p === getPublicKey(this.#pairing.sk) || !schnorr.verify(hexToBytes(head.s), l.session.proof(!l.out), hexToBytes(head.p))) throw new Error('Vorstellung');
      if (this.#pairing.reveals >= MAX_REVEALS) { this.crowded = true; this.#close(l); return this.onpair(); }
      this.#pairing.reveals++;
      l.pair = { name: head.name.slice(0, 60), p: head.p, c: head.c }; l.id = head.id;
      return void this.#send(l, { t: 'code', n: bytesToHex(l.nonce) });
    }
    if (!l.pair) return;
    if (head.t === 'hi' && hex(head.id, 12)) { l.id = head.id; return; }
    if (head.t === 'code' && !l.pair.code) {
      if (!hex(head.n, 32) || bytesToHex(digest(hexToBytes(head.n))) !== l.pair.c) throw new Error('Code');
      l.pair.code = l.session.code(l.nonce, hexToBytes(head.n));
      return this.#settle(l);
    }
    if (!l.pair.code) return;
    if (head.t === 'gilt') return l.pair.shown ? undefined : this.#show(l);
    if (head.t === 'ok' && !l.pair.theirs) { if (!l.pair.shown) this.#show(l); l.pair.theirs = head; this.onpair(); return this.#agreed(l); }
    if (l.pair.mine && l.pair.theirs) this.onmessage(null, head, body, l.link);
  }
  /**
   * Haben sich beide gleichzeitig angewählt, gäbe es zwei Codes, und jede Seite sähe vielleicht zuerst einen anderen. Deshalb entscheidet nur eine, die mit dem kleineren Schlüssel,
   * und sagt es mit „gilt“. Vorher zeigt die andere nichts. Kommt kein Bescheid, etwa von einer älteren Fassung, zeigt sie ihren Code trotzdem.
   */
  #settle(l) {
    const held = () => [...this.#links.values()].find(x => x !== l && x.pair?.shown && x.pair.p === l.pair.p);
    if (getPublicKey(this.#pairing.sk) > l.pair.p) return void this.#later(() => { if (this.#links.get(l.link) === l && l.pair && !l.pair.shown && !held()) this.#show(l); }, VERDICT);
    const old = held();
    if (old && (old.pair.mine || old.pair.theirs || l.at - old.at <= TWINS)) { l.double = true; return this.#close(l); } // viel später heißt: Die erste ist drüben schon tot
    this.#send(l, { t: 'gilt' }); this.#show(l);
  }
  #show(l) {
    for (const x of [...this.#links.values()]) if (x !== l && x.pair?.p === l.pair.p) { x.double = true; this.#close(x); }
    l.pair.shown = true; this.onpair();
  }
  #agreed(l) { if (l.pair?.mine && l.pair.theirs && !l.pair.done && this.#links.has(l.link)) { l.pair.done = true; this.onagreed(l.link, l.pair.theirs, l.out); } }
  /** Aus Fremden sind Kontakte geworden: Beide zeigen auf derselben Verbindung, dass sie den neuen gemeinsamen Schlüssel haben. Antwortet niemand, neu verbinden. */
  renew(link, conv) {
    const l = this.#links.get(link), c = l && this.#friend(conv);
    if (!c || (l.conv && !l.spark)) return;
    l.asked = true; this.#sayDu(l, c);
    this.#later(() => {
      if (this.#links.get(link) !== l || (l.conv && !l.spark)) return;
      const { id } = l, x = this.#ids.get(id);
      this.#close(l);
      if (x) { Object.assign(x, { stranger: false, resting: false, tries: 0, first: 0 }); this.#ids.set(id, x); this.#retry(id, x, 250); }
    }, DU);
  }
  #friend(conv) { return this.contacts().find(c => c.conv === conv && !c.spark && !c.still); }
  #sayDu(l, c) { return this.#send(l, { t: 'du', id: this.id, dev: this.dev, m: c.keys.map(K => bytesToHex(l.session.tag(K, l.out, c.me ?? this.me))) }); }
  #du(l, head) {
    const theirs = new Set(Array.isArray(head.m) ? head.m.slice(0, 16) : []);
    for (const c of this.contacts()) if (!c.spark && !c.still) for (const K of c.keys) if (theirs.has(bytesToHex(l.session.tag(K, !l.out, c.them ?? c.conv)))) {
      if (!l.asked) this.#sayDu(l, c);
      const paired = !!l.pair, now = Date.now();
      this.fire?.lost(l.link);
      if (/^[0-9a-f]{12}$/.test(head.id)) l.id = head.id;
      Object.assign(l, { conv: c.conv, K, dev: String(head.dev).slice(0, 16), spark: undefined, pair: null, fire: false, stranger: false, rested: false, soon: undefined, meeting: 0, since: now });
      const x = this.#ids.get(l.id); if (x) Object.assign(x, { stranger: false, resting: false, torn: 0, tries: 0, first: now }, l.dialed === l.id && { owner: c.conv });
      this.#single(l, o => o.conv === l.conv && !o.spark && o.dev === l.dev);
      if (paired) this.onpair();
      if (this.#links.has(l.link)) this.onpeer(l.conv, true, l.link);
      return;
    }
  }
}
