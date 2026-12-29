// Connection to a relay (NIP-01) with reconnecting and authentication (NIP-42).
const RETRY_MAX = 60_000, CALM_MAX = 300_000;

export class Relay {
  /** calm(): nobody is looking, try less often. signAuth(url, challenge) → signed kind 22242 event. persistent: keeps reconnecting. */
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
      this.abort = () => { clearTimeout(timer); reject(new Error(`${this.url} is unreachable`)); };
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
    try { ws.close(); } catch { /* was already closed */ }
    this.abort?.(); this.connecting = null;
    for (const p of this.pending.values()) p.done({ ok: false, reason: 'Connection lost' });
    if (!this.persistent) for (const [id, sub] of this.subs) { this.subs.delete(id); sub.onclosed?.(); }
    if (this.persistent && !this.closed) {
      this.retryTimer = setTimeout(() => this.connect().catch(() => {}), this.retryDelay);
      this.retryDelay = Math.min(this.retryDelay * 2, this.calm?.() ? CALM_MAX : RETRY_MAX);
    }
    this.onstate?.(this);
  }
  close() { this.closed = true; clearTimeout(this.retryTimer); if (this.ws) this.#drop(this.ws); }

  /** After waking up: check the connection, replace dead sockets. */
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

  // Authentication only happens if the relay really demands it.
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
      const timer = setTimeout(() => done({ ok: false, reason: 'Timed out' }), ms);
      this.pending.set(event.id, { event, done });
      this.#send(msg);
    });
  }

  /** Returns {ok, reason}, never throws. */
  async publish(event) {
    if (!this.connected) try { await this.connect(); } catch (e) { return { ok: false, reason: e.message }; } // otherwise immediately: when signing out, everything ends right afterwards
    return this.#request(['EVENT', event], event);
  }
  /** filter: one or several. Survives reconnects on persistent relays. Returns an unsubscribe function. */
  subscribe(filter, handlers) {
    const id = `a${++this.count}`, filters = [filter].flat();
    this.subs.set(id, { filters, ...handlers });
    this.#send(['REQ', id, ...filters]);
    return () => { if (this.subs.delete(id)) this.#send(['CLOSE', id]); };
  }
  /** One-off query; throws if the relay stays silent for ms. onevent gets each event immediately. */
  async query(filter, ms = 8000, onevent) {
    await this.connect();
    return new Promise((resolve, reject) => {
      const events = []; let timer;
      const finish = err => { clearTimeout(timer); stop(); err ? reject(err) : resolve(events); };
      const wait = () => { clearTimeout(timer); timer = setTimeout(() => finish(new Error(`${this.url}: timed out`)), ms); };
      wait();
      const stop = this.subscribe(filter, { onevent: e => { wait(); events.push(e); onevent?.(e); }, oneose: () => finish(), onclosed: r => finish(new Error(r || 'Request declined')) });
    });
  }
}

export function normalizeRelayUrl(input) {
  let s = input.trim();
  if (!/^[a-z]+:\/\//i.test(s)) s = `wss://${s}`;
  if (/\s/.test(s) || !URL.canParse(s)) throw new Error('That’s not a valid relay address');
  const url = new URL(s);
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'wss:' && !(local && url.protocol === 'ws:')) throw new Error('Relays have to start with wss://');
  return url.href.replace(/\/$/, '');
}
