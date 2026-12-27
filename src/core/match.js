// Eine Partie in Echtzeit zwischen zwei Geräten (Pong), über flüchtige Umschläge: Nachrichten brauchen bis zu einer Sekunde, kommen doppelt, vertauscht oder gar nicht.
//
// Jede Seite entscheidet nur über ihren eigenen Schläger. Schläge wechseln sich streng ab und tragen Nummern (games/pong.js); jeder wird wiederholt, bis die
// andere Seite ihn bestätigt. Zwischen zwei Schlägen rechnet jedes Gerät den Flug selbst, ohne gemeinsame Uhr: Der ankommende Ball fliegt in voller Länge ab dem
// Moment, in dem der Schlag hier eintrifft. Der weggehende lässt sich um die gemessene Laufzeit mehr Zeit und ist gerade drüben, wenn die Antwort kommt.
//
// Nachricht: { t, s: Zufallszahl dieser Teilnahme, z: die der anderen Seite, n: fortlaufend, … }
//   da:  bin hier; w: 1 = gerade weg, p: 1 = spiele, k: letzter Schlag, den ich habe (zugleich Bestätigung), e: n der Nachricht, auf die ich antworte (für die Laufzeit)
//   zug: Schlag; k, x, w, m: 1 = verfehlt, c: so viele ms bis zum Abflug
//   ort: mein Schläger steht bei x. Nur zum Ansehen, darf verloren gehen
//   aus: abgebrochen
// s und z machen alte, noch einmal eingespielte Nachrichten wertlos. Kein Zeitgeber hier drin: Wer eine Partie hält, ruft regelmäßig tick().
import { bytesToHex, randomBytes } from './bytes.js';
import { advance, along, begin, clampPaddle, covers, PADDLE, serve, strike, WIDE } from '../games/pong.js';

// BEAT: Lebenszeichen im Spiel und beim Warten, nach einer Minute (CALM) seltener. SILENT: danach gilt jemand als weg. PATIENCE: so lange bleibt eine Partie angehalten.
const BEAT = 2000, WAIT_BEAT = 4000, CALM_BEAT = 8000, CALM = 60_000, SILENT = 6500, WAIT_SILENT = 20_000, JUST = 3000, PATIENCE = 30_000, LEAD = 3000, AGAIN = 2000, BREAK = 1300, LAST = 12_000, REPLY = 400;
const PADDLE_EVERY = 400, PADDLE_NEAR = 250, PADDLE_STEP = 80, STALL = 700, BLEND = 260, GHOST = 450, REACH = 40; // REACH: so weit gleitet mein Schläger je ms höchstens
const BURST = 40, RATE = 15; // Nachrichten je Sekunde, die ich mir ansehe
const isRun = s => typeof s === 'string' && /^[0-9a-f]{16}$/.test(s);
const whole = (x, low, high) => Number.isSafeInteger(x) && x >= low && x <= high;
const clamp = (x, low, high) => Math.min(Math.max(x, low), high);

