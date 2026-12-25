// Funk in der Nähe: verschlüsselte Verbindungen zu Geräten, die einander als Kontakte wiedererkennen. Kennt weder Bluetooth noch Nachrichten.
//
// In der Luft ist nur eine zufällige Kennung, die alle 15 Minuten wechselt. Wer dahintersteckt, klärt sich erst in der verschlüsselten Verbindung:
// Beide schicken gleich viele Marken, je Kontakt eine aus dem gemeinsamen Geheimnis und dieser Verbindung, der Rest ist Zufall. Nur wer dasselbe
// Geheimnis hat, erkennt seine wieder. Fremde und Blockierte lernen nichts, auch nicht, dass sie nicht erkannt wurden.
//
// radio: { start(id), rotate(id), stop(), connect(id) → link, send(link, bytes), close(link), onevent }
//   Ereignisse: { t: 'seen', id } | { t: 'link', link, id, out } | { t: 'data', link, data } | { t: 'closed', link }
import { chacha20poly1305 } from '../../vendor/noble/ciphers/chacha.js';
import { sha256 } from '../../vendor/noble/hashes/sha2.js';
import { hmac } from '../../vendor/noble/hashes/hmac.js';
import { bytesToHex, bytesToUtf8, concatBytes, hexToBytes, randomBytes, utf8ToBytes } from './bytes.js';
import { deriveKey, generateKey, getPublicKey, isPoint, sharedSecret } from './nostr.js';

const ROTATE = 15 * 60_000, HANDSHAKE = 15_000, ESCALATE = 20_000, FORGET = 10 * 60_000, STRANGER = 2000, SLOTS = 64, TAG = 16, MAX_DIALS = 2;
const label = utf8ToBytes('accanto/funk1');
const digest = (...parts) => sha256(concatBytes(label, ...parts));

