// File server for Accanto (Blossom, BUD-01/02) without dependencies: one process, one folder. It only ever sees encrypted bytes.
// Without TEAM anyone can store files. With TEAM=<public key of an admin> only the people of that team can: the admins' devices tell the server which key counts (PUT /team), and after every change to the team a new one.
// Start: TEAM=<64 characters> DATA=./files PORT=3000 node server/dateien.mjs; put a web server with https in front of it. See server/README.md.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyEvent } from '../src/core/nostr.js';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, PUT, DELETE', 'access-control-allow-headers': '*, authorization', 'access-control-expose-headers': 'x-reason', 'access-control-max-age': '86400' };
const HEX = /^[0-9a-f]{64}$/, LEEWAY = 600, now = () => Date.now() / 1000;

/** team: public key of an admin or ''; days: files are deleted after that, 0 keeps them; most: bytes per file; room: bytes altogether */
export async function startFiles({ port = 3000, host = '127.0.0.1', folder, team = '', days = 0, most = 200e6, room = 50e9, home = '' }) {
  await mkdir(folder, { recursive: true });
  const file = hash => join(folder, hash.slice(0, 2), hash), known = join(folder, 'team.json');
  let state = await readFile(known, 'utf8').then(JSON.parse, () => null), used = 0, turn = 0;
  if (!state || (team && !state.first?.includes(team))) state = { first: team ? [team] : [], admins: team ? [team] : [], key: '', at: 0 };
  const all = async function* () { for (const dir of await readdir(folder)) if (dir.length === 2) for (const name of await readdir(join(folder, dir))) if (HEX.test(name)) yield name; else if (name.endsWith('.part')) await rm(join(folder, dir, name), { force: true }); };
  for await (const hash of all()) used += (await stat(file(hash))).size;
  const drop = async hash => { const size = await stat(file(hash)).then(s => s.size, () => 0); await rm(file(hash), { force: true }); await rm(`${file(hash)}.json`, { force: true }); used -= size; };
  const tidy = async () => { if (days) for await (const hash of all()) if ((await stat(file(hash))).mtimeMs < Date.now() - days * 86400e3) await drop(hash); };
  await tidy(); const clock = setInterval(() => tidy().catch(e => console.error(e.message)), 3600e3); clock.unref();

  const tags = (e, name) => e.tags.filter(t => t[0] === name).map(t => t[1]);
  const signed = req => { try { const e = JSON.parse(Buffer.from(req.headers.authorization.replace(/^Nostr /, ''), 'base64')); return verifyEvent(e) ? e : null; } catch { return null; } };
  const fresh = (e, action) => e?.kind === 24242 && tags(e, 't').includes(action) && Number(tags(e, 'expiration')[0]) > now() && e.created_at < now() + LEEWAY;
  const member = (e, hash) => { if (!state.first.length) return true; try { const pass = JSON.parse(tags(e, 'team')[0]); return verifyEvent(pass) && pass.pubkey === state.key && fresh(pass, 'team') && tags(pass, 'x').includes(hash); } catch { return false; } };

  async function onRequest(req, res) {
    const reply = (status, body = '', headers = {}) => { res.writeHead(status, { ...CORS, ...headers }); res.end(body); }, no = (status, reason) => { req.resume(); reply(status, '', { 'x-reason': reason }); };
    const { pathname } = new URL(req.url, 'http://x'), base = home || `http://${req.headers.host}`;
    if (req.method === 'OPTIONS') return reply(204);
    if (req.method === 'PUT' && pathname === '/team') {
      const e = signed(req); let x; try { x = JSON.parse(e.content); } catch { return no(400, 'Unreadable'); }
      if (!state.first.length) return reply(204); // open to everyone, nothing to remember
      if (e.kind !== 24243 || !tags(e, 'server').includes(new URL(base).host) || !HEX.test(x.key) || !Array.isArray(x.admins) || !x.admins.length || x.admins.length > 100 || !x.admins.every(a => HEX.test(a))) return no(400, 'Unreadable');
      if (!state.admins.includes(e.pubkey) || (state.team && state.team !== x.team)) return no(403, 'Not an admin of this team');
      if (Math.abs(e.created_at - now()) > LEEWAY || e.created_at < state.at) return no(409, 'Outdated');
      state = { ...state, team: x.team, admins: x.admins, key: x.key, at: e.created_at }; await writeFile(`${known}.part`, JSON.stringify(state)); await rename(`${known}.part`, known);
      return reply(204);
    }
    if (req.method === 'PUT' && pathname === '/upload') {
      const e = signed(req), hash = tags(e ?? { tags: [] }, 'x')[0];
      if (!HEX.test(hash ?? '') || !fresh(e, 'upload')) return no(401, 'Not signed');
      if (!member(e, hash)) return no(403, 'Only for members of the team');
      if (Number(req.headers['content-length'] ?? 0) > most) return no(413, 'Too big');
      const done = () => reply(200, JSON.stringify({ url: `${base}/${hash}`, sha256: hash, size, type: 'application/octet-stream', uploaded: Math.floor(now()) }), { 'content-type': 'application/json' });
      let size = await stat(file(hash)).then(s => s.size, () => 0); if (size) { req.resume(); return done(); }
      if (used + Number(req.headers['content-length'] ?? 0) > room) return no(507, 'The server is full');
      await mkdir(join(folder, hash.slice(0, 2)), { recursive: true });
      const part = `${file(hash)}.${++turn}.part`, out = await open(part, 'w'), sum = createHash('sha256');
      try {
        for await (const chunk of req) { size += chunk.length; if (size > most || used + size > room) { reply(413, '', { 'x-reason': 'Too big' }); return req.destroy(); } sum.update(chunk); await out.write(chunk); }
        if (sum.digest('hex') !== hash) return no(400, 'Does not match its checksum');
        await out.close(); await rename(part, file(hash)); await writeFile(`${file(hash)}.json`, JSON.stringify({ by: e.pubkey })); used += size; return done();
      } finally { await out.close().catch(() => {}); await rm(part, { force: true }); }
    }
    const hash = pathname.match(/^\/([0-9a-f]{64})(\.\w+)?$/)?.[1], size = hash && await stat(file(hash)).then(s => s.size, () => 0);
    if (!size) return no(404, 'Not found');
    if (req.method === 'DELETE') {
      const e = signed(req), by = await readFile(`${file(hash)}.json`, 'utf8').then(x => JSON.parse(x).by, () => '');
      if (!fresh(e, 'delete') || !tags(e, 'x').includes(hash) || e.pubkey !== by) return no(401, 'Only whoever stored it can delete it');
      await drop(hash); return reply(200);
    }
    if (!['GET', 'HEAD'].includes(req.method)) return no(405, 'Not possible');
    res.writeHead(200, { ...CORS, 'content-type': 'application/octet-stream', 'content-length': size, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file(hash)).on('error', () => res.destroy()).pipe(res);
  }
  const server = createServer((req, res) => onRequest(req, res).catch(e => { console.error(e.message); if (!res.headersSent) res.writeHead(500, CORS); res.end(); }));
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  return { port: server.address().port, url: `http://localhost:${server.address().port}`, state: () => state, used: () => used, close: () => { clearInterval(clock); server.closeAllConnections(); return new Promise(r => server.close(r)); } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { TEAM = '', DATA = './files', PORT = 3000, HOST = '127.0.0.1', DAYS = 0, MAX_MB = 200, ROOM_GB = 50, HOME_URL = '' } = process.env;
  const team = TEAM.trim().toLowerCase();
  if (team && !HEX.test(team)) throw new Error('TEAM has to be the public key from the team page: 64 characters, 0-9 and a-f');
  const s = await startFiles({ team, folder: DATA, port: Number(PORT), host: HOST, days: Number(DAYS), most: MAX_MB * 1e6, room: ROOM_GB * 1e9, home: HOME_URL.replace(/\/$/, '') });
  console.log(`Files for Accanto on ${s.url}${team ? '' : ', open to everyone'}`);
}