export class Match {
  #away = true; #n = 0; #spoke = -1e9; #placed = -1e9; #shown = null; #out = null; #skipped = 0; #start = 0; #stopped = null; #last = null; #resume = 0; #blend = null; #ghost = null; #bucket = BURST; #poured = 0; #ended = new Map(); #replied = -1e9; #struck = 0; #here = false; #echo = 0; #sent = new Map(); #lag = 0;
  /** seat: 0 oder 1 (games/pong.js); send(nachricht, wichtig): wichtig = auf allen Wegen; near(): verbindet uns Bluetooth?; onchange(was); ondone([Punkte von 0, von 1], habe ich verloren?) */
  constructor({ seat, send, near = () => false, onchange = () => {}, ondone = () => {}, now = () => performance.now(), random = Math.random }) {
    Object.assign(this, { seat, sendOut: send, near, onchange, ondone, now, random });
    this.rtt = 400; this.paddle = WIDE / 2; this.foe = WIDE / 2; this.foeAt = WIDE / 2; this.began = now(); this.note = null;
    this.#fresh();
  }
  /** phase: warten | woanders (ein anderes eigenes Gerät spielt) | spiel | fertig | zu */
  #fresh() { this.s = bytesToHex(randomBytes(8)); this.#n = 0; this.phase = 'warten'; this.peer = null; this.other = null; this.rally = begin(); this.#out = this.#stopped = this.#blend = this.#ghost = null; this.#resume = 0; this.#shown = null; }
  get away() { return this.#away; }
  get playing() { return this.phase === 'spiel'; }
  /** Nichts mehr zu tun: Niemand sieht hin, und keine Partie läuft oder wartet noch auf eine Bestätigung */
  get idle() { return this.phase === 'zu' || (this.phase === 'fertig' ? !this.#out || this.now() - this.#out.first > LAST : this.#away && !this.playing); }
  get score() { return this.rally.score; }

  // --- Reden ---
  #say(t, more, important = true) { this.#spoke = this.now(); this.sendOut({ t, s: this.s, z: this.peer?.s ?? '', n: ++this.#n, ...more }, important); if (t !== 'ort') { this.#sent.set(this.#n, this.#spoke); if (this.#sent.size > 20) this.#sent.delete(this.#sent.keys().next().value); } }
  #hello() { this.#say('da', { w: this.#away ? 1 : 0, p: this.playing ? 1 : 0, k: this.rally.k, e: this.#echo }, !this.playing || !this.near()); this.#echo = 0; }
  /** Antworten auf Zuruf, aber nicht beliebig oft */
  #answer() { if (this.now() - this.#replied >= REPLY) { this.#replied = this.now(); this.#hello(); } }
  /** Sieht jemand auf das Spielfeld? */
  look(on) {
    if (this.#away === !on || this.phase === 'zu') return;
    this.#away = !on; this.began = this.now();
    if (this.phase !== 'woanders') this.#hello();
    this.tick();
  }
  /** Für beide beenden, ohne Wertung */
  quit() { if (this.playing) this.#say('aus'); else if (this.phase === 'warten' && !this.#away) { this.#away = true; this.#hello(); } this.phase = 'zu'; this.onchange('zu'); }
  #abort(note, tell) {
    if (tell) this.#say('aus');
    if (this.peer) this.#ended.set(this.peer.s, Infinity);
    this.#fresh(); this.note = note; this.began = this.now(); this.onchange('abbruch');
    if (!this.#away) this.#hello();
  }

  // --- Zeit: Im Stillstand steht auch der Ball ---
  #clock() { return (this.#stopped ?? this.now()) - this.#skipped; }
  #present() { const p = this.peer; return !!p && !p.away && this.now() - p.at < (this.playing ? SILENT : WAIT_SILENT); }
  tick() {
    const now = this.now(), gap = now - (this.#last ?? now);
    this.#last = now;
    if (this.phase === 'zu') return;
    if (this.playing && gap > STALL && this.#stopped === null) { this.#skipped += gap; if (this.peer) this.peer.at += gap; } // das Gerät hat kurz geschlafen
    if (this.phase === 'woanders') { if (now - this.other.at > SILENT) { this.phase = 'warten'; this.other = null; this.began = now; this.onchange('da'); } else return; }
    if (this.playing) this.#play(now); else if (this.phase === 'warten') this.#gather();
    this.#glide(gap);
    if (this.phase === 'zu') return;
    if (this.#out && now - this.#out.at > clamp(this.rtt * 1.6, 600, 2500) && !(this.phase === 'fertig' && now - this.#out.first > LAST)) { this.#out.at = now; this.#say('zug', { ...this.#out.move, c: Math.max(0, this.#out.move.c - Math.round(now - this.#out.first)) }); }
    const beat = this.playing ? this.#away ? 5000 : BEAT : now - this.began < CALM ? WAIT_BEAT : CALM_BEAT;
    if (now - this.#spoke > beat && (this.playing || (this.phase === 'warten' && !this.#away))) this.#hello();
    if (this.playing && this.#stopped === null && Math.abs(this.paddle - (this.#shown ?? 0)) > PADDLE_STEP && now - this.#placed >= (this.near() ? PADDLE_NEAR : PADDLE_EVERY)) { this.#placed = now; this.#shown = this.paddle; this.#say('ort', { x: this.paddle }, !this.near()); }
  }
  #gather() {
    const here = this.#present() && !this.#away;
    if (here !== this.#here) { this.#here = here; this.onchange('da'); }
    if (here && this.seat === 0 && this.peer.knows && this.now() - this.peer.at < JUST) { this.#begin(); this.#strike({ ...serve(WIDE / 2, this.random), miss: false }, LEAD); }
  }
  #begin() { this.phase = 'spiel'; this.note = null; this.rally = begin(); this.#stopped = null; this.#last = this.now(); this.onchange('beginn'); }
  #play(now) {
    const here = this.#present() && !this.#away;
    if (!here) {
      this.#resume = 0;
      if (this.#stopped === null) { this.#stopped = now; this.since = now; this.onchange('pause'); }
      if (now - this.since > PATIENCE) return this.#abort('weg', true);
      return;
    }
    if (this.#stopped !== null) {
      if (!this.#resume) { this.#resume = now + AGAIN; this.onchange('weiter'); }
      if (now < this.#resume) return;
      this.#skipped += now - this.#stopped; this.#stopped = null; this.#resume = 0; this.onchange('los');
    }
    const { flight } = this.rally;
    if (!flight || flight.by === this.seat || this.#clock() < this.#start + flight.ms) return;
    // Der Ball ist an meiner Linie: Nur ich weiß, wo mein Schläger steht.
    const x = along(flight, 1), hit = covers(this.paddle, x);
    this.#strike(hit ? { ...strike(flight, this.paddle), miss: false } : { ...serve(this.paddle, this.random), miss: true }, hit ? 0 : BREAK);
  }
  /** Mein Schlag (oder Fehlschlag mit neuem Aufschlag) */
  #strike({ x, w, miss }, wait) {
    const before = this.rally, state = advance(before, { k: before.k + 1, x, w, miss }), now = this.now();
    this.#lag = this.rtt; // steht für diesen Flug fest, sonst ruckte der Ball
    this.#follow(before, state, miss, wait, 0);
    this.#struck = now; this.#out = { move: { k: state.k, x, w, m: miss ? 1 : 0, c: wait }, at: now, first: now };
    this.#say('zug', this.#out.move, !this.near());
    this.#after(miss);
  }
  /** Übernimmt den neuen Stand. early: um so viel fliegt der Ball hier früher los, weil die Nachricht schon unterwegs war */
  #follow(before, state, miss, wait, early) {
    const was = this.#ball(), at = this.#clock();
    this.rally = state; this.#start = at + Math.max(0, wait - early); this.#blend = null;
    if (miss) this.#ghost = was && { ...was, at, mine: before.flight.by !== this.seat, dx: this.#see(along(before.flight, 1)) - this.#see(along(before.flight, .9)) };
    else if (was && before.flight) { const to = this.#ball(); this.#blend = { x: was.x - to.x, y: was.y - to.y, at }; }
  }
  #after(miss) {
    if (this.rally.over) { this.phase = 'fertig'; this.ondone([...this.rally.score], this.rally.score[this.seat] < this.rally.score[1 - this.seat]); }
    this.onchange(this.rally.over ? 'fertig' : miss ? 'punkt' : 'schlag');
  }

  // --- Hören ---
  /** mine: von einem anderen meiner Geräte. Alles hier drin kann gelogen sein. */
  receive(msg, mine = false) {
    const now = this.now();
    this.#bucket = Math.min(BURST, this.#bucket + (now - this.#poured) * RATE / 1000); this.#poured = now;
    if (this.#bucket < 1 || this.phase === 'zu') return;
    this.#bucket--;
    const { t, s, z, n } = msg ?? {};
    if (!isRun(s) || !whole(n, 1, 1e9) || (z !== '' && !isRun(z)) || !['da', 'zug', 'ort', 'aus'].includes(t) || s === this.s) return;
    if (mine) return this.#sibling(msg, now);
    if (this.phase === 'woanders' || (this.#ended.get(s) ?? 0) >= n) return;
    let p = this.peer;
    if (p?.s !== s) {
      if (this.phase === 'fertig' || t !== 'da') return;
      if (this.playing) { const unborn = this.#out?.move.k === 0; if (now - p.at < SILENT && !p.away && !unborn) return; this.#abort(unborn ? null : 'weg'); } // neu gestartet oder zweites Gerät: erst, wenn das bisherige verstummt ist
      if (p) this.#ended.set(p.s, p.n);
      if (this.#ended.size > 20) this.#ended.delete(this.#ended.keys().next().value);
      p = this.peer = { s, n: 0, at: now, away: false, knows: false };
    }
    const news = n > p.n;
    if (news) { p.n = n; p.at = now; p.knows = z === this.s; }
    if (t === 'da') {
      if (!news) return;
      p.away = msg.w === 1;
      if (z === this.s && whole(msg.k, -1, 1e6)) this.#confirmed(msg.k, msg.e, now);
      if (this.phase === 'warten' && !this.#away && !p.away && (!p.knows || !p.told)) { p.told = p.knows; this.#echo = n; this.#answer(); } // gleich antworten, statt auf den Takt zu warten
      return this.tick();
    }
    if (z !== this.s) return;
    if (t === 'ort') { if (news && whole(msg.x, 0, WIDE)) this.foeAt = clampPaddle(msg.x); return; }
    if (t === 'aus') { if (this.playing) this.#abort('ende'); return; }
    this.#stroke(msg, now);
  }
  #confirmed(k, echo, now) {
    const sent = this.#sent.get(echo);
    if (sent !== undefined) { this.#sent.delete(echo); this.rtt = clamp(this.rtt * .5 + (now - sent) * .5, 20, 3000); }
    if (this.#out && k >= this.#out.move.k) this.#out = null;
  }
  #stroke({ n, k, x, w, m, c }, now) {
    const first = this.phase === 'warten' && k === 0 && this.seat === 1, before = this.rally;
    if (!whole(k, 0, 1e6) || !(first || ['spiel', 'fertig'].includes(this.phase))) return;
    this.#echo = n;
    if (k <= before.k) return this.#answer(); // meine Bestätigung ging verloren
    if (this.phase === 'fertig' || k % 2 === this.seat || !whole(c, 0, 5000) || ![0, 1].includes(m)) return;
    if (k && now - this.#struck < before.flight?.ms * .5) return; // so schnell kann der Ball nicht drüben gewesen sein
    const state = advance(before, { k, x, w, miss: m === 1 });
    if (!state) return;
    if (first) { this.#begin(); this.peer.away = false; }
    this.#confirmed(k - 1, 0, now);
    this.#follow(before, state, m === 1, c, this.rtt / 2);
    if (!k || m) this.foeAt = clampPaddle(x);
    this.#hello(); this.#after(m === 1);
  }
  /** Zwei eigene Geräte auf demselben Feld: Es spielt nur eines. */
  #sibling(msg, now) {
    if (this.phase === 'woanders') { if (msg.t === 'da' && msg.w === 1 && msg.s === this.other.s) this.other.at = -1e9; else if (!(msg.t === 'da' && msg.w === 1)) this.other = { s: msg.s, at: now }; return; }
    if (this.playing || this.phase === 'fertig' || (msg.t === 'da' && msg.w === 1)) return;
    if (msg.t === 'da' && msg.p !== 1 && msg.s < this.s) { if (!this.#away) this.#answer(); return; }
    this.phase = 'woanders'; this.other = { s: msg.s, at: now }; this.onchange('da');
  }

  // --- Sehen: alles aus meiner Sicht, ich stehe unten. x und y von 0 bis 1, y = 0 ist meine Linie ---
  /** Wunschort des Schlägers, 0 bis 1. Er gleitet dorthin, statt zu springen. */
  aim(x) { if (Number.isFinite(x)) this.target = clampPaddle((this.seat ? 1 - x : x) * WIDE); }
  push(by) { this.aim(this.#see(this.target ?? this.paddle) + by); }
  /** Stelle im Spielfeld → 0 bis 1 aus meiner Sicht */
  #see(x) { return this.seat ? 1 - x / WIDE : x / WIDE; }
  #glide(gap) {
    if (this.target !== undefined) this.paddle = clampPaddle(this.paddle + clamp(this.target - this.paddle, -gap * REACH, gap * REACH));
    this.foe += (this.foeAt - this.foe) * (1 - Math.exp(-gap / 120));
  }
  #ball() {
    const { flight } = this.rally, at = this.#clock();
    if (!flight) return null;
    const mine = flight.by === this.seat, passed = at - this.#start;
    let p = clamp(passed / flight.ms, 0, 1);
    if (mine) { const u = Math.max(0, passed) / (flight.ms + this.#lag * (flight.fresh ? .5 : 1)); p = u < .88 ? u : 1 - .12 * Math.exp((.88 - u) / .12); } // kurz vor der anderen Linie langsamer werden, bis die Antwort da ist
    return { x: this.#see(along(flight, p)), y: mine ? p : 1 - p, waits: passed < 0 ? -passed : 0 };
  }
  /** Für jedes Bild. here: die andere Person ist da; ghost: der verfehlte Ball auf seinem Weg hinaus; count: Sekunden bis zum Start; left: so lange wird noch gewartet */
  view() {
    const now = this.now(), at = this.#clock(), ball = this.playing ? this.#ball() : null, b = this.#blend, g = this.#ghost, { score } = this.rally;
    if (ball && b && at - b.at < BLEND) { const rest = (1 - (at - b.at) / BLEND) ** 2; ball.x += b.x * rest; ball.y += b.y * rest; }
    const gone = g && at - g.at < GHOST ? (at - g.at) / GHOST : null, paused = this.playing && this.#stopped !== null;
    return {
      phase: this.phase, note: this.note, here: this.#present(), score: this.seat ? [score[1], score[0]] : [...score], paddle: this.#see(this.paddle), foe: this.#see(this.foe), ball,
      ghost: gone === null ? null : { x: g.x + g.dx * gone, y: g.mine ? g.y - gone * .1 : g.y + (1 - g.y) * Math.min(1, gone * 3) + gone * .1, fade: gone, mine: g.mine },
      count: paused ? this.#resume ? Math.ceil((this.#resume - now) / 1000) : 0 : ball && this.rally.k === 0 && ball.waits ? Math.ceil(ball.waits / 1000) : 0,
      paused: paused && !this.#resume, left: paused ? Math.max(0, Math.ceil((PATIENCE - (now - this.since)) / 1000)) : 0,
    };
  }
}