/** Eine verschlüsselte Verbindung. out: Ich habe angewählt. */
class Session {
  #sk = generateKey(); #seal; #unseal; #sent = 0; #got = 0; #commit = null;
  constructor(out) { this.out = out; this.pub = hexToBytes(getPublicKey(this.#sk)); }
  /** Der Anwählende legt sich zuerst fest, sonst könnte jemand dazwischen so lange probieren, bis der Vergleichscode passt. */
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
    this.code = String(new DataView(deriveKey(root, 'code').buffer).getUint32(0) % 1_000_000).padStart(6, '0');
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
  /** Marke für ein Geheimnis, wie sie der Anwählende (out) oder der Angewählte schickt. */
  tag(K, out) { return hmac(sha256, deriveKey(K, 'accanto/funk'), concatBytes(this.id, Uint8Array.of(out ? 1 : 0))).subarray(0, TAG); }
}

export class Near {
  #links = new Map(); #ids = new Map(); #timers = new Set(); #known = ''; #dials = 0; #pairing = null;
  /** contacts() → [{ conv, keys: [K] }]; onpeer(conv, da); onmessage(conv | null, head, body, link); onpair() bei Änderungen in der Umgebungssuche. */
  constructor({ radio, contacts, onpeer, onmessage, onpair }) { Object.assign(this, { radio, contacts, onpeer, onmessage, onpair }); this.on = false; }

  #later(fn, ms) { const t = setTimeout(() => { this.#timers.delete(t); fn(); }, ms); this.#timers.add(t); t.unref?.(); return t; }
  async start() {
    if (this.on) return;
    this.on = true; this.id = bytesToHex(randomBytes(6)); this.#known = this.#fingerprint();
    this.radio.onevent = e => { try { this.#event(e); } catch (err) { console.error('Funk', err); } };
    this.#later(() => this.#rotate(), ROTATE);
    try { await this.radio.start(this.id); } catch (e) { this.stop(); throw e; }
  }
  stop() {
    if (!this.on) return;
    this.on = false; this.#pairing = null;
    for (const t of this.#timers) clearTimeout(t);
    this.#timers.clear();
    for (const l of [...this.#links.values()]) this.#close(l);
    this.#ids.clear(); this.#dials = 0;
    Promise.resolve(this.radio.stop()).catch(() => {});
  }
  #rotate() {
    if (!this.on) return;
    this.id = bytesToHex(randomBytes(6));
    Promise.resolve(this.radio.rotate(this.id)).catch(e => console.warn('Funk', e.message));
    for (const l of this.#links.values()) if (l.conv) this.#send(l, { t: 'hi', id: this.id }); // wer mich kennt, muss nicht neu wählen
    this.#later(() => this.#rotate(), ROTATE);
  }

  // --- Wer ist da? ---
  peers() { return [...this.#links.values()].filter(l => l.conv).map(l => l.conv); }
  has(conv) { return !!this.#linkOf(conv); }
  keyOf(conv) { return this.#linkOf(conv)?.K; }
  #linkOf(conv) { return [...this.#links.values()].find(l => l.conv === conv); }
  /** true, sobald es drüben angekommen ist. */
  async send(conv, head, body) { const l = this.#linkOf(conv); return !!l && this.#send(l, head, body); }
  sendTo(link, head, body) { const l = this.#links.get(link); return !!l && this.#send(l, head, body); }
  #fingerprint() { return this.contacts().map(c => [c.conv, ...c.keys.map(bytesToHex)].join()).sort().join(' '); }
  /** Nach jeder Änderung an den Kontakten: Wer keiner mehr ist, fliegt raus; Fremde könnten jetzt welche sein. */
  refresh() {
    if (!this.on) return;
    const now = this.#fingerprint();
    if (now === this.#known) return;
    this.#known = now;
    const valid = new Set(this.contacts().flatMap(c => c.keys.map(K => c.conv + bytesToHex(K))));
    for (const l of [...this.#links.values()]) if (l.conv && !valid.has(l.conv + bytesToHex(l.K))) this.#close(l);
    this.#again();
  }
  #again() { for (const [id, x] of this.#ids) if (x.stranger) this.#ids.delete(id); }

  // --- Verbinden ---
  #event(e) {
    if (!this.on) return;
    if (e.t === 'seen') return this.#seen(e.id);
    if (e.t === 'link') return this.#opened(e);
    const link = this.#links.get(e.link);
    if (!link) return;
    if (e.t === 'closed') return this.#gone(link);
    if (e.t === 'data') try { this.#data(link, e.data); } catch (err) { console.warn('Funk: Verbindung verworfen', err.message); this.#close(link); }
  }
  #seen(id) {
    if (id === this.id) return;
    const now = Date.now(), x = this.#ids.get(id) ?? { first: now, tries: 0, next: 0 };
    x.at = now; this.#ids.set(id, x);
    if (this.#ids.size > 500) for (const [k, v] of this.#ids) if (now - v.at > FORGET) this.#ids.delete(k);
    if (x.busy || x.stranger || x.next > now || this.#dials >= MAX_DIALS || [...this.#links.values()].some(l => l.id === id)) return;
    // Einer wählt: die kleinere Kennung. Klappt das nicht, irgendwann auch die andere.
    if (this.id > id && !this.#pairing && now - x.first < ESCALATE) return;
    x.busy = true; this.#dials++;
    const turn = this.id, done = ok => { this.#dials = Math.max(0, this.#dials - 1); x.busy = false; if (!ok) { x.tries++; x.next = Date.now() + Math.min(3000 * 2 ** x.tries, 60_000); } };
    this.radio.connect(id).then(link => { if (this.on) { this.#opened({ link, id, out: true }); done(true); } else this.radio.close(link); }, () => { if (this.on && turn) done(false); });
  }
  #opened({ link, id, out }) {
    if (this.#links.has(link)) return;
    const l = { link, id: id ?? null, out, session: new Session(out) };
    this.#links.set(link, l);
    l.timer = this.#later(() => { if (!l.known) this.#close(l); }, HANDSHAKE);
    if (out) this.#raw(l, l.session.hello());
  }
  #raw(l, bytes) { return Promise.resolve(this.radio.send(l.link, bytes)).then(() => true, () => { this.#close(l); return false; }); }
  #send(l, head, body) { return this.#raw(l, l.session.seal(head, body)); }
  #close(l) { if (!this.#links.has(l.link)) return; Promise.resolve(this.radio.close(l.link)).catch(() => {}); this.#gone(l); }
  #gone(l) {
    this.#links.delete(l.link); clearTimeout(l.timer);
    if (l.id && !l.stranger) { const x = this.#ids.get(l.id); if (x) { if (!l.conv) x.tries++; x.first = Date.now(); x.next = Date.now() + (l.conv ? 1000 : Math.min(3000 * 2 ** x.tries, 60_000)); } }
    if (l.conv && !this.has(l.conv)) this.onpeer(l.conv, false);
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
    if (head.t === 'hi' && l.conv) { if (/^[0-9a-f]{12}$/.test(head.id)) l.id = head.id; return this.#single(l, x => x.conv === l.conv); }
    if (l.conv) return this.onmessage(l.conv, head, body, l.link);
    return this.#stranger(l, head, body);
  }
  #probe(l) {
    const tags = this.contacts().flatMap(c => c.keys.map(K => l.session.tag(K, l.out))), slots = Math.max(1, Math.ceil(tags.length / SLOTS)) * SLOTS;
    while (tags.length < slots) tags.push(randomBytes(TAG));
    // Reihenfolge verrät sonst, wie viele echt sind
    for (let i = tags.length - 1; i > 0; i--) { const j = new DataView(randomBytes(4).buffer).getUint32(0) % (i + 1); [tags[i], tags[j]] = [tags[j], tags[i]]; }
    this.#send(l, { t: 'probe' }, concatBytes(...tags));
  }
  #recognize(l, body) {
    if (!body.length || body.length % TAG || body.length > TAG * SLOTS * 64) throw new Error('Marken');
    const theirs = new Set(Array.from({ length: body.length / TAG }, (_, i) => bytesToHex(body.subarray(i * TAG, (i + 1) * TAG))));
    l.known = true; clearTimeout(l.timer);
    for (const { conv, keys } of this.contacts()) for (const K of keys) if (!l.conv && theirs.has(bytesToHex(l.session.tag(K, !l.out)))) Object.assign(l, { conv, K });
    if (l.conv) {
      const before = [...this.#links.values()].some(x => x !== l && x.conv === l.conv);
      this.#send(l, { t: 'hi', id: this.id });
      if (!before) this.onpeer(l.conv, true);
      return;
    }
    l.stranger = true;
    if (l.id && this.#ids.has(l.id)) this.#ids.get(l.id).stranger = true;
    if (this.#pairing) this.#offer(l);
    this.#later(() => { if (!l.pair) this.#close(l); }, STRANGER);
  }
  /** Haben sich beide gleichzeitig angewählt, bleibt auf beiden Seiten dieselbe Verbindung. */
  #single(l, same) {
    const all = [...this.#links.values()].filter(x => x.known && same(x)).sort((a, b) => bytesToHex(a.session.id) < bytesToHex(b.session.id) ? -1 : 1);
    if (all.length < 2) return;
    for (const x of all.slice(1)) this.#close(x);
    if (l.conv) this.onpeer(l.conv, true); // was in der anderen steckte, noch einmal abgleichen
  }

  // --- Neue Kontakte in der Nähe: Beide haben die Suche offen und vergleichen den Code auf beiden Bildschirmen ---
  pair(card) {
    this.#pairing = card;
    for (const l of [...this.#links.values()]) if (l.stranger) card ? this.#offer(l) : this.#close(l);
    this.#again();
    if (card) for (const l of [...this.#links.values()]) if (l.heard) this.#stranger(l, l.heard); // hatte die Suche schon vor mir offen
    this.onpair();
  }
  #offer(l) { this.#send(l, { t: 'pair', id: this.id, name: this.#pairing.name }); }
  /** [{ link, name, code, mine: Ich habe bestätigt, theirs: die andere Seite }] */
  found() { return [...this.#links.values()].filter(l => l.pair).map(l => ({ link: l.link, name: l.pair.name, code: l.session.code, mine: !!l.pair.mine, theirs: !!l.pair.theirs })); }
  async confirm(link, card) { const l = this.#links.get(link); if (!l?.pair || l.pair.mine) return; l.pair.mine = true; this.onpair(); const sent = this.#send(l, { t: 'ok', ...card }); this.#agreed(l); await sent; }
  #stranger(l, head, body) {
    if (head.t === 'pair') l.heard = head;
    if (!this.#pairing) return;
    if (head.t === 'pair' && typeof head.name === 'string' && /^[0-9a-f]{12}$/.test(head.id)) {
      l.pair ??= {}; l.pair.name = head.name.slice(0, 60); l.id = head.id;
      this.#single(l, x => x.pair && x.id === l.id);
      return this.onpair();
    }
    if (!l.pair) return;
    if (head.t === 'ok') { l.pair.theirs = head; this.onpair(); return this.#agreed(l); }
    if (l.pair.mine && l.pair.theirs) this.onmessage(null, head, body, l.link);
  }
  #agreed(l) { if (l.pair?.mine && l.pair.theirs && !l.pair.done && this.#links.has(l.link)) { l.pair.done = true; this.onmessage(null, { t: 'agreed', card: l.pair.theirs, out: l.out }, null, l.link); } }
  /** Aus Fremden sind Kontakte geworden: neu verbinden, dann erkennen sie sich. */
  renew(link) { const l = this.#links.get(link); if (!l) return; const { id } = l; this.#close(l); this.#ids.delete(id); }
}
