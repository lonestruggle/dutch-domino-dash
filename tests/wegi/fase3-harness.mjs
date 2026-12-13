// Fase 3 testopstelling: een kleine nabootsing van Supabase op je eigen computer, om de site met de 3D-tafel
// van begin tot eind te testen zonder de echte database aan te raken.
//  - /functions/v1/wegi  → de echte spelserver-code (handlers.js) op een lokale Postgres
//  - /rest/v1/...        → lezen zoals PostgREST, als rol 'authenticated' met de echte RLS-regels
//  - /auth/v1/user       → de ingelogde testgebruiker
//  - de rest             → de gebouwde site (dist/)
// Token: "test.<base64 {sub}>.x" (alleen voor deze test). Start: WEGI_DB=f3 node tests/wegi/fase3-harness.mjs [poort]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { pgDb } from './db-pg.mjs';
import { makeHandlers } from '../../supabase/functions/_shared/wegi/handlers.js';

const PORT = Number(process.argv[2] || 8830), DIST = path.resolve('dist');
const db = await pgDb(), H = makeHandlers(db);
const pool = new pg.Pool({ host: '/tmp/pgd', port: 5499, user: 'postgres', database: process.env.WEGI_DB || 't', max: 8 });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS,PATCH,DELETE', 'Access-Control-Expose-Headers': 'content-range' };
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { ...cors, 'Content-Type': type }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const uidOf = req => { try { return JSON.parse(Buffer.from(String(req.headers.authorization || '').split('.')[1], 'base64').toString()).sub || null; } catch { return null; } };
const body = req => new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => { try { r(d ? JSON.parse(d) : {}); } catch { r({}); } }); });
const ident = s => { if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw new Error('naam ' + s); return '"' + s + '"'; };
const log = [];

async function asUser(uid, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN'); await c.query('SET LOCAL ROLE authenticated');
    await c.query("select set_config('request.jwt.sub', $1, true)", [uid || '']);
    const r = await fn(c); await c.query('COMMIT'); return r;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

async function rest(req, res, u) {
  const uid = uidOf(req), parts = u.pathname.split('/').filter(Boolean);   // rest v1 <tabel> | rest v1 rpc <fn>
  if (parts[2] === 'rpc') {
    const a = await body(req), keys = Object.keys(a);
    const r = await asUser(uid, c => c.query(`select ${ident(parts[3])}(${keys.map((k, i) => `${ident(k)} => $${i + 1}`).join(',')}) as r`, keys.map(k => a[k])));
    return send(res, 200, r.rows[0].r);
  }
  if (req.method !== 'GET') return send(res, 405, { message: 'alleen lezen in deze test' });
  const table = ident(parts[2]), where = [], vals = [];
  let cols = '*', order = '', limit = '';
  for (const [k, v] of u.searchParams) {
    if (k === 'select') cols = v === '*' ? '*' : v.split(',').map(x => ident(x.trim())).join(',');
    else if (k === 'order') { const [c, d] = v.split('.'); order = ` order by ${ident(c)} ${d === 'desc' ? 'desc' : 'asc'}`; }
    else if (k === 'limit') limit = ' limit ' + Number(v);
    else {
      const m = v.match(/^(eq|in|ilike|is)\.(.*)$/); if (!m) continue;
      if (m[1] === 'is') { where.push(`${ident(k)} is ${m[2] === 'null' ? 'null' : 'not null'}`); continue; }
      if (m[1] === 'eq') { vals.push(m[2]); where.push(`${ident(k)}::text = $${vals.length}`); }
      else if (m[1] === 'ilike') { vals.push(m[2].replace(/\*/g, '%')); where.push(`${ident(k)}::text ilike $${vals.length}`); }
      else { vals.push(m[2].replace(/^\(|\)$/g, '').split(',').map(x => x.replace(/^"|"$/g, ''))); where.push(`${ident(k)}::text = any($${vals.length})`); }
    }
  }
  const r = await asUser(uid, c => c.query(`select ${cols} from public.${table}${where.length ? ' where ' + where.join(' and ') : ''}${order}${limit}`, vals));
  if (String(req.headers.accept || '').includes('vnd.pgrst.object')) {
    if (r.rows.length !== 1) return send(res, 406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${r.rows.length} rows`, hint: null });
    return send(res, 200, r.rows[0]);
  }
  return send(res, 200, r.rows);
}

const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp', '.mp3': 'audio/mpeg' };
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (req.method === 'OPTIONS') return send(res, 200, '');
    if (u.pathname === '/functions/v1/wegi') {
      const uid = uidOf(req); if (!uid) return send(res, 401, { ok: false, error: 'Log eerst in.' });
      const a = await body(req); log.push([Date.now(), uid.slice(0, 4), a.action]);
      try { return send(res, 200, await H[a.action](uid, a)); }
      catch (e) { log.push([Date.now(), uid.slice(0, 4), 'FOUT ' + a.action + ' ' + JSON.stringify(a.act || '') + ': ' + e.message]); if (e.user) return send(res, 400, { ok: false, error: e.message }); console.error(e); return send(res, 500, { ok: false, error: 'serverfout' }); }
    }
    if (u.pathname.startsWith('/rest/v1/')) return await rest(req, res, u);
    if (u.pathname === '/auth/v1/user') { const uid = uidOf(req); return uid ? send(res, 200, { id: uid, aud: 'authenticated', role: 'authenticated', email: uid.slice(0, 4) + '@test' }) : send(res, 401, {}); }
    if (u.pathname.startsWith('/auth/v1/')) return send(res, 200, {});
    if (u.pathname === '/__log') return send(res, 200, log.splice(0));
    let f = path.join(DIST, decodeURIComponent(u.pathname));
    if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  } catch (e) { console.error(e); send(res, 500, { message: String(e.message || e) }); }
}).listen(PORT, () => console.log('harness op poort ' + PORT));
