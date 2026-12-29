// Development server without dependencies: app, mini relay (/relay) and mini Blossom in one process.
// Data is only kept in memory. Start: npm run dev → http://localhost:8787
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyEvent } from '../src/core/nostr.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/plain; charset=utf-8' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, PUT, DELETE', 'access-control-allow-headers': '*, authorization', 'access-control-expose-headers': 'x-reason' };

export async function startServer({ port = 8787, requireAuth = false } = {}) {
  const events = new Map(), blobs = new Map(), clients = new Set();
  const control = { ahead: 0 }; // for tests. reject: relay refuses everything; hang: relay does not answer; ahead: clock is fast by this many seconds (for expiration dates, NIP-40)
  const expired = e => Number(e.tags.find(t => t[0] === 'expiration')?.[1] ?? Infinity) < Date.now() / 1000 + control.ahead;

  // --- Relay ---
  const matches = (f, e) => (!f.ids || f.ids.includes(e.id)) && (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey))
    && (!f.since || e.created_at >= f.since) && (!f.until || e.created_at <= f.until)
    && Object.entries(f).every(([k, v]) => k[0] !== '#' || e.tags.some(t => t[0] === k[1] && v.includes(t[1])));
  function onMessage(client, [type, ...args]) {
    if (control.hang) return;
    const send = (...msg) => client.send(JSON.stringify(msg));
    if (type === 'EVENT') {
      const e = args[0];
      if (!verifyEvent(e)) return send('OK', e?.id ?? '', false, 'invalid: Signatur');
      if (control.reject) return send('OK', e.id, false, 'blocked: Test');
      if (e.kind < 20000 || e.kind >= 30000) {
        const d = x => x.tags.find(t => t[0] === 'd')?.[1] ?? '', named = e.kind >= 30000 && e.kind < 40000;
        if (named || [0, 3].includes(e.kind) || (e.kind >= 10000 && e.kind < 20000)) for (const old of events.values()) if (old.kind === e.kind && old.pubkey === e.pubkey && (!named || d(old) === d(e))) {
          if (old.created_at > e.created_at || (old.created_at === e.created_at && old.id < e.id)) return send('OK', e.id, true, 'duplicate: neuer vorhanden');
          events.delete(old.id);
        }
        events.set(e.id, e);
        if (e.kind === 5) for (const [t, id] of e.tags) if (t === 'e' && events.get(id)?.pubkey === e.pubkey) events.delete(id);
      }
      send('OK', e.id, true, '');
      for (const c of clients) for (const [id, filters] of c.subs) if (filters.some(f => matches(f, e))) c.send(JSON.stringify(['EVENT', id, e]));
    } else if (type === 'REQ') {
      const [id, ...filters] = args;
      for (const e of events.values()) if (expired(e)) events.delete(e.id);
      if (requireAuth && !client.authed && filters.some(f => f.kinds?.includes(1059))) return send('CLOSED', id, 'auth-required: bitte anmelden');
      client.subs.set(id, filters);
      const hits = new Set(filters.flatMap(f => [...events.values()].filter(e => matches(f, e)).sort((a, b) => b.created_at - a.created_at).slice(0, Math.min(f.limit ?? 500, 500))));
      for (const e of hits) send('EVENT', id, e);
      send('EOSE', id);
    } else if (type === 'CLOSE') client.subs.delete(args[0]);
    else if (type === 'AUTH') {
      const e = args[0], ok = verifyEvent(e) && e.kind === 22242 && e.tags.some(t => t[0] === 'challenge' && t[1] === client.challenge);
      if (ok) client.authed = e.pubkey;
      send('OK', e.id, ok, ok ? '' : 'auth-required: ungültig');
    }
  }

  // --- WebSocket (RFC 6455, only what is needed) ---
  function onUpgrade(req, socket) {
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const frame = (op, data) => {
      const len = data.length, head = len < 126 ? Buffer.from([0x80 | op, len]) : len < 65536 ? Buffer.from([0x80 | op, 126, len >> 8, len & 255]) : Buffer.concat([Buffer.from([0x80 | op, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(len)); return b; })()]);
      if (!socket.destroyed) socket.write(Buffer.concat([head, data]));
    };
    const client = { subs: new Map(), challenge: randomUUID(), send: s => frame(1, Buffer.from(s)), kill: () => socket.destroy() };
    clients.add(client);
    socket.on('close', () => clients.delete(client)); socket.on('end', () => socket.destroy()); socket.on('error', () => socket.destroy());
    if (requireAuth) client.send(JSON.stringify(['AUTH', client.challenge]));
    let buf = Buffer.alloc(0), parts = [];
    socket.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        let len = buf[1] & 127, o = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); o = 4; } else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); o = 10; }
        if (buf.length < o + 4 + len) return;
        const mask = buf.subarray(o, o + 4), data = Buffer.from(buf.subarray(o + 4, o + 4 + len)).map((b, i) => b ^ mask[i & 3]), fin = buf[0] & 128, op = buf[0] & 15;
        buf = buf.subarray(o + 4 + len);
        if (op === 8) { frame(8, data); socket.end(); } else if (op === 9) frame(10, data);
        else if (op <= 2) { parts.push(data); if (fin) { const text = Buffer.concat(parts).toString(); parts = []; try { onMessage(client, JSON.parse(text)); } catch (e) { console.error('Relay:', e.message); } } }
      }
    });
  }

  // --- Blossom and files ---
  async function onRequest(req, res) {
    const url = new URL(req.url, `http://${req.headers.host}`), origin = `http://${req.headers.host}`;
    const reply = (status, body = '', headers = {}) => { res.writeHead(status, { ...CORS, ...headers }); res.end(body); };
    if (req.method === 'OPTIONS') return reply(204);
    const authorized = (action, hash) => {
      try {
        const e = JSON.parse(Buffer.from(req.headers.authorization.replace('Nostr ', ''), 'base64'));
        const tag = n => e.tags.filter(t => t[0] === n).map(t => t[1]);
        return verifyEvent(e) && e.kind === 24242 && tag('t').includes(action) && tag('x').includes(hash) && Number(tag('expiration')[0]) > Date.now() / 1000;
      } catch { return false; }
    };
    if (req.method === 'PUT' && url.pathname === '/upload') {
      const chunks = []; for await (const c of req) chunks.push(c);
      const data = Buffer.concat(chunks), hash = createHash('sha256').update(data).digest('hex');
      if (!authorized('upload', hash)) return reply(401, '', { 'x-reason': 'Nicht berechtigt' });
      blobs.set(hash, data);
      return reply(200, JSON.stringify({ url: `${origin}/${hash}`, sha256: hash, size: data.length, type: 'application/octet-stream', uploaded: Math.floor(Date.now() / 1000) }), { 'content-type': 'application/json' });
    }
    const hash = url.pathname.match(/^\/([0-9a-f]{64})(\.\w+)?$/)?.[1];
    if (hash) {
      if (req.method === 'DELETE') return authorized('delete', hash) && blobs.delete(hash) ? reply(200) : reply(401);
      return blobs.has(hash) ? reply(200, blobs.get(hash), { 'content-type': 'application/octet-stream' }) : reply(404, '', { 'x-reason': 'Nicht gefunden' });
    }
    const path = normalize(join(ROOT, decodeURIComponent(url.pathname), url.pathname.endsWith('/') ? 'index.html' : ''));
    if (!path.startsWith(ROOT) || path.includes(`${sep}.git`)) return reply(403);
    try { reply(200, await readFile(path), { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }); } catch { reply(404, 'Nicht gefunden'); }
  }

  const server = createServer(onRequest);
  server.on('upgrade', onUpgrade);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  const actual = server.address().port;
  return Object.assign(control, { port: actual, http: `http://localhost:${actual}`, relay: `ws://localhost:${actual}/relay`, events, blobs, clients, close: () => { clients.forEach(c => c.kill()); server.closeAllConnections(); return new Promise(r => server.close(r)); } });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await startServer({ port: Number(process.env.PORT ?? 8787), requireAuth: process.env.AUTH === '1' });
  console.log(`Accanto is running on ${s.http}`);
}
