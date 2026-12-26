// Verbindung zu einem Relay (NIP-01) mit Wiederverbinden und Anmeldung (NIP-42).
const RETRY_MAX = 60_000, CALM_MAX = 300_000;

export class Relay {
  /** calm(): Niemand sieht hin, seltener versuchen. signAuth(url, challenge) → signiertes Kind-22242-Event. persistent: verbindet sich immer wieder neu. */
  constructor(url, { signAuth, persistent = false, onstate, calm } = {}) {
    Object.assign(this, { url, signAuth, persistent, onstate, calm });
    this.subs = new Map(); this.pending = new Map(); this.count = 0; this.retryDelay = 1000; this.lastUsed = Date.now();
  }
  get connected() { return this.ws?.readyState === 1; }

  connect() {
    if (this.connecting) return this.connecting;
    if (this.connected) return Promise.resolve();
    clearTimeout(this.retryTimer);
    this.closed = false;
    this.connecting = new Promise((resolve, reject) => {
      const ws = this.ws = new WebSocket(this.url);
      const timer = setTimeout(() => this.#drop(ws), 10_000);
      this.abort = () => { clearTimeout(timer); reject(new Error(`${this.url} nicht erreichbar`)); };
      ws.onopen = () => {
        clearTimeout(timer);
        this.connecting = null; this.retryDelay = 1000; this.challenge = this.authed = null;
        for (const [id, sub] of this.subs) this.#send(['REQ', id, ...sub.filters]);
        resolve(); this.onstate?.(this);
      };
      ws.onmessage = e => { try { this.#receive(JSON.parse(e.data)); } catch (err) { console.warn(this.url, err); } };
      ws.onclose = ws.onerror = () => this.#drop(ws);
    });
    this.connecting.catch(() => {});
    return this.connecting;
  }

  #drop(ws) {
    if (ws !== this.ws) return;
    this.ws = null; ws.onclose = ws.onerror = ws.onmessage = ws.onopen = null;
    try { ws.close(); } catch { /* war schon zu */ }
    this.abort?.(); this.connecting = null;
    for (const p of this.pending.values()) p.done({ ok: false, reason: 'Verbindung verloren' });
    if (!this.persistent) for (const [id, sub] of this.subs) { this.subs.delete(id); sub.onclosed?.(); }
    if (this.persistent && !this.closed) {
      this.retryTimer = setTimeout(() => this.connect().catch(() => {}), this.retryDelay);
      this.retryDelay = Math.min(this.retryDelay * 2, this.calm?.() ? CALM_MAX : RETRY_MAX);
    }
    this.onstate?.(this);
  }
  close() { this.closed = true; clearTimeout(this.retryTimer); if (this.ws) this.#drop(this.ws); }

  /** Nach dem Aufwachen: Verbindung prüfen, tote Sockets ersetzen. */
  async check() {
    if (!this.connected) { this.retryDelay = 1000; return this.connect().catch(() => {}); }
    const ws = this.ws;
    const alive = await new Promise(resolve => {
      const timer = setTimeout(() => { stop(); resolve(false); }, 5000);
      const done = () => { clearTimeout(timer); stop(); resolve(true); };
      const stop = this.subscribe({ ids: ['0'.repeat(64)], limit: 1 }, { oneose: done, onclosed: done });
    });
    if (!alive) this.#drop(ws);
  }

  #send(msg) { this.lastUsed = Date.now(); if (this.connected) this.ws.send(JSON.stringify(msg)); }

  #receive([type, id, ...rest]) {
    this.lastUsed = Date.now();
    const sub = this.subs.get(id);
    if (type === 'EVENT') sub?.onevent?.(rest[0]);
    else if (type === 'EOSE') sub?.oneose?.();
    else if (type === 'OK') {
      const p = this.pending.get(id);
      if (!p) return;
      if (!rest[0] && /^auth-required/.test(rest[1]) && !p.retried) { p.retried = true; this.#auth().then(ok => ok ? this.#send(['EVENT', p.event]) : p.done({ ok: false, reason: rest[1] })); }
      else p.done({ ok: rest[0] === true, reason: rest[1] ?? '' });
    } else if (type === 'CLOSED' && sub) {
      if (/^auth-required/.test(rest[0]) && !sub.retried) { sub.retried = true; this.#auth().then(ok => ok ? this.#send(['REQ', id, ...sub.filters]) : this.#end(id, rest[0])); }
      else this.#end(id, rest[0]);
    } else if (type === 'AUTH') { this.challenge = id; this.onchallenge?.(); }
  }
  #end(id, reason) { const sub = this.subs.get(id); this.subs.delete(id); sub?.onclosed?.(reason); }

  // Angemeldet wird nur, wenn das Relay es wirklich verlangt.
  #auth() {
    return this.authed ??= (async () => {
      if (!this.challenge) await new Promise(r => { this.onchallenge = r; setTimeout(r, 3000); });
      if (!this.challenge || !this.signAuth) return false;
      const event = this.signAuth(this.url, this.challenge);
      return (await this.#request(['AUTH', event], event)).ok;
    })().then(ok => { if (!ok) this.authed = null; return ok; });
  }
  #request(msg, event, ms = 10_000) {
    return new Promise(resolve => {
      const done = result => { clearTimeout(timer); this.pending.delete(event.id); resolve(result); };
      const timer = setTimeout(() => done({ ok: false, reason: 'Zeitüberschreitung' }), ms);
      this.pending.set(event.id, { event, done });
      this.#send(msg);
    });
  }

  /** Liefert {ok, reason}, wirft nie. */
  async publish(event) {
    if (!this.connected) try { await this.connect(); } catch (e) { return { ok: false, reason: e.message }; } // sonst sofort: Beim Abmelden ist gleich danach Schluss
    return this.#request(['EVENT', event], event);
  }
  /** filter: einer oder mehrere. Bleibt bei persistenten Relays über Neuverbindungen bestehen. Liefert Abmeldefunktion. */
  subscribe(filter, handlers) {
    const id = `a${++this.count}`, filters = [filter].flat();
    this.subs.set(id, { filters, ...handlers });
    this.#send(['REQ', id, ...filters]);
    return () => { if (this.subs.delete(id)) this.#send(['CLOSE', id]); };
  }
  /** Einmalige Abfrage; wirft, wenn das Relay ms lang schweigt. onevent bekommt jedes Event sofort. */
  async query(filter, ms = 8000, onevent) {
    await this.connect();
    return new Promise((resolve, reject) => {
      const events = []; let timer;
      const finish = err => { clearTimeout(timer); stop(); err ? reject(err) : resolve(events); };
      const wait = () => { clearTimeout(timer); timer = setTimeout(() => finish(new Error(`${this.url}: Zeitüberschreitung`)), ms); };
      wait();
      const stop = this.subscribe(filter, { onevent: e => { wait(); events.push(e); onevent?.(e); }, oneose: () => finish(), onclosed: r => finish(new Error(r || 'Abfrage abgelehnt')) });
    });
  }
}

export function normalizeRelayUrl(input) {
  let s = input.trim();
  if (!/^[a-z]+:\/\//i.test(s)) s = `wss://${s}`;
  if (/\s/.test(s) || !URL.canParse(s)) throw new Error('Das ist keine gültige Relay-Adresse');
  const url = new URL(s);
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'wss:' && !(local && url.protocol === 'ws:')) throw new Error('Relays müssen mit wss:// beginnen');
  return url.href.replace(/\/$/, '');
}
